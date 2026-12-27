import { sendMessage, tg } from "./telegram";

/**
 * Hex Chain Breakdown (bola-breakdown.vercel.app): foto papan Possession Play atau teks kategori -> kandidat pemain.
 * Semua logika ada di sana; di sini cuma meneruskan dan mengirim balasannya.
 */
const BASE = process.env.BOLA_API_URL || "https://bola-breakdown.vercel.app";

/** Tombol Mini App: buka Hex Chain Breakdown di dalam Telegram, seperti "Buka Quest Log" */
export const bolaButton = { inline_keyboard: [[{ text: "⚽ Buka Bola", web_app: { url: BASE } }]] };

/**
 * Tombol bubble tetap di bawah kolom ketik. Menu Button (kiri) sudah dipakai Quest Log dan Telegram hanya mengizinkan satu.
 * Bola tidak butuh initData, jadi Mini App dari tombol keyboard cukup.
 * Keuangan butuh initData, jadi tombolnya mengirim teks dan bot membalas dengan tombol Mini App inline.
 */
export const bolaKeyboard = { keyboard: [[{ text: "💰 Keuangan" }, { text: "⚽ Bola", web_app: { url: BASE } }]], resize_keyboard: true, is_persistent: true };

async function ask(body: Record<string, unknown>): Promise<string> {
  const res = await fetch(`${BASE}/api/bot`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-bot-key": process.env.BOLA_BOT_KEY ?? "" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  return data.text ?? `❌ Bola: ${data.error ?? `error ${res.status}`}`;
}

export async function bolaText(chatId: number, text: string) {
  await sendMessage(chatId, await ask({ text }), { reply_markup: bolaButton });
}

export async function bolaPhoto(chatId: number, photo: { file_id: string; width: number; height: number }, caption?: string) {
  await sendMessage(chatId, "⏳ Membaca papan… (10–30 detik)");
  const file = (await tg("getFile", { file_id: photo.file_id })) as { result?: { file_path?: string } };
  const path = file.result?.file_path;
  if (!path) throw new Error("Foto gagal diambil dari Telegram");
  const img = await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${path}`);
  if (!img.ok) throw new Error(`Foto gagal diunduh (${img.status})`);
  const image = Buffer.from(await img.arrayBuffer()).toString("base64");
  // Telegram selalu mengirim foto sebagai JPEG
  await sendMessage(chatId, await ask({ image, mediaType: "image/jpeg", width: photo.width, height: photo.height, caption }), {
    reply_markup: bolaButton,
  });
}
