import { cmd, pipeline, toHash } from "./redis";
import { LAMA, RAKIT_PC, VERSI } from "./rakit-pc";
import { addDays } from "./date";

/**
 * Catatan keuangan. Satu hash Redis, tiap field = "koleksi/id", isinya JSON.
 * Hitungan di sini harus sama dengan calc() di public/keuangan.html.
 */
const KEY = "keu:v1";
const COLS = ["cfg", "months", "bills", "cats", "tx", "wish"] as const;

export type Paid = { d?: string; amt?: number; ts?: number } | true;
export type Bill = {
  name: string;
  amt: number;
  start: string;
  months: number;
  day: number;
  /** 7 atau 14 = tiap sekian hari mulai `first`. Kosong/0 = bulanan mulai `start`, tanggal `day`. */
  every?: number;
  first?: string;
  /** Berapa setoran pertama yang sudah dibayar sebelum mulai dicatat */
  done?: number;
  back?: boolean;
  gone?: boolean;
  ord?: number;
  get?: string;
  getAmt?: number;
  paid?: Record<string, Paid>;
};
export type Cat = { name: string; limit: number; ord?: number };
export type Tx = { kind: "in" | "out" | "save"; amt: number; cat?: string; note?: string; date: string; ts?: number; src?: string; pc?: number; jam?: string };
export type Wish = {
  name: string;
  grup: string;
  price: number;
  est?: boolean;
  note?: string;
  ord: number;
  done?: { amt: number; d?: string; ts?: number; jam?: string };
};
export type State = {
  cfg: Record<string, { gaji?: number; target?: number; arisan?: boolean; mulai?: string; pcPct?: number; seeded?: boolean; v?: number }>;
  months: Record<string, { gaji?: number; got?: { d: string } }>;
  bills: Record<string, Bill>;
  cats: Record<string, Cat>;
  tx: Record<string, Tx>;
  wish: Record<string, Wish>;
};

export function validPath(p: unknown): p is string {
  return typeof p === "string" && /^(cfg|months|bills|cats|tx|wish)\/[\w-]{1,64}$/.test(p);
}

export async function loadAll(): Promise<State> {
  const out = Object.fromEntries(COLS.map((c) => [c, {}])) as unknown as State;
  for (const [path, json] of Object.entries(toHash(await cmd(["HGETALL", KEY])))) {
    if (!validPath(path)) continue;
    const [col, id] = path.split("/") as [keyof State, string];
    (out[col] as Record<string, unknown>)[id] = JSON.parse(json);
  }
  await mergeInstallments(out);
  await seedWish(out);
  return out;
}

/** Isi daftar Rakit PC sekali saja. HSETNX: tidak pernah menimpa yang sudah ada. */
async function seedWish(s: State) {
  if (isEmpty(s)) return;
  if (s.cfg.wish?.seeded) return updateWish(s);
  const items = Object.entries(RAKIT_PC).filter(([id]) => !s.wish[id]);
  await pipeline([
    ...items.map(([id, w]) => ["HSETNX", KEY, `wish/${id}`, JSON.stringify(w)]),
    ["HSET", KEY, "cfg/wish", JSON.stringify({ seeded: true, v: VERSI })],
  ]);
  s.cfg.wish = { seeded: true, v: VERSI };
  for (const [id, w] of items) s.wish[id] = w;
}

/** Perbarui isi awal ke versi terbaru, hanya field yang masih sama persis dengan isi lama. */
async function updateWish(s: State) {
  if ((s.cfg.wish?.v ?? 1) >= VERSI) return;
  const cmds: (string | number)[][] = [];
  for (const [id, old] of Object.entries(LAMA)) {
    const now = s.wish[id];
    if (!now || now.done) continue;
    const next = { ...now };
    for (const k of Object.keys(old) as (keyof Wish)[]) {
      if (now[k] === old[k]) Object.assign(next, { [k]: RAKIT_PC[id][k] });
    }
    s.wish[id] = next;
    cmds.push(["HSET", KEY, `wish/${id}`, JSON.stringify(next)]);
  }
  s.cfg.wish = { seeded: true, v: VERSI };
  await pipeline([...cmds, ["HSET", KEY, "cfg/wish", JSON.stringify(s.cfg.wish)]]);
}

