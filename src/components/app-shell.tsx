"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookOpen, Bot, ChevronRight, LayoutGrid, Plus, Settings2 } from "lucide-react";
import { AssistantSheet, type IncomingShare } from "@/components/assistant/assistant-sheet";
import { MOBILE_TABS, MORE_NAV, NAV_ITEMS, isActive } from "@/components/nav-items";
import { GuideSheet } from "@/components/guide/guide-sheet";
import { QuickAddSheet } from "@/components/quick-add";
import { ShellActionsContext, type ShellActions } from "@/components/shell-actions";
import { markGuideSeen } from "@/lib/guide-seen";
import { SettingsDialog } from "@/components/settings-dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useLife } from "@/lib/store";
import { dDay, diffDays, formatMD } from "@/lib/date";
import { careInfo, upcomingTrips } from "@/lib/domain";
import { cn } from "@/lib/utils";

function LogoMark() {
  return (
    <div className="flex size-8 items-center justify-center rounded-[10px] bg-gradient-brand text-white">
      <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
        <path d="M5 12a7 7 0 1 0 7-7" />
        <path d="M12 9v3l2 2" />
      </svg>
    </div>
  );
}

function Sidebar({
  onQuickAdd,
  onAssistant,
  onSettings,
  onGuide,
}: {
  onQuickAdd: () => void;
  onAssistant: () => void;
  onSettings: () => void;
  onGuide: () => void;
}) {
  const pathname = usePathname();
  const { ready, today } = useLife();
  return (
    <aside className="sticky top-0 z-30 hidden h-dvh w-60 shrink-0 flex-col self-start bg-transparent md:flex">
      <div className="flex h-16 items-center gap-2.5 px-5">
        <LogoMark />
        <span className="text-[16px] font-bold tracking-tight text-ink">Life OS</span>
      </div>
      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={onQuickAdd}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-brand text-[14px] font-semibold text-white shadow-brand transition-transform hover:brightness-110 active:scale-[0.98]"
        >
          <Plus strokeWidth={1.75} className="size-[18px]" />
          빠른 기록
        </button>
        <button
          type="button"
          onClick={onAssistant}
          className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl card-soft text-[14px] font-semibold text-ink transition-transform active:scale-[0.98]"
        >
          <Bot strokeWidth={1.75} className="size-[18px]" />
          AI 비서
        </button>
      </div>
      <nav className="flex-1 space-y-0.5 px-3 pt-2" aria-label="주요 메뉴">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-3 rounded-xl px-3 text-[14px] transition-[transform,background-color,color] active:scale-[0.98]",
                active ? "card-soft font-semibold text-ink" : "text-ink-3 hover:bg-surface/60 hover:text-ink-2",
              )}
            >
              <Icon strokeWidth={1.75} className={cn("size-5", active && "text-brand")} />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="flex items-center justify-between px-4 py-3">
        <span className="text-[13px] text-ink-3 tabular-nums">{ready ? formatMD(today) : " "}</span>
        <button
          type="button"
          aria-label="사용 설명서"
          title="사용 설명서"
          onClick={onGuide}
          className="ml-auto flex size-11 items-center justify-center rounded-xl text-ink-3 transition-transform hover:bg-surface-2 active:scale-[0.98]"
        >
          <BookOpen strokeWidth={1.75} className="size-5" />
        </button>
        <button
          type="button"
          aria-label="설정"
          onClick={onSettings}
          className="flex size-11 items-center justify-center rounded-xl text-ink-3 transition-transform hover:bg-surface-2 active:scale-[0.98]"
        >
          <Settings2 strokeWidth={1.75} className="size-5" />
        </button>
      </div>
    </aside>
  );
}

const tabClass = (active: boolean) =>
  cn(
    "group/tab flex h-[var(--tabbar-h)] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-[transform,color] active:scale-[0.96]",
    active ? "text-brand font-semibold" : "text-ink-3",
  );

function BottomTabBar({ onMore }: { onMore: () => void }) {
  const pathname = usePathname();
  const moreActive = MORE_NAV.some((n) => isActive(pathname, n.href));
  const { careBadge, travelBadge } = useMoreBadges();
  const moreAlert = !!(careBadge || travelBadge);
  return (
    <nav aria-label="하단 탭" className="fixed inset-x-0 bottom-0 z-30 rounded-t-3xl border-t border-[var(--edge)] bg-surface/95 pb-[var(--tabbar-pb)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] shadow-[0_-10px_30px_-18px_rgb(40_58_110/0.35)] backdrop-blur-md md:hidden">
      <ul className="grid grid-cols-5">
        {MOBILE_TABS.map(({ href, short, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link href={href} aria-current={active ? "page" : undefined} className={tabClass(active)}>
                <Icon strokeWidth={1.75} className="size-[22px]" />
                {short}
              </Link>
            </li>
          );
        })}
        <li>
          <button
            type="button"
            onClick={onMore}
            aria-haspopup="dialog"
            aria-label={moreAlert ? `전체 (${[careBadge, travelBadge && `여행 ${travelBadge}`].filter(Boolean).join(", ")})` : undefined}
            aria-current={moreActive ? "page" : undefined}
            className={tabClass(moreActive)}
          >
            <span className="relative">
              <LayoutGrid strokeWidth={1.75} className="size-[22px]" />
              {/* 시트 안에 볼 것(관리 초과 · 곧 떠나는 여행)이 있으면 점 */}
              {moreAlert ? <span aria-hidden className={cn("absolute -top-0.5 -right-1 size-2 rounded-full ring-2 ring-surface", careBadge ? "bg-bad" : "bg-brand")} /> : null}
            </span>
            전체
          </button>
        </li>
      </ul>
    </nav>
  );
}

