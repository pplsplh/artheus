import { cmd, toHash } from "./redis";
import { addDays } from "./date";

/**
 * Catatan keuangan. Satu hash Redis, tiap field = "koleksi/id", isinya JSON.
 * Hitungan di sini harus sama dengan calc() di public/keuangan.html.
 */
const KEY = "keu:v1";
const COLS = ["cfg", "months", "bills", "cats", "tx"] as const;

export type Paid = { d?: string; amt?: number; ts?: number } | true;
export type Bill = {
  name: string;
  amt: number;
  start: string;
  months: number;
  day: number;
  back?: boolean;
  gone?: boolean;
  ord?: number;
  get?: string;
  getAmt?: number;
  paid?: Record<string, Paid>;
};
export type Cat = { name: string; limit: number; ord?: number };
export type Tx = { kind: "in" | "out" | "save"; amt: number; cat?: string; note?: string; date: string; ts?: number; src?: string };
export type State = {
  cfg: Record<string, { gaji?: number; target?: number; arisan?: boolean; mulai?: string }>;
  months: Record<string, { gaji?: number; got?: { d: string } }>;
  bills: Record<string, Bill>;
  cats: Record<string, Cat>;
  tx: Record<string, Tx>;
};

export function validPath(p: unknown): p is string {
  return typeof p === "string" && /^(cfg|months|bills|cats|tx)\/[\w-]{1,64}$/.test(p);
}

export async function loadAll(): Promise<State> {
  const out = Object.fromEntries(COLS.map((c) => [c, {}])) as unknown as State;
  for (const [path, json] of Object.entries(toHash(await cmd(["HGETALL", KEY])))) {
    if (!validPath(path)) continue;
    const [col, id] = path.split("/") as [keyof State, string];
    (out[col] as Record<string, unknown>)[id] = JSON.parse(json);
  }
  return out;
}

export async function saveDoc(path: string, data: object | null) {
  await cmd(data ? ["HSET", KEY, path, JSON.stringify(data)] : ["HDEL", KEY, path]);
}

export async function getDoc<T>(path: string): Promise<T | null> {
  const raw = await cmd(["HGET", KEY, path]);
  return typeof raw === "string" ? (JSON.parse(raw) as T) : null;
}

export const isEmpty = (s: State) => !s.cfg.main && !Object.keys(s.bills).length && !Object.keys(s.tx).length;

const num = (v: unknown) => Number(v) || 0;
const idx = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const daysIn = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
const dueDate = (b: Bill, ym: string) => `${ym}-${String(Math.min(num(b.day), daysIn(ym))).padStart(2, "0")}`;

export type DueBill = { id: string; ym: string; due: string; name: string; amt: number; paid: boolean };

export function billsOf(s: State, ym: string): DueBill[] {
  return Object.entries(s.bills)
    .filter(([, b]) => {
      const k = idx(ym) - idx(b.start) + 1;
      return !b.gone && k >= 1 && k <= num(b.months);
    })
    .map(([id, b]) => ({ id, ym, due: dueDate(b, ym), name: b.name, amt: num(b.amt), paid: Boolean(b.paid?.[ym]) }))
    .sort((a, b) => a.due.localeCompare(b.due));
}

/** Tagihan belum lunas yang jatuh tempo sampai besok, termasuk yang terlewat sejak bulan lalu */
export function dueSoon(s: State, today: string): DueBill[] {
  const until = addDays(today, 1);
  const prev = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7);
  const yms = new Set([prev, today.slice(0, 7), until.slice(0, 7)]);
  return [...yms].flatMap((ym) => billsOf(s, ym)).filter((b) => !b.paid && b.due <= until);
}

export type Summary = { pre: boolean; start?: string; left: number; perDay: number; days: number; out: number; saved: number };

export function summary(s: State, today: string): Summary {
  const ym = today.slice(0, 7);
  const c = s.cfg.main ?? {};
  const txs = Object.values(s.tx).filter((t) => t.date.slice(0, 7) === ym && !t.src);
  const sum = (k: Tx["kind"]) => txs.filter((t) => t.kind === k).reduce((a, t) => a + num(t.amt), 0);
  const bills = billsOf(s, ym);
  const arisan = c.arisan ? bills.filter((b) => s.bills[b.id].back).reduce((a, b) => a + b.amt, 0) : 0;
  const income = num(s.months[ym]?.gaji ?? c.gaji) + sum("in");
  const hold = Math.max(0, num(c.target) - arisan, sum("save"));
  const left = income - bills.reduce((a, b) => a + b.amt, 0) - hold - sum("out");
  const days = daysIn(ym) - Number(today.slice(8)) + 1;
  return {
    pre: Boolean(c.mulai && ym < c.mulai),
    start: c.mulai,
    left,
    perDay: Math.floor(left / days / 1000) * 1000,
    days,
    out: sum("out"),
    saved: sum("save"),
  };
}

const UNIT: Record<string, number> = { rb: 1e3, ribu: 1e3, k: 1e3, jt: 1e6, juta: 1e6 };

/** "bakso 25rb" → { amt: 25000, note: "bakso" }. Angka tanpa satuan harus minimal 1000. */
export function parseAmount(text: string): { amt: number; note: string } | null {
  for (const m of text.matchAll(/(^|\s)(?:rp\.?\s*)?(\d[\d.,]*)\s*(rb|ribu|k|jt|juta)?[.,]?(?=\s|$)/gi)) {
    const raw = m[2].replace(/[.,]+$/, "");
    const mult = UNIT[(m[3] ?? "").toLowerCase()];
    const grouped = /^\d{1,3}([.,]\d{3})+$/.test(raw);
    if (!grouped && !/^\d+([.,]\d+)?$/.test(raw)) continue;
    if (!mult && !grouped && /[.,]/.test(raw)) continue;
    const amt = Math.round((grouped ? Number(raw.replace(/[.,]/g, "")) : Number(raw.replace(",", "."))) * (mult ?? 1));
    if (amt < 1000 && !mult) continue;
    if (amt <= 0 || amt > 1e10) continue;
    const at = m.index ?? 0;
    const note = `${text.slice(0, at)} ${text.slice(at + m[0].length)}`.replace(/\s+/g, " ").trim().slice(0, 120);
    return { amt, note };
  }
  return null;
}

const WORDS: [RegExp, RegExp][] = [
  [/makan/i, /\b(makan|bakso|nasi|mie|ayam|kopi|jajan|sarapan|seblak|gorengan|minum|warteg|snack|es)\b/i],
  [/transport/i, /\b(bensin|pertalite|pertamax|parkir|ojek|gojek|grab|angkot|bus|kereta|tol|servis)\b/i],
  [/pulsa|internet/i, /\b(pulsa|kuota|paket data|wifi|internet)\b/i],
  [/pendidikan|kuliah/i, /\b(kuliah|buku|print|fotokopi|ukt|spp|skripsi|jilid|wisuda)\b/i],
];

/** Tebak kategori: nama kategori yang disebut di catatan, lalu kata umum. Kosong kalau ragu. */
export function guessCat(s: State, note: string): string {
  const cats = Object.entries(s.cats);
  const low = note.toLowerCase();
  const named = cats.find(([, c]) => c.name && low.includes(c.name.toLowerCase()));
  if (named) return named[0];
  for (const [name, words] of WORDS) {
    if (!words.test(note)) continue;
    const hit = cats.find(([, c]) => name.test(c.name));
    if (hit) return hit[0];
  }
  return "";
}
