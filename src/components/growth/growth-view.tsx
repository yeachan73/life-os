"use client";

import { useState } from "react";
import { DetailButton } from "@/components/item-details";
import {
  BookOpen,
  CalendarClock,
  Check,
  ChevronDown,
  Dumbbell,
  Flame,
  GraduationCap,
  Music,
  Pencil,
  Plus,
  Sparkles,
  Target,
  Trophy,
  Waves,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, Page, PageHeader, PageSkeleton, ProgressBar } from "@/components/common";
import { GrowthDialog, type GrowthTarget } from "@/components/growth/growth-forms";
import { HABIT_AREA_LABEL, HOBBY_KIND_META } from "@/lib/constants";
import { habitRate, habitWeekCount, habitWeeks, habitWeekStreak, hobbyBest, hobbyLastActivity, lastDate } from "@/lib/domain";
import { dDay, diffDays, formatMD, formatShort } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";
import { CurationCard } from "@/components/assistant/curation-card";
import type { Habit, Hobby, HobbyKind } from "@/types";

const HOBBY_ICON: Record<HobbyKind, LucideIcon> = {
  freediving: Waves,
  piano: Music,
  reading: BookOpen,
  other: Sparkles,
};

/* ───────── 꾸준함 트래커 ───────── */

function HabitRow({ habit, onEdit }: { habit: Habit; onEdit: () => void }) {
  const { today, toggleHabit } = useLife();
  const checked = habit.checkIns.includes(today);
  const week = habitWeekCount(habit, today);
  const weeks = habitWeeks(habit, today, 4);
  const rate = habitRate(habit, today, 4);
  const wStreak = habitWeekStreak(habit, today);
  const last = lastDate(habit.checkIns);
  const idle = last ? diffDays(last, today) : null;
  const Icon = habit.area === "fitness" ? Dumbbell : GraduationCap;

  return (
    <li className="py-3">
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={checked}
          aria-label={`${habit.title} 오늘 체크인`}
          onClick={() => {
            const added = toggleHabit(habit.id);
            if (added) {
              const nextWeek = week + 1;
              toast.success(
                nextWeek === habit.weeklyTarget ? `${habit.title} 이번 주 목표 달성!` : `${habit.title} 체크인`,
                { description: `이번 주 ${nextWeek}/${habit.weeklyTarget}회` },
              );
            } else toast(`${habit.title} 오늘 체크인을 취소했어요`);
          }}
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-2xl border transition-[transform,background-color,border-color] active:scale-[0.94]",
            checked ? "border-good bg-good text-white" : "border-line bg-surface-2 text-ink-3",
          )}
        >
          {checked ? <Check strokeWidth={2.5} className="size-5" /> : <Icon strokeWidth={1.75} className="size-5" />}
        </button>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-[15px] font-semibold text-ink">{habit.title}</p>
            <span className="shrink-0 text-[12px] text-ink-3">{HABIT_AREA_LABEL[habit.area]}</span>
          </div>
          <p className="mt-0.5 text-[13px] text-ink-3 tabular-nums">
            이번 주 <b className={cn("font-semibold", week >= habit.weeklyTarget ? "text-good" : "text-ink")}>{week}</b>/{habit.weeklyTarget}회
            {wStreak > 0 ? (
              <span className="ml-1.5 inline-flex items-center gap-0.5">
                <Flame strokeWidth={1.75} className="size-3.5" />
                {wStreak}주 연속
              </span>
            ) : idle !== null && idle >= 7 ? (
              <span className="ml-1.5 text-warn">{idle}일째 쉬는 중</span>
            ) : null}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[17px] font-bold text-ink tabular-nums">{Math.round(rate * 100)}%</p>
          <p className="text-[11px] text-ink-3">4주 달성률</p>
        </div>
        <DetailButton entity="habits" item={habit} />
        <Button variant="ghost" size="icon" aria-label={`${habit.title} 수정`} className="-mr-2 text-ink-3" onClick={onEdit}>
          <Pencil strokeWidth={1.75} className="size-4" />
        </Button>
      </div>
      <div className="mt-2 ml-15 grid grid-cols-4 gap-1.5" aria-label="최근 4주 주간 기록">
        {weeks.map((w, i) => (
          <div key={w.start} className="min-w-0">
            <div className="flex h-1.5 gap-0.5" aria-hidden>
              {Array.from({ length: habit.weeklyTarget }, (_, k) => (
                <span key={k} className={cn("flex-1 rounded-full", k < w.count ? (w.met ? "bg-good" : "bg-brand") : "bg-surface-2")} />
              ))}
            </div>
            <p className="mt-1 truncate text-[11px] text-ink-3 tabular-nums">
              {i === weeks.length - 1 ? "이번 주" : formatShort(w.start)} · {w.count}
            </p>
          </div>
        ))}
      </div>
    </li>
  );
}

