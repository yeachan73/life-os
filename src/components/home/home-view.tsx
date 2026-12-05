"use client";

import Link from "next/link";
import { ArrowUpRight, Baby, BookOpen, CalendarDays, ChevronRight, Database, Plane, Repeat, Sprout, Wallet, X, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, Page, PageHeader, PageSkeleton, ProgressBar, StatusBadge, careTone, EmptyState } from "@/components/common";
import { CompleteTodayButton } from "@/components/care/care-shared";
import { ProactiveInbox } from "@/components/home/proactive-inbox";
import { useShellActions } from "@/components/shell-actions";
import { markGuideSeen, useGuideSeen } from "@/lib/guide-seen";
import { agendaWithin, type TimelineSource } from "@/lib/cross-domain";
import { budgetStatus, careInfo, habitWeekCount, sortCareByUrgency, tripLength, upcomingFamilyEvents, upcomingTrips } from "@/lib/domain";
import { ageLabel, buildMilestones, nextMilestones, pregnancyWeek } from "@/lib/family";
import { dDay, formatMD, greeting } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn, formatWon, formatWonCompact } from "@/lib/utils";

/* ───────── 샘플 데이터 안내 ───────── */

function SampleBanner() {
  const { data, hideSampleBanner, resetToEmpty } = useLife();
  if (!data.meta.sample || data.meta.sampleBannerHidden) return null;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <Database strokeWidth={1.75} className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">지금 보이는 건 샘플 데이터예요</p>
          <p className="mt-0.5 text-[13px] text-ink-3">둘러본 뒤 빈 상태로 시작하거나, 샘플을 고쳐가며 써도 돼요. 설정에서 언제든 바꿀 수 있어요.</p>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-[1fr_auto] gap-2">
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
    <div className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-ink text-background">
          <BookOpen strokeWidth={1.75} className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">처음이세요? 3분이면 다 알 수 있어요</p>
          <p className="mt-0.5 text-[13px] text-ink-3">무엇을 할 수 있는지, 말 한마디로 기록하는 법, 휴대폰 알림 설정까지 정리했어요.</p>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-[1fr_auto] gap-2">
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

/* ───────── 요약 타일 ───────── */

function Tile({ href, icon: Icon, label, children }: { href: string; icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="group flex min-w-0 flex-col rounded-2xl border border-line bg-surface p-4 transition-transform active:scale-[0.98] md:p-5">
      <span className="flex items-center justify-between">
        <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-3 md:text-sm">
          <Icon strokeWidth={1.75} className="size-4 shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <ChevronRight strokeWidth={1.75} className="size-4 shrink-0 text-ink-3 transition-transform group-hover:translate-x-0.5" />
      </span>
      {children}
    </Link>
  );
}

function SpendTile() {
  const { data, today } = useLife();
  const b = budgetStatus(data, today);
  const over = b.ratio > b.monthProgress + 0.05;
  return (
    <Tile href="/finance" icon={Wallet} label="이번 달 지출">
      <p className="mt-2 truncate text-xl font-bold tracking-tight text-ink tabular-nums md:text-[24px]">{formatWon(b.spent)}</p>
      <ProgressBar value={b.ratio} tone={b.ratio >= 1 ? "bad" : over ? "warn" : "brand"} marker={b.monthProgress} className="mt-3" label="예산 대비 지출" />
      <p className="mt-2 truncate text-[13px] text-ink-3 tabular-nums">
        {formatWonCompact(b.budget)} 중 <span className={cn("font-semibold", over ? "text-warn" : "text-ink-2")}>{Math.round(b.ratio * 100)}%</span>
      </p>
    </Tile>
  );
}

function FamilyTile() {
  const { data, today } = useLife();
  if (data.child) {
    const pw = !data.child.birthDate ? pregnancyWeek(data.child.dueDate, today) : null;
    const next = nextMilestones(buildMilestones(data.child, data.milestones, today), today, 1)[0];
    return (
      <Tile href="/family" icon={Baby} label={data.child.name}>
        <p className="mt-2 truncate text-xl font-bold tracking-tight text-ink tabular-nums md:text-[24px]">
          {pw ? `${pw.week}주 ${pw.day}일` : ageLabel(data.child, today).split(" · ")[0]}
        </p>
        <p className="mt-1 truncate text-[13px] text-ink-3 tabular-nums">{pw ? `출산까지 ${dDay(data.child.dueDate, today)}` : ageLabel(data.child, today)}</p>
        {next ? <p className="mt-0.5 truncate text-[13px] text-ink-2 tabular-nums">다음 · {next.title} {dDay(next.effectiveDate, today)}</p> : null}
      </Tile>
    );
  }
  const ev = upcomingFamilyEvents(data.familyEvents, today)[0];
  return (
    <Tile href="/family" icon={CalendarDays} label="가족 일정">
      {ev ? (
        <>
          <p className="mt-2 text-xl font-bold tracking-tight text-ink tabular-nums md:text-[24px]">{dDay(ev.date, today)}</p>
          <p className="mt-1 truncate text-[13px] text-ink-2">{ev.ev.title}</p>
        </>
      ) : (
        <p className="mt-2 text-[14px] text-ink-3">예정된 일정이 없어요</p>
      )}
    </Tile>
  );
}

function TripTile() {
  const { data, today } = useLife();
  const trip = upcomingTrips(data.trips, today)[0];
  return (
    <Tile href="/travel" icon={Plane} label="다가오는 여행">
      {trip ? (
        <>
          <p className="mt-2 text-xl font-bold tracking-tight text-ink tabular-nums md:text-[24px]">{trip.startDate <= today ? "여행 중" : dDay(trip.startDate, today)}</p>
          <p className="mt-1 truncate text-[13px] text-ink-2">{trip.title}</p>
          <p className="mt-0.5 truncate text-[13px] text-ink-3 tabular-nums">
            {formatMD(trip.startDate, false)} · {tripLength(trip)}
          </p>
        </>
      ) : (
        <p className="mt-2 text-[14px] text-ink-3">예정된 여행이 없어요</p>
      )}
    </Tile>
  );
}

function GrowthTile() {
  const { data, today } = useLife();
  const done = data.habits.reduce((s, h) => s + Math.min(habitWeekCount(h, today), h.weeklyTarget), 0);
  const target = data.habits.reduce((s, h) => s + h.weeklyTarget, 0);
  const todayDone = data.habits.filter((h) => h.checkIns.includes(today)).length;
  return (
    <Tile href="/growth" icon={Sprout} label="이번 주 꾸준함">
      {target ? (
        <>
          <p className="mt-2 text-xl font-bold tracking-tight text-ink tabular-nums md:text-[24px]">
            {done}
            <span className="text-[15px] font-medium text-ink-3">/{target}회</span>
          </p>
          <ProgressBar value={done / target} tone={done >= target ? "good" : "brand"} className="mt-3" label="주간 체크인 달성률" />
          <p className="mt-2 truncate text-[13px] text-ink-3 tabular-nums">오늘 체크인 {todayDone}/{data.habits.length}</p>
        </>
      ) : (
        <p className="mt-2 text-[14px] text-ink-3">습관을 추가해보세요</p>
      )}
    </Tile>
  );
}

/* ───────── 퀵 주기 · 2주 일정 ───────── */

function QuickCare() {
  const { data, today } = useLife();
  const top = sortCareByUrgency(data.careItems, today).slice(0, 4);
  return (
    <Card className="lg:col-span-2">
      <CardTitle
        icon={Repeat}
        title="퀵 주기 관리"
        meta="임박한 순"
        action={
          <Link href="/care" className="flex h-11 items-center gap-0.5 px-1 text-sm font-medium text-ink-3 hover:text-ink">
            전체 <ChevronRight strokeWidth={1.75} className="size-4" />
          </Link>
        }
      />
      {top.length === 0 ? (
        <EmptyState icon={Repeat} title="등록된 주기 항목이 없어요" description="주기 · 관리 탭에서 머리 커트, 대청소 같은 반복 일을 추가해보세요." />
      ) : (
        <ul className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
          {top.map((item) => {
            const info = careInfo(item, today);
            return (
              <li key={item.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0 md:[&:nth-child(2)]:border-t-0">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[15px] font-semibold text-ink">{item.name}</span>
                    <StatusBadge status={info.status} />
                  </div>
                  <ProgressBar value={info.ratio} tone={careTone(info.status)} className="mt-2 h-1.5" label={`${item.name} 주기 진행률`} />
                  <p className="mt-1.5 text-[13px] text-ink-3 tabular-nums">
                    D+{info.elapsed} / 권장 {item.intervalDays}일
                  </p>
                </div>
                <CompleteTodayButton item={item} today={today} size="sm" className="shrink-0" />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const AGENDA_DOT: Record<TimelineSource, string> = {
  trip: "bg-brand",
  family: "bg-warn",
  baby: "bg-good",
  care: "bg-ink-3",
  hobby: "bg-ink-3",
};

function WeekAgenda() {
  const { data, today } = useLife();
  const all = agendaWithin(data, today, 14);
  const list = all.slice(0, 6);
  return (
    <Card>
      <CardTitle icon={CalendarDays} title="2주 안의 일정" meta={all.length ? `${all.length}건` : undefined} />
      {list.length === 0 ? (
        <EmptyState icon={CalendarDays} title="2주 안에 일정이 없어요" className="py-6" />
      ) : (
        <ul className="space-y-0.5">
          {list.map((e) => (
            <li key={e.key}>
              <Link href={e.href} className="flex min-h-12 items-center gap-3 rounded-xl py-1.5 transition-transform active:scale-[0.98]">
                <span className="w-12 shrink-0 text-[15px] font-bold text-ink tabular-nums">{dDay(e.date, today)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-ink">{e.title}</span>
                  <span className="flex items-center gap-1.5 truncate text-[13px] text-ink-3 tabular-nums">
                    <span className={cn("size-1.5 shrink-0 rounded-full", AGENDA_DOT[e.source])} aria-hidden />
                    {formatMD(e.date)}
                    {e.time ? ` ${e.time}` : ""} · {e.label}
                  </span>
                </span>
                <ArrowUpRight strokeWidth={1.75} className="size-4 shrink-0 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {all.length > list.length ? <p className="mt-1 text-center text-[13px] text-ink-3 tabular-nums">외 {all.length - list.length}건</p> : null}
    </Card>
  );
}

export function HomeView() {
  const { ready, today, hour } = useLife();
  if (!ready) return <PageSkeleton title="오늘" />;
  return (
    <Page>
      <PageHeader title={greeting(hour)} subtitle={<span className="tabular-nums">{formatMD(today)} · 오늘의 라이프 브리핑</span>} />
      <GuideWelcome />
      <SampleBanner />
      <ProactiveInbox />
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <SpendTile />
        <FamilyTile />
        <TripTile />
        <GrowthTile />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <QuickCare />
        <WeekAgenda />
      </div>
    </Page>
  );
}
