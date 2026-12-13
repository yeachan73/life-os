"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { AppData, BriefingResponse, CareItem, ChildProfile, ID, ISODate, MailLogEntry, MilestoneState, Profile, Suggestion, WalletSyncInterval } from "@/types";
import { applyRefreshResults, type WalletRefreshResponse } from "@/lib/wallet/card";
import { DEFAULT_WALLET_SYNC } from "@/lib/wallet/schedule";
import { undoMail } from "@/lib/mail/apply";
import { createEmptyData, createSeedData, getRepository, parseAppData, readLocalData } from "@/lib/storage";
import { LoadError, SaveConflictError } from "@/lib/repository";
import { addDays, todayISO } from "@/lib/date";
import { getAiSettings } from "@/lib/ai-settings";
import { buildBriefingItems, buildRuleHeadline, compareSuggestions, extractCandidates, MAX_SUGGESTIONS } from "@/lib/ai/briefing";
import { privacyNames } from "@/lib/ai/snapshot";

export type CollectionKey =
  | "careItems"
  | "healthMetrics"
  | "routines"
  | "expenses"
  | "assets"
  | "fixedCosts"
  | "rewards"
  | "wishlist"
  | "trips"
  | "childGrowth"
  | "familyEvents"
  | "habits"
  | "hobbies"
  | "cardPromos"
  | "gifticons"
  | "raffles";

type ItemOf<K extends CollectionKey> = AppData[K][number];

type BriefingStatus = "idle" | "loading" | "ready" | "error";

interface BriefingState {
  status: BriefingStatus;
  response: BriefingResponse | null;
  /** 응답을 받은 시점에 화면에 보이던 제안 key (Gemini 헤드라인 유효성 판단) */
  visibleKeys?: string[];
  /** 마지막 실패 시각 (서버 연결 실패) */
  failedAt?: string;
}

/** 숨긴 제안 (설정 > 숨긴 제안 다시 보기) */
export interface HiddenSuggestion {
  key: string;
  title: string;
  reason: "dismissed" | "snoozed";
  /** 완료 처리한 날 / 다시 보일 날 */
  date: ISODate;
}

interface LifeStore {
  ready: boolean;
  data: AppData;
  today: ISODate;
  hour: number;
  /* 범용 CRUD */
  upsert: <K extends CollectionKey>(key: K, item: ItemOf<K>) => void;
  remove: <K extends CollectionKey>(key: K, id: ID) => ItemOf<K> | undefined;
  restore: <K extends CollectionKey>(key: K, item: ItemOf<K>, index?: number) => void;
  patch: <K extends CollectionKey>(key: K, id: ID, fn: (item: ItemOf<K>) => ItemOf<K>) => void;
  setBudget: (amount: number) => void;
  /** 이름 · 예산 등 프로필 일부 변경 (AI 비서용) */
  setProfile: (patch: Partial<Profile>) => void;
  /* 도메인 액션 */
  completeCare: (id: ID) => CareItem | undefined;
  toggleFamilyChecklist: (eventId: ID, itemId: ID) => void;
  /** 일정 · 할 일 완료 토글. 완료로 바뀌면 true */
  toggleEventDone: (eventId: ID) => boolean;
  toggleHabit: (habitId: ID) => boolean;
  toggleRoutine: (routineId: ID) => boolean;
  addHealthRecord: (metricId: ID, date: ISODate, value: number) => void;
  setChild: (child: ChildProfile | null) => void;
  setMilestone: (key: string, patch: Partial<MilestoneState> | null) => MilestoneState | undefined;
  /* 제안함 */
  suggestions: Suggestion[];
  /** 지금 보이는 제안 기준 한 줄 요약 (완료·미루기 즉시 반영) */
  headline: string;
  briefing: BriefingState;
  refreshBriefing: () => Promise<BriefingResponse | null>;
  dismissSuggestion: (key: string) => void;
  snoozeSuggestion: (key: string, days?: number) => void;
  unhideSuggestion: (key: string) => void;
  hiddenSuggestions: HiddenSuggestion[];
  unhideAll: () => void;
  /* 메일 연동 */
  /** 메일 기록 한 건의 상태 변경 (확인 완료 등) */
  setMailStatus: (id: string, status: MailLogEntry["status"]) => void;
  /** 메일로 반영한 내용을 되돌린다 */
  undoMailEntry: (id: string) => boolean;
  /* 멤버십 갱신 */
  /** 모든 멤버십 공통 갱신 주기 */
  setWalletSyncInterval: (interval: WalletSyncInterval) => void;
  /** [지금 갱신] 결과를 멤버십에 반영. full이면 공간 전체 갱신 시각(walletSync.lastRunAt)도 남긴다 */
  applyWalletRefresh: (res: WalletRefreshResponse, full: boolean) => void;
  /* 데이터 관리 */
  hideSampleBanner: () => void;
  resetToSample: () => Promise<void>;
  resetToEmpty: () => Promise<void>;
  exportBackup: () => string;
  importBackup: (json: string) => { ok: true } | { ok: false; error: string };
  importLocalData: () => { ok: true } | { ok: false; error: string };
  /** 대기 중인 저장을 즉시 보낸다 (로그아웃 직전) */
  flushSaves: () => Promise<void>;
  /** local: 이 기기 전용 / cloud: Supabase 내 공간 */
  storageMode: "local" | "cloud";
  /** 저장소를 읽지 못했을 때 사유 (이 상태에서는 저장하지 않는다) */
  loadError: string | null;
}

