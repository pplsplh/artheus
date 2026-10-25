"use client";

import { useEffect, useRef, useState } from "react";

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Angka yang menghitung naik/turun ----------
export function useCountUp(value: number, ms = 600) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    if (reducedMotion() || from.current === value) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      from.current = value;
    };
  }, [value, ms]);

  return shown;
}

export function CountUp({ value, className }: { value: number; className?: string }) {
  return <span className={className}>{useCountUp(value)}</span>;
}

// ---------- Bar XP bersegmen ----------
export function XpBar({ into, needed, segments = 20, size = "md" }: { into: number; needed: number; segments?: number; size?: "sm" | "md" }) {
  const filled = Math.min(segments, Math.round((into / Math.max(1, needed)) * segments));
  return (
    <div className="flex gap-[3px]" role="img" aria-label={`${into} dari ${needed} XP`}>
      {Array.from({ length: segments }, (_, i) => (
        <span
          key={i}
          className={`xp-seg flex-1 rounded-[1px] ${size === "sm" ? "h-1.5" : "h-2.5"}`}
          data-on={i < filled}
          style={{ transitionDelay: `${i * 18}ms` }}
        />
      ))}
    </div>
  );
}

// ---------- Avatar dengan bingkai pixel ----------
export function Avatar({ name, photo, size = 56 }: { name: string; photo?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  const initial = (name.trim()[0] ?? "?").toUpperCase();
  return (
    <div className="avatar shrink-0" style={{ width: size, height: size }}>
      {photo && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt=""
          className="h-full w-full object-cover"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
        />
      ) : (
        <span className="font-pixel grid h-full w-full place-items-center text-white" style={{ fontSize: size * 0.45 }}>
          {initial}
        </span>
      )}
    </div>
  );
}

// ---------- Kotak pesan [SYSTEM] ----------
export function SystemMessage({ lines, tone = "glow" }: { lines: string[]; tone?: "glow" | "danger" }) {
  const full = lines.join("\n");
  const [shown, setShown] = useState(() => (reducedMotion() ? full : ""));

  useEffect(() => {
    if (shown === full) return;
    const t = setTimeout(() => setShown(full.slice(0, shown.length + 2)), 14);
    return () => clearTimeout(t);
  }, [shown, full]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 px-3">
      <div className="win sys-enter mx-auto max-w-md px-4 py-3" role="status" aria-live="polite">
        <p className={`font-pixel text-xs ${tone === "danger" ? "text-danger" : "text-glow"}`}>[SYSTEM]</p>
        <p className="mt-1 min-h-[1.25rem] text-sm leading-relaxed whitespace-pre-line text-white" aria-hidden>
          {shown}
        </p>
        <span className="sr-only">{full}</span>
      </div>
    </div>
  );
}

// ---------- Layar Level Up ----------
export function LevelUp({ level, rank, rankUp, onDone }: { level: number; rank: string; rankUp: boolean; onDone: () => void }) {
  // Simpan onDone di ref supaya timer tidak ter-reset setiap kali induknya render ulang
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const t = setTimeout(() => done.current(), 2200);
    return () => clearTimeout(t);
  }, [level]);

  return (
    <button
      type="button"
      onClick={onDone}
      className="levelup fixed inset-0 z-40 grid place-items-center bg-void/80 backdrop-blur-[2px]"
      aria-label="Tutup"
    >
      <div className="levelup-card win px-8 py-6 text-center">
        <p className="font-pixel text-xs text-glow">[SYSTEM]</p>
        <p className="font-pixel levelup-title mt-2 text-4xl text-gold">{rankUp ? "RANK UP" : "LEVEL UP"}</p>
        <p className="mt-3 text-ice">
          Sekarang <span className="font-pixel text-white">Lv {level}</span>
          {rankUp && (
            <>
              {" "}
              · rank <span className="font-pixel text-gold">{rank}</span>
            </>
          )}
        </p>
      </div>
    </button>
  );
}

// ---------- Kerangka saat pertama memuat ----------
export function Skeleton() {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4" aria-busy="true" aria-label="Memuat quest">
      <div className="win flex items-center gap-3 p-4">
        <div className="skel h-14 w-14 rounded" />
        <div className="flex-1 space-y-2">
          <div className="skel h-5 w-1/2 rounded" />
          <div className="skel h-2.5 w-full rounded" />
        </div>
      </div>
      <div className="win space-y-3 p-4">
        <div className="skel mx-auto h-6 w-1/3 rounded" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="skel h-16 rounded" />
        ))}
      </div>
    </div>
  );
}

// ---------- Ikon pixel ----------
function Pixels({ map, className }: { map: string[]; className?: string }) {
  return (
    <svg viewBox={`0 0 ${map[0].length} ${map.length}`} className={className} shapeRendering="crispEdges" aria-hidden>
      {map.flatMap((row, y) =>
        [...row].map((c, x) => (c === "#" ? <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" fill="currentColor" /> : null))
      )}
    </svg>
  );
}

const SWORD = [
  "..........##",
  ".........###",
  "........###.",
  ".......###..",
  "..#...###...",
  "..##.###....",
  "...####.....",
  "....##......",
  "...####.....",
  "..##..##....",
  ".##.........",
  "##..........",
];
const PERSON = [
  "....####....",
  "...######...",
  "...######...",
  "...######...",
  "....####....",
  "............",
  "..########..",
  ".##########.",
  ".##########.",
  ".##########.",
  ".##########.",
  "............",
];

export type Tab = "quest" | "profile";

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  const items: { key: Tab; label: string; icon: string[] }[] = [
    { key: "quest", label: "Quest", icon: SWORD },
    { key: "profile", label: "Profil", icon: PERSON },
  ];
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(env(safe-area-inset-bottom),10px)]" aria-label="Menu">
      <div className="win mx-auto grid max-w-md grid-cols-2 p-1.5">
        {items.map((it) => {
          const active = tab === it.key;
          return (
            <button
              key={it.key}
              type="button"
              onClick={() => onChange(it.key)}
              aria-current={active ? "page" : undefined}
              className={`press flex items-center justify-center gap-2 rounded py-2.5 transition-colors ${
                active ? "bg-glow/15 text-white" : "text-muted hover:text-ice"
              }`}
            >
              <span className={`font-pixel w-3 text-gold ${active ? "nav-cursor" : "opacity-0"}`} aria-hidden>
                ▶
              </span>
              <Pixels map={it.icon} className="h-4 w-4" />
              <span className="font-pixel text-sm">{it.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
