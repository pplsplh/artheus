import { NextRequest, NextResponse } from "next/server";
import { isOwnerRequest } from "@/lib/telegram-auth";
import { loadAll, saveDoc, validPath } from "@/lib/keuangan";

export const dynamic = "force-dynamic";

const MAX_DOC = 20_000;
const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Semua catatan keuangan, untuk halaman /keuangan.html */
export async function GET(req: NextRequest) {
  if (!isOwnerRequest(req.headers)) return fail("Akses ditolak", 401);
  try {
    return NextResponse.json({ data: await loadAll() });
  } catch (err) {
    console.error(err);
    return fail("Penyimpanan sedang bermasalah", 500);
  }
}

/** Simpan satu dokumen. data null = hapus. */
export async function POST(req: NextRequest) {
  if (!isOwnerRequest(req.headers)) return fail("Akses ditolak", 401);
  const body = (await req.json().catch(() => null)) as { path?: unknown; data?: unknown } | null;
  if (!body || !validPath(body.path)) return fail("path tidak valid", 400);
  const { data } = body;
  if (data !== null && (typeof data !== "object" || Array.isArray(data))) return fail("data harus objek atau null", 400);
  if (JSON.stringify(data).length > MAX_DOC) return fail("data terlalu besar", 400);
  try {
    await saveDoc(body.path, data as Record<string, unknown> | null);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(err);
    return fail("Gagal menyimpan", 500);
  }
}
