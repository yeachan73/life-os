/**
 * 카드 · 혜택 도메인 함수 (서버/클라이언트 공용 순수 함수).
 */
import type { CardPromo, CardPromoStatus, Gifticon, ISODate, RaffleEvent, RaffleResult } from "@/types";
import { diffDays } from "@/lib/date";

export const CARD_STATUS_LABEL: Record<CardPromoStatus, string> = {
  active: "진행중",
  achieved: "조건달성",
  "cancel-wait": "해지대기",
  cancelled: "해지완료",
};

export const CARD_STATUS_ORDER: CardPromoStatus[] = ["active", "achieved", "cancel-wait", "cancelled"];

export const RAFFLE_RESULT_LABEL: Record<RaffleResult, string> = {
  pending: "발표 대기",
  won: "당첨",
  lost: "미당첨",
};

export interface CardPromoInfo {
  ratio: number;
  shortfall: number;
  /** 실적 마감까지 남은 일수 (지났으면 음수) */
  daysLeft: number;
  met: boolean;
  /** 혜택 지급이 끝났고 해지 권장일까지 남은 일수 */
  cancelDays?: number;
}

export function cardPromoInfo(p: CardPromo, today: ISODate): CardPromoInfo {
  const met = p.currentAmount >= p.targetAmount;
  return {
    ratio: p.targetAmount > 0 ? p.currentAmount / p.targetAmount : 0,
    shortfall: Math.max(0, p.targetAmount - p.currentAmount),
    daysLeft: diffDays(today, p.deadline),
    met,
    cancelDays: p.cancelAfter ? diffDays(today, p.cancelAfter) : undefined,
  };
}

/** 마감 순 → 상태 순 정렬 (진행 중인 것이 위로) */
export function sortCardPromos(list: CardPromo[]): CardPromo[] {
  return [...list].sort(
    (a, b) => CARD_STATUS_ORDER.indexOf(a.status) - CARD_STATUS_ORDER.indexOf(b.status) || a.deadline.localeCompare(b.deadline),
  );
}

function norm(s: string): string {
  return s.replace(/\s+/g, "").toLowerCase();
}

/**
 * 승인 문자/AI가 추출한 카드명으로 실적을 쌓아야 하는 카드 이벤트를 찾는다.
 * 진행중(active) 이벤트만, 카드명 · 별칭 · 카드사명(첫 단어)으로 비교한다.
 */
export function matchCardPromo(promos: CardPromo[], cardText: string | undefined): CardPromo | undefined {
  if (!cardText?.trim()) return undefined;
  const text = norm(cardText);
  const active = promos.filter((p) => p.status === "active");
  const keys = (p: CardPromo) => [p.cardName, p.cardName.split(/\s+/)[0], ...(p.aliases ?? [])].map(norm).filter((k) => k.length >= 2);
  // 긴 키가 먼저 맞는 카드를 우선 (예: "현대카드 M" > "현대")
  let best: { p: CardPromo; len: number } | undefined;
  for (const p of active) {
    for (const k of keys(p)) {
      if ((text.includes(k) || k.includes(text)) && (!best || k.length > best.len)) best = { p, len: k.length };
    }
  }
  return best?.p;
}

export function gifticonDays(g: Gifticon, today: ISODate): number {
  return diffDays(today, g.expiresAt);
}

/** 사용 안 한 것 → 유효기간 임박 순, 사용 완료는 뒤로 */
export function sortGifticons(list: Gifticon[]): Gifticon[] {
  return [...list].sort((a, b) => Number(a.used) - Number(b.used) || a.expiresAt.localeCompare(b.expiresAt));
}

/** 발표 대기 → 발표일 순, 결과 나온 것은 뒤로 */
export function sortRaffles(list: RaffleEvent[]): RaffleEvent[] {
  return [...list].sort(
    (a, b) => Number(a.result !== "pending") - Number(b.result !== "pending") || (a.result === "pending" ? a.announceAt.localeCompare(b.announceAt) : b.announceAt.localeCompare(a.announceAt)),
  );
}
