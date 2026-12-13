/**
 * AI 요약 스냅샷 — 최소 전송 원칙.
 *
 * 클라이언트에서 AppData를 계산된 요약으로 줄여 `/api/ai/chat` · `/api/ai/curate`에 보낸다.
 * - 메모 · 체크리스트 문구 · 예약번호 · 계좌/자산 내역 · 아이 이름 같은 원문은 넣지 않는다.
 * - 규칙 기반 답변(키 없음)과 Gemini 프롬프트가 같은 스냅샷을 쓰므로 두 모드의 사실관계가 같다.
 */
import type { AppData, CardPromoStatus, ISODate } from "@/types";
import { extraLabels } from "@/lib/extras";
import { careInfo, budgetStatus, eventEnd, expenseByCategory, habitRate, habitWeekCount, habitWeekStreak, habitWeeks, hobbyLastActivity, lastDate, monthExpenses, monthlyFixedTotal, openTodos, renewalInfo, upcomingFamilyEvents, upcomingTrips } from "@/lib/domain";
import { agendaWithin, cashflowForecast, detectConflicts, idleActivities } from "@/lib/cross-domain";
import { ageLabel, buildMilestones, currentStage, pregnancyWeek, STAGE_META } from "@/lib/family";
import { cardPromoInfo } from "@/lib/benefits";
import { addDays, diffDays, fromISO, weekday } from "@/lib/date";
import { CARE_CATEGORY_LABEL, EXPENSE_CATEGORY_LABEL, FAMILY_CATEGORY_LABEL } from "@/lib/constants";
import { redactNamesDeep, type RedactOptions } from "@/lib/ai/privacy";

export interface SnapCard {
  name: string;
  event: string;
  target: number;
  current: number;
  shortfall: number;
  deadline: ISODate;
  daysLeft: number;
  status: CardPromoStatus;
  rewardDate?: ISODate;
  cancelAfter?: ISODate;
  cancelDays?: number;
}

export interface SnapHabit {
  title: string;
  area: "study" | "fitness";
  weeklyTarget: number;
  thisWeek: number;
  /** 최근 4주 주별 체크인 (오래된 주 → 이번 주) */
  weeks: number[];
  rate4w: number;
  streak: number;
  last?: ISODate;
  checkedToday: boolean;
  /** 최근 8주 요일별 체크인 수 (일=0) */
  weekdayCounts: number[];
}

export interface SnapHobby {
  name: string;
  kind: string;
  last?: ISODate;
  idleDays?: number;
  logs28: number;
  nextSession?: { date: ISODate; title: string; time?: string };
  weekdayCounts: number[];
  activeProject?: string;
}

export interface Snapshot {
  today: ISODate;
  weekday: string;
  /** 지금까지 쓴 추가 정보(extras) 라벨 — 같은 의미면 새 라벨 대신 이걸 다시 쓰게 */
  extraLabels?: string[];
  budget: { monthlyBudget: number; spent: number; ratio: number; monthProgress: number; projected: number; daysLeft: number; topCategories: { label: string; amount: number }[] };
  fixed: { monthlyTotal: number; renewals: { name: string; date: ISODate; days: number; amount: number; kind: "contract" | "yearly" }[] };
  cashflow: { month: string; total: number; heavy: boolean; items: { title: string; amount: number; date: ISODate; source: string }[] }[];
  cards: SnapCard[];
  gifticons: { brand: string; item: string; amount?: number; expiresAt: ISODate; days: number }[];
  raffles: { title: string; announceAt: ISODate; days: number }[];
  care: { name: string; category: string; elapsed: number; interval: number; status: "ok" | "soon" | "overdue"; dueDate: ISODate; remaining: number }[];
  conflicts: { kind: string; severity: "high" | "mid"; a: { title: string; label: string; date: ISODate; endDate?: ISODate }; b: { title: string; label: string; date: ISODate; time?: string } }[];
  agenda: { date: ISODate; time?: string; title: string; label: string }[];
  trips: { title: string; destination: string; startDate: ISODate; endDate: ISODate; budget?: number; days: number }[];
  family: {
    child?: { stage: string; ageLabel: string; dueDate: ISODate; birthDate?: ISODate; pregnancyWeek?: number; daysToDue?: number };
    milestones: { key: string; title: string; kind: string; date: ISODate; deadline?: ISODate; status: string; scheduled: boolean; time?: string }[];
    events: { title: string; category: string; date: ISODate; endDate?: ISODate; time?: string; days: number; pendingChecklist: number }[];
    /** 아직 안 한 할 일 (날짜가 지난 것 포함, days < 0이면 밀린 것) */
    todos?: { title: string; date: ISODate; days: number }[];
  };
  growth: { habits: SnapHabit[]; hobbies: SnapHobby[]; idle: { name: string; kind: "habit" | "hobby"; idleDays: number }[] };
  /** AI 비서 전용: 종류별 지금 있는 항목의 한 줄 설명 (추가 · 수정 · 삭제 · 기록 대상 지정용, lib/ai/generic-actions) */
  index?: Record<string, string[]>;
}