/**
 * Versi pertama menyimpan arisan 2 mingguan sebagai beberapa tagihan sekali bayar bernama "X, setoran 7 dari 11".
 * Gabungkan jadi satu tagihan tiap 14 hari, tanpa menghilangkan pembayaran yang sudah dicatat.
 */
async function mergeInstallments(s: State) {
  const groups = new Map<string, { id: string; no: number; total: number; due: string; b: Bill }[]>();
  for (const [id, b] of Object.entries(s.bills)) {
    const m = b.name?.match(/^(.+), setoran (\d+) dari (\d+)$/);
    if (!m || b.months !== 1 || b.every || b.gone) continue;
    const list = groups.get(m[1]) ?? [];
    list.push({ id, no: Number(m[2]), total: Number(m[3]), due: dueDate(b, b.start), b });
    groups.set(m[1], list);
  }
  for (const [name, list] of groups) {
    list.sort((a, b) => a.no - b.no);
    const [head] = list;
    const first = addDays(head.due, -(head.no - 1) * 14);
    if (list.length < 2 || list.some((x) => x.due !== addDays(first, (x.no - 1) * 14))) continue;
    const paid: Record<string, Paid> = {};
    for (const x of list) {
      const p = x.b.paid?.[x.b.start];
      if (p) paid[x.due] = p === true ? { d: x.due, amt: x.b.amt } : p;
    }
    const merged: Bill = {
      ...head.b,
      name,
      every: 14,
      first,
      months: head.total,
      done: head.no - 1,
      start: first.slice(0, 7),
      day: Number(first.slice(8)),
      paid,
    };
    const id = `m-${head.id}`.slice(0, 64);
    await saveDoc(`bills/${id}`, merged);
    s.bills[id] = merged;
    for (const x of list) {
      await saveDoc(`bills/${x.id}`, null);
      delete s.bills[x.id];
    }
  }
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
const ymOf = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
const daysIn = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
const dueDate = (b: Bill, ym: string) => `${ym}-${String(Math.min(num(b.day), daysIn(ym))).padStart(2, "0")}`;

export type DueBill = { id: string; key: string; due: string; name: string; amt: number; paid: boolean };

/** Semua setoran satu tagihan. key = bulan (bulanan) atau tanggal (tiap 7/14 hari), kunci di b.paid. */
function occurrences(id: string, b: Bill): DueBill[] {
  const total = Math.min(400, num(b.months));
  return Array.from({ length: total }, (_, i) => {
    const ym = ymOf(idx(b.start) + i);
    const due = b.every && b.first ? addDays(b.first, i * b.every) : dueDate(b, ym);
    const key = b.every ? due : ym;
    const name = b.every ? `${b.name} (${i + 1}/${total})` : b.name;
    return { id, key, due, name, amt: num(b.amt), paid: i < num(b.done) || Boolean(b.paid?.[key]) };
  });
}

/** Berapa setoran yang sudah dibayar dari totalnya */
export function progress(b: Bill): { paid: number; total: number } {
  const all = occurrences("", b);
  return { paid: all.filter((o) => o.paid).length, total: all.length };
}

function allDue(s: State): DueBill[] {
  return Object.entries(s.bills)
    .filter(([, b]) => !b.gone)
    .flatMap(([id, b]) => occurrences(id, b))
    .sort((a, b) => a.due.localeCompare(b.due));
}

export const billsOf = (s: State, ym: string) => allDue(s).filter((b) => b.due.startsWith(ym));

/** Tagihan belum lunas yang jatuh tempo sampai besok, termasuk yang terlewat sejak bulan lalu */
export function dueSoon(s: State, today: string): DueBill[] {
  const until = addDays(today, 1);
  const from = `${addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7)}-01`;
  return allDue(s).filter((b) => !b.paid && b.due >= from && b.due <= until);
}

export type Summary = { pre: boolean; start?: string; left: number; perDay: number; days: number; out: number; saved: number; need: number; cash: number };

export function summary(s: State, today: string): Summary {
  const ym = today.slice(0, 7);
  const c = s.cfg.main ?? {};
  const txs = Object.values(s.tx).filter((t) => t.date.slice(0, 7) === ym && !t.src);
  const sum = (k: Tx["kind"]) => txs.filter((t) => t.kind === k).reduce((a, t) => a + num(t.amt), 0);
  const bills = billsOf(s, ym);
  const arisan = c.arisan ? bills.filter((b) => s.bills[b.id].back).reduce((a, b) => a + b.amt, 0) : 0;
  const income = num(s.months[ym]?.gaji ?? c.gaji) + sum("in");
  const cash = Math.max(0, num(c.target) - arisan);
  const hold = Math.max(cash, sum("save"));
  const billSum = bills.reduce((a, b) => a + b.amt, 0);
  const left = income - billSum - hold - sum("out");
  const days = daysIn(ym) - Number(today.slice(8)) + 1;
  return {
    pre: Boolean(c.mulai && ym < c.mulai),
    start: c.mulai,
    left,
    perDay: Math.floor(left / days / 1000) * 1000,
    days,
    out: sum("out"),
    saved: sum("save"),
    cash,
    need: Math.max(1, billSum + Math.max(0, income - billSum - hold)),
  };
}

export type Entry = { kind: Tx["kind"] | "bill" | "goal"; date: string; amt: number; cat: string; note: string };

/** Semua uang masuk dan keluar, sama dengan Riwayat di halaman Keuangan */
export function entries(s: State): Entry[] {
  const out: Entry[] = Object.values(s.tx).map((t) => ({ kind: t.kind, date: t.date, amt: num(t.amt), cat: t.cat ?? "", note: t.note ?? "" }));
  for (const b of Object.values(s.bills)) {
    for (const [key, p] of Object.entries(b.paid ?? {})) {
      if (!p) continue;
      const due = key.length > 7 ? key : dueDate(b, key);
      out.push({ kind: "bill", date: (p !== true && p.d) || due, amt: num(p !== true ? (p.amt ?? b.amt) : b.amt), cat: "", note: b.name });
    }
  }
  for (const [ym, m] of Object.entries(s.months)) {
    if (m.got) out.push({ kind: "in", date: m.got.d, amt: num(m.gaji ?? s.cfg.main?.gaji), cat: "", note: `Gaji ${ym}` });
  }
  for (const w of Object.values(s.wish)) {
    if (w.done?.d) out.push({ kind: "goal", date: w.done.d, amt: num(w.done.amt), cat: "", note: w.name });
  }
  return out;
}

/** Dana darurat dan Dana PC. tx.pc = bagian tabungan untuk PC, pembelian komponen memotongnya. */
export function funds(s: State) {
  const saves = Object.values(s.tx).filter((t) => t.kind === "save");
  const pc = saves.reduce((a, t) => a + num(t.pc), 0);
  const wish = Object.values(s.wish).sort((a, b) => a.ord - b.ord);
  return {
    darurat: saves.reduce((a, t) => a + num(t.amt), 0) - pc,
    pc: pc - wish.reduce((a, w) => a + num(w.done?.amt), 0),
    bought: wish.filter((w) => w.done).length,
    total: wish.length,
    next: wish.find((w) => !w.done),
  };
}

/** Bagian tabungan untuk Dana PC. Aturannya sama dengan pctAt() di public/keuangan.html. */
export function pcShare(s: State, amt: number, today: string): number {
  const { need } = summary(s, today);
  const { darurat } = funds(s);
  const pct = num(s.cfg.main?.pcPct) || (darurat < need ? 50 : darurat < need * 3 ? 70 : 100);
  return Math.round((amt * pct) / 100 / 1000) * 1000;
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
