/**
 * 순수 도메인 계산 함수 모음 (클라이언트/서버 공용, side-effect 없음).
 */
import type {
  AppData,
  CareItem,
  CareStatus,
  Expense,
  ExpenseCategory,
  FamilyEvent,
  FixedCost,
  Habit,
  Hobby,
  ISODate,
  Trip,
} from "@/types";
import {
  addMonths,
  daysInMonth,
  diffDays,
  fromISO,
  isSameMonth,
  startOfMonth,
  startOfWeek,
  addDays,
  toISO,
} from "@/lib/date";

/* ───────── 주기 관리 ───────── */

export interface CareInfo {
  elapsed: number;
  /** 0~1+ (권장 주기 대비 경과 비율) */
  ratio: number;
  /** 권장일까지 남은 일수 (음수면 초과) */
  remaining: number;
  status: CareStatus;
  dueDate: ISODate;
}

/** 권장 주기의 80% 이상 경과 → 임박, 100% 초과 → 초과 */
export function careInfo(item: CareItem, today: ISODate): CareInfo {
  const elapsed = Math.max(0, diffDays(item.lastDoneAt, today));
  const ratio = item.intervalDays > 0 ? elapsed / item.intervalDays : 0;
  const remaining = item.intervalDays - elapsed;
  const soonThreshold = Math.max(2, Math.round(item.intervalDays * 0.2));
  const status: CareStatus = remaining < 0 ? "overdue" : remaining <= soonThreshold ? "soon" : "ok";
  return { elapsed, ratio, remaining, status, dueDate: addDays(item.lastDoneAt, item.intervalDays) };
}

export function sortCareByUrgency(items: CareItem[], today: ISODate): CareItem[] {
  return [...items].sort((a, b) => careInfo(b, today).ratio - careInfo(a, today).ratio);
}

/* ───────── 소비 ───────── */

export function monthExpenses(expenses: Expense[], today: ISODate): Expense[] {
  return expenses.filter((e) => isSameMonth(e.date, today) && e.date <= today);
}

export function sumAmount(list: { amount: number }[]): number {
  return list.reduce((acc, e) => acc + e.amount, 0);
}

export interface BudgetStatus {
  spent: number;
  budget: number;
  ratio: number;
  remaining: number;
  /** 오늘까지 경과한 달의 비율 */
  monthProgress: number;
  /** 하루 권장 지출 (남은 예산 / 남은 일수) */
  dailyAllowance: number;
  daysLeft: number;
  /** 현재 페이스 기준 월말 예상 지출 */
  projected: number;
}

export function budgetStatus(data: AppData, today: ISODate): BudgetStatus {
  const spent = sumAmount(monthExpenses(data.expenses, today));
  const budget = data.profile.monthlyBudget;
  const dim = daysInMonth(today);
  const day = fromISO(today).getDate();
  const daysLeft = dim - day + 1;
  const remaining = budget - spent;
  return {
    spent,
    budget,
    ratio: budget > 0 ? spent / budget : 0,
    remaining,
    monthProgress: day / dim,
    dailyAllowance: daysLeft > 0 ? Math.max(0, remaining) / daysLeft : 0,
    daysLeft,
    projected: day > 0 ? Math.round((spent / day) * dim) : spent,
  };
}

export function expenseByCategory(
  expenses: Expense[],
): { category: ExpenseCategory; amount: number }[] {
  const map = new Map<ExpenseCategory, number>();
  for (const e of expenses) map.set(e.category, (map.get(e.category) ?? 0) + e.amount);
  return [...map.entries()]
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);
}

/* ───────── 자산 ───────── */

export function netWorth(data: AppData) {
  let assets = 0;
  let debts = 0;
  for (const a of data.assets) {
    if (a.type === "loan") debts += a.amount;
    else assets += a.amount;
  }
  return { assets, debts, net: assets - debts };
}

/* ───────── 고정비 · 구독 ───────── */

/** 해당 월(YYYY-MM-01)의 N일. 말일보다 크면 말일로 맞춘다 (31일 결제 → 2월 28일) */
function dayInMonth(monthStart: ISODate, day: number): ISODate {
  return `${monthStart.slice(0, 8)}${String(Math.min(day, daysInMonth(monthStart))).padStart(2, "0")}`;
}

