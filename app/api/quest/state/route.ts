import { NextRequest, NextResponse } from "next/server";
import { isOwnerRequest, ownerTelegramUser } from "@/lib/telegram-auth";
import { editable, getDay, getMeta, getProfile, getStreak, setMeta, type Meta } from "@/lib/quest-engine";
import { listOpenTasks } from "@/lib/google-tasks";
import { addDays, todayWIB } from "@/lib/date";

export const dynamic = "force-dynamic";

const SIDE_DAYS = 7;
const SIDE_MAX = 8;

export async function GET(req: NextRequest) {
  if (!isOwnerRequest(req.headers)) return NextResponse.json({ error: "Akses ditolak" }, { status: 401 });

  const today = todayWIB();
  const asked = req.nextUrl.searchParams.get("date") ?? today;
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asked) && asked <= today ? asked : today;
  const withSide = req.nextUrl.searchParams.get("side") !== "0";

  try {
    const [day, streak, profile, meta, side] = await Promise.all([
      getDay(date),
      getStreak(today),
      getProfile(),
      syncMeta(req.headers),
      withSide ? sideQuests(today) : Promise.resolve(null),
    ]);
    return NextResponse.json({ today, editable: editable(date, today), day, streak, profile, meta, side });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: String(err instanceof Error ? err.message : err) }, { status: 500 });
  }
}

/** Simpan foto & nama Telegram terbaru, supaya tetap tampil saat dibuka di luar Telegram */
async function syncMeta(headers: Headers): Promise<Meta> {
  const meta = await getMeta();
  const user = ownerTelegramUser(headers);
  if (!user) return meta;
  const patch: Partial<Meta> = {};
  if (user.photo_url && user.photo_url !== meta.photo) patch.photo = user.photo_url;
  if (user.first_name && user.first_name !== meta.tgName) patch.tgName = user.first_name;
  if (Object.keys(patch).length) await setMeta(patch);
  return { ...meta, ...patch };
}

/** Tugas Google Tasks yang terlambat atau jatuh tempo dalam 7 hari. Gagal tidak menghentikan halaman. */
async function sideQuests(today: string) {
  try {
    const limit = addDays(today, SIDE_DAYS);
    const tasks = await listOpenTasks();
    const dated = tasks.filter((t) => t.due && t.due.slice(0, 10) <= limit);
    return {
      ok: true,
      items: dated.slice(0, SIDE_MAX).map((t) => ({ id: t.id, title: t.title, due: t.due!.slice(0, 10) })),
      more: dated.length - Math.min(dated.length, SIDE_MAX) + (tasks.length - dated.length),
    };
  } catch (err) {
    console.error("Side quest gagal dimuat:", err);
    return { ok: false, items: [], more: 0 };
  }
}
