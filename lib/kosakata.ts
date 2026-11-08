/**
 * Kosakata Jepang N5 harian + kuis Sabtu lewat Telegram.
 * Penyimpanan: hash Redis "jp:lessons" (tanggal → JSON pelajaran) dan "jp:quiz" (tanggal Sabtu → "sent").
 */
import { cmd, toHash } from "./redis";
import { generateJSON } from "./ai-json";
import { esc, sendMessage, tg } from "./telegram";
import { addDays, todayWIB } from "./date";

const LESSONS = "jp:lessons";
const QUIZ = "jp:quiz";

export type Word = { kanji: string; kana: string; arti: string; contoh: string; contoh_arti: string };
export type Lesson = {
  date: string;
  theme: string;
  words: Word[];
  pola: { pola: string; penjelasan: string; contoh: { jp: string; arti: string }[] };
  tips: string;
};
export type QuizItem = { soal: string; pilihan: string[]; jawaban: number; penjelasan: string };

/** 0 = Minggu … 6 = Sabtu, dihitung dari tanggal YYYY-MM-DD */
export function dow(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const hasRomaji = (s: string) => /[A-Za-z]{2,}/.test(s);

// ---------- Penyimpanan ----------

export async function allLessons(): Promise<Lesson[]> {
  const h = toHash(await cmd(["HGETALL", LESSONS]));
  return Object.values(h)
    .map((v) => {
      try {
        return JSON.parse(v) as Lesson;
      } catch {
        return null;
      }
    })
    .filter((l): l is Lesson => Boolean(l))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Nomor hari = urutan pelajaran ini di antara semua pelajaran */
export function dayNumber(lessons: Lesson[], date: string): number {
  const i = lessons.findIndex((l) => l.date === date);
  return i >= 0 ? i + 1 : lessons.length + 1;
}

// ---------- Pelajaran harian ----------

const LESSON_SYSTEM = `Kamu tutor bahasa Jepang untuk Epul, pemula yang menyiapkan JLPT N5. Ia sudah lancar membaca hiragana dan katakana.
Penjelasan dalam Bahasa Indonesia santai. JANGAN pakai romaji di mana pun.
Hanya kosakata dan tata bahasa level N5. Kalau ragu soal bacaan atau arti sebuah kata, pilih kata lain.

Balas JSON dengan bentuk:
{"theme": string,
 "words": [{"kanji": string, "kana": string, "arti": string, "contoh": string, "contoh_arti": string}] (tepat 8),
 "pola": {"pola": string, "penjelasan": string, "contoh": [{"jp": string, "arti": string}] (tepat 2)},
 "tips": string}

Aturan:
- theme: satu tema kehidupan sehari-hari (angka dan waktu, keluarga, makanan, tempat, kata kerja dasar, kata sifat dasar, dst). Naik pelan-pelan seiring nomor hari.
- kanji: tulisan kanji kalau kata itu umum ditulis dengan kanji, kalau tidak isi sama dengan kana. kana: bacaan hiragana/katakana.
- contoh: kalimat sangat pendek, kana dan kanji N5 saja, setiap kanji diberi bacaan dalam kurung, misalnya 水(みず)を のみます。
- Sesekali (maksimal 1 kata) masukkan kata N5 yang juga berguna di tempat kerja pengolahan makanan, misalnya 手, 洗う, 水, 時間.
- pola: satu pola kalimat N5 (misalnya です/ではありません, ～ます/～ません, ～を ください, ～が あります/います, ～たいです).
- tips: satu tips singkat menghafal, 1-2 kalimat.`;

function validLesson(raw: unknown, date: string): Lesson {
  const o = (raw ?? {}) as Record<string, unknown>;
  const words = (Array.isArray(o.words) ? o.words : [])
    .map((w) => {
      const x = (w ?? {}) as Record<string, unknown>;
      return {
        kanji: str(x.kanji),
        kana: str(x.kana),
        arti: str(x.arti),
        contoh: str(x.contoh),
        contoh_arti: str(x.contoh_arti),
      };
    })
    .filter((w) => w.kana && w.arti && ![w.kanji, w.kana, w.contoh].some(hasRomaji));
  const p = (o.pola ?? {}) as Record<string, unknown>;
  const contoh = (Array.isArray(p.contoh) ? p.contoh : [])
    .map((c) => {
      const x = (c ?? {}) as Record<string, unknown>;
      return { jp: str(x.jp), arti: str(x.arti) };
    })
    .filter((c) => c.jp && c.arti);

  if (words.length < 5) throw new Error(`Pelajaran tidak valid: cuma ${words.length} kata yang lolos cek`);
  return {
    date,
    theme: str(o.theme) || "Kosakata dasar",
    words: words.slice(0, 8),
    pola: { pola: str(p.pola), penjelasan: str(p.penjelasan), contoh: contoh.slice(0, 2) },
    tips: str(o.tips),
  };
}

export async function generateLesson(date: string, history: Lesson[]): Promise<Lesson> {
  const recent = history.slice(-20);
  const used = recent.flatMap((l) => l.words.map((w) => w.kanji || w.kana));
  const pola = recent.map((l) => l.pola.pola).filter(Boolean);
  const user = [
    `Buat materi Hari ${history.length + 1}.`,
    `Tema sebelumnya: ${recent.map((l) => l.theme).join(", ") || "(belum ada)"}.`,
    `Jangan ulangi kata ini: ${used.join("、") || "(belum ada)"}.`,
    `Pola kalimat yang sudah pernah: ${pola.join(" / ") || "(belum ada)"}. Pilih pola baru.`,
  ].join("\n");
  return validLesson(await generateJSON(LESSON_SYSTEM, user), date);
}

/** Ambil pelajaran tanggal itu; buat dan simpan kalau belum ada */
export async function getOrCreateLesson(date: string): Promise<{ lesson: Lesson; day: number; created: boolean }> {
  const lessons = await allLessons();
  const existing = lessons.find((l) => l.date === date);
  if (existing) return { lesson: existing, day: dayNumber(lessons, date), created: false };

  const lesson = await generateLesson(date, lessons.filter((l) => l.date < date));
  // HSETNX supaya dua request bersamaan tidak saling timpa
  const added = await cmd(["HSETNX", LESSONS, date, JSON.stringify(lesson)]);
  if (Number(added) === 0) return getOrCreateLesson(date);
  return { lesson, day: lessons.length + 1, created: true };
}

export function renderLesson(l: Lesson, day: number): string {
  const lines = [`🇯🇵 <b>Kosakata N5 · Hari ${String(day).padStart(2, "0")}</b>`, `Tema: ${esc(l.theme)}`, ""];
  l.words.forEach((w, i) => {
    const head = w.kanji && w.kanji !== w.kana ? `${esc(w.kanji)} · ${esc(w.kana)}` : esc(w.kana);
    lines.push(`${i + 1}. <b>${head}</b> = ${esc(w.arti)}`);
    if (w.contoh) lines.push(`   ${esc(w.contoh)}`, `   <i>${esc(w.contoh_arti)}</i>`);
  });
  if (l.pola.pola) {
    lines.push("", `📐 <b>Pola: ${esc(l.pola.pola)}</b>`, esc(l.pola.penjelasan));
    for (const c of l.pola.contoh) lines.push(`• ${esc(c.jp)}`, `  <i>${esc(c.arti)}</i>`);
  }
  if (l.tips) lines.push("", `💡 ${esc(l.tips)}`);
  return lines.join("\n");
}

export async function sendLesson(chatId: number | string, date: string) {
  const { lesson, day } = await getOrCreateLesson(date);
  await sendMessage(chatId, renderLesson(lesson, day));
}

// ---------- Kuis ----------

const QUIZ_SYSTEM = `Kamu membuat kuis pilihan ganda JLPT N5 untuk Epul dari kosakata dan pola kalimat yang ia pelajari minggu ini.

Balas JSON: {"items": [{"soal": string, "pilihan": [string, string, string, string], "jawaban": number, "penjelasan": string}]} (tepat 10 item)

Aturan:
- soal dan pilihan HANYA berisi kanji, hiragana, katakana, dan tanda baca Jepang. Tanpa bahasa Indonesia, tanpa romaji.
- Campur tiga jenis: (A) kanji diberikan, pilih bacaan hiragana yang benar; (B) hiragana diberikan, pilih kanji yang benar; (C) kalimat dengan ＿＿ untuk dilengkapi memakai pola kalimat minggu ini.
- Pilihan salah harus kata N5 asli, bukan kata karangan. Tepat satu pilihan benar. Tiap pilihan maksimal 40 karakter, soal maksimal 200 karakter.
- jawaban: indeks 0-3 dari pilihan yang benar. Acak posisi jawaban benar.
- penjelasan: Bahasa Indonesia, maksimal 180 karakter, berisi arti jawaban benar dan arti pilihan lain (format: kata = arti · kata = arti).`;

function validQuiz(raw: unknown): QuizItem[] {
  const items = ((raw ?? {}) as { items?: unknown }).items;
  return (Array.isArray(items) ? items : [])
    .map((it) => {
      const x = (it ?? {}) as Record<string, unknown>;
      const pilihan = (Array.isArray(x.pilihan) ? x.pilihan : []).map(str).filter(Boolean);
      return {
        soal: str(x.soal).slice(0, 300),
        pilihan: pilihan.map((p) => p.slice(0, 100)),
        jawaban: Number(x.jawaban),
        penjelasan: str(x.penjelasan).slice(0, 200),
      };
    })
    .filter(
      (q) =>
        q.soal &&
        q.pilihan.length >= 2 &&
        q.pilihan.length <= 10 &&
        new Set(q.pilihan).size === q.pilihan.length &&
        Number.isInteger(q.jawaban) &&
        q.jawaban >= 0 &&
        q.jawaban < q.pilihan.length &&
        !hasRomaji(q.soal) &&
        !q.pilihan.some(hasRomaji)
    )
    .slice(0, 10);
}

export async function generateQuiz(lessons: Lesson[]): Promise<QuizItem[]> {
  const material = lessons.map((l) => ({
    tema: l.theme,
    kata: l.words.map((w) => `${w.kanji}（${w.kana}）= ${w.arti}`),
    pola: l.pola.pola,
  }));
  const items = validQuiz(await generateJSON(QUIZ_SYSTEM, JSON.stringify(material)));
  if (items.length < 5) throw new Error(`Kuis tidak valid: cuma ${items.length} soal yang lolos cek`);
  return items;
}

/** Pelajaran Senin–Jumat di minggu tanggal itu (atau 5 pelajaran terakhir kalau kosong) */
export async function weekLessons(date: string): Promise<Lesson[]> {
  const all = await allLessons();
  const back = (dow(date) + 6) % 7; // jarak ke Senin
  const monday = addDays(date, -back);
  const week = all.filter((l) => l.date >= monday && l.date <= date);
  return week.length ? week : all.slice(-5);
}

export async function sendQuiz(chatId: number | string, date: string): Promise<number> {
  const lessons = await weekLessons(date);
  if (!lessons.length) {
    await sendMessage(chatId, "Belum ada materi kosakata untuk dijadikan kuis. Coba /kosakata dulu.");
    return 0;
  }
  const items = await generateQuiz(lessons);
  await sendMessage(
    chatId,
    `📝 <b>Kuis Kosakata N5</b>\nDari ${lessons.length} hari materi (${esc(lessons[0].date)} s.d. ${esc(
      lessons[lessons.length - 1].date
    )}). ${items.length} soal, jawab langsung di polling.`
  );
  for (const [i, q] of items.entries()) {
    await tg("sendPoll", {
      chat_id: chatId,
      question: `${i + 1}. ${q.soal}`.slice(0, 300),
      options: q.pilihan.map((text) => ({ text })),
      type: "quiz",
      correct_option_id: q.jawaban,
      explanation: q.penjelasan || undefined,
      is_anonymous: false,
    });
  }
  return items.length;
}

/** Dipanggil cron pagi: Senin–Jumat materi, Sabtu kuis (sekali per Sabtu), Minggu libur */
export async function kosakataCron(chatId: number | string, date = todayWIB()) {
  const d = dow(date);
  if (d >= 1 && d <= 5) return sendLesson(chatId, date);
  if (d === 6) {
    const first = await cmd(["HSETNX", QUIZ, date, "sent"]);
    if (Number(first) === 0) return;
    try {
      await sendQuiz(chatId, date);
    } catch (err) {
      await cmd(["HDEL", QUIZ, date]); // biar bisa dicoba ulang
      throw err;
    }
  }
}
