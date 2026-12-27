import { NextRequest, NextResponse } from "next/server";
import { listOpenTasks } from "@/lib/google-tasks";
import { dailyDigest } from "@/lib/digest";
import { sendMessage } from "@/lib/telegram";
import { getDay, getStreak } from "@/lib/quest-engine";
import { renderQuests } from "@/lib/quest-bot";
import { todayWIB } from "@/lib/date";
import { kosakataCron } from "@/lib/kosakata";
import { morningRecap } from "@/lib/keuangan-bot";

// Materi kosakata + kuis butuh waktu panggil AI
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  // Vercel Cron mengirim header ini otomatis kalau CRON_SECRET di-set
  if (req.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) {
    return new NextResponse("unauthorized", { status: 401 });
  }

  const chatId = process.env.TELEGRAM_ALLOWED_CHAT_ID;
  if (!chatId) return NextResponse.json({ ok: false, error: "TELEGRAM_ALLOWED_CHAT_ID kosong" });

  const r = dailyDigest(await listOpenTasks());
  await sendMessage(chatId, r.text, { reply_markup: r.reply_markup });

  // Daily quest dikirim terpisah supaya tombolnya tidak bercampur dengan tombol tugas
  try {
    const today = todayWIB();
    const [day, streak] = await Promise.all([getDay(today), getStreak(today)]);
    if (day.scheduled) {
      const q = renderQuests(day, streak);
      await sendMessage(chatId, q.text, { reply_markup: q.reply_markup });
    }
  } catch (err) {
    console.error("Daily quest pagi gagal:", err);
  }

  try {
    await morningRecap(chatId);
  } catch (err) {
    console.error("Rekap keuangan gagal:", err);
  }

  // Kosakata Jepang N5: Senin–Jumat materi, Sabtu kuis
  try {
    await kosakataCron(chatId);
  } catch (err) {
    console.error("Kosakata pagi gagal:", err);
    await sendMessage(chatId, "⚠️ Kosakata hari ini gagal dibuat. Coba /kosakata nanti.");
  }

  return NextResponse.json({ ok: true });
}
