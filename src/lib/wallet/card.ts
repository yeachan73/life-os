import type { ISODate, RewardKind, RewardProgram } from "@/types";

/**
 * 패스(.pkpass) · 카드 이미지에서 읽어낸 멤버십 한 장 — 서버 파서와 화면이 함께 쓰는 형태.
 * 민감한 월렛 토큰은 여기에 담지 않는다 (서버 DB wallet_passes에만).
 */
export interface WalletCard {
  /** 앱에 보일 프로그램 이름 (예: 힐튼 아너스) */
  brand: string;
  kind: RewardKind;
  tier?: string;
  points?: number;
  unit: string;
  memberNumber?: string;
  memberName?: string;
  expiryDate?: ISODate;
  qrPayload?: string;
  qrFormat?: string;
  /** `passTypeIdentifier/serialNumber` — .pkpass일 때만 */
  walletKey?: string;
  url?: string;
  source: "pkpass" | "image";
}

/** POST /api/wallet/import 웹 응답 (저장은 화면에서) */
export interface WalletImportResponse {
  card: WalletCard;
  summary: string;
  /** 월렛 서버에서 자동 갱신되는 패스인지 (주기는 모든 멤버십 공통 — walletSync) */
  autoSync: boolean;
  qrFound: boolean;
  note?: string;
}

interface Brand {
  name: string;
  kind: RewardKind;
  unit: string;
  url?: string;
  /** 소문자 · 공백 제거 후 포함 여부로 비교 */
  aliases: string[];
}

/** 자주 쓰는 프로그램 — 이름을 앱에서 쓰는 한국어 이름으로 맞추고, 기존 항목과 짝을 찾는 데 쓴다 */
const BRANDS: Brand[] = [
  { name: "힐튼 아너스", kind: "hotel", unit: "P", url: "https://www.hilton.com/ko/hilton-honors/", aliases: ["hilton", "hhonors", "힐튼"] },
  { name: "아코르 ALL", kind: "hotel", unit: "P", url: "https://all.accor.com", aliases: ["accor", "아코르", "all.accor"] },
  { name: "메리어트 본보이", kind: "hotel", unit: "P", url: "https://www.marriott.com/loyalty.mi", aliases: ["marriott", "bonvoy", "메리어트", "본보이"] },
  { name: "IHG 원 리워즈", kind: "hotel", unit: "P", url: "https://www.ihg.com/onerewards", aliases: ["ihg", "인터컨티넨탈"] },
  { name: "월드 오브 하얏트", kind: "hotel", unit: "P", url: "https://world.hyatt.com", aliases: ["hyatt", "하얏트"] },
  { name: "대한항공 스카이패스", kind: "airline", unit: "마일", url: "https://www.koreanair.com", aliases: ["koreanair", "skypass", "대한항공", "스카이패스"] },
  { name: "아시아나클럽", kind: "airline", unit: "마일", url: "https://flyasiana.com", aliases: ["asiana", "아시아나"] },
];

const norm = (s: string) => s.toLowerCase().replace(/[\s\-_.·]/g, "");

/** 이름 · 조직명 · passTypeIdentifier 등 여러 단서 중 하나라도 알려진 브랜드면 그 브랜드 */
export function findBrand(...hints: (string | undefined)[]): Brand | undefined {
  const hay = hints.filter(Boolean).map((h) => norm(h!));
  return BRANDS.find((b) => b.aliases.some((a) => hay.some((h) => h.includes(norm(a)))));
}

/** 알림 배너 · 토스트용 한 줄 (예: "힐튼 아너스 Diamond (318,036 P)") */
export function summarizeCard(c: WalletCard): string {
  const pts = c.points !== undefined ? ` (${c.points.toLocaleString("en-US")} ${c.unit})` : "";
  return `${c.brand}${c.tier ? ` ${c.tier}` : ""}${pts}`;
}

const groupOf = (kind: RewardKind) => (kind === "shopping" ? "life" : "travel");

