import type { WalletSyncInterval, WalletSyncSetting } from "@/types";

/**
 * 멤버십 패스 갱신 주기 — 화면 · 자동 갱신(/api/wallet/sync 크론)이 함께 쓴다.
 *
 * 모든 멤버십이 같은 주기 · 같은 시각에 한꺼번에 갱신된다. 크론은 매일 06:00(KST, vercel.json의 21:00 UTC)에 돌고,
 * 공간마다 이 설정을 보고 "갱신할 날"인지 정한다. 주기는 마지막 갱신(자동 · [지금 갱신] 모두)부터 센다.
 */

export const SYNC_INTERVALS: { value: WalletSyncInterval; label: string; tile: string; days: number | null }[] = [
  { value: "daily", label: "매일", tile: "매일 갱신", days: 1 },
  { value: "3d", label: "3일", tile: "3일마다 갱신", days: 3 },
  { value: "weekly", label: "매주", tile: "매주 갱신", days: 7 },
  { value: "manual", label: "수동", tile: "수동 갱신", days: null },
];

export const DEFAULT_WALLET_SYNC: WalletSyncSetting = { interval: "daily" };

/** 크론 시각: 매일 21:00 UTC = 06:00 KST */
const CRON_UTC_HOUR = 21;
const HOUR = 3_600_000;

export function parseWalletSync(v: Record<string, unknown>): WalletSyncSetting {
  const interval = SYNC_INTERVALS.some((x) => x.value === v.interval) ? (v.interval as WalletSyncInterval) : DEFAULT_WALLET_SYNC.interval;
  return { interval, ...(typeof v.lastRunAt === "string" ? { lastRunAt: v.lastRunAt } : {}) };
}

export function intervalInfo(interval: WalletSyncInterval) {
  return SYNC_INTERVALS.find((x) => x.value === interval) ?? SYNC_INTERVALS[0];
}

/**
 * 이 시각(at)에 도는 크론이 공간 전체를 갱신해야 하는지.
 * - 매일: 항상 (매일 06:00이라는 약속을 지킨다)
 * - 3일 · 매주: 마지막 갱신부터 그 기간이 지났으면. 크론 시각이 조금 밀려도 하루를 건너뛰지 않게 6시간 여유
 * - 수동: 하지 않는다
 */
export function isSyncDue(setting: WalletSyncSetting | undefined, at: Date): boolean {
  const s = setting ?? DEFAULT_WALLET_SYNC;
  const days = intervalInfo(s.interval).days;
  if (days === null) return false;
  if (days === 1 || !s.lastRunAt) return true;
  const last = new Date(s.lastRunAt).getTime();
  if (Number.isNaN(last)) return true;
  return at.getTime() - last >= days * 24 * HOUR - 6 * HOUR;
}

/** 다음 자동 갱신 예정 시각 (수동이면 null) */
export function nextSyncAt(setting: WalletSyncSetting | undefined, now: Date): Date | null {
  const s = setting ?? DEFAULT_WALLET_SYNC;
  if (intervalInfo(s.interval).days === null) return null;
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), CRON_UTC_HOUR));
  if (first.getTime() <= now.getTime()) first.setUTCDate(first.getUTCDate() + 1);
  for (let i = 0; i < 9; i++) {
    const at = new Date(first.getTime() + i * 24 * HOUR);
    if (isSyncDue(s, at)) return at;
  }
  return null;
}
