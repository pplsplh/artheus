import { randomBytes } from "node:crypto";
import { addDays, prettyDate, todayWIB } from "./date";
import {
  billsOf,
  dueSoon,
  funds,
  getDoc,
  guessCat,
  isEmpty,
  loadAll,
  parseAmount,
  pcShare,
  progress,
  saveDoc,
  summary,
  type Bill,
  type DueBill,
  type State,
  type Tx,
} from "./keuangan";
import { mondayOf, monthlyRecap, weeklyRecap } from "./keuangan-rekap";
import { esc, sendMessage, tg } from "./telegram";

type Button = { text: string; callback_data?: string; web_app?: { url: string } };
type Callback = { id: string; data?: string; message?: { chat: { id: number }; message_id: number } };

export const KEUANGAN_LABEL = "💰 Keuangan";

const rp = (v: number) => `${v < 0 ? "−" : ""}Rp${Math.abs(Math.round(v)).toLocaleString("id-ID")}`;

function openRow(): Button[][] {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  return host ? [[{ text: "💰 Buka Keuangan", web_app: { url: `https://${host}/keuangan.html` } }]] : [];
}

function balance(s: State, today: string): string {
  const r = summary(s, today);
  if (r.pre) return `Belanja tercatat bulan ini: <b>${rp(r.out)}</b>`;
  if (r.left < 0) return `⚠️ Bulan ini sudah kurang <b>${rp(-r.left)}</b>`;
  return `Sisa bulan ini: <b>${rp(r.left)}</b> (sekitar ${rp(r.perDay)}/hari)`;
}

const payRows = (bills: DueBill[]): Button[][] =>
  bills.map((b) => [{ text: `✓ Sudah bayar: ${b.name.length > 26 ? `${b.name.slice(0, 25)}…` : b.name}`, callback_data: `k:p:${b.id}:${b.key}` }]);

function when(due: string, today: string): string {
  if (due < today) return `terlewat, ${prettyDate(due)}`;
  return due === today ? "hari ini" : prettyDate(due);
}

/** /keuangan: sisa uang, tagihan bulan ini, tombol buka halaman */
export async function sendKeuangan(chatId: number) {
  const s = await loadAll();
  if (isEmpty(s)) {
    return sendMessage(chatId, "💰 <b>Keuangan</b>\n\nCatatanmu belum dipindahkan. Buka halamannya, lalu tempel data cadangan dari Claude.", {
      reply_markup: { inline_keyboard: openRow() },
    });
  }
  const today = todayWIB();
  const late = dueSoon(s, today).filter((b) => !b.due.startsWith(today.slice(0, 7)) && b.due < today);
  const unpaid = [...late, ...billsOf(s, today.slice(0, 7)).filter((b) => !b.paid)];
  const lines = ["💰 <b>Keuangan</b>", "", balance(s, today), ""];
  if (unpaid.length) {
    lines.push("<b>Belum dibayar:</b>");
    for (const b of unpaid) lines.push(`▫️ ${esc(b.name)}: ${rp(b.amt)} (${when(b.due, today)})`);
  } else lines.push("Semua tagihan bulan ini sudah dibayar.");
  const f = funds(s);
  if (f.next) lines.push("", `🖥 Rakit PC: <b>${f.bought} dari ${f.total}</b> dibeli, dana ${rp(f.pc)}`);
  lines.push("", "Catat cepat: <code>-25rb bakso</code>, <code>+500rb freelance</code>, <code>/nabung 200rb</code>");
  return sendMessage(chatId, lines.join("\n"), { reply_markup: { inline_keyboard: [...payRows(unpaid), [{ text: "📊 Rekap", callback_data: "k:r:mi" }], ...openRow()] } });
}

/** Pesan "-25rb bakso" / "+500rb freelance". null kalau bukan catatan keuangan. */
export function quickEntry(text: string): { kind: Tx["kind"]; rest: string } | null {
  const m = text.match(/^([+\-−–])\s*((?:rp\.?\s*)?\d.*)$/is);
  return m && parseAmount(m[2]) ? { kind: m[1] === "+" ? "in" : "out", rest: m[2] } : null;
}

