"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Award,
  Baby,
  CalendarClock,
  Check,
  ChevronDown,
  Clock3,
  CreditCard,
  FileClock,
  Inbox,
  Layers,
  PiggyBank,
  Plane,
  RefreshCw,
  Repeat,
  Sparkles,
  Sprout,
  Ticket,
  TrendingUp,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common";
import { executeAction } from "@/lib/actions";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { Suggestion, SuggestionSource } from "@/types";
import { keepParens } from "@/lib/text";

const SOURCE_META: Record<SuggestionSource, { icon: LucideIcon; label: string }> = {
  conflict: { icon: AlertTriangle, label: "일정 충돌" },
  cashflow: { icon: TrendingUp, label: "목돈 지출" },
  context: { icon: Layers, label: "교차 제안" },
  care: { icon: Repeat, label: "주기 관리" },
  family: { icon: CalendarClock, label: "가족 일정" },
  baby: { icon: Baby, label: "육아" },
  trip: { icon: Plane, label: "여행" },
  reward: { icon: Award, label: "포인트·등급" },
  subscription: { icon: CreditCard, label: "구독" },
  renewal: { icon: FileClock, label: "약정·갱신" },
  budget: { icon: PiggyBank, label: "예산" },
  hobby: { icon: Sprout, label: "성장·취미" },
  benefit: { icon: Ticket, label: "카드·혜택" },
};

const SEVERITY_META = {
  high: { label: "지금 챙기기", className: "text-bad", dot: "bg-bad" },
  mid: { label: "이번 주", className: "text-warn", dot: "bg-warn" },
  low: { label: "참고", className: "text-ink-3", dot: "bg-ink-3" },
} as const;

/** 실행 · 완료 · 미루기 동작 — 일반 카드와 충돌 카드가 공유 */
function useSuggestionActions(s: Suggestion) {
  const router = useRouter();
  const { completeCare, upsert, dismissSuggestion, snoozeSuggestion, unhideSuggestion, setMilestone, patch, today } = useLife();

  const execute = async () => {
    const { copied, opened } = await executeAction(s.action, (href) => router.push(href));
    const parts: string[] = [];
    if (copied) parts.push("문구를 복사했어요");
    if (opened === "url") parts.push("새 탭에서 열었어요");
    if (opened === "phone") parts.push("전화 앱을 열었어요");
    if (opened === "href") parts.push("관련 화면으로 이동했어요");
    toast.success(parts.join(" · ") || "실행했어요", {
      description: copied ? "붙여넣기만 하면 바로 보낼 수 있어요." : undefined,
    });
  };

  const complete = () => {
    if (s.completable === "care") {
      const before = completeCare(s.refId);
      toast.success("오늘 완료로 기록했어요", {
        description: "주기가 오늘부터 다시 시작돼요.",
        action: before ? { label: "되돌리기", onClick: () => upsert("careItems", before) } : undefined,
      });
    } else if (s.completable === "gifticon") {
      patch("gifticons", s.refId, (g) => ({ ...g, used: true, usedAt: today }));
      toast.success("기프티콘을 사용 완료로 표시했어요", {
        action: { label: "되돌리기", onClick: () => patch("gifticons", s.refId, (g) => ({ ...g, used: false, usedAt: undefined })) },
      });
    } else if (s.completable === "milestone") {
      const before = setMilestone(s.refId, { done: true, doneAt: today });
      toast.success("육아 일정을 완료로 기록했어요", {
        action: { label: "되돌리기", onClick: () => setMilestone(s.refId, before ?? { done: false, doneAt: undefined }) },
      });
    } else {
      dismissSuggestion(s.key);
      toast.success(s.source === "conflict" ? "확인했어요. 이 충돌은 다시 알리지 않을게요" : "완료 처리했어요", {
        action: { label: "되돌리기", onClick: () => unhideSuggestion(s.key) },
      });
    }
  };

  const snooze = (days = 7) => {
    snoozeSuggestion(s.key, days);
    toast(days === 7 ? "다음 주에 다시 알려드릴게요" : `${days}일 뒤에 다시 알려드릴게요`, {
      action: { label: "되돌리기", onClick: () => unhideSuggestion(s.key) },
    });
  };

  return { execute, complete, snooze };
}

