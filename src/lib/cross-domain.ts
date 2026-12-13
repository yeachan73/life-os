/**
 * 교차 인지 엔진 (Cross-Domain Intelligence).
 *
 * 6개 탭의 날짜 · 금액 데이터를 하나의 타임라인과 월별 현금흐름으로 모아 "탭 하나만 봐서는 안 보이는" 문제를 찾는다.
 *  1) 일정 충돌   (날짜 × 날짜) : 여행 기간과 겹치거나 앞뒤로 빠듯한 검진·접종·기념일·취미 일정
 *  2) 현금흐름 집중 (돈 × 돈)    : 같은 달에 몰리는 연간 고정비 갱신 + 여행 예산 + 고가 위시리스트
 *  3) 맥락 연동    (일정 × 주기/취미) : 출발 전 챙길 개인관리, 2주 이상 멈춘 운동·취미
 * 순수 함수만 두어 클라이언트 · `/api/ai/briefing` 서버가 같은 결과를 낸다.
 */
import type { AppData, CareItem, FamilyEvent, Hobby, Habit, ISODate, Trip } from "@/types";
import { careInfo, eventEnd, eventOccurrence, hobbyLastActivity, lastDate, nextBillingDate, upcomingTrips } from "@/lib/domain";
import { buildMilestones, type Milestone } from "@/lib/family";
import { addDays, addMonths, diffDays, startOfMonth } from "@/lib/date";
import { FAMILY_CATEGORY_LABEL } from "@/lib/constants";

/* ───────────────────────── 1. 통합 타임라인 ───────────────────────── */

export type TimelineSource = "trip" | "family" | "baby" | "care" | "hobby";

export interface TimelineEvent {
  /** 고유 키 (source:refId:date) */
  key: string;
  source: TimelineSource;
  refId: string;
  title: string;
  /** 분류 라벨 (예: "여행", "산전 검사", "생일") */
  label: string;
  date: ISODate;
  /** 여행처럼 기간이 있는 일정의 마지막 날 */
  endDate?: ISODate;
  time?: string;
  /** 날짜가 확정된 약속(예약 · 기념일)인지. false면 권장일 */
  fixed: boolean;
  /** 날짜를 옮길 수 있는 일정인지 (병원 · 취미 세션 · 주기) */
  movable: boolean;
  href: string;
}

const BABY_LABEL: Record<Milestone["kind"], string> = {
  checkup: "정기검진",
  test: "산전 검사",
  vaccine: "예방접종",
  admin: "행정·신청",
  prep: "출산 준비",
  celebration: "아이 기념일",
};

function tripEvent(t: Trip): TimelineEvent {
  return {
    key: `trip:${t.id}:${t.startDate}`,
    source: "trip",
    refId: t.id,
    title: t.title,
    label: "여행",
    date: t.startDate,
    endDate: t.endDate,
    fixed: true,
    movable: false,
    href: "/travel",
  };
}

function familyEvent(ev: FamilyEvent, date: ISODate): TimelineEvent {
  return {
    key: `family:${ev.id}:${date}`,
    source: "family",
    refId: ev.id,
    title: ev.title,
    label: FAMILY_CATEGORY_LABEL[ev.category],
    date,
    endDate: eventEnd(ev, date) !== date ? eventEnd(ev, date) : undefined,
    time: ev.time,
    fixed: true,
    movable: ev.category === "hospital" || ev.category === "gathering",
    href: "/family",
  };
}

function babyEvent(m: Milestone): TimelineEvent {
  return {
    key: `baby:${m.key}:${m.effectiveDate}`,
    source: "baby",
    refId: m.key,
    title: m.title,
    label: BABY_LABEL[m.kind],
    date: m.effectiveDate,
    time: m.time,
    fixed: m.scheduled || m.kind === "celebration",
    // 행정·준비는 기간 안 아무 날이나 하면 되므로 충돌 대상에서 빠진다
    movable: m.kind !== "celebration",
    href: "/family",
  };
}

function careEvent(item: CareItem, today: ISODate): TimelineEvent {
  const info = careInfo(item, today);
  return {
    key: `care:${item.id}:${info.dueDate}`,
    source: "care",
    refId: item.id,
    title: item.name,
    label: "주기 권장일",
    date: info.dueDate,
    fixed: false,
    movable: true,
    href: `/care#${item.id}`,
  };
}