function weekdayCounts(dates: ISODate[], today: ISODate, days = 56): number[] {
  const from = addDays(today, -days);
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const d of dates) if (d > from && d <= today) counts[fromISO(d).getDay()] += 1;
  return counts;
}

export function buildSnapshot(data: AppData, today: ISODate): Snapshot {
  const b = budgetStatus(data, today);
  const top = expenseByCategory(monthExpenses(data.expenses, today))
    .slice(0, 3)
    .map((c) => ({ label: EXPENSE_CATEGORY_LABEL[c.category], amount: c.amount }));

  const renewals = data.fixedCosts
    .filter((f) => f.active)
    .map((f) => ({ f, r: renewalInfo(f, today) }))
    .filter((x): x is { f: (typeof data.fixedCosts)[number]; r: NonNullable<ReturnType<typeof renewalInfo>> } => !!x.r && x.r.days >= 0 && x.r.days <= 60)
    .map(({ f, r }) => ({ name: f.name, date: r.date, days: r.days, amount: f.amount, kind: r.kind }))
    .sort((a, c) => a.date.localeCompare(c.date));

  const cards: SnapCard[] = data.cardPromos.map((p) => {
    const i = cardPromoInfo(p, today);
    return {
      name: p.cardName,
      event: p.event,
      target: p.targetAmount,
      current: p.currentAmount,
      shortfall: i.shortfall,
      deadline: p.deadline,
      daysLeft: i.daysLeft,
      status: p.status,
      rewardDate: p.rewardDate,
      cancelAfter: p.cancelAfter,
      cancelDays: i.cancelDays,
    };
  });

  const child = data.child;
  const milestones = child ? buildMilestones(child, data.milestones, today) : [];
  const horizon = addDays(today, 45);

  // 행사 · 일정 제목에 섞인 아이 이름/프로필 이름까지 일반 명칭으로 치환해 보낸다
  return redactNamesDeep<Snapshot>({
    today,
    weekday: weekday(today),
    budget: { monthlyBudget: b.budget, spent: b.spent, ratio: b.ratio, monthProgress: b.monthProgress, projected: b.projected, daysLeft: b.daysLeft, topCategories: top },
    fixed: { monthlyTotal: monthlyFixedTotal(data.fixedCosts), renewals },
    extraLabels: extraLabels([data.careItems, data.healthMetrics, data.routines, data.expenses, data.assets, data.fixedCosts, data.rewards, data.wishlist, data.cardPromos, data.gifticons, data.raffles, data.trips, data.familyEvents, data.habits, data.hobbies]),
    cashflow: cashflowForecast(data, today, 3).map((m) => ({
      month: m.month,
      total: m.total,
      heavy: m.heavy,
      items: m.items.map((i) => ({ title: i.title, amount: i.amount, date: i.date, source: i.source })),
    })),
    cards,
    gifticons: data.gifticons
      .filter((g) => !g.used && g.expiresAt >= today)
      .sort((a, c) => a.expiresAt.localeCompare(c.expiresAt))
      .map((g) => ({ brand: g.brand, item: g.item, amount: g.amount, expiresAt: g.expiresAt, days: diffDays(today, g.expiresAt) })),
    raffles: data.raffles
      .filter((r) => r.result === "pending")
      .map((r) => ({ title: r.title, announceAt: r.announceAt, days: diffDays(today, r.announceAt) }))
      .sort((a, c) => a.announceAt.localeCompare(c.announceAt)),
    care: data.careItems
      .map((c) => {
        const i = careInfo(c, today);
        return { name: c.name, category: CARE_CATEGORY_LABEL[c.category], elapsed: i.elapsed, interval: c.intervalDays, status: i.status, dueDate: i.dueDate, remaining: i.remaining };
      })
      .sort((a, c) => a.remaining / a.interval - c.remaining / c.interval),
    conflicts: detectConflicts(data, today).map((c) => ({
      kind: c.kind,
      severity: c.severity,
      a: { title: c.anchor.title, label: c.anchor.label, date: c.anchor.date, endDate: c.anchor.endDate },
      b: { title: c.other.title, label: c.other.label, date: c.other.date, time: c.other.time },
    })),
    agenda: agendaWithin(data, today, 14).map((a) => ({ date: a.date, time: a.time, title: a.title, label: a.label })),
    trips: upcomingTrips(data.trips, today).map((t) => ({ title: t.title, destination: t.destination, startDate: t.startDate, endDate: t.endDate, budget: t.budget, days: diffDays(today, t.startDate) })),
    family: {
      child: child
        ? {
            stage: STAGE_META[currentStage(child, today)].label,
            ageLabel: ageLabel(child, today),
            dueDate: child.dueDate,
            birthDate: child.birthDate,
            pregnancyWeek: child.birthDate ? undefined : pregnancyWeek(child.dueDate, today)?.week,
            daysToDue: child.birthDate ? undefined : diffDays(today, child.dueDate),
          }
        : undefined,
      milestones: milestones
        .filter((m) => !m.done && (m.effectiveDate <= horizon || (m.deadline !== undefined && m.deadline >= today && m.date <= horizon)) && (m.status !== "overdue" || diffDays(m.deadline ?? m.effectiveDate, today) <= 30))
        .map((m) => ({ key: m.key, title: m.title, kind: m.kind, date: m.effectiveDate, deadline: m.deadline, status: m.status, scheduled: m.scheduled, time: m.time })),
      events: upcomingFamilyEvents(data.familyEvents, today)
        .filter((x) => diffDays(today, x.date) <= 30)
        .map(({ ev, date }) => ({
          title: ev.title,
          category: FAMILY_CATEGORY_LABEL[ev.category],
          date,
          endDate: eventEnd(ev, date) !== date ? eventEnd(ev, date) : undefined,
          time: ev.time,
          days: diffDays(today, date),
          pendingChecklist: ev.checklist.filter((c) => !c.done).length,
        })),
      todos: openTodos(data.familyEvents)
        .slice(0, 30)
        .map((ev) => ({ title: ev.title, date: ev.date, days: diffDays(today, ev.date) })),
    },
    growth: {
      habits: data.habits.map((h) => ({
        title: h.title,
        area: h.area,
        weeklyTarget: h.weeklyTarget,
        thisWeek: habitWeekCount(h, today),
        weeks: habitWeeks(h, today).map((w) => w.count),
        rate4w: Math.round(habitRate(h, today) * 100) / 100,
        streak: habitWeekStreak(h, today),
        last: lastDate(h.checkIns),
        checkedToday: h.checkIns.includes(today),
        weekdayCounts: weekdayCounts(h.checkIns, today),
      })),
      hobbies: data.hobbies.map((h) => {
        const last = hobbyLastActivity(h);
        const next = h.sessions.filter((s) => s.date >= today).sort((a, c) => a.date.localeCompare(c.date))[0];
        return {
          name: h.name,
          kind: h.kind,
          last,
          idleDays: last ? diffDays(last, today) : undefined,
          logs28: h.logs.filter((l) => l.date > addDays(today, -28) && l.date <= today).length,
          nextSession: next ? { date: next.date, title: next.title, time: next.time } : undefined,
          weekdayCounts: weekdayCounts([...h.logs.map((l) => l.date), ...h.sessions.map((s) => s.date)], today),
          activeProject: h.projects.find((p) => p.status === "active")?.title,
        };
      }),
      idle: idleActivities(data, today).map((i) => ({ name: i.name, kind: i.kind, idleDays: i.idleDays })),
    },
  }, privacyNames(data));
}

/** AI로 보내기 전에 일반 명칭으로 바꿀 고유명 */
export function privacyNames(data: AppData): RedactOptions {
  return { names: [{ value: data.child?.name, as: "아이" }, { value: data.profile.name, as: "사용자" }] };
}

export type CurateDomain = "family" | "finance" | "growth";

/** 심층 큐레이션은 해당 탭 데이터만 보낸다 */
export function pickDomainSnapshot(s: Snapshot, domain: CurateDomain): Partial<Snapshot> & Pick<Snapshot, "today" | "weekday"> {
  if (domain === "family") {
    return { today: s.today, weekday: s.weekday, family: s.family, conflicts: s.conflicts.filter((c) => /검진|검사|접종|행정|준비|기념|생일|병원|경조|모임/.test(c.b.label)), trips: s.trips };
  }
  if (domain === "finance") {
    return { today: s.today, weekday: s.weekday, budget: s.budget, fixed: s.fixed, cashflow: s.cashflow, cards: s.cards, gifticons: s.gifticons };
  }
  return { today: s.today, weekday: s.weekday, growth: s.growth, agenda: s.agenda, trips: s.trips };
}