const LifeContext = createContext<LifeStore | null>(null);

function toggleDate(list: ISODate[], date: ISODate): { list: ISODate[]; added: boolean } {
  if (list.includes(date)) return { list: list.filter((d) => d !== date), added: false };
  return { list: [date, ...list].sort().reverse(), added: true };
}

/** 이미 지나간 숨김 기록을 정리한다 (완료 기록은 90일, 미루기는 만료 즉시) */
function pruneInbox(inbox: AppData["inbox"], today: ISODate): AppData["inbox"] {
  const limit = addDays(today, -90);
  const dismissed = Object.fromEntries(Object.entries(inbox.dismissed).filter(([, d]) => d >= limit));
  const snoozedUntil = Object.fromEntries(Object.entries(inbox.snoozedUntil).filter(([, d]) => d > today));
  return { dismissed, snoozedUntil };
}

export function LifeStoreProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppData>(() => createEmptyData("1970-01-01"));
  const [ready, setReady] = useState(false);
  const [today, setToday] = useState<ISODate>("1970-01-01");
  const [hour, setHour] = useState(9);
  const [briefing, setBriefing] = useState<BriefingState>({ status: "idle", response: null });
  const [loadError, setLoadError] = useState<string | null>(null);
  const dataRef = useRef(data);
  const saveFailed = useRef(false);
  const loadedRef = useRef<AppData | null>(null);
  const repo = useMemo(() => getRepository(), []);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  /*
   * 초기 로드
   * - 로컬 모드: 저장소 → 없으면 샘플 데이터 (홈 배너에서 '빈 상태로 시작' 선택 가능)
   * - 클라우드 모드: DB 문서 → 없으면 깨끗한 빈 상태 (가짜 시드를 실제 공유 DB에 넣지 않는다)
   * - 읽기 실패: loadError로 화면을 막고 자동 저장을 멈춘다 (원본 보호)
   */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const t = todayISO();
      let loaded: AppData;
      try {
        const stored = await repo.load();
        loaded = stored ?? (repo.kind === "cloud" ? { ...createEmptyData(t), meta: { sample: false, sampleBannerHidden: true, createdAt: t } } : createSeedData(t));
      } catch (error) {
        if (cancelled) return;
        console.warn("[store] load failed:", error);
        setLoadError(error instanceof LoadError ? error.message : "데이터를 불러오지 못했어요. 네트워크를 확인한 뒤 다시 시도해주세요.");
        setToday(t);
        setReady(true);
        return;
      }
      if (cancelled) return;
      const initial = { ...loaded, inbox: pruneInbox(loaded.inbox, t) };
      loadedRef.current = initial;
      setToday(t);
      setHour(new Date().getHours());
      setData(initial);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [repo]);

  /* 화면을 떠날 때 대기 중인 클라우드 저장을 즉시 보낸다 */
  useEffect(() => {
    if (!repo.flush) return;
    const onHide = () => {
      if (document.visibilityState === "hidden") void repo.flush?.();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onHide);
    };
  }, [repo]);

  /* 다시 화면으로 돌아오면 다른 기기 · 알림 버튼이 바꾼 최신 문서를 불러온다 (내 저장 대기 중이면 건너뜀) */
  useEffect(() => {
    if (!repo.pull || !ready || loadError) return;
    let busy = false;
    const onVisible = () => {
      if (document.visibilityState !== "visible" || busy) return;
      busy = true;
      const before = dataRef.current;
      void repo
        .pull?.()
        .then((r) => {
          // 불러오는 사이 화면에서 고친 게 있으면 덮어쓰지 않는다 (다음 저장 때 충돌 안내로 처리)
          if (!r || dataRef.current !== before) return;
          r.commit();
          const fresh = { ...r.data, inbox: pruneInbox(r.data.inbox, todayISO()) };
          loadedRef.current = fresh;
          setData(fresh);
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [repo, ready, loadError]);

  /* 자정이 지나 다시 앱을 열면 '오늘' 갱신 */
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        setToday(todayISO());
        setHour(new Date().getHours());
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  /* 영구 저장 — 실패하면 한 번만 알리고, 다시 성공하면 알림 상태를 푼다 */
  const onSaved = useCallback(() => {
    if (saveFailed.current) toast.success("저장이 다시 정상적으로 되고 있어요");
    saveFailed.current = false;
  }, []);

  useEffect(() => {
    if (!ready || loadError) return;
    // 방금 불러온 문서를 그대로 다시 쓰지 않는다 (공유 문서의 updated_at을 불필요하게 올려 배우자 기기와 충돌하지 않도록)
    if (data === loadedRef.current) return;
    repo
      .save(data)
      .then(onSaved)
      .catch((error: unknown) => {
        if (saveFailed.current) return;
        saveFailed.current = true;
        if (error instanceof SaveConflictError) {
          toast.error("다른 기기에서 먼저 바뀐 내용이 있어요", {
            description: "최신 내용을 불러오거나, 지금 화면의 내용으로 덮어쓸 수 있어요.",
            duration: Infinity,
            action: { label: "최신 불러오기", onClick: () => window.location.reload() },
            cancel: {
              label: "내 것으로 덮어쓰기",
              onClick: () => {
                repo
                  .save(dataRef.current, { force: true })
                  .then(() => {
                    saveFailed.current = false;
                    toast.success("지금 화면의 내용으로 저장했어요");
                  })
                  .catch(() => toast.error("덮어쓰지 못했어요. 새로고침 후 다시 시도해주세요."));
              },
            },
          });
          return;
        }
        if (repo.kind === "cloud") {
          toast.error("클라우드에 저장하지 못했어요", {
            description: "네트워크가 돌아오면 다음 변경 때 다시 저장해요. 중요한 내용은 설정 > JSON 백업으로 지켜두세요.",
            duration: 10_000,
          });
          return;
        }
        const quota = error instanceof DOMException && (error.name === "QuotaExceededError" || error.code === 22);
        toast.error("변경 내용을 저장하지 못했어요", {
          description: quota
            ? "브라우저 저장 공간이 가득 찼어요. 설정 > JSON 백업으로 내보낸 뒤 오래된 기록을 정리해주세요."
            : "시크릿 모드이거나 저장소 접근이 막혀 있어요. 설정 > JSON 백업으로 데이터를 지켜두세요.",
          duration: 10_000,
        });
      });
  }, [data, ready, repo, loadError, onSaved]);

  const update = useCallback((fn: (d: AppData) => AppData) => setData((d) => fn(d)), []);

  const upsert = useCallback<LifeStore["upsert"]>(
    (key, item) =>
      update((d) => {
        const list = d[key] as { id: ID }[];
        const exists = list.some((x) => x.id === item.id);
        const next = exists ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];
        return { ...d, [key]: next };
      }),
    [update],
  );

  const remove = useCallback<LifeStore["remove"]>(
    (key, id) => {
      const found = (dataRef.current[key] as { id: ID }[]).find((x) => x.id === id) as ItemOf<typeof key> | undefined;
      update((d) => ({ ...d, [key]: (d[key] as { id: ID }[]).filter((x) => x.id !== id) }));
      return found;
    },
    [update],
  );

  const restore = useCallback<LifeStore["restore"]>(
    (key, item, index = 0) =>
      update((d) => {
        const list = [...(d[key] as { id: ID }[])].filter((x) => x.id !== item.id);
        list.splice(Math.min(index, list.length), 0, item);
        return { ...d, [key]: list };
      }),
    [update],
  );

  const patch = useCallback<LifeStore["patch"]>(
    (key, id, fn) =>
      update((d) => ({
        ...d,
        [key]: (d[key] as ItemOf<typeof key>[]).map((x) => (x.id === id ? fn(x) : x)),
      })),
    [update],
  );

  const setBudget = useCallback(
    (amount: number) => update((d) => ({ ...d, profile: { ...d.profile, monthlyBudget: amount } })),
    [update],
  );

  const setProfile = useCallback((p: Partial<Profile>) => update((d) => ({ ...d, profile: { ...d.profile, ...p } })), [update]);

  const completeCare = useCallback(
    (id: ID) => {
      const before = dataRef.current.careItems.find((c) => c.id === id);
      if (!before) return undefined;
      patch("careItems", id, (c) => ({
        ...c,
        lastDoneAt: today,
        history: [today, ...c.history.filter((h) => h !== today)].slice(0, 24),
      }));
      return before;
    },
    [patch, today],
  );

  const toggleFamilyChecklist = useCallback(
    (eventId: ID, itemId: ID) =>
      patch("familyEvents", eventId, (e) => ({
        ...e,
        checklist: e.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c)),
      })),
    [patch],
  );

  const toggleHabit = useCallback(
    (habitId: ID) => {
      const h = dataRef.current.habits.find((x) => x.id === habitId);
      const added = h ? !h.checkIns.includes(today) : false;
      patch("habits", habitId, (x) => ({ ...x, checkIns: toggleDate(x.checkIns, today).list }));
      return added;
    },
    [patch, today],
  );

  const toggleEventDone = useCallback(
    (eventId: ID) => {
      const ev = dataRef.current.familyEvents.find((x) => x.id === eventId);
      const done = ev ? !ev.done : false;
      patch("familyEvents", eventId, (x) => {
        if (done) return { ...x, done: true, doneAt: today };
        const rest = { ...x };
        delete rest.doneAt;
        return { ...rest, done: false };
      });
      return done;
    },
    [patch, today],
  );

  const toggleRoutine = useCallback(
    (routineId: ID) => {
      const r = dataRef.current.routines.find((x) => x.id === routineId);
      const added = r ? !r.log.includes(today) : false;
      patch("routines", routineId, (x) => ({ ...x, log: toggleDate(x.log, today).list }));
      return added;
    },
    [patch, today],
  );

  const addHealthRecord = useCallback(
    (metricId: ID, date: ISODate, value: number) =>
      patch("healthMetrics", metricId, (m) => ({
        ...m,
        records: [...m.records.filter((r) => r.date !== date), { date, value }].sort((a, b) => a.date.localeCompare(b.date)),
      })),
    [patch],
  );

  const setChild = useCallback((child: ChildProfile | null) => update((d) => ({ ...d, child })), [update]);

  const setMilestone = useCallback<LifeStore["setMilestone"]>(
    (key, next) => {
      const before = dataRef.current.milestones[key];
      update((d) => {
        const milestones = { ...d.milestones };
        if (next === null) delete milestones[key];
        else milestones[key] = { ...milestones[key], ...next };
        return { ...d, milestones };
      });
      return before;
    },
    [update],
  );

  /* ───────── 제안함 ───────── */

  const allCandidates = useMemo(() => (ready ? extractCandidates(data, today) : []), [data, ready, today]);

  const suggestions = useMemo(() => {
    const overrides = new Map((briefing.response?.rewrites ?? []).map((s) => [s.key, s]));
    const { dismissed, snoozedUntil } = data.inbox;
    return allCandidates
      .map((c) => {
        const o = overrides.get(c.suggestion.key);
        return o && briefing.response?.source === "gemini" ? { ...c.suggestion, title: o.title, body: o.body } : c.suggestion;
      })
      .filter((s) => !dismissed[s.key] && !(snoozedUntil[s.key] && snoozedUntil[s.key] > today))
      .sort(compareSuggestions)
      .slice(0, MAX_SUGGESTIONS);
  }, [allCandidates, briefing.response, data.inbox, today]);

  /** Gemini 헤드라인은 생성 당시와 보이는 제안이 같을 때만 쓰고, 하나라도 달라지면 규칙 기반으로 다시 센다 */
  const headline = useMemo(() => {
    const res = briefing.response;
    const keys = briefing.visibleKeys;
    if (res?.source === "gemini" && res.headline && keys && keys.length === suggestions.length && suggestions.every((s, i) => s.key === keys[i])) {
      return res.headline;
    }
    return buildRuleHeadline(suggestions);
  }, [briefing.response, briefing.visibleKeys, suggestions]);

  const suggestionsRef = useRef(suggestions);
  const candidatesRef = useRef(allCandidates);
  useEffect(() => {
    suggestionsRef.current = suggestions;
    candidatesRef.current = allCandidates;
  }, [suggestions, allCandidates]);

  const hiddenSuggestions = useMemo<HiddenSuggestion[]>(() => {
    const titles = new Map(allCandidates.map((c) => [c.suggestion.key, c.suggestion.title]));
    const out: HiddenSuggestion[] = [];
    for (const [key, date] of Object.entries(data.inbox.dismissed)) {
      if (titles.has(key)) out.push({ key, title: titles.get(key)!, reason: "dismissed", date });
    }
    for (const [key, date] of Object.entries(data.inbox.snoozedUntil)) {
      if (titles.has(key) && date > today && !data.inbox.dismissed[key]) out.push({ key, title: titles.get(key)!, reason: "snoozed", date });
    }
    return out;
  }, [allCandidates, data.inbox, today]);

  const refreshBriefing = useCallback(async () => {
    setBriefing((b) => ({ ...b, status: "loading" }));
    try {
      // 원본 데이터 대신 보이는 제안의 사실 요약만 보낸다 (메모 · 예약번호 · 자산 내역 · 아이 이름 제외)
      const visibleKeys = suggestionsRef.current.map((s) => s.key);
      const items = buildBriefingItems(candidatesRef.current, visibleKeys, privacyNames(dataRef.current));
      const res = await fetch("/api/ai/briefing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, today, model: getAiSettings().deepModel }),
      });
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as BriefingResponse;
      setBriefing({ status: "ready", response: json, visibleKeys });
      return json;
    } catch {
      setBriefing((b) => ({ ...b, status: "error", failedAt: new Date().toISOString() }));
      return null;
    }
  }, [today]);

  /* 최초 1회 자동 브리핑 (Activity로 화면이 숨겨졌다 돌아와도 재호출하지 않도록 스토어에서 관리) */
  const autoFetched = useRef(false);
  useEffect(() => {
    if (!ready || loadError || autoFetched.current) return;
    autoFetched.current = true;
    void Promise.resolve().then(refreshBriefing);
  }, [ready, loadError, refreshBriefing]);

  const setInbox = useCallback(
    (fn: (i: AppData["inbox"]) => AppData["inbox"]) => update((d) => ({ ...d, inbox: fn(d.inbox) })),
    [update],
  );

  const dismissSuggestion = useCallback(
    (key: string) => setInbox((i) => ({ ...i, dismissed: { ...i.dismissed, [key]: today } })),
    [setInbox, today],
  );

  const snoozeSuggestion = useCallback(
    (key: string, days = 7) => setInbox((i) => ({ ...i, snoozedUntil: { ...i.snoozedUntil, [key]: addDays(today, days) } })),
    [setInbox, today],
  );

  const unhideSuggestion = useCallback(
    (key: string) =>
      setInbox((i) => {
        const dismissed = { ...i.dismissed };
        const snoozedUntil = { ...i.snoozedUntil };
        delete dismissed[key];
        delete snoozedUntil[key];
        return { dismissed, snoozedUntil };
      }),
    [setInbox],
  );

  const unhideAll = useCallback(() => setInbox(() => ({ dismissed: {}, snoozedUntil: {} })), [setInbox]);

  const setMailStatus = useCallback(
    (id: string, status: MailLogEntry["status"]) =>
      update((d) => ({ ...d, mailLog: (d.mailLog ?? []).map((m) => (m.id === id ? { ...m, status } : m)) })),
    [update],
  );

  const setWalletSyncInterval = useCallback(
    (interval: WalletSyncInterval) => update((d) => ({ ...d, walletSync: { ...(d.walletSync ?? DEFAULT_WALLET_SYNC), interval } })),
    [update],
  );

  const applyWalletRefresh = useCallback(
    (res: WalletRefreshResponse, full: boolean) =>
      update((d) => ({
        ...d,
        rewards: applyRefreshResults(d.rewards, res.results, res.now),
        ...(full ? { walletSync: { ...(d.walletSync ?? DEFAULT_WALLET_SYNC), lastRunAt: res.now } } : {}),
      })),
    [update],
  );

  const undoMailEntry = useCallback(
    (id: string) => {
      const entry = dataRef.current.mailLog?.find((m) => m.id === id);
      if (!entry?.undo?.length) return false;
      update((d) => ({
        ...undoMail(d, entry.undo!),
        mailLog: (d.mailLog ?? []).map((m) => (m.id === id ? { ...m, status: "undone" as const, undo: undefined } : m)),
      }));
      return true;
    },
    [update],
  );

  const hideSampleBanner = useCallback(() => update((d) => ({ ...d, meta: { ...d.meta, sampleBannerHidden: true } })), [update]);

  const replaceAll = useCallback(
    async (next: AppData) => {
      await repo.clear();
      const t = todayISO();
      setToday(t);
      setData(next);
      setBriefing({ status: "idle", response: null });
      autoFetched.current = false;
    },
    [repo],
  );

  const resetToSample = useCallback(() => replaceAll(createSeedData(todayISO())), [replaceAll]);
  const resetToEmpty = useCallback(() => replaceAll(createEmptyData(todayISO())), [replaceAll]);

  const flushSaves = useCallback(async () => {
    await repo.flush?.();
  }, [repo]);

  /** 클라우드 모드: 이 기기 localStorage에 남아 있는 로컬 모드 데이터를 공유 문서로 가져온다 */
  const importLocalData = useCallback<LifeStore["importLocalData"]>(() => {
    const local = readLocalData();
    if (!local) return { ok: false, error: "이 기기에 저장된 로컬 데이터가 없어요." };
    void replaceAll({ ...local, meta: { ...local.meta, sampleBannerHidden: true } });
    return { ok: true };
  }, [replaceAll]);

  const exportBackup = useCallback(() => JSON.stringify({ app: "life-os", exportedAt: new Date().toISOString(), data: dataRef.current }, null, 2), []);

  const importBackup = useCallback<LifeStore["importBackup"]>(
    (json) => {
      let raw: unknown;
      try {
        raw = JSON.parse(json);
      } catch {
        return { ok: false, error: "JSON 형식이 아니에요." };
      }
      // 백업 파일 형식 { app, data } 와 데이터 문서 자체를 모두 받는다
      const doc = raw && typeof raw === "object" && "data" in raw ? (raw as { data: unknown }).data : raw;
      const parsed = parseAppData(doc);
      if (!parsed) return { ok: false, error: "Life OS 백업 파일이 아니거나 더 새로운 버전의 파일이에요." };
      void replaceAll({ ...parsed, meta: { ...parsed.meta, sampleBannerHidden: true } });
      return { ok: true };
    },
    [replaceAll],
  );

  const value = useMemo<LifeStore>(
    () => ({
      ready,
      data,
      today,
      hour,
      upsert,
      remove,
      restore,
      patch,
      setBudget,
      setProfile,
      completeCare,
      toggleFamilyChecklist,
      toggleEventDone,
      toggleHabit,
      toggleRoutine,
      addHealthRecord,
      setChild,
      setMilestone,
      suggestions,
      headline,
      briefing,
      refreshBriefing,
      dismissSuggestion,
      snoozeSuggestion,
      unhideSuggestion,
      hiddenSuggestions,
      unhideAll,
      setMailStatus,
      undoMailEntry,
      setWalletSyncInterval,
      applyWalletRefresh,
      hideSampleBanner,
      resetToSample,
      resetToEmpty,
      exportBackup,
      importBackup,
      importLocalData,
      flushSaves,
      storageMode: repo.kind,
      loadError,
    }),
    [
      importLocalData,
      flushSaves,
      repo.kind,
      loadError,
      ready,
      data,
      today,
      hour,
      upsert,
      remove,
      restore,
      patch,
      setBudget,
      setProfile,
      completeCare,
      toggleFamilyChecklist,
      toggleEventDone,
      toggleHabit,
      toggleRoutine,
      addHealthRecord,
      setChild,
      setMilestone,
      suggestions,
      headline,
      briefing,
      refreshBriefing,
      dismissSuggestion,
      snoozeSuggestion,
      unhideSuggestion,
      hiddenSuggestions,
      unhideAll,
      setMailStatus,
      undoMailEntry,
      setWalletSyncInterval,
      applyWalletRefresh,
      hideSampleBanner,
      resetToSample,
      resetToEmpty,
      exportBackup,
      importBackup,
    ],
  );

  return <LifeContext.Provider value={value}>{children}</LifeContext.Provider>;
}

export function useLife(): LifeStore {
  const ctx = useContext(LifeContext);
  if (!ctx) throw new Error("useLife must be used within LifeStoreProvider");
  return ctx;
}
