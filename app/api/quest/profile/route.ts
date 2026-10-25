import { NextRequest, NextResponse } from "next/server";
import { isOwnerRequest } from "@/lib/telegram-auth";
import { cleanText, getHistory, getMeta, getStreak, setMeta } from "@/lib/quest-engine";
import { todayWIB } from "@/lib/date";

export const dynamic = "force-dynamic";

const HISTORY_DAYS = 84; // 12 minggu
const NAME_MAX = 24;
const TITLE_MAX = 32;

/** Data halaman profil: riwayat 12 minggu + rekor streak */
export async function GET(req: NextRequest) {
  if (!isOwnerRequest(req.headers)) return NextResponse.json({ error: "Akses ditolak" }, { status: 401 });
  try {
    const today = todayWIB();
    const [history, streak] = await Promise.all([getHistory(HISTORY_DAYS, today), getStreak(today)]);
    return NextResponse.json({ today, history, streak });
  } catch (err) {
    return NextResponse.json({ error: String(err instanceof Error ? err.message : err) }, { status: 500 });
  }
}

/** Ubah nama dan/atau gelar. String kosong = kembali ke bawaan. */
export async function POST(req: NextRequest) {
  if (!isOwnerRequest(req.headers)) return NextResponse.json({ error: "Akses ditolak" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; title?: unknown };
  const patch: { name?: string; title?: string } = {};
  if ("name" in body) patch.name = cleanText(body.name, NAME_MAX);
  if ("title" in body) patch.title = cleanText(body.title, TITLE_MAX);
  if (!Object.keys(patch).length) return NextResponse.json({ error: "Isi name atau title" }, { status: 400 });
  try {
    await setMeta(patch);
    return NextResponse.json({ meta: await getMeta() });
  } catch (err) {
    return NextResponse.json({ error: String(err instanceof Error ? err.message : err) }, { status: 500 });
  }
}