function HabitsCard({ onEdit }: { onEdit: (t: GrowthTarget) => void }) {
  const { data, today } = useLife();
  const habits = data.habits;
  const doneToday = habits.filter((h) => h.checkIns.includes(today)).length;
  const avg = habits.length ? habits.reduce((s, h) => s + habitRate(h, today), 0) / habits.length : 0;
  return (
    <Card>
      <CardTitle
        icon={Target}
        title="꾸준함 트래커"
        meta={habits.length ? `오늘 ${doneToday}/${habits.length}` : undefined}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit({ type: "habit" })}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      {habits.length === 0 ? (
        <EmptyState icon={Target} title="꾸준히 할 일을 정해보세요" description="주간 목표 횟수만 정하면 원터치 체크인으로 4주 달성률과 연속 기록을 계산해요." />
      ) : (
        <>
          <div className="flex items-center gap-3">
            <ProgressBar value={avg} tone={avg >= 0.8 ? "good" : "brand"} className="flex-1" label="평균 4주 달성률" />
            <span className="shrink-0 text-[13px] text-ink-3 tabular-nums">평균 {Math.round(avg * 100)}%</span>
          </div>
          <ul className="mt-1 divide-y divide-line">
            {habits.map((h) => (
              <HabitRow key={h.id} habit={h} onEdit={() => onEdit({ type: "habit", item: h })} />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

/* ───────── 취미 프로젝트 · 로그 ───────── */

function HobbyCard({ hobby, onEdit }: { hobby: Hobby; onEdit: (t: GrowthTarget) => void }) {
  const { today } = useLife();
  const [open, setOpen] = useState(false);
  const meta = HOBBY_KIND_META[hobby.kind];
  const Icon = HOBBY_ICON[hobby.kind];
  const last = hobbyLastActivity(hobby);
  const idle = last ? diffDays(last, today) : null;
  const best = meta.showPB ? hobbyBest(hobby) : undefined;
  const active = hobby.projects.filter((p) => p.status === "active");
  const done = hobby.projects.filter((p) => p.status === "done").sort((a, b) => (b.doneAt ?? "").localeCompare(a.doneAt ?? ""));
  const nextSession = hobby.sessions.filter((s) => s.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
  const thisYearDone = done.filter((p) => p.doneAt?.slice(0, 4) === today.slice(0, 4)).length;
  const logs = [...hobby.logs].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <article className="flex min-w-0 flex-col rounded-2xl border border-line bg-surface">
      <div className="p-4 md:p-5">
        <div className="flex items-start gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
            <Icon strokeWidth={1.75} className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-[17px] font-bold text-ink">{hobby.name}</h3>
            <p className={cn("text-[13px] tabular-nums", idle !== null && idle >= 14 ? "font-medium text-warn" : "text-ink-3")}>
              {last ? (idle === 0 ? "오늘 기록" : `마지막 기록 ${idle}일 전`) : "아직 기록이 없어요"}
            </p>
          </div>
          <DetailButton entity="hobbies" item={hobby} />
          <Button variant="ghost" size="icon" aria-label={`${hobby.name} 수정`} className="-mt-1 -mr-2 text-ink-3" onClick={() => onEdit({ type: "hobby", item: hobby })}>
            <Pencil strokeWidth={1.75} className="size-4" />
          </Button>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5">
            <p className="truncate text-[12px] text-ink-3">{best ? `${meta.logValueLabel} PB` : meta.activeLabel}</p>
            <p className="mt-0.5 truncate text-[17px] font-bold text-ink tabular-nums">
              {best ? (
                <>
                  {best.value}
                  <span className="ml-0.5 text-[13px] font-medium text-ink-3">{meta.logUnit}</span>
                </>
              ) : (
                `${active.length}개`
              )}
            </p>
          </div>
          <div className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5">
            <p className="truncate text-[12px] text-ink-3">올해 {meta.doneLabel}</p>
            <p className="mt-0.5 truncate text-[17px] font-bold text-ink tabular-nums">{thisYearDone}개</p>
          </div>
        </div>

        {active.length ? (
          <ul className="mt-3 space-y-1">
            {active.map((p) => {
              const ratio = p.total ? (p.current ?? 0) / p.total : undefined;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onEdit({ type: "project", hobby, item: p })}
                    className="flex min-h-12 w-full flex-col justify-center rounded-lg px-1 py-1.5 text-left transition-transform hover:bg-surface-2/60 active:scale-[0.99]"
                  >
                    <span className="flex w-full items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-[15px] font-medium text-ink">
                        {p.title}
                        {p.subtitle ? <span className="ml-1.5 text-[13px] font-normal text-ink-3">{p.subtitle}</span> : null}
                      </span>
                      {ratio !== undefined ? (
                        <span className="shrink-0 text-[13px] text-ink-3 tabular-nums">
                          {meta.progressUnit === "%" ? `${Math.round(ratio * 100)}%` : `${p.current ?? 0}/${p.total}${meta.progressUnit}`}
                        </span>
                      ) : null}
                    </span>
                    {ratio !== undefined ? <ProgressBar value={ratio} className="mt-1.5 h-1.5" label={`${p.title} 진행률`} /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-[13px] text-ink-3">{meta.activeLabel}인 {meta.projectNoun}이(가) 없어요.</p>
        )}

        {nextSession ? (
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-ink-2 tabular-nums">
            <CalendarClock strokeWidth={1.75} className="size-3.5 shrink-0 text-ink-3" />
            <span className="truncate">
              {nextSession.title} · {formatMD(nextSession.date)}
              {nextSession.time ? ` ${nextSession.time}` : ""} ({dDay(nextSession.date, today)})
            </span>
          </p>
        ) : null}
      </div>

      <div className="mt-auto grid grid-cols-3 gap-2 border-t border-line p-3">
        <Button onClick={() => onEdit({ type: "log", hobby })}>기록</Button>
        <Button variant="outline" onClick={() => onEdit({ type: "project", hobby })}>
          {meta.projectNoun}
        </Button>
        <Button variant="outline" onClick={() => onEdit({ type: "session", hobby })}>
          일정
        </Button>
      </div>

      <div className="border-t border-line">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-12 w-full items-center justify-between px-4 text-sm font-medium text-ink-2 transition-transform active:scale-[0.99]"
        >
          <span className="tabular-nums">
            최근 기록 {logs.length} · {meta.doneLabel} {done.length}
          </span>
          <ChevronDown strokeWidth={1.75} className={cn("size-4 text-ink-3 transition-transform", open && "rotate-180")} />
        </button>
        {open ? (
          <div className="animate-in fade-in-0 slide-in-from-top-1 space-y-3 px-4 pb-4 duration-150">
            {logs.length ? (
              <ul className="divide-y divide-line">
                {logs.slice(0, 6).map((l) => (
                  <li key={l.id} className="flex min-h-10 items-center gap-3 py-1.5">
                    <span className="w-12 shrink-0 text-[13px] text-ink-3 tabular-nums">{formatShort(l.date)}</span>
                    <span className="min-w-0 flex-1 truncate text-[14px] text-ink">
                      {l.value !== undefined ? (
                        <b className="mr-1.5 font-semibold tabular-nums">
                          {l.value}
                          {meta.logUnit}
                        </b>
                      ) : null}
                      <span className="text-ink-2">{l.note}</span>
                    </span>
                    {best && l.value === best.value && l.date === best.date ? <Trophy strokeWidth={1.75} className="size-4 shrink-0 text-warn" aria-label="개인 기록" /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-ink-3">아직 기록이 없어요.</p>
            )}
            {done.length ? (
              <div>
                <p className="mb-1 text-[13px] font-semibold text-ink-3">{meta.doneLabel} 목록</p>
                <ul className="space-y-0.5">
                  {done.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => onEdit({ type: "project", hobby, item: p })}
                        className="flex min-h-11 w-full items-center gap-2 rounded-lg px-1 text-left transition-transform hover:bg-surface-2/60 active:scale-[0.99]"
                      >
                        <Check strokeWidth={2} className="size-4 shrink-0 text-good" />
                        <span className="min-w-0 flex-1 truncate text-[14px] text-ink">
                          {p.title}
                          {p.subtitle ? <span className="ml-1.5 text-[13px] text-ink-3">{p.subtitle}</span> : null}
                        </span>
                        {p.doneAt ? <span className="shrink-0 text-[12px] text-ink-3 tabular-nums">{formatShort(p.doneAt)}</span> : null}
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function GrowthView() {
  const { ready, data, today } = useLife();
  const [target, setTarget] = useState<GrowthTarget | null>(null);

  if (!ready) return <PageSkeleton title="성장 · 취미" />;

  const weekDone = data.habits.reduce((s, h) => s + Math.min(habitWeekCount(h, today), h.weeklyTarget), 0);
  const weekTarget = data.habits.reduce((s, h) => s + h.weeklyTarget, 0);

  return (
    <Page>
      <PageHeader
        title="성장 · 취미"
        subtitle={<span className="tabular-nums">{weekTarget ? `이번 주 체크인 ${weekDone}/${weekTarget}회` : "꾸준함과 취미 기록을 한곳에"}</span>}
        actions={
          <Button size="sm" onClick={() => setTarget({ type: "hobby" })}>
            <Plus strokeWidth={1.75} />
            취미 추가
          </Button>
        }
      />
      <CurationCard domain="growth" />

      <HabitsCard onEdit={setTarget} />

      <section aria-labelledby="hobby-title" className="space-y-3">
        <div className="flex min-h-11 items-center gap-2">
          <Sparkles strokeWidth={1.75} className="size-[18px] text-ink-3" />
          <h2 id="hobby-title" className="text-[17px] font-bold text-ink">
            취미 프로젝트 · 로그
          </h2>
        </div>
        {data.hobbies.length === 0 ? (
          <div className="rounded-2xl border border-line bg-surface">
            <EmptyState
              icon={Sparkles}
              title="기록할 취미가 없어요"
              description="프리다이빙 수심, 피아노 곡, 읽은 책처럼 진행과 기록을 남겨보세요."
              action={
                <Button variant="secondary" onClick={() => setTarget({ type: "hobby" })}>
                  <Plus strokeWidth={1.75} />
                  취미 추가
                </Button>
              }
            />
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
            {data.hobbies.map((h) => (
              <HobbyCard key={h.id} hobby={h} onEdit={setTarget} />
            ))}
          </div>
        )}
      </section>

      <GrowthDialog target={target} onClose={() => setTarget(null)} />
    </Page>
  );
}
