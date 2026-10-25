"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { rankOf } from "@/lib/quest-rules";
import QuestView from "./ui/QuestView";
import ProfileView from "./ui/ProfileView";
import { BottomNav, LevelUp, Skeleton, SystemMessage, type Tab } from "./ui/parts";
import { addDays, applyLocal, type Day, type DayQuest, type Meta, type ProfileData, type State, type Status } from "./ui/model";

type TgWebApp = {
  initData: string;
  ready: () => void;
  expand: () => void;
  setHeaderColor?: (c: string) => void;
  setBackgroundColor?: (c: string) => void;
  disableVerticalSwipes?: () => void;
  HapticFeedback?: {
    notificationOccurred: (t: "success" | "error" | "warning") => void;
    impactOccurred: (s: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  };
};
declare global {
  interface Window {
    Telegram?: { WebApp?: TgWebApp };
  }
}

type MarkResponse = { day: Day; streak: State["streak"]; profile: State["profile"] };

const KEY_STORE = "artheus.questKey";
const CACHE_STORE = "artheus.questCache.v1";
const EXIT_MS = 320;
const PULSE_MS = 170;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const store = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* penyimpanan penuh atau diblokir: abaikan */
    }
  },
};

/** initData Telegram ada di hash URL (#tgWebAppData=...), jadi bisa dibaca tanpa menunggu script Telegram */
function initDataFromHash(): string {
  try {
    return new URLSearchParams(window.location.hash.slice(1)).get("tgWebAppData") ?? "";
  } catch {
    return "";
  }
}

function loadTelegramScript(timeoutMs: number): Promise<TgWebApp | null> {
  return new Promise((resolve) => {
    if (window.Telegram?.WebApp) return resolve(window.Telegram.WebApp);
    const s = document.createElement("script");
    s.src = "https://telegram.org/js/telegram-web-app.js";
    s.async = true;
    const done = () => resolve(window.Telegram?.WebApp ?? null);
    s.onload = done;
    s.onerror = () => resolve(null);
    document.head.appendChild(s);
    setTimeout(done, timeoutMs);
  });
}

