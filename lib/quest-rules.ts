/**
 * Aturan level, rank, dan stat. Murni (tanpa server), jadi dipakai juga di browser
 * supaya tampilan bisa langsung berubah sebelum server menjawab.
 */

/** XP untuk naik dari level L ke L+1 */
export const xpToNext = (level: number) => 100 + 20 * (level - 1);

export function levelInfo(totalXp: number) {
  let level = 1;
  let floor = 0;
  while (totalXp >= floor + xpToNext(level)) {
    floor += xpToNext(level);
    level++;
  }
  return { level, intoLevel: totalXp - floor, needed: xpToNext(level) };
}

export function rankOf(level: number): string {
  if (level >= 50) return "S";
  if (level >= 35) return "A";
  if (level >= 20) return "B";
  if (level >= 10) return "C";
  if (level >= 5) return "D";
  return "E";
}

/** Gelar bawaan per rank, dipakai kalau gelar belum diisi sendiri */
export const RANK_TITLE: Record<string, string> = {
  E: "Pemula",
  D: "Penjelajah",
  C: "Petualang",
  B: "Ksatria",
  A: "Pahlawan",
  S: "Monarch",
};

export const STAT_STEP = 60;
export const statLevel = (xp: number) => Math.floor(Math.max(0, xp) / STAT_STEP) + 1;