/** 오늘 이후(오늘 포함) 가장 가까운 결제일 */
export function nextBillingDate(sub: FixedCost, today: ISODate): ISODate {
  if (sub.cycle === "yearly") {
    const month = String(sub.billingMonth ?? 1).padStart(2, "0");
    const year = Number(today.slice(0, 4));
    const thisYear = dayInMonth(`${year}-${month}-01`, sub.billingDay);
    return thisYear >= today ? thisYear : dayInMonth(`${year + 1}-${month}-01`, sub.billingDay);
  }
  const thisMonth = startOfMonth(today);
  const candidate = dayInMonth(thisMonth, sub.billingDay);
  return candidate >= today ? candidate : dayInMonth(addMonths(thisMonth, 1), sub.billingDay);
}

/** 월 환산 금액 — 연간 결제는 12로 나눠 원 단위 반올림 */
export function monthlyEquivalent(sub: FixedCost): number {
  return sub.cycle === "yearly" ? Math.round(sub.amount / 12) : sub.amount;
}

/** 활성 고정비의 월 환산 합계 */
export function monthlyFixedTotal(subs: FixedCost[]): number {
  return subs.filter((s) => s.active).reduce((acc, s) => acc + monthlyEquivalent(s), 0);
}

/**
 * 약정·갱신 기준일: 약정 만료일이 있으면 그 날짜, 없으면 연간 결제 항목의 다음 갱신(결제)일.
 * 월간 결제 + 만료일 없음이면 undefined.
 */
export function renewalInfo(sub: FixedCost, today: ISODate): { date: ISODate; days: number; kind: "contract" | "yearly" } | undefined {
  if (sub.contractEndsAt) return { date: sub.contractEndsAt, days: diffDays(today, sub.contractEndsAt), kind: "contract" };
  if (sub.cycle === "yearly") {
    const date = nextBillingDate(sub, today);
    return { date, days: diffDays(today, date), kind: "yearly" };
  }
  return undefined;
}

/* ───────── 여행 ───────── */

/** 박 수 */
export function tripNights(trip: Pick<Trip, "startDate" | "endDate">): number {
  return Math.max(0, diffDays(trip.startDate, trip.endDate));
}

/** "4박 5일" (당일치기면 "당일") */
export function tripLength(trip: Pick<Trip, "startDate" | "endDate">): string {
  const n = tripNights(trip);
  return n === 0 ? "당일" : `${n}박 ${n + 1}일`;
}

/** 진행 중 + 예정 여행 (출발일 순) */
export function upcomingTrips(trips: Trip[], today: ISODate): Trip[] {
  return trips.filter((t) => t.endDate >= today).sort((a, b) => a.startDate.localeCompare(b.startDate));
}

/** 다녀온 여행 (최신순) */
export function pastTrips(trips: Trip[], today: ISODate): Trip[] {
  return trips.filter((t) => t.endDate < today).sort((a, b) => b.startDate.localeCompare(a.startDate));
}

/** 연도별 여행 횟수 · 총 경비 (출발 연도 기준, 최신 연도부터) */
export function tripsByYear(trips: Trip[]): { year: string; count: number; nights: number; cost: number; trips: Trip[] }[] {
  const map = new Map<string, Trip[]>();
  for (const t of trips) {
    const y = t.startDate.slice(0, 4);
    map.set(y, [...(map.get(y) ?? []), t]);
  }
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([year, list]) => ({
      year,
      count: list.length,
      nights: list.reduce((acc, t) => acc + tripNights(t), 0),
      cost: list.reduce((acc, t) => acc + (t.totalCost ?? 0), 0),
      trips: list,
    }));
}

/* ───────── 가족 일정 ───────── */

/**
 * 반복 일정(생일·기념일)은 오늘 이후 가장 가까운 발생일, 아니면 원래 날짜.
 * 2월 29일은 평년에 2월 28일로 맞춘다.
 */
export function eventOccurrence(ev: Pick<FamilyEvent, "date" | "repeatYearly">, today: ISODate): ISODate {
  if (!ev.repeatYearly || ev.date >= today) return ev.date;
  const md = ev.date.slice(5);
  const year = Number(today.slice(0, 4));
  const at = (y: number) => {
    const first = `${y}-${md.slice(0, 2)}-01`;
    return `${y}-${md.slice(0, 2)}-${String(Math.min(Number(md.slice(3)), daysInMonth(first))).padStart(2, "0")}`;
  };
  const thisYear = at(year);
  return thisYear >= today ? thisYear : at(year + 1);
}

/** 기간 일정의 마지막 날 (하루 일정 · 매년 반복이면 발생일 그대로) */
export function eventEnd(ev: Pick<FamilyEvent, "date" | "endDate" | "repeatYearly">, occurrence: ISODate): ISODate {
  return !ev.repeatYearly && ev.endDate && ev.endDate > occurrence ? ev.endDate : occurrence;
}

