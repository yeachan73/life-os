"use client";

import { useState } from "react";
import { DetailButton } from "@/components/item-details";
import {
  Baby,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  Gift,
  Link2,
  MapPin,
  Pencil,
  Plus,
  Repeat,
  Ruler,
  Settings2,
  Star,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardTitle, EmptyState, FilterChips, Page, PageHeader, PageSkeleton, Pill, ProgressBar } from "@/components/common";
import { ChildDialog, FamilyEventDialog, GrowthRecordDialog, MilestoneDialog } from "@/components/family/family-forms";
import { FAMILY_CATEGORY_LABEL, FAMILY_CATEGORY_ORDER } from "@/lib/constants";
import { eventEnd, eventOccurrence, occurrenceCount } from "@/lib/domain";
import {
  ageLabel,
  buildMilestones,
  currentStage,
  KIND_LABEL,
  nextMilestones,
  pregnancyWeek,
  STAGE_META,
  STAGE_ORDER,
  type Milestone,
  type MilestoneStage,
} from "@/lib/family";
import { dDay, diffDays, formatMD, formatShort } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn, formatWon, uid } from "@/lib/utils";
import { CurationCard } from "@/components/assistant/curation-card";
import type { FamilyEvent, FamilyEventCategory } from "@/types";
import { keepParens } from "@/lib/text";

/* ───────── 아이 생애주기 트래커 ───────── */

const STATUS_META = {
  done: { label: "완료", className: "bg-good-soft text-good" },
  now: { label: "지금", className: "bg-brand-soft text-brand" },
  upcoming: { label: "예정", className: "bg-surface-2 text-ink-2" },
  overdue: { label: "지남", className: "bg-bad-soft text-bad" },
} as const;

