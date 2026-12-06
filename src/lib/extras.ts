import type { ISODate } from "@/types";

/**
 * 추가 정보(extras) — 앱에 정해진 칸이 없는 세부 정보를 "라벨 → 값"으로 쌓아둔다.
 * 예: { "퇴소일": "2027-02-02", "담당": "김민지 원장", "보증 기간": "2년" }
 * 화면에는 기본으로 보이지 않고, 카드의 [자세히]에서 본다. AI는 기존 라벨을 다시 쓰도록 안내받는다.
 */
export type Extras = Record<string, string>;

const MAX_KEYS = 30;
const MAX_LABEL = 20;
const MAX_VALUE = 200;

export function cleanLabel(label: unknown): string {
  return typeof label === "string" ? label.replace(/\s+/g, " ").trim().slice(0, MAX_LABEL) : "";
}

/** AI · 입력에서 온 extras를 정리: [{key,value}] 목록이나 객체 → { 라벨: 값 | null(지우기) } */
export function parseExtras(raw: unknown): Record<string, string | null> | undefined {
  const pairs: [unknown, unknown][] = Array.isArray(raw)
    ? (raw as { key?: unknown; value?: unknown }[]).filter((p) => p && typeof p === "object").map((p) => [p.key, p.value])
    : raw && typeof raw === "object"
      ? Object.entries(raw as Record<string, unknown>)
      : [];
  const out: Record<string, string | null> = {};
  for (const [k, v] of pairs) {
    const label = cleanLabel(k);
    if (!label) continue;
    if (v === null || v === "null") out[label] = null;
    else if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
      const value = String(v).trim().slice(0, MAX_VALUE);
      if (value) out[label] = value;
    }
  }
  return Object.keys(out).length ? out : undefined;
}

/** 기존 extras에 합치기 (null은 지우기). 비면 undefined */
export function mergeExtras(prev: Extras | undefined, patch: Record<string, string | null> | undefined): Extras | undefined {
  if (!patch) return prev;
  const next: Extras = { ...(prev ?? {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  const keys = Object.keys(next);
  for (const k of keys.slice(MAX_KEYS)) delete next[k];
  return keys.length ? next : undefined;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

/** 값 보기 좋게: 날짜 → "2027년 2월 2일 (화)", 큰 숫자 → 1,234,000 */
export function formatExtraValue(value: string, today?: ISODate): string {
  if (DATE_RE.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    const w = WEEK[new Date(y, m - 1, d).getDay()];
    const sameYear = today ? today.slice(0, 4) === value.slice(0, 4) : false;
    return `${sameYear ? "" : `${y}년 `}${m}월 ${d}일 (${w})`;
  }
  if (/^-?\d{4,}$/.test(value)) return Number(value).toLocaleString("ko-KR");
  return value;
}

/** 데이터 전체에서 쓰인 extras 라벨 (많이 쓴 순) — AI가 같은 의미에 새 라벨을 만들지 않게 */
export function extraLabels(collections: unknown[][]): string[] {
  const count = new Map<string, number>();
  for (const list of collections)
    for (const item of list) {
      const ex = (item as { extras?: Extras } | null)?.extras;
      if (ex) for (const k of Object.keys(ex)) count.set(k, (count.get(k) ?? 0) + 1);
    }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([k]) => k);
}