function MoreSheet({
  open,
  onOpenChange,
  onSettings,
  onGuide,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onSettings: () => void;
  onGuide: () => void;
}) {
  const pathname = usePathname();
  const { careBadge, travelBadge } = useMoreBadges();
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="md:hidden" aria-describedby="more-desc">
        <div className="px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+16px)]">
          <SheetTitle className="text-[17px] font-bold text-ink">전체</SheetTitle>
          <SheetDescription id="more-desc" className="sr-only">
            주기 · 관리, 여행, 사용 설명서, 설정으로 이동해요
          </SheetDescription>
          <ul className="mt-3 divide-y divide-line rounded-2xl border border-line">
            {MORE_NAV.map(({ href, label, icon: Icon }) => {
              const active = isActive(pathname, href);
              const badge = href === "/care" ? careBadge : href === "/travel" ? travelBadge : null;
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={() => onOpenChange(false)}
                    aria-current={active ? "page" : undefined}
                    className="flex min-h-14 items-center gap-3 px-4 transition-transform active:scale-[0.99]"
                  >
                    <span className={cn("flex size-9 items-center justify-center rounded-xl", active ? "bg-gradient-brand text-white" : "bg-surface-2 text-ink-2")}>
                      <Icon strokeWidth={1.75} className="size-5" />
                    </span>
                    <span className="flex-1 text-[15px] font-semibold text-ink">{label}</span>
                    {badge ? (
                      <span className={cn("rounded-md px-2 py-0.5 text-[12px] font-semibold tabular-nums", href === "/care" ? "bg-bad-soft text-bad" : "bg-surface-2 text-brand")}>{badge}</span>
                    ) : null}
                    <ChevronRight strokeWidth={1.75} className="size-4 text-ink-3" />
                  </Link>
                </li>
              );
            })}
            <li>
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onGuide();
                }}
                className="flex min-h-14 w-full items-center gap-3 px-4 text-left transition-transform active:scale-[0.99]"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
                  <BookOpen strokeWidth={1.75} className="size-5" />
                </span>
                <span className="flex-1 text-[15px] font-semibold text-ink">사용 설명서</span>
                <span className="text-[13px] text-ink-3">기능 · 활용법</span>
                <ChevronRight strokeWidth={1.75} className="size-4 text-ink-3" />
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  onSettings();
                }}
                className="flex min-h-14 w-full items-center gap-3 px-4 text-left transition-transform active:scale-[0.99]"
              >
                <span className="flex size-9 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
                  <Settings2 strokeWidth={1.75} className="size-5" />
                </span>
                <span className="flex-1 text-[15px] font-semibold text-ink">설정</span>
                <span className="text-[13px] text-ink-3">백업 · AI 상태</span>
                <ChevronRight strokeWidth={1.75} className="size-4 text-ink-3" />
              </button>
            </li>
          </ul>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * '전체' 시트 안 항목 배지 — 하단 탭에 없는 주기 · 여행도 필요할 때는 바로 눈에 띄게.
 * 주기 · 관리: 초과 건수 / 여행: 여행 중이거나 7일 안에 떠나면 D-Day
 */
function useMoreBadges() {
  const { ready, data, today } = useLife();
  if (!ready) return { careBadge: null, travelBadge: null };
  const overdue = data.careItems.filter((c) => careInfo(c, today).status === "overdue").length;
  const trip = upcomingTrips(data.trips, today)[0];
  const travelBadge = !trip ? null : trip.startDate <= today ? "여행 중" : diffDays(today, trip.startDate) <= 7 ? dDay(trip.startDate, today) : null;
  return { careBadge: overdue ? `초과 ${overdue}` : null, travelBadge };
}

/** 아래로 스크롤하면 떠 있는 버튼을 숨겨 내용을 가리지 않게, 위로 올리면 다시 보인다 */
function useHideOnScroll() {
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        const y = window.scrollY;
        const nearBottom = window.innerHeight + y >= document.documentElement.scrollHeight - 24;
        if (y < 80 || nearBottom) setHidden(false);
        else if (Math.abs(y - last) > 8) setHidden(y > last);
        last = y;
        ticking = false;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return hidden;
}