/** 이 카드가 이미 등록된 어떤 멤버십인지: 월렛 키 → 회원번호 → 브랜드 이름 순 */
export function matchReward(rewards: RewardProgram[], card: WalletCard): RewardProgram | undefined {
  if (card.walletKey) {
    const hit = rewards.find((r) => r.walletKey === card.walletKey);
    if (hit) return hit;
  }
  const num = card.memberNumber?.replace(/\s/g, "");
  if (num) {
    const hit = rewards.find((r) => r.memberNumber?.replace(/\s/g, "") === num);
    if (hit) return hit;
  }
  const brand = findBrand(card.brand);
  return rewards.find((r) => {
    if (r.kind !== card.kind) return false;
    // 회원번호가 서로 다르면 다른 사람(배우자)의 카드
    if (num && r.memberNumber && r.memberNumber.replace(/\s/g, "") !== num) return false;
    return brand ? findBrand(r.name) === brand : norm(r.name) === norm(card.brand);
  });
}

/**
 * 읽어낸 카드를 멤버십 목록에 반영한다 (있으면 갱신, 없으면 추가).
 * 읽지 못한 칸은 기존 값을 그대로 둔다. 이름 · 실적 · 소멸 정보 등 사용자가 넣은 값은 건드리지 않는다.
 */
export function applyWalletCard(
  rewards: RewardProgram[],
  card: WalletCard,
  opts: { now: string; newId: () => string },
): { rewards: RewardProgram[]; reward: RewardProgram; created: boolean } {
  const prev = matchReward(rewards, card);
  const patch: Partial<RewardProgram> = {
    ...(card.tier ? { tier: card.tier } : {}),
    ...(card.points !== undefined ? { balance: card.points } : {}),
    ...(card.memberNumber ? { memberNumber: card.memberNumber } : {}),
    ...(card.memberName ? { memberName: card.memberName } : {}),
    ...(card.qrPayload ? { qrPayload: card.qrPayload, qrFormat: card.qrFormat } : {}),
    ...(card.walletKey ? { walletKey: card.walletKey } : {}),
    ...(card.expiryDate ? { tierExpiresAt: card.expiryDate } : {}),
    lastSyncedAt: opts.now,
    syncSource: card.source,
  };
  if (prev) {
    const reward: RewardProgram = { ...prev, ...patch };
    return { rewards: rewards.map((r) => (r.id === prev.id ? reward : r)), reward, created: false };
  }
  const reward: RewardProgram = {
    id: opts.newId(),
    group: groupOf(card.kind),
    kind: card.kind,
    name: card.brand,
    balance: card.points ?? 0,
    unit: card.unit,
    url: card.url,
    ...patch,
  };
  return { rewards: [reward, ...rewards], reward, created: true };
}

/** POST /api/wallet/sync([지금 갱신]) 응답 — 화면이 받아 멤버십에 반영한다 (토큰은 담지 않는다) */
export interface WalletRefreshResponse {
  now: string;
  results: WalletRefreshResult[];
}

export type WalletRefreshResult =
  | { walletKey: string; status: "updated"; card: WalletCard }
  | { walletKey: string; status: "same" }
  | { walletKey: string; status: "error"; error: string };

/**
 * 갱신 결과를 멤버십에 반영 (크론 · [지금 갱신] 공통).
 * 바뀐 패스는 등급 · 포인트까지, 그대로인 패스는 동기화 시각만 — 모두 같은 시각(now)으로.
 * 사용자가 지운 멤버십은 되살리지 않는다(월렛 키가 같은 항목이 있을 때만 고친다).
 */
export function applyRefreshResults(rewards: RewardProgram[], results: WalletRefreshResult[], now: string): RewardProgram[] {
  let next = rewards;
  for (const r of results) {
    if (!next.some((x) => x.walletKey === r.walletKey)) continue;
    if (r.status === "updated") next = applyWalletCard(next, r.card, { now, newId: () => r.walletKey }).rewards;
    else if (r.status === "same") next = next.map((x) => (x.walletKey === r.walletKey ? { ...x, lastSyncedAt: now } : x));
  }
  return next;
}
