"use client";

import { useEffect, useMemo, useState } from "react";
import { RANK_TITLE, STAT_STEP } from "@/lib/quest-rules";
import { Avatar, CountUp, XpBar } from "./parts";
import { addDays, displayName, shortDate, type HistoryDay, type Meta, type ProfileData, type State } from "./model";

export type ProfileViewProps = {
  state: State;
  data: ProfileData | null;
  syncing: boolean;
  onSave: (patch: { name: string; title: string }) => Promise<void>;
};

export default function ProfileView({ state, data, syncing, onSave }: ProfileViewProps) {
  const { profile, meta, streak } = state;
  const name = displayName(meta);
  const title = meta.title || RANK_TITLE[profile.rank] || "Hunter";

  return (
    <div className="flex flex-col gap-4">
      <Identity meta={meta} name={name} title={title} rank={profile.rank} level={profile.level} syncing={syncing} onSave={onSave}>
        <div className="mt-4">
          <XpBar into={profile.intoLevel} needed={profile.needed} />
          <div className="mt-1.5 flex justify-between text-xs text-muted">
            <span>
              <CountUp value={profile.intoLevel} className="font-pixel text-ice" /> / {profile.needed} XP ke Lv {profile.level + 1}
            </span>
            <span>
              <CountUp value={profile.totalXp} className="font-pixel text-ice" /> XP total
            </span>
          </div>
        </div>
      </Identity>

      {/* Stat */}
      <section className="win p-4" aria-label="Stat">
        <h2 className="font-pixel text-lg text-white">Stat</h2>
        <ul className="mt-3 flex flex-col gap-3">
          {profile.stats.map((s) => {
            const into = ((s.xp % STAT_STEP) + STAT_STEP) % STAT_STEP;
            return (
              <li key={s.key}>
                <div className="flex items-baseline justify-between text-sm">
                  <span>
                    <span className="font-pixel mr-2" style={{ color: s.color }}>
                      {s.key}
                    </span>
                    <span className="text-ice">{s.name}</span>
                  </span>
                  <span className="text-xs text-muted">
                    Lv <span className="font-pixel text-base text-white">{s.level}</span>
                  </span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-sm bg-line/60">
                  <div
                    className="bar-fill h-full rounded-sm"
                    style={{ width: `${(into / STAT_STEP) * 100}%`, background: s.color, boxShadow: `0 0 8px ${s.color}66` }}
                  />
                </div>
                <p className="mt-1 text-right text-[11px] text-muted">
                  {into}/{STAT_STEP} · {s.xp} XP
                </p>
              </li>
            );
          })}
        </ul>
      </section>

      {/* Rekor */}
      <Records data={data} currentStreak={streak.streak} best={streak.best ?? data?.streak.best ?? streak.streak} />

      {/* Jejak */}
      <section className="win win-quiet p-4" aria-label="Jejak 12 minggu">
        <div className="flex items-baseline justify-between">
          <h2 className="font-pixel text-lg text-white">Jejak</h2>
          <p className="text-xs text-muted">12 minggu terakhir</p>
        </div>
        {data ? <Heatmap history={data.history} today={data.today} protectedDays={data.streak.protectedDays} /> : <div className="skel mt-3 h-28 rounded" />}
      </section>
    </div>
  );
}

// ---------- Identitas + ubah nama/gelar ----------
function Identity({
  meta,
  name,
  title,
  rank,
  level,
  syncing,
  onSave,
  children,
}: {
  meta: Meta;
  name: string;
  title: string;
  rank: string;
  level: number;
  syncing: boolean;
  onSave: (patch: { name: string; title: string }) => Promise<void>;
  children: React.ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(meta.name ?? "");
  const [draftTitle, setDraftTitle] = useState(meta.title ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing) {
      setDraftName(meta.name ?? "");
      setDraftTitle(meta.title ?? "");
    }
  }, [meta.name, meta.title, editing]);

  async function save() {
    setSaving(true);
    try {
      await onSave({ name: draftName, title: draftTitle });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="win p-4" aria-label="Profil">
      <div className="flex items-start gap-4">
        <Avatar name={name} photo={meta.photo} size={76} />
        <div className="min-w-0 flex-1">
          <p className="font-pixel text-[11px] text-glow">STATUS</p>
          <h1 className="font-pixel truncate text-2xl leading-tight text-white">{name}</h1>
          <p className="truncate text-sm text-gold">{title}</p>
          <p className="mt-1 text-xs text-muted">
            Rank <span className="font-pixel text-base text-gold">{rank}</span>
            <span className="mx-1.5 text-line">|</span>
            Lv <span className="font-pixel text-base text-white">{level}</span>
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => setEditing(true)}
            disabled={syncing}
            className="press shrink-0 rounded border border-line px-2.5 py-1.5 text-xs text-ice hover:border-glow disabled:opacity-40"
          >
            Ubah
          </button>
        )}
      </div>

      {editing ? (
        <form
          className="view-enter mt-4 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label className="text-xs text-muted">
            Nama
            <input
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              maxLength={24}
              placeholder={meta.tgName || "Hunter"}
              className="field mt-1"
              autoFocus
            />
          </label>
          <label className="text-xs text-muted">
            Gelar
            <input
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              maxLength={32}
              placeholder={`Kosongkan untuk gelar rank (${RANK_TITLE[rank]})`}
              className="field mt-1"
            />
          </label>
          <p className="text-[11px] text-muted">Nama kosong memakai nama Telegram-mu.</p>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditing(false)} className="press rounded px-3 py-2 text-sm text-muted hover:text-ice">
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="press rounded border-2 border-glow bg-glow/15 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Menyimpan…" : "Simpan"}
            </button>
          </div>
        </form>
      ) : (
        children
      )}
    </section>
  );
}