/**
 * 주소로 들어오는 진입점 처리 (서비스 워커 등록 포함)
 * - ?shared=1: 다른 앱에서 공유한 사진 · 글 → AI 비서를 열고 바로 보낸다
 * - ?assistant=1: 홈 화면 바로가기 "AI 비서에게 말하기"
 */
function useEntryPoints(openAssistant: () => void, setIncoming: (s: IncomingShare) => void) {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("[sw] register failed:", e));
    }
    const params = new URLSearchParams(window.location.search);
    const shared = params.get("shared");
    const wantsAssistant = params.get("assistant") === "1";
    if (!shared && !wantsAssistant) return;
    window.history.replaceState(null, "", window.location.pathname);
    if (wantsAssistant) openAssistant();
    if (shared === "retry") {
      toast.error("공유를 받지 못했어요", { description: "앱을 한 번 연 뒤 다시 공유해주세요." });
      return;
    }
    if (shared !== "1" || !("caches" in window)) return;
    void (async () => {
      try {
        const cache = await caches.open("life-os-share");
        const res = await cache.match("/__share/latest");
        if (!res) return;
        await cache.delete("/__share/latest");
        const text = decodeURIComponent(res.headers.get("X-Share-Text") ?? "");
        const blob = res.headers.get("X-Share-Has-File") === "1" ? await res.blob() : null;
        const file = blob ? new File([blob], "shared", { type: blob.type || "image/jpeg" }) : null;
        if (!text && !file) return;
        setIncoming({ id: Date.now(), text, file });
        openAssistant();
      } catch (e) {
        console.warn("[share] read failed:", e);
        toast.error("공유받은 내용을 읽지 못했어요");
      }
    })();
  }, [openAssistant, setIncoming]);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [quickOpen, setQuickOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const fabHidden = useHideOnScroll();
  const [incoming, setIncoming] = useState<IncomingShare | null>(null);
  const openAssistant = useCallback(() => setAssistantOpen(true), []);
  const clearIncoming = useCallback(() => setIncoming(null), []);
  useEntryPoints(openAssistant, setIncoming);
  const [guideOpen, setGuideOpen] = useState(false);
  const openGuide = useCallback(() => {
    markGuideSeen();
    setSettingsOpen(false);
    setGuideOpen(true);
  }, []);
  const openAssistantWith = useCallback((text: string) => {
    setGuideOpen(false);
    setIncoming({ id: Date.now(), text, file: null, draft: true });
    setAssistantOpen(true);
  }, []);
  const shellActions = useMemo<ShellActions>(() => ({ openGuide, openAssistantWith }), [openGuide, openAssistantWith]);
  return (
    <ShellActionsContext.Provider value={shellActions}>
      <div className="min-h-dvh md:flex">
        <Sidebar
          onQuickAdd={() => setQuickOpen(true)}
          onAssistant={() => setAssistantOpen(true)}
          onSettings={() => setSettingsOpen(true)}
          onGuide={openGuide}
        />
        <main className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-6xl pt-[var(--page-top)] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(var(--fab-bottom)+64px)] pl-[max(1rem,env(safe-area-inset-left))] md:px-8 md:pt-8 md:pb-16">
            {children}
          </div>
        </main>
        {/* 모바일 플로팅 그룹: AI 비서(주, 글자 표시) + 빠른 기록(보조). 아래로 스크롤하면 숨는다 */}
        <div
          className={cn(
            "fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[var(--fab-bottom)] z-30 flex items-center gap-2 transition-[transform,opacity] duration-200 md:hidden",
            fabHidden && "pointer-events-none translate-y-4 opacity-0",
          )}
          aria-hidden={fabHidden || undefined}
        >
          <button
            type="button"
            aria-label="빠른 기록"
            tabIndex={fabHidden ? -1 : undefined}
            onClick={() => setQuickOpen(true)}
            className="flex size-12 items-center justify-center rounded-full card-soft text-ink transition-transform active:scale-[0.94]"
          >
            <Plus strokeWidth={1.75} className="size-[22px]" />
          </button>
          <button
            type="button"
            aria-label="AI 비서"
            tabIndex={fabHidden ? -1 : undefined}
            onClick={() => setAssistantOpen(true)}
            className="flex h-12 items-center gap-2 rounded-full bg-gradient-brand pr-5 pl-4 text-[14px] font-semibold text-white shadow-brand transition-transform active:scale-[0.96]"
          >
            <Bot strokeWidth={1.75} className="size-5" />
            AI 비서
          </button>
        </div>
        <BottomTabBar onMore={() => setMoreOpen(true)} />
        <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} onSettings={() => setSettingsOpen(true)} onGuide={openGuide} />
        <QuickAddSheet open={quickOpen} onOpenChange={setQuickOpen} />
        <AssistantSheet open={assistantOpen} onOpenChange={setAssistantOpen} incoming={incoming} onIncomingHandled={clearIncoming} />
        <GuideSheet open={guideOpen} onOpenChange={setGuideOpen} onTryExample={openAssistantWith} />
        <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
      </div>
    </ShellActionsContext.Provider>
  );
}