function MilestoneRow({ m, onSchedule }: { m: Milestone; onSchedule: () => void }) {
  const { today, setMilestone } = useLife();
  const st = STATUS_META[m.status];
  const toggle = () => {
    const before = setMilestone(m.key, m.done ? { done: false, doneAt: undefined } : { done: true, doneAt: today });
    toast.success(m.done ? `'${m.title}' 완료를 취소했어요` : `'${m.title}' 완료!`, {
      action: { label: "되돌리기", onClick: () => setMilestone(m.key, before ?? { done: false, doneAt: undefined }) },
    });
  };
  return (
    <li className={cn("flex min-w-0 items-start gap-3 py-2.5", m.done && "opacity-60")}>
      <div className="w-[4.5rem] shrink-0 pt-0.5">
        <p className="text-[13px] font-semibold text-ink tabular-nums">{formatShort(m.effectiveDate)}</p>
        <p className="text-[12px] text-ink-3 tabular-nums">{m.whenLabel}</p>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn("inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[11px] font-semibold", st.className)}>{st.label}</span>
          <span className="text-[12px] text-ink-3">{KIND_LABEL[m.kind]}</span>
          {m.scheduled ? (
            <span className="flex items-center gap-0.5 text-[12px] font-medium text-ink-2 tabular-nums">
              <CalendarClock strokeWidth={1.75} className="size-3.5" />
              예약 {m.time ?? ""}
            </span>
          ) : null}
        </div>
        <p className={cn("mt-0.5 text-[14px] leading-snug font-semibold text-ink", m.done && "line-through")}>{keepParens(m.title)}</p>
        {m.detail || m.memo ? <p className="mt-0.5 text-[13px] text-ink-3">{[m.memo, m.detail].filter(Boolean).join(" · ")}</p> : null}
        {!m.done && m.deadline && m.status === "now" ? (
          <p className="mt-0.5 text-[12px] font-medium text-brand tabular-nums">{formatMD(m.deadline)}까지 · {diffDays(today, m.deadline)}일 남음</p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center">
        {m.kind !== "celebration" && !m.done ? (
          <Button variant="ghost" size="icon" className="text-ink-3" aria-label={`${m.title} 예약일 기록`} onClick={onSchedule}>
            <CalendarClock strokeWidth={1.75} className="size-[18px]" />
          </Button>
        ) : null}
        <button
          type="button"
          role="checkbox"
          aria-checked={m.done}
          aria-label={`${m.title} 완료`}
          onClick={toggle}
          className="flex size-11 items-center justify-center transition-transform active:scale-[0.94]"
        >
          <span className={cn("flex size-6 items-center justify-center rounded-full border-[1.5px] transition-colors", m.done ? "border-good bg-good text-white" : "border-input")}>
            {m.done ? <Check strokeWidth={2.5} className="size-3.5" /> : null}
          </span>
        </button>
      </div>
    </li>
  );
}

function GrowthRecords({ onAdd }: { onAdd: () => void }) {
  const { data, remove, restore } = useLife();
  const list = [...data.childGrowth].sort((a, b) => b.date.localeCompare(a.date));
  const born = !!data.child?.birthDate;
  return (
    <div className="mt-4 rounded-xl border border-line p-3">
      <div className="mb-1 flex min-h-11 items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
          <Ruler strokeWidth={1.75} className="size-4 text-ink-3" />
          성장 기록
        </h3>
        {born ? (
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={onAdd}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        ) : null}
      </div>
      {list.length === 0 ? (
        <p className="pb-1 text-[13px] text-ink-3">{born ? "키 · 몸무게를 기록하면 변화를 한눈에 볼 수 있어요." : "출생일을 입력하면 키 · 몸무게를 기록할 수 있어요."}</p>
      ) : (
        <ul className="divide-y divide-line">
          {list.map((r) => (
            <li key={r.id} className="flex min-h-11 items-center gap-3 py-1.5">
              <span className="w-12 shrink-0 text-[13px] text-ink-3 tabular-nums">{formatShort(r.date)}</span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-ink tabular-nums">
                {[r.heightCm ? `${r.heightCm}cm` : "", r.weightKg ? `${r.weightKg}kg` : ""].filter(Boolean).join(" · ")}
                {r.note ? <span className="ml-1.5 text-[13px] text-ink-3">{r.note}</span> : null}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="text-ink-3"
                onClick={() => {
                  const index = data.childGrowth.findIndex((x) => x.id === r.id);
                  const removed = remove("childGrowth", r.id);
                  toast("성장 기록을 삭제했어요", { action: removed ? { label: "되돌리기", onClick: () => restore("childGrowth", removed, index) } : undefined });
                }}
              >
                삭제
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ChildTracker({ onEditChild }: { onEditChild: () => void }) {
  const { data, today } = useLife();
  const child = data.child!;
  const all = buildMilestones(child, data.milestones, today);
  const [stage, setStage] = useState<MilestoneStage>(() => currentStage(child, today));
  const [showDone, setShowDone] = useState(false);
  const [scheduling, setScheduling] = useState<Milestone | null>(null);
  const [growthOpen, setGrowthOpen] = useState(false);

  const next = nextMilestones(all, today, 3);
  const doneCount = all.filter((m) => m.done).length;
  const pw = !child.birthDate ? pregnancyWeek(child.dueDate, today) : null;
  const inStage = all.filter((m) => m.stage === stage);
  const visible = showDone ? inStage : inStage.filter((m) => !m.done);
  const hiddenDone = inStage.length - visible.length;
  const options = STAGE_ORDER.map((s) => ({
    value: s,
    label: STAGE_META[s].label,
    count: all.filter((m) => m.stage === s && !m.done).length,
  }));

  return (
    <Card>
      <CardTitle
        icon={Baby}
        title={`${child.name} 생애주기`}
        meta={child.birthDate ? `출생 ${formatShort(child.birthDate)}` : `예정일 ${formatShort(child.dueDate)}`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={onEditChild}>
            <Settings2 strokeWidth={1.75} />
            기준일
          </Button>
        }
      />

      <div className="grid grid-cols-3 gap-2">
        <div className="min-w-0 rounded-xl bg-surface-2 p-3">
          <p className="truncate text-[13px] text-ink-3">{pw ? "임신 주수" : "아이 나이"}</p>
          <p className="mt-0.5 truncate text-[16px] font-bold text-ink tabular-nums">
            {pw ? `${pw.week}주 ${pw.day}일` : `D+${diffDays(child.birthDate ?? child.dueDate, today) + 1}`}
          </p>
        </div>
        <div className="min-w-0 rounded-xl bg-surface-2 p-3">
          <p className="truncate text-[13px] text-ink-3">{pw ? "출산까지" : "다음 기념일"}</p>
          <p className="mt-0.5 truncate text-[16px] font-bold text-ink tabular-nums">
            {pw
              ? dDay(child.dueDate, today)
              : (() => {
                  const c = all.find((m) => m.stage === "celebration" && m.effectiveDate >= today);
                  return c ? `${c.title.split(" ")[0]} ${dDay(c.effectiveDate, today)}` : "-";
                })()}
          </p>
        </div>
        <div className="min-w-0 rounded-xl bg-surface-2 p-3">
          <p className="truncate text-[13px] text-ink-3">챙긴 일정</p>
          <p className="mt-0.5 truncate text-[16px] font-bold text-ink tabular-nums">
            {doneCount}
            <span className="text-[13px] font-medium text-ink-3">/{all.length}</span>
          </p>
        </div>
      </div>
      {pw ? <ProgressBar value={(pw.week * 7 + pw.day) / 280} className="mt-3" label="임신 기간 진행률" /> : null}
      <p className="mt-2 text-[13px] text-ink-3 tabular-nums">{ageLabel(child, today)}</p>

      {next.length ? (
        <div className="mt-4 rounded-xl border border-line px-3">
          <p className="pt-3 text-[13px] font-semibold text-ink-2">지금 챙길 것</p>
          <ul className="divide-y divide-line">
            {next.map((m) => (
              <MilestoneRow key={m.key} m={m} onSchedule={() => setScheduling(m)} />
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-5">
        <FilterChips label="생애주기 단계" options={options} value={stage} onChange={setStage} />
        <p className="mt-2 text-[13px] text-ink-3">{STAGE_META[stage].range} · 기준일 {child.birthDate ? "출생일" : "출산 예정일"}로 자동 계산</p>
        {visible.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-ink-3">이 단계의 일정은 모두 챙겼어요.</p>
        ) : (
          <ol className="mt-1 divide-y divide-line">
            {visible.map((m) => (
              <MilestoneRow key={m.key} m={m} onSchedule={() => setScheduling(m)} />
            ))}
          </ol>
        )}
        {hiddenDone > 0 || showDone ? (
          <Button variant="ghost" className="mt-1 w-full text-ink-3" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
            {showDone ? "완료한 일정 숨기기" : <span className="tabular-nums">완료한 일정 {hiddenDone}개 보기</span>}
            <ChevronDown strokeWidth={1.75} className={cn("transition-transform", showDone && "rotate-180")} />
          </Button>
        ) : null}
        {stage === "celebration" ? <GrowthRecords onAdd={() => setGrowthOpen(true)} /> : null}
      </div>

      <MilestoneDialog milestone={scheduling} onClose={() => setScheduling(null)} />
      <GrowthRecordDialog open={growthOpen} onClose={() => setGrowthOpen(false)} />
    </Card>
  );
}

/* ───────── 가족 일정 · 경조사 ───────── */

function EventCard({ ev, date, onEdit, past = false }: { ev: FamilyEvent; date: string; onEdit: () => void; past?: boolean }) {
  const { today, toggleFamilyChecklist, toggleEventDone, patch, data } = useLife();
  const end = eventEnd(ev, date);
  const ongoing = end !== date && date <= today && today <= end;
  const days = ongoing ? 0 : diffDays(today, date);
  const isTodo = ev.category === "todo";
  const finished = !!ev.done;
  const toggleDone = () => {
    const nowDone = toggleEventDone(ev.id);
    toast.success(nowDone ? `'${ev.title}' 완료` : "완료를 취소했어요", nowDone ? { action: { label: "되돌리기", onClick: () => toggleEventDone(ev.id) } } : undefined);
  };
  const done = ev.checklist.filter((c) => c.done).length;
  const total = ev.checklist.length;
  const [open, setOpen] = useState(!past && days <= 7 && total > 0 && done < total);
  const [draft, setDraft] = useState("");
  const nth = ev.repeatYearly ? occurrenceCount(ev, date) : 0;
  const linked = ev.careId ? data.careItems.find((c) => c.id === ev.careId) : undefined;

  const addItem = () => {
    const t = draft.trim();
    if (!t) return;
    patch("familyEvents", ev.id, (e) => ({ ...e, checklist: [...e.checklist, { id: uid(), text: t, done: false }] }));
    setDraft("");
    toast.success("체크리스트에 추가했어요");
  };

  return (
    <article className={cn("min-w-0 rounded-2xl card-soft", (past || finished) && "opacity-70")}>
      <div className="flex gap-3 p-4">
        <div
          className={cn(
            "flex w-16 shrink-0 flex-col items-center justify-center rounded-xl py-2.5",
            finished
              ? "bg-good-soft text-good"
              : isTodo && days < 0
                ? "bg-warn-soft text-warn"
                : days === 0
                  ? "bg-gradient-brand text-white"
                  : days > 0 && days <= 7
                    ? "bg-brand-soft text-brand"
                    : "bg-surface-2 text-ink-2",
          )}
        >
          <span className="text-[16px] leading-none font-bold tabular-nums">
            {finished ? "완료" : ongoing ? "진행 중" : isTodo && days < 0 ? `${-days}일 지남` : dDay(date, today)}
          </span>
          <span className="mt-1 text-[11px] font-medium tabular-nums opacity-80">{formatMD(date, false)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Pill>{FAMILY_CATEGORY_LABEL[ev.category]}</Pill>
                {ev.repeatYearly ? (
                  <Pill>
                    <Repeat strokeWidth={1.75} className="mr-0.5 size-3" />
                    {nth > 0 ? `${nth}${ev.category === "anniversary" ? "주년" : "번째"}` : "매년"}
                  </Pill>
                ) : null}
                {ev.isBig ? (
                  <Pill className="bg-warn-soft text-warn">
                    <Star strokeWidth={1.75} className="mr-0.5 size-3" />
                    중요
                  </Pill>
                ) : null}
              </div>
              <h3 className={cn("mt-1.5 text-[16px] leading-snug font-bold", finished ? "text-ink-3 line-through decoration-ink-3/40" : "text-ink")}>{keepParens(ev.title)}</h3>
            </div>
            {isTodo || finished ? (
              <button
                type="button"
                role="checkbox"
                aria-checked={finished}
                aria-label={`${ev.title} 완료`}
                onClick={toggleDone}
                className="-mt-2 flex size-11 shrink-0 items-center justify-center transition-transform active:scale-[0.94]"
              >
                <span className={cn("flex size-[22px] items-center justify-center rounded-full border-[1.5px] transition-colors", finished ? "border-good bg-good text-white" : "border-input")}>
                  {finished ? <Check strokeWidth={2.5} className="size-3" /> : null}
                </span>
              </button>
            ) : null}
            <DetailButton entity="familyEvents" item={ev} className="-mt-1" />
            <Button variant="ghost" size="icon" aria-label={`${ev.title} 수정`} className="-mt-2 -mr-2 text-ink-3" onClick={onEdit}>
              <Pencil strokeWidth={1.75} className="size-[18px]" />
            </Button>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-ink-3 tabular-nums">
            <span className="flex items-center gap-1">
              <CalendarDays strokeWidth={1.75} className="size-3.5" />
              {end !== date ? `${formatMD(date)} ~ ${formatMD(end)} · ${diffDays(date, end) + 1}일` : formatMD(date)}
            </span>
            {ev.time ? (
              <span className="flex items-center gap-1">
                <Clock strokeWidth={1.75} className="size-3.5" />
                {ev.time}
              </span>
            ) : null}
            {ev.location ? (
              <span className="flex min-w-0 items-center gap-1">
                <MapPin strokeWidth={1.75} className="size-3.5 shrink-0" />
                <span className="truncate">{ev.location}</span>
              </span>
            ) : null}
          </div>
          {ev.giftMemo || ev.amount ? (
            <p className="mt-1.5 flex items-start gap-1 text-[13px] text-ink-2 tabular-nums">
              <Gift strokeWidth={1.75} className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
              <span>{keepParens([ev.giftMemo, ev.amount ? `예산 ${formatWon(ev.amount)}` : ""].filter(Boolean).join(" · "))}</span>
            </p>
          ) : null}
          {linked ? (
            <p className="mt-1 flex items-center gap-1 text-[13px] text-ink-2">
              <Link2 strokeWidth={1.75} className="size-3.5 shrink-0 text-ink-3" />
              주기 &apos;{linked.name}&apos;와 함께 처리
            </p>
          ) : null}
          {ev.memo ? <p className="mt-1 text-[13px] text-ink-3">{ev.memo}</p> : null}
        </div>
      </div>

      <div className={cn("border-t border-line", isTodo && !total && "hidden")}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex min-h-12 w-full items-center gap-3 px-4 text-left transition-transform active:scale-[0.99]"
        >
          <span className="text-[13px] font-medium text-ink-2">준비</span>
          {total ? (
            <>
              <span className={cn("text-[13px] font-semibold tabular-nums", done === total ? "text-good" : "text-ink-3")}>
                {done}/{total}
              </span>
              <ProgressBar value={done / total} tone={done === total ? "good" : "brand"} className="h-1.5 max-w-28 flex-1" label="준비 진행률" />
            </>
          ) : (
            <span className="text-[13px] text-ink-3">비어 있음</span>
          )}
          <ChevronDown strokeWidth={1.75} className={cn("ml-auto size-4 text-ink-3 transition-transform", open && "rotate-180")} />
        </button>
        {open ? (
          <div className="animate-in fade-in-0 slide-in-from-top-1 px-2 pb-3 duration-150">
            <ul>
              {ev.checklist.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={c.done}
                    onClick={() => toggleFamilyChecklist(ev.id, c.id)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left transition-transform hover:bg-surface-2/60 active:scale-[0.99]"
                  >
                    <span className={cn("flex size-5 shrink-0 items-center justify-center rounded-md border-[1.5px] transition-colors", c.done ? "border-brand bg-brand text-white" : "border-input")}>
                      {c.done ? <Check strokeWidth={2.5} className="size-3.5" /> : null}
                    </span>
                    <span className={cn("text-[14px]", c.done ? "text-ink-3 line-through" : "text-ink")}>{c.text}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="mt-1 flex gap-2 px-2">
              <Input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="준비할 것 추가"
                aria-label={`${ev.title} 체크리스트 항목 추가`}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    addItem();
                  }
                }}
              />
              <Button variant="outline" disabled={!draft.trim()} onClick={addItem}>
                추가
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

type Filter = "all" | FamilyEventCategory;

function FamilyEventsSection({ onEdit, onAdd }: { onEdit: (ev: FamilyEvent) => void; onAdd: (c?: FamilyEventCategory) => void }) {
  const { data, today } = useLife();
  const [filter, setFilter] = useState<Filter>("all");
  const [showPast, setShowPast] = useState(false);
  const withDate = data.familyEvents.map((ev) => ({ ev, date: eventOccurrence(ev, today) }));
  const filtered = withDate.filter((x) => filter === "all" || x.ev.category === filter);
  const byTime = (a: { ev: FamilyEvent; date: string }, b: { ev: FamilyEvent; date: string }) => (a.date + (a.ev.time ?? "")).localeCompare(b.date + (b.ev.time ?? ""));
  // 안 한 할 일은 날짜가 지나도 '할 일'에 남는다. 완료한 것은 지난 일정으로
  const isOpen = (x: { ev: FamilyEvent; date: string }) => !x.ev.done && (x.ev.category === "todo" || eventEnd(x.ev, x.date) >= today);
  const todos = filtered.filter((x) => x.ev.category === "todo" && !x.ev.done).sort(byTime);
  const upcoming = filtered.filter((x) => x.ev.category !== "todo" && isOpen(x)).sort(byTime);
  const past = filtered.filter((x) => !isOpen(x)).sort((a, b) => (b.ev.doneAt ?? b.date).localeCompare(a.ev.doneAt ?? a.date));
  const options: { value: Filter; label: string; count: number }[] = [
    { value: "all", label: "전체", count: withDate.filter(isOpen).length },
    ...FAMILY_CATEGORY_ORDER.map((k) => ({ value: k as Filter, label: FAMILY_CATEGORY_LABEL[k], count: withDate.filter((x) => x.ev.category === k && isOpen(x)).length })),
  ];
  const groups = new Map<string, typeof upcoming>();
  for (const x of upcoming) groups.set(x.date.slice(0, 7), [...(groups.get(x.date.slice(0, 7)) ?? []), x]);

  return (
    <section aria-labelledby="family-events-title" className="space-y-3">
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 id="family-events-title" className="flex items-center gap-2 text-[16px] font-bold text-ink">
          <Gift strokeWidth={1.75} className="size-[18px] text-ink-3" />
          할 일 · 가족 일정
        </h2>
        <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onAdd(filter === "all" ? undefined : filter)}>
          <Plus strokeWidth={1.75} />
          추가
        </Button>
      </div>
      <FilterChips label="가족 일정 분류" options={options} value={filter} onChange={setFilter} />
      {todos.length ? (
        <div>
          <h3 className="mb-2 text-[13px] font-semibold text-ink-3">
            할 일 <span className="tabular-nums">{todos.length}</span>
          </h3>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {todos.map(({ ev, date }) => (
              <EventCard key={ev.id} ev={ev} date={date} onEdit={() => onEdit(ev)} />
            ))}
          </div>
        </div>
      ) : null}
      {upcoming.length === 0 && todos.length === 0 ? (
        <div className="rounded-2xl card-soft">
          <EmptyState
            icon={CalendarDays}
            title="다가오는 가족 일정이 없어요"
            description="생일 · 기념일 · 경조사를 등록하면 선물 메모와 준비물을 미리 챙겨드려요."
            action={
              <Button variant="secondary" onClick={() => onAdd(filter === "all" ? undefined : filter)}>
                <Plus strokeWidth={1.75} />
                일정 추가
              </Button>
            }
          />
        </div>
      ) : upcoming.length === 0 ? null : (
        <div className="space-y-5">
          {[...groups.entries()].map(([month, list]) => (
            <div key={month}>
              <h3 className="mb-2 text-[13px] font-semibold text-ink-3 tabular-nums">
                {month.slice(0, 4)}년 {Number(month.slice(5))}월
              </h3>
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {list.map(({ ev, date }) => (
                  <EventCard key={ev.id} ev={ev} date={date} onEdit={() => onEdit(ev)} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
      {past.length ? (
        <div>
          <Button variant="ghost" className="-ml-2 text-ink-3" aria-expanded={showPast} onClick={() => setShowPast((v) => !v)}>
            지난 일정 · 완료 <span className="tabular-nums">{past.length}</span>
            <ChevronDown strokeWidth={1.75} className={cn("transition-transform", showPast && "rotate-180")} />
          </Button>
          {showPast ? (
            <div className="mt-2 grid grid-cols-1 gap-3 lg:grid-cols-2">
              {past.map(({ ev, date }) => (
                <EventCard key={ev.id} ev={ev} date={date} past onEdit={() => onEdit(ev)} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/* ───────── 페이지 ───────── */

export function FamilyView() {
  const { ready, data, today } = useLife();
  const [eventForm, setEventForm] = useState<{ item?: FamilyEvent; category?: FamilyEventCategory } | null>(null);
  const [childOpen, setChildOpen] = useState(false);

  if (!ready) return <PageSkeleton title="가족 · 육아" />;

  const nextEvent = data.familyEvents.map((ev) => ({ ev, date: eventOccurrence(ev, today) })).filter((x) => x.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];

  return (
    <Page>
      <PageHeader
        title="가족 · 육아"
        subtitle={
          <span className="tabular-nums">
            {data.child ? ageLabel(data.child, today) : nextEvent ? `다음 일정 ${nextEvent.ev.title} ${dDay(nextEvent.date, today)}` : "가족 일정과 아이 성장을 한곳에"}
          </span>
        }
        actions={
          <Button size="sm" onClick={() => setEventForm({})}>
            <Plus strokeWidth={1.75} />
            일정 추가
          </Button>
        }
      />
      <CurationCard domain="family" />

      {data.child ? (
        <ChildTracker key={`${data.child.dueDate}:${data.child.birthDate ?? ""}`} onEditChild={() => setChildOpen(true)} />
      ) : (
        <Card>
          <EmptyState
            icon={Baby}
            title="아이 생애주기 트래커"
            description="출산 예정일(또는 출생일)만 입력하면 산전 검사부터 예방접종, 영유아 검진, 100일 · 돌까지 일정을 자동으로 계산해요."
            action={
              <Button onClick={() => setChildOpen(true)}>
                <Plus strokeWidth={1.75} />
                기준일 설정
              </Button>
            }
          />
        </Card>
      )}

      <FamilyEventsSection onEdit={(item) => setEventForm({ item })} onAdd={(category) => setEventForm({ category })} />

      <FamilyEventDialog target={eventForm} onClose={() => setEventForm(null)} />
      <ChildDialog open={childOpen} onClose={() => setChildOpen(false)} />
    </Page>
  );
}