/**
 * 모든 탭의 일정을 하나의 타임라인으로 모은다. (기본: 오늘 ~ 90일)
 * - 여행: 기간 일정 1개 / 가족 일정: 반복 일정은 다음 발생일 / 육아: 완료 안 된 마일스톤
 * - 주기: 권장일(soft) / 취미: 예약된 세션
 */
export function getAllTimelineEvents(
  data: AppData,
  today: ISODate,
  { from = today, to = addDays(today, 90), includeCare = true }: { from?: ISODate; to?: ISODate; includeCare?: boolean } = {},
): TimelineEvent[] {
  const out: TimelineEvent[] = [];
  for (const t of upcomingTrips(data.trips, today)) {
    if (t.startDate <= to && t.endDate >= from) out.push(tripEvent(t));
  }
  for (const ev of data.familyEvents) {
    if (ev.done) continue;
    const date = eventOccurrence(ev, from);
    if (date <= to && eventEnd(ev, date) >= from) out.push(familyEvent(ev, date));
  }
  if (data.child) {
    for (const m of buildMilestones(data.child, data.milestones, today)) {
      if (m.done) continue;
      if (m.effectiveDate >= from && m.effectiveDate <= to) out.push(babyEvent(m));
    }
  }
  if (includeCare) {
    for (const c of data.careItems) {
      const e = careEvent(c, today);
      if (e.date >= from && e.date <= to) out.push(e);
    }
  }
  for (const h of data.hobbies) {
    for (const s of h.sessions) {
      if (s.date >= from && s.date <= to) {
        out.push({
          key: `hobby:${s.id}:${s.date}`,
          source: "hobby",
          refId: h.id,
          title: s.title,
          label: h.name,
          date: s.date,
          time: s.time,
          fixed: true,
          movable: true,
          href: "/growth",
        });
      }
    }
  }
  return out.sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
}

/** 홈 "2주 안의 일정": 여행은 출발 · 귀국 두 줄로 펼치고, 주기 권장일은 제외한다 */
export interface AgendaItem {
  key: string;
  date: ISODate;
  time?: string;
  title: string;
  label: string;
  source: TimelineSource;
  href: string;
}

export function agendaWithin(data: AppData, today: ISODate, days = 14): AgendaItem[] {
  const to = addDays(today, days);
  const out: AgendaItem[] = [];
  for (const e of getAllTimelineEvents(data, today, { to, includeCare: false })) {
    if (e.source === "trip") {
      const trip = data.trips.find((t) => t.id === e.refId);
      const outbound = trip?.flights.find((f) => f.date === e.date);
      const inbound = trip?.flights.find((f) => f.date === e.endDate);
      if (e.date >= today) out.push({ key: `${e.key}:out`, date: e.date, time: outbound?.departTime, title: `${e.title} 출발`, label: "여행", source: "trip", href: e.href });
      if (e.endDate && e.endDate !== e.date && e.endDate <= to)
        out.push({ key: `${e.key}:in`, date: e.endDate, time: inbound?.arriveTime?.replace(/\s.*$/, ""), title: `${e.title} 귀국`, label: "여행", source: "trip", href: e.href });
      continue;
    }
    // 권장 기간만 있는 육아 행정·준비 항목은 일정표가 아니라 할 일 목록에서 다룬다
    if (e.source === "baby" && !e.fixed && (e.label === "행정·신청" || e.label === "출산 준비")) continue;
    // 며칠 이어지는 가족 일정(예: 산후조리원 2주)은 시작 · 끝 두 줄로
    if (e.endDate && e.endDate !== e.date) {
      if (e.date >= today) out.push({ key: `${e.key}:start`, date: e.date, time: e.time, title: `${e.title} 시작`, label: e.label, source: e.source, href: e.href });
      if (e.endDate <= to) out.push({ key: `${e.key}:end`, date: e.endDate, title: `${e.title} 끝`, label: e.label, source: e.source, href: e.href });
      continue;
    }
    out.push({ key: e.key, date: e.date, time: e.time, title: e.title, label: e.label, source: e.source, href: e.href });
  }
  return out.sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? "")));
}

/* ───────────────────────── 1-1. 일정 충돌 감지 ───────────────────────── */

