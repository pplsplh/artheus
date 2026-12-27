import { addDays, prettyDate } from "./date";
import { billsOf, entries, funds, summary, type Entry, type State } from "./keuangan";
import { esc } from "./telegram";

const rp = (v: number) => `${v < 0 ? "−" : ""}Rp${Math.abs(Math.round(v)).toLocaleString("id-ID")}`;
const total = (list: Entry[], ...kinds: Entry["kind"][]) => list.filter((e) => kinds.includes(e.kind)).reduce((a, e) => a + e.amt, 0);
const between = (list: Entry[], from: string, to: string) => list.filter((e) => e.date >= from && e.date <= to);
const lastDay = (ym: string) => addDays(addDays(`${ym}-28`, 4).slice(0, 7) + "-01", -1);
const monthName = (ym: string) =>
  new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${ym}-01T00:00:00Z`));

/** Senin dari minggu yang memuat tanggal ini */
export function mondayOf(ymd: string): string {
  const day = new Date(`${ymd}T00:00:00Z`).getUTCDay();
  return addDays(ymd, -((day + 6) % 7));
}

function byCat(s: State, list: Entry[]): { id: string; name: string; amt: number }[] {
  const sum = new Map<string, number>();
  for (const e of list) if (e.kind === "out") sum.set(e.cat, (sum.get(e.cat) ?? 0) + e.amt);
  return [...sum].map(([id, amt]) => ({ id, name: s.cats[id]?.name ?? "Tanpa kategori", amt })).sort((a, b) => b.amt - a.amt);
}

const change = (now: number, before: number) => {
  if (!before || now === before) return "";
  return ` (${now > before ? "naik" : "turun"} ${rp(Math.abs(now - before))})`;
};

/** null kalau belum pernah ada catatan sampai akhir periode, supaya tidak mengirim rekap kosong */
export function weeklyRecap(s: State, monday: string, today: string): string | null {
  const all = entries(s);
  const sunday = addDays(monday, 6);
  const done = sunday < today;
  const until = done ? sunday : today;
  if (!Object.values(s.tx).some((t) => t.date <= until)) return null;

  const list = between(all, monday, until);
  const out = total(list, "out");
  const lines = [`📊 <b>Rekap minggu ${done ? "lalu" : "ini"}</b>`, `${prettyDate(monday)} – ${prettyDate(until)}`, ""];
  lines.push(`Belanja: <b>${rp(out)}</b>${done ? change(out, total(between(all, addDays(monday, -7), addDays(monday, -1)), "out")) : ""}`);
  for (const c of byCat(s, list).slice(0, 5)) lines.push(`• ${esc(c.name)}: ${rp(c.amt)}`);
  lines.push("");
  const rest: [string, number][] = [
    ["Tagihan dibayar", total(list, "bill")],
    ["Rakit PC", total(list, "goal")],
    ["Uang masuk", total(list, "in")],
    ["Ditabung", total(list, "save")],
  ];
  const shown = rest.filter(([, v]) => v > 0);
  for (const [name, v] of shown) lines.push(`${name}: ${rp(v)}`);
  if (shown.length) lines.push("");

  const big = list.filter((e) => e.kind === "out").sort((a, b) => b.amt - a.amt)[0];
  if (big) lines.push(`Paling besar: ${esc(big.note || s.cats[big.cat]?.name || "tanpa catatan")}, ${rp(big.amt)}`);

  const now = summary(s, today);
  if (!now.pre) lines.push(now.left < 0 ? `⚠️ Bulan ini sudah kurang ${rp(-now.left)}` : `Sisa bulan ini: <b>${rp(now.left)}</b>, sekitar ${rp(now.perDay)}/hari`);

  const week = addDays(today, 6);
  const bills = [...new Set([today.slice(0, 7), week.slice(0, 7)])]
    .flatMap((ym) => billsOf(s, ym))
    .filter((b) => !b.paid && b.due >= today && b.due <= week);
  if (bills.length) lines.push("", "<b>Tagihan 7 hari ke depan</b>", ...bills.map((b) => `• ${esc(b.name)}: ${rp(b.amt)}, ${prettyDate(b.due)}`));

  const days = done ? 7 : Number(((Date.parse(until) - Date.parse(monday)) / 864e5).toFixed()) + 1;
  const empty = days - new Set(list.filter((e) => e.kind === "out").map((e) => e.date)).size;
  const end = summary(s, until);
  const monthDays = Number(lastDay(until.slice(0, 7)).slice(8));
  const quota = end.pre ? 0 : Math.round(Math.max(0, ((end.left + end.out) / monthDays) * days) / 1000) * 1000;
  if (empty >= 3) lines.push("", `💡 ${empty} hari tanpa catatan belanja. Kalau memang ada yang lupa, catat sekarang supaya rekapnya benar.`);
  else if (quota && out > quota) lines.push("", `💡 Belanja lebih ${rp(out - quota)} dari jatah ${days} hari (${rp(quota)}). Rem dulu beberapa hari ke depan.`);
  else if (quota) lines.push("", `💡 Masih di bawah jatah ${days} hari (${rp(quota)}). Pertahankan.`);
  return lines.join("\n");
}

export function monthlyRecap(s: State, ym: string, today: string): string | null {
  const all = entries(s);
  const last = lastDay(ym);
  const done = last < today;
  const until = done ? last : today;
  if (!Object.values(s.tx).some((t) => t.date <= until)) return null;

  const list = between(all, `${ym}-01`, until);
  const r = summary(s, until);
  const out = total(list, "out");
  const prev = addDays(`${ym}-01`, -1).slice(0, 7);
  const lines = [`📅 <b>Rekap ${monthName(ym)}</b>${done ? "" : " (sementara)"}`, ""];
  lines.push(`Masuk: ${rp(total(list, "in"))}`);
  lines.push(`Tagihan: ${rp(total(list, "bill"))}`);
  lines.push(`Belanja: <b>${rp(out)}</b>${done ? change(out, total(between(all, `${prev}-01`, lastDay(prev)), "out")) : ""}`);
  if (total(list, "goal")) lines.push(`Rakit PC: ${rp(total(list, "goal"))}`);
  lines.push(`Ditabung: ${rp(total(list, "save"))}${r.pre ? "" : ` dari target ${rp(r.cash)}`}`);

  const spent = byCat(s, list);
  const over: { name: string; v: number }[] = [];
  if (spent.length) lines.push("", "<b>Per kategori</b>");
  for (const c of spent) {
    const limit = Number(s.cats[c.id]?.limit) || 0;
    if (r.pre || !limit) lines.push(`• ${esc(c.name)}: ${rp(c.amt)}`);
    else if (c.amt > limit) {
      over.push({ name: c.name, v: c.amt - limit });
      lines.push(`• ${esc(c.name)}: ${rp(c.amt)}, ⚠️ lewat ${rp(c.amt - limit)}`);
    } else lines.push(`• ${esc(c.name)}: ${rp(c.amt)} dari ${rp(limit)}`);
  }

  const f = funds(s);
  lines.push("", `Dana darurat sekarang: ${rp(f.darurat)}`, `Dana PC sekarang: ${rp(f.pc)} (${f.bought} dari ${f.total} dibeli)`);
  if (!r.pre) {
    lines.push(r.left < 0 ? `⚠️ Kurang ${rp(-r.left)} dari rencana` : `${done ? "Sisa uang belanja" : "Sisa sampai akhir bulan"}: <b>${rp(r.left)}</b>`);
    over.sort((a, b) => b.v - a.v);
    if (over.length) lines.push("", `💡 ${esc(over[0].name)} paling jauh lewat jatah. Naikkan jatahnya di Rencana, atau kurangi bulan ${done ? "ini" : "depan"}.`);
    else if (done && r.saved < r.cash) lines.push("", `💡 Nabung kurang ${rp(r.cash - r.saved)} dari target.${r.left > 0 ? " Pindahkan sisa uang belanja ke tabungan." : ""}`);
    else if (done) lines.push("", `💡 Sesuai rencana.${r.left > 0 ? " Sisa uang belanja bisa langsung ditabung." : ""}`);
  }
  return lines.join("\n");
}
