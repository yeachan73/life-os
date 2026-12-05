import type { ISODate } from "@/types";

/**
 * 날짜별 메모(notes) 다루기 — 주기 완료 · 루틴 체크 · 습관 체크인처럼 '날짜만 쌓이는 기록'에
 * 그날의 세부 내용(어디서 · 누구에게 · 어떻게)을 덧붙여 둔다. 지금은 보관 · 표시만 하고,
 * 나중에 제안 · 판단에 쓰려고 모은다.
 */
export type DateNotes = Record<ISODate, string>;

/** 메모를 붙이거나(빈 값이면 그대로) 지운다(remove). 비면 undefined로 정리. */
export function setDateNote(notes: DateNotes | undefined, date: ISODate, note: string | undefined, remove = false): DateNotes | undefined {
  const text = note?.trim();
  if (!remove && !text) return notes;
  const next: DateNotes = { ...(notes ?? {}) };
  if (remove) delete next[date];
  else next[date] = text!;
  // 오래된 메모가 끝없이 쌓이지 않게 최근 120개만
  const keys = Object.keys(next).sort((a, b) => b.localeCompare(a));
  for (const k of keys.slice(120)) delete next[k];
  return keys.length ? next : undefined;
}