export type ConflictKind = "overlap" | "tight" | "same-time" | "trip-overlap";

export interface ScheduleConflict {
  key: string;
  kind: ConflictKind;
  /** 기준 일정 (주로 여행) */
  anchor: TimelineEvent;
  /** 겹치는 일정 */
  other: TimelineEvent;
  severity: "high" | "mid";
}

function minutes(time?: string): number | undefined {
  if (!time) return undefined;
  const m = /^(\d{1,2}):(\d{2})/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : undefined;
}

/**
 * 규칙
 * - overlap: 여행 기간 안에 검진·접종·병원·기념일·취미 세션 → 확정 일정이면 high, 권장일이면 mid
 * - tight: 출발 전날 / 귀국 다음 날의 확정 일정 → mid ("앞뒤로 빠듯")
 * - trip-overlap: 여행끼리 기간이 겹침 → high
 * - same-time: 같은 날 확정 일정 두 개의 시작 시각이 90분 이내 → mid
 * 주기 권장일은 옮기기 쉬워 충돌 대신 "맥락 연동 제안"으로 다룬다.
 */
export function detectConflicts(data: AppData, today: ISODate, horizonDays = 75): ScheduleConflict[] {
  const events = getAllTimelineEvents(data, today, { to: addDays(today, horizonDays), includeCare: false });
  const trips = events.filter((e) => e.source === "trip");
  const others = events.filter((e) => e.source !== "trip" && e.date >= today);
  const out: ScheduleConflict[] = [];

  for (const trip of trips) {
    const end = trip.endDate ?? trip.date;
    for (const o of others) {
      // 권장 기간만 있는 행정·준비 항목은 여행 중에도 온라인으로 처리할 수 있으므로 제외
      if (o.source === "baby" && !o.fixed && (o.label === "행정·신청" || o.label === "출산 준비")) continue;
      if (o.date >= trip.date && o.date <= end) {
        out.push({ key: `conflict:${trip.refId}:${o.key}`, kind: "overlap", anchor: trip, other: o, severity: o.fixed ? "high" : "mid" });
      } else if (o.fixed && (o.date === addDays(trip.date, -1) || o.date === addDays(end, 1))) {
        out.push({ key: `conflict:${trip.refId}:${o.key}:tight`, kind: "tight", anchor: trip, other: o, severity: "mid" });
      }
    }
  }

  for (let i = 0; i < trips.length; i++) {
    for (let j = i + 1; j < trips.length; j++) {
      const a = trips[i];
      const b = trips[j];
      if (b.date <= (a.endDate ?? a.date) && a.date <= (b.endDate ?? b.date)) {
        out.push({ key: `conflict:${a.refId}:${b.key}:trips`, kind: "trip-overlap", anchor: a, other: b, severity: "high" });
      }
    }
  }

  const fixedOthers = others.filter((o) => o.fixed && o.time);
  for (let i = 0; i < fixedOthers.length; i++) {
    for (let j = i + 1; j < fixedOthers.length; j++) {
      const a = fixedOthers[i];
      const b = fixedOthers[j];
      if (a.date !== b.date) continue;
      const ma = minutes(a.time);
      const mb = minutes(b.time);
      if (ma !== undefined && mb !== undefined && Math.abs(ma - mb) < 90) {
        out.push({ key: `conflict:${a.key}:${b.key}:time`, kind: "same-time", anchor: a, other: b, severity: "mid" });
      }
    }
  }

  const rank = { high: 0, mid: 1 } as const;
  return out.sort((a, b) => rank[a.severity] - rank[b.severity] || a.other.date.localeCompare(b.other.date));
}

/* ───────────────────────── 2. 현금흐름 집중 ───────────────────────── */

export interface CashflowItem {
  source: "renewal" | "trip" | "wish";
  refId: string;
  title: string;
  amount: number;
  date: ISODate;
  href: string;
}

export interface CashflowMonth {
  /** YYYY-MM */
  month: string;
  items: CashflowItem[];
  total: number;
  /** 월 예산 대비 비율 */
  ratio: number;
  /** 경고 대상 여부 */
  heavy: boolean;
}

/** 고가 위시리스트 기준 */
export const BIG_WISH_PRICE = 300_000;