function SuggestionCard({ s, primary = false }: { s: Suggestion; primary?: boolean }) {
  const { execute, complete, snooze } = useSuggestionActions(s);
  const src = SOURCE_META[s.source];
  const sev = SEVERITY_META[s.severity];
  const cross = s.source === "cashflow" || s.source === "context";

  return (
    <article className="flex min-w-0 flex-col rounded-2xl card-soft p-4 md:p-5">
      <div className="mb-2 flex items-center gap-2 text-[13px]">
        <span className="flex items-center gap-1.5 font-semibold">
          <span className={cn("size-1.5 rounded-full", sev.dot)} aria-hidden />
          <span className={sev.className}>{sev.label}</span>
        </span>
        <span className="text-line">|</span>
        <span className={cn("flex items-center gap-1", cross ? "font-medium text-ink-2" : "text-ink-3")}>
          <src.icon strokeWidth={1.75} className="size-3.5" />
          {src.label}
        </span>
      </div>
      <h3 className="text-[17px] leading-snug font-bold text-ink tabular-nums">{keepParens(s.title)}</h3>
      <p className="mt-1 text-[15px] leading-relaxed text-ink-2 tabular-nums">{keepParens(s.body)}</p>
      <div className="mt-auto pt-4">
        <p className="mb-2 flex items-center gap-1.5 text-[13px] text-ink-3">
          <Zap strokeWidth={1.75} className="size-3.5 shrink-0" />
          <span className="truncate">{s.actionLabel}</span>
        </p>
        <Button variant={primary ? "default" : "secondary"} className="w-full" onClick={execute}>
          실행하기
        </Button>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={complete}>
            <Check strokeWidth={1.75} />
            {s.completable === "gifticon" ? "사용 완료" : "완료 처리"}
          </Button>
          <Button variant="ghost" className="text-ink-2" onClick={() => snooze(7)}>
            <Clock3 strokeWidth={1.75} />
            다음 주로 미루기
          </Button>
        </div>
      </div>
    </article>
  );
}

/** 교차 인지 엔진: 일정 충돌 경고 (최상단 고정) */
function ConflictCard({ s }: { s: Suggestion }) {
  const { execute, complete, snooze } = useSuggestionActions(s);
  const high = s.severity === "high";
  return (
    <article
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-2xl border p-4 md:flex-row md:items-center md:gap-4 md:p-5",
        high ? "border-bad/30 bg-bad-soft" : "border-warn/30 bg-warn-soft",
      )}
    >
      <div className="flex min-w-0 flex-1 gap-3">
        <span className={cn("mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface", high ? "text-bad" : "text-warn")}>
          <AlertTriangle strokeWidth={1.75} className="size-5" />
        </span>
        <div className="min-w-0">
          <p className={cn("text-[13px] font-semibold", high ? "text-bad" : "text-warn")}>일정 충돌 · {high ? "조정 필요" : "확인 필요"}</p>
          <h3 className="mt-0.5 text-[16px] leading-snug font-bold text-ink tabular-nums">{keepParens(s.title)}</h3>
          <p className="mt-1 text-[14px] leading-relaxed text-ink-2 tabular-nums">{keepParens(s.body)}</p>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-3 gap-2 md:flex md:flex-col md:gap-1.5">
        <Button size="sm" className="md:w-32" onClick={execute}>
          {s.actionLabel.length <= 8 ? s.actionLabel : "일정 조정"}
        </Button>
        <Button size="sm" variant="outline" className="bg-surface md:w-32" onClick={complete}>
          확인했어요
        </Button>
        <Button size="sm" variant="ghost" className="text-ink-2 md:w-32" onClick={() => snooze(3)}>
          3일 뒤
        </Button>
      </div>
    </article>
  );
}