export default function QuestApp() {
  const [state, setState] = useState<State | null>(null);
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(true);
  const [view, setView] = useState<Tab>("quest");
  const [tab, setTab] = useState<Status>("todo");
  const [busy, setBusy] = useState<string | null>(null);
  const [pulse, setPulse] = useState<string | null>(null);
  const [exiting, setExiting] = useState<Set<string>>(new Set());
  const [dayLoading, setDayLoading] = useState(false);
  const [system, setSystem] = useState<{ id: number; lines: string[]; tone: "glow" | "danger" } | null>(null);
  const [levelUp, setLevelUp] = useState<{ level: number; rank: string; rankUp: boolean } | null>(null);

  const auth = useRef<Record<string, string>>({});
  const tg = useRef<TgWebApp | null>(null);
  const stateRef = useRef<State | null>(null);
  const dayCache = useRef(new Map<string, Day>());
  const pending = useRef(0);
  const wantDay = useRef<string | null>(null);
  stateRef.current = state;

  const api = useCallback(async <T,>(path: string, body?: unknown): Promise<T> => {
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...auth.current },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(data.error ?? `Server membalas ${res.status}`);
    return data;
  }, []);

  const say = useCallback((lines: string[], tone: "glow" | "danger" = "glow") => {
    setSystem({ id: Date.now(), lines: lines.filter(Boolean), tone });
  }, []);

  useEffect(() => {
    if (!system) return;
    const t = setTimeout(() => setSystem(null), 3000);
    return () => clearTimeout(t);
  }, [system]);

  const haptic = (kind: "success" | "error" | "warning" | "tap") => {
    const h = tg.current?.HapticFeedback;
    if (!h) return;
    if (kind === "tap") h.impactOccurred("light");
    else h.notificationOccurred(kind);
  };

  const remember = useCallback((s: State) => {
    dayCache.current.set(s.day.date, s.day);
    if (s.day.date === s.today) store.set(CACHE_STORE, JSON.stringify(s));
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      setProfileData(await api<ProfileData>("/api/quest/profile"));
    } catch {
      /* profil gagal dimuat: tab Profil tetap memakai data yang ada */
    }
  }, [api]);

  // ---------- Muat pertama ----------
  const loadFresh = useCallback(async () => {
    try {
      const s = await api<State>("/api/quest/state");
      setState(s);
      remember(s);
      setError(null);
      setSyncing(false);
      // Siapkan data kemarin dan profil di belakang layar
      void api<State>(`/api/quest/state?date=${addDays(s.today, -1)}&side=0`)
        .then((y) => dayCache.current.set(y.day.date, y.day))
        .catch(() => {});
      void loadProfile();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSyncing(false);
    }
  }, [api, remember, loadProfile]);

  useEffect(() => {
    // 1) Tampilkan data terakhir yang tersimpan supaya langsung muncul
    const cached = store.get(CACHE_STORE);
    if (cached) {
      try {
        setState(JSON.parse(cached) as State);
      } catch {
        /* cache rusak: abaikan */
      }
    }

    // 2) Siapkan kredensial
    const url = new URL(window.location.href);
    const keyFromUrl = url.searchParams.get("key");
    if (keyFromUrl) {
      store.set(KEY_STORE, keyFromUrl);
      url.searchParams.delete("key");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    const key = keyFromUrl ?? store.get(KEY_STORE);
    if (key) auth.current["x-quest-key"] = key;

    const initData = initDataFromHash();
    if (initData) auth.current["x-tg-init-data"] = initData;

    const setupTelegram = (app: TgWebApp | null) => {
      if (!app?.initData) return;
      tg.current = app;
      auth.current["x-tg-init-data"] = app.initData;
      app.ready();
      app.expand();
      app.setHeaderColor?.("#060912");
      app.setBackgroundColor?.("#060912");
      app.disableVerticalSwipes?.();
    };

    if (initData || key) {
      // Langsung muat; script Telegram (untuk getar & layar penuh) menyusul di belakang
      void loadFresh();
      if (initData) void loadTelegramScript(4000).then(setupTelegram);
    } else {
      // Tidak ada petunjuk sama sekali: coba script Telegram dulu
      void loadTelegramScript(2500).then((app) => {
        setupTelegram(app);
        void loadFresh();
      });
    }
  }, [loadFresh]);

  // ---------- Tandai quest ----------
  async function mark(q: DayQuest, status: Status) {
    const s0 = stateRef.current;
    if (!s0 || syncing || !s0.editable) return;
    const date = s0.day.date;
    const prevStatus = q.status;
    haptic("tap");

    if (status === "done") {
      setPulse(q.id);
      await sleep(PULSE_MS);
    }

    const cur = stateRef.current!;
    const { next, levelUp: lv } = applyLocal(cur, q.id, status);
    setState(next);
    setPulse(null);
    if (status !== tab) {
      setExiting((e) => new Set(e).add(q.id));
      setTimeout(() => {
        setExiting((e) => {
          const n = new Set(e);
          n.delete(q.id);
          return n;
        });
      }, EXIT_MS);
    }

    if (lv) {
      setLevelUp({ level: lv, rank: rankOf(lv), rankUp: rankOf(lv) !== cur.profile.rank });
      haptic("success");
    } else haptic(status === "done" ? "success" : "warning");

    const gained = next.profile.totalXp - cur.profile.totalXp;
    if (status === "done") say([`Quest selesai: ${q.title}.`, `+${gained} XP ke ${q.stat}.`, !cur.day.cleared && next.day.cleared ? "Hari ini aman. Streak berlanjut." : ""]);
    else if (status === "skipped") say([`Quest dilewati: ${q.title}.`, gained < 0 ? `${gained} XP.` : "Tidak ada XP."]);
    else say([`Quest dikembalikan: ${q.title}.`, gained < 0 ? `${gained} XP.` : ""]);

    pending.current++;
    setBusy(q.id);
    try {
      const r = await api<MarkResponse>("/api/quest/mark", { date, questId: q.id, status });
      pending.current--;
      // Pakai data server hanya kalau tidak ada perubahan lain yang masih jalan, supaya tampilan tidak loncat
      if (pending.current === 0) {
        setState((s) => {
          if (!s) return s;
          const merged = { ...s, streak: r.streak, profile: r.profile, day: s.day.date === r.day.date ? r.day : s.day };
          remember(merged);
          return merged;
        });
      }
      dayCache.current.set(r.day.date, r.day);
      setProfileData(null);
    } catch (e) {
      pending.current--;
      // Kembalikan seperti semula, termasuk streak
      setState((s) => (s && s.day.date === date ? { ...applyLocal(s, q.id, prevStatus).next, streak: cur.streak } : s));
      say([`Gagal menyimpan: ${e instanceof Error ? e.message : String(e)}`, "Perubahan dibatalkan."], "danger");
      haptic("error");
    } finally {
      setBusy(null);
    }
  }

  // ---------- Ganti hari ----------
  async function changeDay(date: string) {
    const s = stateRef.current;
    if (!s || date > s.today) return;
    wantDay.current = date;
    const editable = date === s.today || date === addDays(s.today, -1);
    const cached = dayCache.current.get(date);
    if (cached) setState({ ...s, day: cached, editable });
    else setDayLoading(true);

    try {
      const r = await api<State>(`/api/quest/state?date=${date}&side=0`);
      dayCache.current.set(date, r.day);
      // Abaikan kalau pengguna sudah pindah ke hari lain
      if (wantDay.current !== date) return;
      setState((cur) =>
        cur ? { ...cur, day: r.day, editable: r.editable, streak: r.streak, profile: r.profile, meta: r.meta } : cur
      );
    } catch (e) {
      if (wantDay.current === date) say([`Gagal memuat hari itu: ${e instanceof Error ? e.message : String(e)}`], "danger");
    } finally {
      if (wantDay.current === date) setDayLoading(false);
    }
  }

  // ---------- Selesaikan side quest ----------
  async function finishSide(id: string, title: string) {
    const s = stateRef.current;
    if (!s?.side) return;
    const before = s.side;
    haptic("tap");
    setState({ ...s, side: { ...before, items: before.items.filter((t) => t.id !== id) } });
    setBusy(id);
    try {
      await api("/api/quest/side", { taskId: id });
      say([`Side quest selesai: ${title}.`, "Ditandai selesai di Google Tasks."]);
      haptic("success");
    } catch (e) {
      setState((cur) => (cur ? { ...cur, side: before } : cur));
      say([`Gagal menyimpan: ${e instanceof Error ? e.message : String(e)}`], "danger");
      haptic("error");
    } finally {
      setBusy(null);
    }
  }

  // ---------- Simpan profil ----------
  async function saveProfile(patch: { name: string; title: string }) {
    const s = stateRef.current;
    if (!s) return;
    const before = s.meta;
    const optimistic: Meta = { ...before, name: patch.name.trim() || undefined, title: patch.title.trim() || undefined };
    setState({ ...s, meta: optimistic });
    try {
      const r = await api<{ meta: Meta }>("/api/quest/profile", patch);
      setState((cur) => {
        if (!cur) return cur;
        const merged = { ...cur, meta: r.meta };
        remember(merged);
        return merged;
      });
      say(["Profil diperbarui."]);
      haptic("success");
    } catch (e) {
      setState((cur) => (cur ? { ...cur, meta: before } : cur));
      say([`Gagal menyimpan profil: ${e instanceof Error ? e.message : String(e)}`], "danger");
      throw e;
    }
  }

  function switchView(v: Tab) {
    if (v === view) return;
    haptic("tap");
    setView(v);
    window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    if (v === "profile" && !profileData) void loadProfile();
  }

  if (error && !state) return <Fatal message={error} onRetry={() => void loadFresh()} />;

  return (
    <>
      <main className="mx-auto max-w-md pb-28">
        {!state ? (
          <Skeleton />
        ) : (
          <div key={view} className="view-enter">
            {view === "quest" ? (
              <QuestView
                state={state}
                tab={tab}
                setTab={(t) => {
                  haptic("tap");
                  setTab(t);
                }}
                pulse={pulse}
                exiting={exiting}
                busy={busy}
                syncing={syncing}
                dayLoading={dayLoading}
                onMark={(q, st) => void mark(q, st)}
                onDay={(d) => void changeDay(d)}
                onSide={(id, title) => void finishSide(id, title)}
                onProfile={() => switchView("profile")}
              />
            ) : (
              <ProfileView state={state} data={profileData} syncing={syncing} onSave={saveProfile} />
            )}
          </div>
        )}
        {syncing && state && (
          <p className="font-pixel pointer-events-none fixed top-[max(env(safe-area-inset-top),8px)] right-3 z-20 text-[10px] text-glow/80 sync-dot">
            sinkron…
          </p>
        )}
      </main>

      <BottomNav tab={view} onChange={switchView} />
      {system && <SystemMessage key={system.id} lines={system.lines} tone={system.tone} />}
      {levelUp && <LevelUp {...levelUp} onDone={() => setLevelUp(null)} />}
    </>
  );
}

function Fatal({ message, onRetry }: { message: string; onRetry: () => void }) {
  const denied = /ditolak/i.test(message);
  return (
    <main className="mx-auto mt-10 max-w-md">
      <div className="win p-5">
        <p className="font-pixel text-xs text-danger">[SYSTEM]</p>
        <h1 className="font-pixel mt-1 text-xl text-white">{denied ? "Akses ditolak" : "Quest gagal dimuat"}</h1>
        <p className="mt-2 text-sm text-ice">
          {denied
            ? "Buka lewat tombol Quest di bot Artheus, atau buka sekali alamat /quest?key=KUNCIMU di browser ini."
            : message}
        </p>
        {!denied && (
          <button onClick={onRetry} className="press mt-4 rounded border border-glow px-3 py-2 text-sm text-white">
            Coba lagi
          </button>
        )}
      </div>
    </main>
  );
}
