"use client";

import { useState } from "react";
import Link from "next/link";
import { Baby, BookOpen, CalendarDays, Check, ChevronRight, Database, Plane, Sprout, Sun, Wallet, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, Page, PageHeader, PageSkeleton, ProgressBar } from "@/components/common";
import { CompleteTodayButton } from "@/components/care/care-shared";
import { ProactiveInbox } from "@/components/home/proactive-inbox";
import { MailFeed } from "@/components/mail/mail-feed";
import { useShellActions } from "@/components/shell-actions";
import { markGuideSeen, useGuideSeen } from "@/lib/guide-seen";
import { agendaWithin, type TimelineSource } from "@/lib/cross-domain";
import { budgetStatus, careInfo, habitWeekCount, openTodos, sortCareByUrgency, upcomingFamilyEvents, upcomingTrips } from "@/lib/domain";
import { ageLabel, pregnancyWeek } from "@/lib/family";
import { dDay, diffDays, formatMD, greeting } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn, formatWon, formatWonCompact } from "@/lib/utils";

/* ───────── 샘플 데이터 안내 ───────── */

function SampleBanner() {
  const { data, hideSampleBanner, resetToEmpty } = useLife();
  if (!data.meta.sample || data.meta.sampleBannerHidden) return null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl card-soft p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <Database strokeWidth={1.75} className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">지금 보이는 건 샘플 데이터예요</p>
          <p className="mt-0.5 text-[13px] text-ink-3">둘러본 뒤 빈 상태로 시작하거나, 샘플을 고쳐가며 써도 돼요. 설정에서 언제든 바꿀 수 있어요.</p>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Button
          variant="outline"
          onClick={async () => {
            await resetToEmpty();
            toast.success("빈 상태로 시작해요", { description: "+ 빠른 기록이나 각 탭의 추가 버튼으로 채워보세요." });
          }}
        >
          빈 상태로 시작
        </Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="안내 닫기"
          className="text-ink-3"
          onClick={() => {
            hideSampleBanner();
            toast("안내를 숨겼어요", { description: "설정 > 데이터에서 언제든 초기화할 수 있어요." });
          }}
        >
          <X strokeWidth={1.75} className="size-[18px]" />
        </Button>
      </div>
    </div>
  );
}

/* ───────── 처음 쓰는 사람에게 설명서 안내 (한 번 열거나 닫으면 이 기기에서 다시 안 보임) ───────── */

function GuideWelcome() {
  const seen = useGuideSeen();
  const { openGuide } = useShellActions();
  if (seen) return null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl card-soft p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-brand text-white">
          <BookOpen strokeWidth={1.75} className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">처음이세요? 3분이면 다 알 수 있어요</p>
          <p className="mt-0.5 text-[13px] text-ink-3">무엇을 할 수 있는지, 말 한마디로 기록하는 법, 휴대폰 알림 설정까지 정리했어요.</p>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] gap-2">
        <Button onClick={openGuide}>사용 설명서 보기</Button>
        <Button
          variant="ghost"
          size="icon"
          aria-label="안내 닫기"
          className="text-ink-3"
          onClick={() => {
            markGuideSeen();
            toast("안내를 숨겼어요", { description: "설정이나 [전체]에서 언제든 다시 볼 수 있어요." });
          }}
        >
          <X strokeWidth={1.75} className="size-[18px]" />
        </Button>
      </div>
    </div>
  );
}

/* ───────── 오늘 할 일: 오늘 일정 · 영양제 · 루틴 · 습관 · 때가 된 관리 ───────── */

function CheckRow({ checked, label, meta, onToggle }: { checked: boolean; label: string; meta?: string; onToggle: () => void }) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        onClick={onToggle}
        className="flex min-h-11 w-full items-center gap-3 rounded-lg text-left transition-transform active:scale-[0.99]"
      >
        <span className={cn("flex size-[22px] shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors", checked ? "border-good bg-good text-white" : "border-input")}>
          {checked ? <Check strokeWidth={2.5} className="size-3" /> : null}
        </span>
        <span className={cn("min-w-0 flex-1 truncate text-[14px]", checked ? "text-ink-3 line-through decoration-ink-3/40" : "font-medium text-ink")}>{label}</span>
        {meta ? <span className="shrink-0 text-[12px] text-ink-3">{meta}</span> : null}
      </button>
    </li>
  );
}

