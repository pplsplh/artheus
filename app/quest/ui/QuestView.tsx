"use client";

import { STATS } from "@/lib/quests";
import { Avatar, CountUp, XpBar } from "./parts";
import { addDays, dateLabel, dayLabel, displayName, dueLabel, type DayQuest, type State, type Status } from "./model";

export type QuestViewProps = {
  state: State;
  tab: Status;
  setTab: (t: Status) => void;
  pulse: string | null;
  exiting: Set<string>;
  busy: string | null;
  syncing: boolean;
  dayLoading: boolean;
  onMark: (q: DayQuest, s: Status) => void;
  onDay: (date: string) => void;
  onSide: (id: string, title: string) => void;
  onProfile: () => void;
};

export default function QuestView(p: QuestViewProps) {
  const { state, tab } = p;
  const { day, profile, streak, side, today, editable, meta } = state;
  const counts = { todo: day.scheduled - day.done - day.skipped, done: day.done, skipped: day.skipped };
  const rows = day.quests.filter((q) => q.status === tab || p.exiting.has(q.id));
  const firstTodo = day.quests.find((q) => q.status === "todo" && !p.exiting.has(q.id))?.id;
  const name = displayName(meta);
  const locked = !editable || p.syncing;

  return (
    <div className="flex flex-col gap-4">
      {/* Status ringkas — ketuk untuk buka profil */}
      <button type="button" onClick={p.onProfile} className="win press block p-3.5 text-left" aria-label="Buka profil">
        <div className="flex items-center gap-3">
          <Avatar name={name} photo={meta.photo} size={52} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-pixel truncate text-xl text-white">{name}</p>
              <p className="shrink-0 text-xs text-muted">
                Rank <span className="font-pixel text-base text-gold">{profile.rank}</span>
                <span className="mx-1.5 text-line">|</span>
                Lv <span className="font-pixel text-base text-white">{profile.level}</span>
              </p>
            </div>
            <div className="mt-2">
              <XpBar into={profile.intoLevel} needed={profile.needed} size="sm" />
            </div>
            <div className="mt-1.5 flex items-center justify-between text-xs text-muted">
              <span>
                <CountUp value={profile.intoLevel} className="font-pixel text-ice" /> / {profile.needed} XP
              </span>
              <span className="flex items-center gap-2">
                <span className="text-gold">
                  🔥 <span className="font-pixel">{streak.streak}</span>
                </span>
                <span className={streak.shieldLeft ? "text-glow" : "text-muted/60"}>🛡 {streak.shieldLeft}</span>
              </span>
            </div>
          </div>
        </div>
      </button>

      {/* Daily quest */}
      <section className="win p-4" aria-label="Daily quest">
        <div className="flex items-center justify-between gap-2">
          <button
            className="press font-pixel grid size-9 place-items-center rounded border border-line text-ice hover:border-glow"
            onClick={() => p.onDay(addDays(day.date, -1))}
            aria-label="Hari sebelumnya"
          >
            ◀
          </button>
          <div className="text-center">
            <h2 className="font-pixel text-xl text-white">{dayLabel(day.date, today)}</h2>
            <p className="text-xs text-muted">{dateLabel(day.date)}</p>
          </div>
          <button
            className="press font-pixel grid size-9 place-items-center rounded border border-line text-ice hover:border-glow disabled:opacity-25"
            onClick={() => p.onDay(addDays(day.date, 1))}
            disabled={day.date >= today}
            aria-label="Hari berikutnya"
          >
            ▶
          </button>
        </div>

        <div className={`transition-opacity duration-200 ${p.dayLoading ? "pointer-events-none opacity-40" : ""}`}>
          {day.scheduled > 0 && (
            <div className="mt-3 rounded border border-line/70 bg-deep/60 px-3 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className={`transition-colors ${day.cleared ? "text-gold" : "text-muted"}`}>
                  {day.cleared
                    ? "Hari ini aman untuk streak"
                    : `Selesaikan ${day.target - day.done} lagi untuk mengamankan streak`}
                </span>
                <span className="font-pixel text-ice">
                  {day.done}/{day.scheduled}
                </span>
              </div>
              <div className="mt-1.5 flex gap-1">
                {day.quests.map((q, i) => (
                  <span
                    key={q.id}
                    className={`pip h-1.5 flex-1 rounded-full ${
                      q.status === "done" ? "bg-gold" : i < day.target ? "bg-line" : "bg-line/40"
                    }`}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="mt-3 grid grid-cols-3 gap-1.5" role="tablist" aria-label="Filter quest">
            {(
              [
                ["todo", "Quest"],
                ["done", "Selesai"],
                ["skipped", "Dilewati"],
              ] as [Status, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                role="tab"
                aria-selected={tab === key}
                onClick={() => p.setTab(key)}
                className={`press rounded border px-2 py-2 text-sm font-semibold transition-colors ${
                  tab === key ? "border-glow bg-glow/15 text-white" : "border-line text-muted hover:text-ice"
                }`}
              >
                {label} <span className="font-pixel">{counts[key]}</span>
              </button>
            ))}
          </div>

          {!editable && <p className="mt-3 text-xs text-muted">Riwayat. Hanya hari ini dan kemarin yang bisa diubah.</p>}

          <ul key={`${day.date}-${tab}`} className="view-enter mt-3 flex flex-col">
            {rows.map((q) => (
              <QuestRow
                key={q.id}
                q={q}
                active={editable && tab === "todo" && q.id === firstTodo}
                editable={editable}
                locked={locked}
                pulse={p.pulse === q.id}
                exiting={p.exiting.has(q.id)}
                busy={p.busy === q.id}
                onMark={(s) => p.onMark(q, s)}
              />
            ))}
          </ul>

          {rows.length === 0 && <EmptyTab tab={tab} scheduled={day.scheduled} />}
        </div>
      </section>

      {/* Side quest dari Google Tasks */}
      {side && (
        <section className="win win-quiet p-4" aria-label="Side quest">
          <div className="flex items-baseline justify-between">
            <h2 className="font-pixel text-lg text-white">Side quest</h2>
            <p className="text-xs text-muted">Google Tasks, 7 hari ke depan</p>
          </div>
          {!side.ok && <p className="mt-2 text-sm text-danger">Google Tasks tidak bisa dimuat. Cek log Vercel.</p>}
          {side.ok && side.items.length === 0 && (
            <p className="mt-2 text-sm text-muted">Tidak ada deadline dalam 7 hari. Kirim tugas baru lewat chat bot.</p>
          )}
          <ul className="mt-2 flex flex-col">
            {side.items.map((t) => {
              const due = dueLabel(t.due, today);
              return (
                <li key={t.id} className="flex items-center gap-3 border-b border-line/50 py-2.5 last:border-0">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug text-ice">{t.title}</p>
                    <p className={`text-xs ${due.tone}`}>{due.text}</p>
                  </div>
                  <button
                    onClick={() => p.onSide(t.id, t.title)}
                    disabled={p.busy === t.id || p.syncing}
                    className="press shrink-0 rounded border border-line px-2.5 py-1.5 text-xs font-semibold text-ice hover:border-glow disabled:opacity-40"
                  >
                    {p.busy === t.id ? "…" : "Selesai"}
                  </button>
                </li>
              );
            })}
          </ul>
          {side.more > 0 && <p className="mt-2 text-xs text-muted">+{side.more} tugas lain. Ketik /tugas di bot.</p>}
        </section>
      )}
    </div>
  );
}

function QuestRow({
  q,
  active,
  editable,
  locked,
  pulse,
  exiting,
  busy,
  onMark,
}: {
  q: DayQuest;
  active: boolean;
  editable: boolean;
  locked: boolean;
  pulse: boolean;
  exiting: boolean;
  busy: boolean;
  onMark: (s: Status) => void;
}) {
  const color = STATS[q.stat].color;
  const finished = q.status !== "todo" && !exiting;
  return (
    <li className={`collapse-row ${exiting ? "is-exiting" : ""}`} aria-hidden={exiting || undefined}>
      <div className="collapse-inner">
        <div
          data-active={active}
          className={`row relative flex items-center gap-2 overflow-hidden rounded border bg-deep/80 py-3 pr-2.5 pl-3 transition-colors ${
            active ? "border-glow/60" : finished ? "border-line/50" : "border-line"
          }`}
        >
          <span className="absolute inset-y-0 left-0 w-[3px]" style={{ background: color }} aria-hidden />
          <span className="cursor font-pixel text-gold" aria-hidden>
            ▶
          </span>
          <div className="min-w-0 flex-1">
            <p
              className={`text-[15px] leading-snug font-semibold transition-colors ${
                finished ? "text-muted line-through" : "text-white"
              }`}
            >
              {q.title}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted">
              <span className="font-pixel" style={{ color }}>
                {q.stat}
              </span>
              {q.target && <span>{q.target}</span>}
              <span className="text-gold/80">+{q.xp} XP</span>
            </p>
          </div>
          {editable && (
            <div className="flex shrink-0 items-center gap-1.5">
              {q.status === "todo" || exiting ? (
                <>
                  <button
                    onClick={() => onMark("skipped")}
                    disabled={locked || busy || exiting}
                    className="press rounded px-2 py-2 text-xs text-muted hover:text-ice disabled:opacity-40"
                  >
                    Lewati
                  </button>
                  <button
                    onClick={() => onMark("done")}
                    disabled={locked || busy || exiting}
                    aria-label={`Selesaikan ${q.title}`}
                    className={`check press font-pixel grid size-11 place-items-center rounded border-2 text-lg ${
                      pulse ? "is-pulse" : ""
                    }`}
                  >
                    ✓
                  </button>
                </>
              ) : (
                <button
                  onClick={() => onMark("todo")}
                  disabled={locked || busy}
                  className="press rounded border border-line px-2.5 py-1.5 text-xs text-muted hover:text-ice disabled:opacity-40"
                >
                  Batalkan
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

function EmptyTab({ tab, scheduled }: { tab: Status; scheduled: number }) {
  const text =
    scheduled === 0
      ? "Tidak ada quest terjadwal di hari ini."
      : tab === "todo"
        ? "Semua quest sudah ditangani. Lihat tab Selesai."
        : tab === "done"
          ? "Belum ada quest yang selesai."
          : "Tidak ada quest yang dilewati.";
  return (
    <p className="view-enter mt-3 rounded border border-dashed border-line px-3 py-4 text-center text-sm text-muted">{text}</p>
  );
}