/** 홈용 한 줄 제안: 제목 · 한 줄 설명 · 작은 버튼 3개 */
function CompactRow({ s }: { s: Suggestion }) {
  const { execute, complete, snooze } = useSuggestionActions(s);
  const conflict = s.source === "conflict";
  const sev = SEVERITY_META[s.severity];
  return (
    <li className="border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex items-start gap-2">
        {conflict ? (
          <AlertTriangle strokeWidth={1.75} className={cn("mt-0.5 size-4 shrink-0", s.severity === "high" ? "text-bad" : "text-warn")} aria-label="일정 충돌" />
        ) : (
          <span className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", sev.dot)} aria-hidden />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-[14px] leading-snug font-semibold text-ink tabular-nums">{keepParens(s.title)}</h3>
          <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-ink-3 tabular-nums">{keepParens(s.body)}</p>
        </div>
      </div>
      <div className="mt-2 flex gap-1.5 pl-6">
        <Button size="sm" variant="secondary" onClick={execute}>
          {conflict ? "일정 조정" : "실행하기"}
        </Button>
        <Button size="sm" variant="ghost" className="text-ink-2" onClick={complete}>
          <Check strokeWidth={1.75} />
          {conflict ? "확인" : s.completable === "gifticon" ? "사용 완료" : "완료"}
        </Button>
        <Button size="sm" variant="ghost" className="text-ink-3" onClick={() => snooze(conflict ? 3 : 7)}>
          <Clock3 strokeWidth={1.75} />
          {conflict ? "3일 뒤" : "다음 주"}
        </Button>
      </div>
    </li>
  );
}

const COMPACT_PREVIEW = 2;

/** 홈: 충돌 먼저, 2개만 보이고 나머지는 펼쳐서 */
function CompactInbox() {
  const { suggestions, briefing, refreshBriefing } = useLife();
  const loading = briefing.status === "loading";
  const [expanded, setExpanded] = useState(false);
  if (loading && !briefing.response) return null;
  if (!suggestions.length) return null;
  const ordered = [...suggestions.filter((x) => x.source === "conflict"), ...suggestions.filter((x) => x.source !== "conflict")];
  const visible = expanded ? ordered : ordered.slice(0, COMPACT_PREVIEW);
  return (
    <section aria-labelledby="inbox-title" className="rounded-2xl card-soft p-4 md:p-5">
      <div className="mb-3 flex min-h-11 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles strokeWidth={1.75} className="size-4 shrink-0 text-brand" />
          <h2 id="inbox-title" className="text-[15px] font-bold text-ink">
            챙겨볼 것
          </h2>
          <span className="text-[13px] text-ink-3 tabular-nums">{suggestions.length}</span>
        </div>
        <Button variant="ghost" size="icon" className="text-ink-3" onClick={() => void refreshBriefing()} disabled={loading} aria-label="AI 브리핑 새로고침">
          <RefreshCw strokeWidth={1.75} className={cn(loading && "animate-spin")} />
        </Button>
      </div>
      <ul>
        {visible.map((x) => (
          <CompactRow key={x.key} s={x} />
        ))}
      </ul>
      {ordered.length > COMPACT_PREVIEW ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 flex min-h-11 w-full items-center justify-center gap-1 text-[13px] font-medium text-ink-3 tabular-nums"
        >
          {expanded ? "접기" : ordered.length - COMPACT_PREVIEW + "개 더 보기"}
          <ChevronDown strokeWidth={1.75} className={cn("size-4 transition-transform", expanded && "rotate-180")} />
        </button>
      ) : null}
    </section>
  );
}

function InboxSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2].map((i) => (
        <div key={i} className={cn("rounded-2xl card-soft p-4 md:p-5", i === 2 && "hidden lg:block")}>
          <Skeleton className="mb-3 h-3.5 w-24 rounded" />
          <Skeleton className="mb-2 h-5 w-3/4 rounded" />
          <Skeleton className="mb-1.5 h-4 w-full rounded" />
          <Skeleton className="h-4 w-2/3 rounded" />
          <Skeleton className="mt-5 h-11 w-full rounded-xl" />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Skeleton className="h-11 rounded-xl" />
            <Skeleton className="h-11 rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ProactiveInbox({ compact = false }: { compact?: boolean }) {
  if (compact) return <CompactInbox />;
  return <FullInbox />;
}

function FullInbox() {
  const { suggestions, headline, briefing, refreshBriefing } = useLife();
  const loading = briefing.status === "loading";
  const firstLoad = loading && !briefing.response;
  const [expanded, setExpanded] = useState(false);
  const conflicts = suggestions.filter((s) => s.source === "conflict");
  const rest = suggestions.filter((s) => s.source !== "conflict");
  const PREVIEW = 3;
  const visible = expanded ? rest : rest.slice(0, PREVIEW);
  const aiStatus = briefing.status === "error" ? "offline" : briefing.response?.aiStatus;

  const onRefresh = async () => {
    const res = await refreshBriefing();
    if (res) {
      toast.success(res.aiStatus === "gemini" ? "Gemini가 브리핑을 새로 정리했어요" : "최신 데이터로 브리핑을 새로 만들었어요", {
        description: res.aiStatus === "gemini-error" ? "Gemini 호출에 실패해 규칙 기반으로 만들었어요." : undefined,
      });
    } else {
      toast.error("서버에 연결하지 못해 기기에서 브리핑을 만들었어요");
    }
  };

  return (
    <section aria-labelledby="inbox-title" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles strokeWidth={1.75} className="size-[18px] shrink-0 text-brand" />
          <h2 id="inbox-title" className="text-[17px] font-bold text-ink">
            AI 제안함
          </h2>
          {!firstLoad ? <span className="text-sm text-ink-3 tabular-nums">{suggestions.length}</span> : null}
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading} aria-label="AI 브리핑 새로고침">
          <RefreshCw strokeWidth={1.75} className={cn(loading && "animate-spin")} />
          <span className="hidden sm:inline">AI 브리핑</span> 새로고침
        </Button>
      </div>

      {!firstLoad ? (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] text-ink-2 tabular-nums">
          <span>{headline}</span>
          {aiStatus ? (
            <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-ink-3">
              {aiStatus === "gemini" ? "Gemini" : aiStatus === "gemini-error" ? "규칙 기반 · Gemini 실패" : aiStatus === "offline" ? "기기 계산" : "규칙 기반"}
            </span>
          ) : null}
        </p>
      ) : null}

      {firstLoad ? (
        <InboxSkeleton />
      ) : suggestions.length === 0 ? (
        <div className="rounded-2xl card-soft">
          <EmptyState icon={Inbox} title="지금은 챙길 게 없어요" description="주기가 다가오거나 일정이 겹치면 먼저 알려드릴게요." />
        </div>
      ) : (
        <>
          {conflicts.length ? (
            <div className="space-y-2" aria-label="일정 충돌 경고">
              {conflicts.map((s) => (
                <ConflictCard key={s.key} s={s} />
              ))}
            </div>
          ) : null}
          {rest.length ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
              {visible.map((s, i) => (
                <SuggestionCard key={s.key} s={s} primary={i === 0 && conflicts.length === 0} />
              ))}
            </div>
          ) : null}
          {rest.length > PREVIEW ? (
            <Button variant="outline" className="w-full bg-surface" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
              {expanded ? "접기" : <span className="tabular-nums">제안 {rest.length - PREVIEW}개 더 보기</span>}
              <ChevronDown strokeWidth={1.75} className={cn("transition-transform", expanded && "rotate-180")} />
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}