const TITLE = { in: "Uang masuk", out: "Uang keluar", save: "Nabung" } as const;

function entryMessage(s: State, id: string, t: Tx, today: string) {
  const lines = [`✅ ${TITLE[t.kind]}: <b>${rp(t.amt)}</b>${t.note ? `\n📝 ${esc(t.note)}` : ""}`];
  const rows: Button[][] = [];
  if (t.kind === "out") {
    lines.push(`🏷 ${esc(s.cats[t.cat ?? ""]?.name ?? "Tanpa kategori, pilih di bawah")}`);
    const others = Object.entries(s.cats)
      .filter(([c]) => c !== t.cat)
      .sort((a, b) => (a[1].ord ?? 0) - (b[1].ord ?? 0));
    for (let i = 0; i < others.length; i += 2) {
      rows.push(others.slice(i, i + 2).map(([c, x]) => ({ text: x.name.slice(0, 30), callback_data: `k:c:${id}:${c}` })));
    }
  }
  if (t.kind === "save" && t.pc !== undefined) lines.push(`🏦 ${rp(t.amt - t.pc)} ke dana darurat, ${rp(t.pc)} ke Dana PC`);
  lines.push("", balance(s, today));
  rows.push([{ text: "↩️ Batalkan", callback_data: `k:x:${id}` }], ...openRow());
  return { text: lines.join("\n"), reply_markup: { inline_keyboard: rows } };
}

export async function recordEntry(chatId: number, kind: Tx["kind"], rest: string) {
  const p = parseAmount(rest);
  if (!p) {
    const example = { in: "/masuk 500rb freelance", out: "/keluar 25rb bakso", save: "/nabung 200rb" }[kind];
    return sendMessage(chatId, `Jumlahnya belum terbaca. Contoh: <code>${example}</code>`);
  }
  const s = await loadAll();
  if (isEmpty(s)) return sendKeuangan(chatId);
  const today = todayWIB();
  const id = randomBytes(5).toString("hex");
  const t: Tx = { kind, amt: p.amt, note: p.note, cat: kind === "out" ? guessCat(s, p.note) : "", date: today, ts: Date.now() };
  if (kind === "save") t.pc = pcShare(s, p.amt, today);
  await saveDoc(`tx/${id}`, t);
  s.tx[id] = t;
  const m = entryMessage(s, id, t, today);
  return sendMessage(chatId, m.text, { reply_markup: m.reply_markup });
}

const PERIODS = { mi: "Minggu ini", ml: "Minggu lalu", bi: "Bulan ini", bl: "Bulan lalu" } as const;
type Period = keyof typeof PERIODS;

function recapMessage(s: State, period: Period, today: string) {
  const monday = mondayOf(today);
  const ym = today.slice(0, 7);
  const text = {
    mi: () => weeklyRecap(s, monday, today),
    ml: () => weeklyRecap(s, addDays(monday, -7), today),
    bi: () => monthlyRecap(s, ym, today),
    bl: () => monthlyRecap(s, addDays(`${ym}-01`, -1).slice(0, 7), today),
  }[period]();
  const others = (Object.keys(PERIODS) as Period[]).filter((p) => p !== period).map((p) => ({ text: PERIODS[p], callback_data: `k:s:${p}` }));
  return {
    text: text ?? `📊 <b>${PERIODS[period]}</b>\n\nBelum ada catatan. Mulai dari yang kecil, misalnya <code>-15rb kopi</code>.`,
    reply_markup: { inline_keyboard: [others, ...openRow()] },
  };
}

/** /rekap */
export async function sendRecap(chatId: number, period: Period = "mi") {
  const m = recapMessage(await loadAll(), period, todayWIB());
  return sendMessage(chatId, m.text, { reply_markup: m.reply_markup });
}