/** 몇 번째 기념일인지 (반복 일정의 원래 연도 기준, 0이면 첫해) */
export function occurrenceCount(ev: FamilyEvent, occurrence: ISODate): number {
  return Number(occurrence.slice(0, 4)) - Number(ev.date.slice(0, 4));
}

/** 다가오는 가족 일정 (발생일 기준 정렬) */
export function upcomingFamilyEvents(events: FamilyEvent[], today: ISODate): { ev: FamilyEvent; date: ISODate }[] {
  return events
    .filter((ev) => !ev.done)
    .map((ev) => ({ ev, date: eventOccurrence(ev, today) }))
    .filter((x) => eventEnd(x.ev, x.date) >= today)
    .sort((a, b) => (a.date + (a.ev.time ?? "")).localeCompare(b.date + (b.ev.time ?? "")));
}

/** 아직 안 한 할 일 (날짜가 지나도 남는다) — 날짜 · 시각 순 */
export function openTodos(events: FamilyEvent[]): FamilyEvent[] {
  return events.filter((ev) => ev.category === "todo" && !ev.done).sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
}

/* ───────── 꾸준함 트래커 ───────── */

/** 이번 주(월요일 시작) 체크인 수 */
export function habitWeekCount(habit: Habit, today: ISODate): number {
  const start = startOfWeek(today);
  return habit.checkIns.filter((d) => d >= start && d <= today).length;
}

/** 최근 4주(이번 주 포함) 주별 체크인 수 — 오래된 주 → 이번 주 */
export function habitWeeks(habit: Habit, today: ISODate, weeks = 4): { start: ISODate; count: number; met: boolean }[] {
  const thisWeek = startOfWeek(today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(thisWeek, -7 * (weeks - 1 - i));
    const end = addDays(start, 6);
    const count = habit.checkIns.filter((d) => d >= start && d <= end && d <= today).length;
    return { start, count, met: count >= habit.weeklyTarget };
  });
}

/** 최근 4주 달성률 = Σ min(주간 체크인, 목표) / (목표 × 4) */
export function habitRate(habit: Habit, today: ISODate, weeks = 4): number {
  if (habit.weeklyTarget <= 0) return 0;
  const sum = habitWeeks(habit, today, weeks).reduce((acc, w) => acc + Math.min(w.count, habit.weeklyTarget), 0);
  return sum / (habit.weeklyTarget * weeks);
}

/** 목표를 채운 연속 주 수 (이번 주는 이미 달성했을 때만 포함) */
export function habitWeekStreak(habit: Habit, today: ISODate): number {
  const thisWeek = startOfWeek(today);
  const countIn = (start: ISODate) => {
    const end = addDays(start, 6);
    return habit.checkIns.filter((d) => d >= start && d <= end).length;
  };
  let n = countIn(thisWeek) >= habit.weeklyTarget ? 1 : 0;
  let cursor = addDays(thisWeek, -7);
  while (countIn(cursor) >= habit.weeklyTarget && n < 104) {
    n += 1;
    cursor = addDays(cursor, -7);
  }
  return n;
}

export function lastDate(dates: ISODate[]): ISODate | undefined {
  return dates.length ? [...dates].sort().at(-1) : undefined;
}

/* ───────── 취미 ───────── */

export function hobbyLastActivity(hobby: Hobby): ISODate | undefined {
  return lastDate(hobby.logs.map((l) => l.date));
}

/** 로그 값의 최댓값 (프리다이빙 수심 PB 등) */
export function hobbyBest(hobby: Hobby): { value: number; date: ISODate } | undefined {
  let best: { value: number; date: ISODate } | undefined;
  for (const l of hobby.logs) {
    if (l.value !== undefined && (!best || l.value > best.value)) best = { value: l.value, date: l.date };
  }
  return best;
}

/* ───────── 공용 ───────── */

/** 오늘(또는 어제)부터 거꾸로 이어진 연속 체크인 일수 */
export function streak(dates: ISODate[], today: ISODate): number {
  const set = new Set(dates);
  let cursor = set.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (set.has(cursor)) {
    n += 1;
    cursor = addDays(cursor, -1);
  }
  return n;
}

/** 최근 N일 체크 여부 (오래된 → 최신) */
export function lastNDays(dates: ISODate[], today: ISODate, n: number) {
  const set = new Set(dates);
  return Array.from({ length: n }, (_, i) => {
    const d = addDays(today, i - (n - 1));
    return { date: d, done: set.has(d) };
  });
}

export function isoNow(): ISODate {
  return toISO(new Date());
}