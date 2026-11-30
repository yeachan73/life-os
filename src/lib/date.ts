import type { ISODate } from "@/types";

const DAY = 86_400_000;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

function pad(n: number) {
  return String(n).padStart(2, "0");
}

export function toISO(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** ISODate → 로컬 자정 Date */
export function fromISO(iso: ISODate): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function todayISO(): ISODate {
  return toISO(new Date());
}

export function addDays(iso: ISODate, days: number): ISODate {
  const d = fromISO(iso);
  d.setDate(d.getDate() + days);
  return toISO(d);
}

export function addMonths(iso: ISODate, months: number): ISODate {
  const d = fromISO(iso);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + months);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last));
  return toISO(d);
}

/** b - a (일) */
export function diffDays(a: ISODate, b: ISODate): number {
  return Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / DAY);
}

export function weekday(iso: ISODate): string {
  return WEEKDAYS[fromISO(iso).getDay()];
}

/** 11월 30일 (월) */
export function formatMD(iso: ISODate, withWeekday = true): string {
  const d = fromISO(iso);
  const base = `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return withWeekday ? `${base} (${WEEKDAYS[d.getDay()]})` : base;
}

/** 2026. 11. 30. */
export function formatDot(iso: ISODate): string {
  const d = fromISO(iso);
  return `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
}

/** 11/30 */
export function formatShort(iso: ISODate): string {
  const d = fromISO(iso);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

/** 이벤트까지 남은 일수 → D-3 / D-Day / D+2 */
export function dDay(target: ISODate, today: ISODate): string {
  const n = diffDays(today, target);
  if (n === 0) return "D-Day";
  return n > 0 ? `D-${n}` : `D+${-n}`;
}

/** 상대 표현: 오늘 / 내일 / 3일 후 / 2일 전 */
export function relativeDay(target: ISODate, today: ISODate): string {
  const n = diffDays(today, target);
  if (n === 0) return "오늘";
  if (n === 1) return "내일";
  if (n === 2) return "모레";
  if (n === -1) return "어제";
  return n > 0 ? `${n}일 후` : `${-n}일 전`;
}

/** 오늘 포함 다음 요일(0=일 … 6=토). 오늘이 해당 요일이면 오늘 */
export function nextWeekday(today: ISODate, dow: number): ISODate {
  const d = fromISO(today);
  const delta = (dow - d.getDay() + 7) % 7;
  return addDays(today, delta);
}

/** 이번 주 월요일 */
export function startOfWeek(iso: ISODate): ISODate {
  const d = fromISO(iso);
  const delta = (d.getDay() + 6) % 7;
  return addDays(iso, -delta);
}

export function startOfMonth(iso: ISODate): ISODate {
  return `${iso.slice(0, 7)}-01`;
}

export function daysInMonth(iso: ISODate): number {
  const d = fromISO(iso);
  return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
}

export function isSameMonth(a: ISODate, b: ISODate): boolean {
  return a.slice(0, 7) === b.slice(0, 7);
}

export function greeting(hour: number): string {
  if (hour < 5) return "늦은 밤이에요";
  if (hour < 11) return "좋은 아침이에요";
  if (hour < 17) return "좋은 오후예요";
  if (hour < 21) return "편안한 저녁이에요";
  return "오늘도 수고했어요";
}