/** Pagi: Senin = rekap minggu lalu, tanggal 1 = rekap bulan lalu */
export async function morningRecap(chatId: string) {
  const today = todayWIB();
  const s = await loadAll();
  const yesterday = addDays(today, -1);
  const texts = [
    today === mondayOf(today) ? weeklyRecap(s, addDays(today, -7), today) : null,
    today.endsWith("-01") ? monthlyRecap(s, yesterday.slice(0, 7), today) : null,
  ];
  for (const text of texts) if (text) await sendMessage(chatId, text, { reply_markup: { inline_keyboard: openRow() } });
}

/** Tombol "k:r:<periode>" (pesan baru), "k:s:<periode>" (ganti isi pesan), "k:p:<tagihan>:<bulan atau tanggal>", "k:c:<catatan>:<kategori>", "k:x:<catatan>" */
export async function onKeuanganButton(cb: Callback) {
  const [, act, id, arg] = (cb.data ?? "").split(":");
  const msg = cb.message!;
  const today = todayWIB();
  const answer = (text: string) => tg("answerCallbackQuery", { callback_query_id: cb.id, text });
  const edit = (text: string, rows: Button[][]) =>
    tg("editMessageText", {
      chat_id: msg.chat.id,
      message_id: msg.message_id,
      text,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: rows },
    });

  if ((act === "r" || act === "s") && id in PERIODS) {
    await answer(PERIODS[id as Period]);
    if (act === "r") return sendRecap(msg.chat.id, id as Period);
    const m = recapMessage(await loadAll(), id as Period, today);
    return edit(m.text, m.reply_markup.inline_keyboard);
  }

  if (act === "p") {
    const b = await getDoc<Bill>(`bills/${id}`);
    if (!b || !/^\d{4}-\d{2}(-\d{2})?$/.test(arg ?? "")) return answer("Tagihan sudah tidak ada");
    if (b.paid?.[arg]) return answer("Setoran ini sudah dicatat");
    const next: Bill = { ...b, paid: { ...b.paid, [arg]: { d: today, amt: b.amt, ts: Date.now() } } };
    await saveDoc(`bills/${id}`, next);
    await answer("Tercatat ✅");
    const p = progress(next);
    const bar = p.total > 1 && p.total <= 24 ? `\n${"🟩".repeat(p.paid)}${"⬜".repeat(p.total - p.paid)}` : "";
    const left = (p.total - p.paid) * b.amt;
    const status = left > 0 ? `<b>${p.paid} dari ${p.total}</b> sudah dibayar, sisa ${rp(left)}` : "Semua setoran sudah dibayar 🎉";
    return sendMessage(msg.chat.id, `✅ <b>${esc(b.name)}</b>: ${rp(b.amt)} tercatat.${bar}\n${status}`, {
      reply_markup: { inline_keyboard: openRow() },
    });
  }

  const s = await loadAll();
  const t = s.tx[id];
  if (!t) return answer("Catatan sudah tidak ada");
  if (act === "x") {
    await saveDoc(`tx/${id}`, null);
    await answer("Dibatalkan");
    return edit(`<s>${TITLE[t.kind]}: ${rp(t.amt)}${t.note ? ` · ${esc(t.note)}` : ""}</s>\nDibatalkan.`, openRow());
  }
  if (act === "c" && s.cats[arg]) {
    const next = { ...t, cat: arg };
    await saveDoc(`tx/${id}`, next);
    s.tx[id] = next;
    await answer(s.cats[arg].name);
    const m = entryMessage(s, id, next, today);
    return edit(m.text, m.reply_markup.inline_keyboard);
  }
  return answer("Tombol ini sudah tidak berlaku");
}

/** Malam: tagihan yang jatuh tempo besok, hari ini, atau terlewat. true kalau ada yang dikirim. */
export async function remindBills(chatId: string): Promise<boolean> {
  const s = await loadAll();
  const today = todayWIB();
  const bills = dueSoon(s, today);
  if (!bills.length) return false;
  const list = bills.map((b) => `▫️ ${esc(b.name)}: <b>${rp(b.amt)}</b> (${b.due > today ? "besok" : when(b.due, today)})`);
  await sendMessage(chatId, `💰 <b>Tagihan belum dibayar</b>\n\n${list.join("\n")}`, {
    reply_markup: { inline_keyboard: [...payRows(bills), ...openRow()] },
  });
  return true;
}