const TODAY_PREVIEW = 6;

function TodayCard() {
  const { data, today, toggleRoutine, toggleHabit, toggleEventDone } = useLife();
  const [expanded, setExpanded] = useState(false);
  // 할 일은 아래 체크 목록에 (일정 줄에는 약속만)
  const todoIds = new Set(data.familyEvents.filter((e) => e.category === "todo").map((e) => e.id));
  const events = agendaWithin(data, today, 0).filter((e) => e.date === today && !(e.source === "family" && todoIds.has(e.key.split(":")[1])));
  // 오늘까지의 안 한 할 일(밀린 것 포함) + 오늘 끝낸 할 일
  const todos = [...openTodos(data.familyEvents).filter((e) => e.date <= today), ...data.familyEvents.filter((e) => e.category === "todo" && e.done && e.doneAt === today)];
  // 때가 된 관리 3개 + 오늘 끝낸 것(완료로 남겨 보여준다)
  const care = [
    ...sortCareByUrgency(data.careItems, today).filter((c) => c.lastDoneAt !== today && careInfo(c, today).status !== "ok").slice(0, 3),
    ...data.careItems.filter((c) => c.lastDoneAt === today),
  ].slice(0, 5);
  // 처음 열었을 때 이미 한 것만 아래로 — 지금 체크한 항목이 자리를 옮겨 사라지지 않게
  const [doneAtOpen] = useState(
    () =>
      new Set([
        ...data.routines.filter((r) => r.log.includes(today)).map((r) => r.id),
        ...data.habits.filter((h) => h.checkIns.includes(today)).map((h) => h.id),
        ...data.familyEvents.filter((e) => e.done).map((e) => e.id),
      ]),
  );
  // 이번 주 목표를 이미 채운 습관은 오늘 목록에서 뺀다 (오늘 체크한 건 남겨서 완료로 보인다)
  const habits = data.habits.filter((h) => h.checkIns.includes(today) || habitWeekCount(h, today) < h.weeklyTarget);
  type Row = { key: string; done: boolean; node: React.ReactNode };
  const checks: Row[] = [
    ...todos.map((e) => {
      const done = !!e.done;
      const late = diffDays(e.date, today);
      return {
        key: e.id,
        done,
        node: (
          <CheckRow
            key={e.id}
            checked={done}
            label={e.title}
            meta={!done && late > 0 ? late + "일 지남" : "할 일"}
            onToggle={() => {
              if (toggleEventDone(e.id)) toast.success("'" + e.title + "' 완료", { action: { label: "되돌리기", onClick: () => toggleEventDone(e.id) } });
            }}
          />
        ),
      };
    }),
    ...data.routines.map((r) => {
      const done = r.log.includes(today);
      return {
        key: r.id,
        done,
        node: (
          <CheckRow
            key={r.id}
            checked={done}
            label={r.dose ? r.name + " " + r.dose : r.name}
            meta={r.kind === "supplement" ? "영양제" : "루틴"}
            onToggle={() => {
              if (toggleRoutine(r.id)) toast.success(r.name + " 완료");
            }}
          />
        ),
      };
    }),
    ...habits.map((h) => {
      const done = h.checkIns.includes(today);
      return {
        key: h.id,
        done,
        node: (
          <CheckRow
            key={h.id}
            checked={done}
            label={h.title}
            meta={"습관 " + Math.min(habitWeekCount(h, today), h.weeklyTarget) + "/" + h.weeklyTarget}
            onToggle={() => {
              if (toggleHabit(h.id)) toast.success(h.title + " 체크인");
            }}
          />
        ),
      };
    }),
  ];
  // 아직 안 한 것부터 (처음 열었을 때 기준)
  const ordered = [...checks.filter((c) => !doneAtOpen.has(c.key)), ...checks.filter((c) => doneAtOpen.has(c.key))];
  const shown = expanded ? ordered : ordered.slice(0, TODAY_PREVIEW);
  const doneCount = checks.filter((c) => c.done).length + care.filter((c) => c.lastDoneAt === today).length;
  const total = checks.length + care.length;
  const empty = !events.length && !total;
  return (
    <Card>
      <CardTitle icon={Sun} title="오늘" meta={total ? <span className="tabular-nums">{doneCount}/{total} 완료</span> : undefined} />
      {empty ? (
        <p className="pb-1 text-[14px] text-ink-3">오늘은 챙길 일이 없어요. 편하게 보내세요.</p>
      ) : (
        <div className="space-y-3">
          {events.length ? (
            <ul className="space-y-1" aria-label="오늘 일정">
              {events.map((e) => (
                <li key={e.key}>
                  <Link href={e.href} className="flex min-h-11 items-center gap-3 rounded-lg bg-surface-2 px-3 transition-transform active:scale-[0.99]">
                    <span className="w-11 shrink-0 text-[13px] font-semibold text-ink-2 tabular-nums">{e.time ?? "하루"}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{e.title}</span>
                    <span className="shrink-0 text-[12px] text-ink-3">{e.label}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {care.length ? (
            <ul aria-label="때가 된 관리">
              {care.map((item) => {
                const info = careInfo(item, today);
                const doneToday = item.lastDoneAt === today;
                return (
                  <li key={item.id} className="flex min-h-11 items-center gap-3">
                    <span className={cn("size-1.5 shrink-0 rounded-full", doneToday ? "bg-good" : info.status === "overdue" ? "bg-bad" : "bg-warn")} aria-hidden />
                    <span className={cn("min-w-0 flex-1 truncate text-[14px]", doneToday ? "text-ink-3" : "font-medium text-ink")}>
                      {item.name}
                      {!doneToday ? (
                        <span className="ml-1.5 text-[12px] font-normal text-ink-3 tabular-nums">{info.remaining < 0 ? -info.remaining + "일 지남" : info.remaining === 0 ? "오늘" : info.remaining + "일 남음"}</span>
                      ) : null}
                    </span>
                    <CompleteTodayButton item={item} today={today} size="sm" className="shrink-0" />
                  </li>
                );
              })}
            </ul>
          ) : null}
          {shown.length ? <ul aria-label="오늘 체크할 것">{shown.map((r) => r.node)}</ul> : null}
          {ordered.length > TODAY_PREVIEW ? (
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
              className="flex min-h-11 w-full items-center justify-center gap-1 text-[13px] font-medium text-ink-3 tabular-nums"
            >
              {expanded ? "접기" : ordered.length - TODAY_PREVIEW + "개 더 보기"}
              <ChevronRight strokeWidth={1.75} className={cn("size-4 transition-transform", expanded ? "-rotate-90" : "rotate-90")} />
            </button>
          ) : null}
        </div>
      )}
    </Card>
  );
}

/* ───────── 한눈에: 작은 요약 4칸 ───────── */

function Tile({ href, icon: Icon, label, value, sub, children }: { href: string; icon: LucideIcon; label: string; value: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <Link href={href} className="flex min-w-0 flex-col rounded-2xl card-soft p-4 transition-transform active:scale-[0.98]">
      <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-3">
        <Icon strokeWidth={1.75} className="size-3.5 shrink-0" />
        <span className="truncate">{label}</span>
      </span>
      <span className="mt-1.5 truncate text-[17px] font-bold tracking-tight text-ink tabular-nums md:text-[19px]">{value}</span>
      {sub ? <span className="mt-0.5 truncate text-[12px] text-ink-3 tabular-nums">{sub}</span> : null}
      {children}
    </Link>
  );
}

function SummaryTiles() {
  const { data, today } = useLife();
  const b = budgetStatus(data, today);
  const over = b.ratio > b.monthProgress + 0.05;
  const trip = upcomingTrips(data.trips, today)[0];
  const done = data.habits.reduce((s, h) => s + Math.min(habitWeekCount(h, today), h.weeklyTarget), 0);
  const target = data.habits.reduce((s, h) => s + h.weeklyTarget, 0);
  let family: { label: string; icon: LucideIcon; value: string; sub?: string };
  if (data.child) {
    const pw = !data.child.birthDate ? pregnancyWeek(data.child.dueDate, today) : null;
    family = {
      label: data.child.name,
      icon: Baby,
      value: pw ? pw.week + "주 " + pw.day + "일" : ageLabel(data.child, today).split(" · ")[0],
      sub: pw ? "출산까지 " + dDay(data.child.dueDate, today) : undefined,
    };
  } else {
    const ev = upcomingFamilyEvents(data.familyEvents, today)[0];
    family = { label: "가족 일정", icon: CalendarDays, value: ev ? dDay(ev.date, today) : "없음", sub: ev?.ev.title };
  }
  return (
    <div className="grid grid-cols-2 gap-2.5 md:gap-3 lg:grid-cols-4">
      <Tile href="/finance" icon={Wallet} label="이번 달 지출" value={formatWon(b.spent)}>
        <ProgressBar value={b.ratio} tone={b.ratio >= 1 ? "bad" : over ? "warn" : "brand"} marker={b.monthProgress} className="mt-2 h-1.5" label="예산 대비 지출" />
        <span className="mt-1.5 truncate text-[12px] text-ink-3 tabular-nums">
          {formatWonCompact(b.budget)} 중 {Math.round(b.ratio * 100)}%
        </span>
      </Tile>
      <Tile href="/family" icon={family.icon} label={family.label} value={family.value} sub={family.sub} />
      <Tile href="/travel" icon={Plane} label="다가오는 여행" value={trip ? (trip.startDate <= today ? "여행 중" : dDay(trip.startDate, today)) : "없음"} sub={trip?.title} />
      <Tile href="/growth" icon={Sprout} label="이번 주 꾸준함" value={target ? done + "/" + target + "회" : "-"} sub={target ? undefined : "습관을 추가해보세요"}>
        {target ? <ProgressBar value={done / target} tone={done >= target ? "good" : "brand"} className="mt-2 h-1.5" label="주간 체크인 달성률" /> : null}
      </Tile>
    </div>
  );
}

/* ───────── 이번 주 일정 (오늘 것은 위 '오늘'에) ───────── */

const AGENDA_DOT: Record<TimelineSource, string> = {
  trip: "bg-brand",
  family: "bg-warn",
  baby: "bg-good",
  care: "bg-ink-3",
  hobby: "bg-ink-3",
};
const WEEK_PREVIEW = 4;

function WeekAgenda() {
  const { data, today } = useLife();
  const all = agendaWithin(data, today, 7).filter((e) => e.date > today);
  const list = all.slice(0, WEEK_PREVIEW);
  return (
    <Card>
      <CardTitle
        icon={CalendarDays}
        title="이번 주"
        meta={all.length ? all.length + "건" : undefined}
        action={
          <Link href="/family" className="flex h-11 items-center gap-0.5 px-1 text-[13px] font-medium text-ink-3 hover:text-ink">
            전체 <ChevronRight strokeWidth={1.75} className="size-4" />
          </Link>
        }
      />
      {list.length === 0 ? (
        <p className="pb-1 text-[14px] text-ink-3">7일 안에 예정된 일정이 없어요.</p>
      ) : (
        <ul>
          {list.map((e) => (
            <li key={e.key}>
              <Link href={e.href} className="flex min-h-11 items-center gap-3 rounded-lg transition-transform active:scale-[0.99]">
                <span className="w-10 shrink-0 text-[13px] font-semibold text-ink tabular-nums">{dDay(e.date, today)}</span>
                <span className="min-w-0 flex-1 py-1">
                  <span className="block truncate text-[14px] text-ink">{e.title}</span>
                  <span className="flex items-center gap-1.5 text-[12px] text-ink-3 tabular-nums">
                    <span className={cn("size-1.5 shrink-0 rounded-full", AGENDA_DOT[e.source])} aria-hidden />
                    {formatMD(e.date)}
                    {e.time ? " " + e.time : ""}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {all.length > list.length ? <p className="mt-1 text-center text-[12px] text-ink-3 tabular-nums">외 {all.length - list.length}건</p> : null}
    </Card>
  );
}

export function HomeView() {
  const { ready, today, hour } = useLife();
  if (!ready) return <PageSkeleton title="오늘" />;
  return (
    <Page>
      <PageHeader title={greeting(hour)} subtitle={<span className="tabular-nums">{formatMD(today)}</span>} />
      <GuideWelcome />
      <SampleBanner />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <TodayCard />
          <MailFeed />
          <ProactiveInbox compact />
        </div>
        <div className="space-y-4">
          <WeekAgenda />
        </div>
      </div>
      <SummaryTiles />
    </Page>
  );
}