/**
 * 이번 달 포함 N개월의 "평소와 다른 목돈" 지출 예측.
 * 월 생활비 예산의 50%(최소 100만원)를 넘고, 서로 다른 출처가 2건 이상 몰리면 heavy.
 */
export function cashflowForecast(data: AppData, today: ISODate, months = 4): CashflowMonth[] {
  const start = startOfMonth(today);
  const budget = data.profile.monthlyBudget;
  const threshold = Math.max(1_000_000, budget * 0.5);
  return Array.from({ length: months }, (_, i) => {
    const month = addMonths(start, i).slice(0, 7);
    const items: CashflowItem[] = [];
    for (const f of data.fixedCosts) {
      if (!f.active || f.cycle !== "yearly") continue;
      // 이번 달은 아직 결제 전인 것만
      const next = nextBillingDate(f, i === 0 ? today : `${month}-01`);
      if (next.slice(0, 7) === month) items.push({ source: "renewal", refId: f.id, title: `${f.name} 연간 결제`, amount: f.amount, date: next, href: "/finance#fixed" });
    }
    for (const t of data.trips) {
      if (t.startDate.slice(0, 7) === month && t.startDate >= today && t.budget) {
        items.push({ source: "trip", refId: t.id, title: `${t.title} 경비`, amount: t.budget, date: t.startDate, href: "/travel" });
      }
    }
    for (const w of data.wishlist) {
      if (!w.purchased && w.targetDate && w.targetDate >= today && w.targetDate.slice(0, 7) === month && w.price >= BIG_WISH_PRICE) {
        items.push({ source: "wish", refId: w.id, title: w.name, amount: w.price, date: w.targetDate, href: "/finance" });
      }
    }
    items.sort((a, b) => a.date.localeCompare(b.date));
    const total = items.reduce((acc, x) => acc + x.amount, 0);
    const sources = new Set(items.map((x) => x.source)).size;
    return { month, items, total, ratio: budget > 0 ? total / budget : 0, heavy: total >= threshold && (sources >= 2 || items.length >= 3) };
  });
}

/* ───────────────────────── 3. 맥락 연동 ───────────────────────── */

export interface PreTripCare {
  trip: Trip;
  days: number;
  items: { item: CareItem; overdue: boolean; dueDate: ISODate }[];
}

/**
 * 7일 안에 출발하는 여행이 있으면, 개인관리 주기 중 이미 초과 · 임박했거나 여행 중에 권장일이 오는 것을 모은다.
 * (여행지에서 하기 어려운 머리 커트 · 네일 · 눈썹 등)
 */
export function preTripCare(data: AppData, today: ISODate): PreTripCare | undefined {
  const trip = upcomingTrips(data.trips, today).find((t) => t.startDate > today && diffDays(today, t.startDate) <= 7);
  if (!trip) return undefined;
  const items = data.careItems
    .filter((c) => c.category === "personal")
    .map((item) => ({ item, info: careInfo(item, today) }))
    .filter(({ info }) => info.status !== "ok" || info.dueDate <= trip.endDate)
    .sort((a, b) => b.info.ratio - a.info.ratio)
    .map(({ item, info }) => ({ item, overdue: info.status === "overdue", dueDate: info.dueDate }));
  return items.length ? { trip, days: diffDays(today, trip.startDate), items } : undefined;
}

export interface IdleActivity {
  kind: "habit" | "hobby";
  id: string;
  name: string;
  /** 마지막 기록일 (없으면 undefined) */
  last?: ISODate;
  idleDays: number;
}

/** 운동 습관 · 취미 기록이 14일 이상 비어 있는 것 */
export function idleActivities(data: AppData, today: ISODate, threshold = 14): IdleActivity[] {
  const out: IdleActivity[] = [];
  const push = (kind: IdleActivity["kind"], h: Habit | Hobby, last: ISODate | undefined) => {
    const idleDays = last ? diffDays(last, today) : Infinity;
    if (idleDays >= threshold) out.push({ kind, id: h.id, name: "title" in h ? h.title : h.name, last, idleDays: Number.isFinite(idleDays) ? idleDays : threshold });
  };
  for (const h of data.habits) if (h.area === "fitness") push("habit", h, lastDate(h.checkIns));
  for (const h of data.hobbies) push("hobby", h, hobbyLastActivity(h));
  return out.sort((a, b) => b.idleDays - a.idleDays);
}
