import { levelInfo, rankOf, statLevel } from "@/lib/quest-rules";
import { clearTarget } from "@/lib/quests";

// ---------- Tipe data dari API ----------
export type Status = "todo" | "done" | "skipped";
export type Stat = "STR" | "AGI" | "INT" | "VIT" | "SEN";
export type DayQuest = { id: string; title: string; stat: Stat; target?: string; xp: number; status: Status };
export type Day = {
  date: string;
  quests: DayQuest[];
  done: number;
  skipped: number;
  scheduled: number;
  target: number;
  cleared: boolean;
};
export type Streak = { streak: number; shieldLeft: number; protectedDays: string[]; best?: number };
export type StatInfo = { key: Stat; name: string; color: string; xp: number; level: number };
export type Profile = {
  totalXp: number;
  level: number;
  rank: string;
  intoLevel: number;
  needed: number;
  stats: StatInfo[];
};
export type Meta = { name?: string; title?: string; photo?: string; tgName?: string };
export type Side = { ok: boolean; items: { id: string; title: string; due: string }[]; more: number };
export type State = {
  today: string;
  editable: boolean;
  day: Day;
  streak: Streak;
  profile: Profile;
  meta: Meta;
  side: Side | null;
};
export type HistoryDay = { date: string; done: number; scheduled: number; cleared: boolean };
export type ProfileData = { today: string; history: HistoryDay[]; streak: Streak };

// ---------- Tanggal ----------
export function addDays(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("id-ID", { timeZone: "UTC", ...opts });
const at = (ymd: string) => new Date(`${ymd}T00:00:00Z`);

export function dayLabel(ymd: string, today: string) {
  if (ymd === today) return "Hari ini";
  if (ymd === addDays(today, -1)) return "Kemarin";
  return fmt({ weekday: "long" }).format(at(ymd));
}
export const dateLabel = (ymd: string) => fmt({ day: "numeric", month: "long" }).format(at(ymd));
export const shortDate = (ymd: string) => fmt({ weekday: "short", day: "numeric", month: "short" }).format(at(ymd));

export function dueLabel(due: string, today: string) {
  if (due < today) return { text: "Terlambat", tone: "text-danger" };
  if (due === today) return { text: "Hari ini", tone: "text-gold" };
  if (due === addDays(today, 1)) return { text: "Besok", tone: "text-gold" };
  return { text: shortDate(due), tone: "text-muted" };
}

export const displayName = (m: Meta) => m.name || m.tgName || "Hunter";

// ---------- Perubahan instan (sebelum server menjawab) ----------

/** Terapkan perubahan status di sisi browser. Server tetap jadi sumber kebenaran sesudahnya. */
export function applyLocal(s: State, questId: string, status: Status): { next: State; levelUp: number | null } {
  const q = s.day.quests.find((x) => x.id === questId);
  if (!q || q.status === status) return { next: s, levelUp: null };

  const xpDelta = (status === "done" ? q.xp : 0) - (q.status === "done" ? q.xp : 0);
  const quests = s.day.quests.map((x) => (x.id === questId ? { ...x, status } : x));
  const done = quests.filter((x) => x.status === "done").length;
  const skipped = quests.filter((x) => x.status === "skipped").length;
  const target = clearTarget(quests.length);
  const cleared = target > 0 && done >= target;

  const totalXp = Math.max(0, s.profile.totalXp + xpDelta);
  const info = levelInfo(totalXp);
  const stats = s.profile.stats.map((st) =>
    st.key === q.stat ? { ...st, xp: st.xp + xpDelta, level: statLevel(st.xp + xpDelta) } : st
  );

  let streak = s.streak;
  if (s.day.date === s.today && cleared !== s.day.cleared) {
    // Rekor terbaik sengaja tidak diubah di sini; hanya server yang menyimpannya
    streak = { ...s.streak, streak: Math.max(0, s.streak.streak + (cleared ? 1 : -1)) };
  }

  return {
    next: {
      ...s,
      day: { ...s.day, quests, done, skipped, target, cleared },
      profile: { ...s.profile, totalXp, ...info, rank: rankOf(info.level), stats },
      streak,
    },
    levelUp: info.level > s.profile.level ? info.level : null,
  };
}