// ---------- Rekor ----------
function Records({ data, currentStreak, best }: { data: ProfileData | null; currentStreak: number; best: number }) {
  const totals = useMemo(() => {
    if (!data) return null;
    return {
      done: data.history.reduce((n, d) => n + d.done, 0),
      cleared: data.history.filter((d) => d.cleared).length,
    };
  }, [data]);

  const cells: { label: string; value: number | null; unit: string; tone: string }[] = [
    { label: "Streak sekarang", value: currentStreak, unit: "hari", tone: "text-gold" },
    { label: "Streak terbaik", value: best, unit: "hari", tone: "text-gold" },
    { label: "Quest selesai", value: totals?.done ?? null, unit: "12 minggu", tone: "text-white" },
    { label: "Hari aman", value: totals?.cleared ?? null, unit: "12 minggu", tone: "text-white" },
  ];

  return (
    <section className="win p-4" aria-label="Rekor">
      <h2 className="font-pixel text-lg text-white">Rekor</h2>
      <dl className="mt-3 grid grid-cols-2 gap-2">
        {cells.map((c) => (
          <div key={c.label} className="rounded border border-line/70 bg-deep/60 px-3 py-2.5">
            <dt className="text-xs text-muted">{c.label}</dt>
            <dd className="mt-0.5">
              {c.value === null ? (
                <span className="skel inline-block h-6 w-10 rounded" />
              ) : (
                <CountUp value={c.value} className={`font-pixel text-2xl ${c.tone}`} />
              )}
              <span className="ml-1.5 text-[11px] text-muted">{c.unit}</span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// ---------- Peta jejak 12 minggu (kolom = minggu, baris = Senin–Minggu) ----------
function Heatmap({ history, today, protectedDays }: { history: HistoryDay[]; today: string; protectedDays: string[] }) {
  const byDate = useMemo(() => new Map(history.map((h) => [h.date, h])), [history]);
  const shielded = useMemo(() => new Set(protectedDays), [protectedDays]);

  // Mulai dari Senin minggu ini, mundur 11 minggu
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(today, -dow);
  const weeks = Array.from({ length: 12 }, (_, w) => addDays(monday, (w - 11) * 7));

  return (
    <div className="mt-3">
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <div className="grid grid-rows-7 gap-[3px] text-[10px] leading-none text-muted">
          {["Sen", "", "Rab", "", "Jum", "", "Min"].map((d, i) => (
            <span key={i} className="flex h-full items-center">
              {d}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-12 gap-[3px]">
          {weeks.map((start) => (
            <div key={start} className="grid grid-rows-7 gap-[3px]">
              {Array.from({ length: 7 }, (_, i) => {
                const date = addDays(start, i);
                const h = byDate.get(date);
                const future = date > today;
                let cls = "bg-line/30";
                let label = "Belum ada data";
                if (future) {
                  cls = "bg-transparent";
                  label = "";
                } else if (h && h.scheduled === 0) {
                  cls = "bg-line/20";
                  label = "Tidak ada quest";
                } else if (h?.cleared) {
                  cls = "bg-gold shadow-[0_0_6px_rgb(240_199_94/0.45)]";
                  label = `Aman: ${h.done}/${h.scheduled}`;
                } else if (shielded.has(date)) {
                  cls = "bg-glow/30 ring-1 ring-glow";
                  label = `Dilindungi perisai: ${h?.done ?? 0}/${h?.scheduled ?? 0}`;
                } else if (h && h.done > 0) {
                  cls = "bg-gold/35";
                  label = `Sebagian: ${h.done}/${h.scheduled}`;
                } else if (h) {
                  label = `0/${h.scheduled}`;
                }
                return (
                  <span
                    key={date}
                    className={`aspect-square rounded-[2px] ${cls} ${date === today ? "outline outline-1 outline-offset-1 outline-ice/70" : ""}`}
                    title={label ? `${shortDate(date)} · ${label}` : undefined}
                    aria-label={label ? `${shortDate(date)}, ${label}` : undefined}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
        <Legend cls="bg-gold" label="Aman" />
        <Legend cls="bg-gold/35" label="Sebagian" />
        <Legend cls="bg-glow/30 ring-1 ring-glow" label="Perisai" />
        <Legend cls="bg-line/30" label="Kosong" />
      </div>
    </div>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`inline-block size-2.5 rounded-[2px] ${cls}`} />
      {label}
    </span>
  );
}
