import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { WalletCard } from "@/lib/wallet/card";
import { saveWalletLink } from "@/lib/wallet/db";
import { parsePkpass, type WalletLink } from "@/lib/wallet/pkpass";

/** wallet_sync_due(cron_secret) 한 줄 — 토큰이 들어 있어 서버에서만 다룬다 */
export interface DueRow {
  id: string;
  household_id: string;
  wallet_key: string;
  wallet_web_service_url: string;
  wallet_auth_token: string;
  wallet_pass_type_id: string;
  wallet_serial_number: string;
  last_modified: string | null;
}

export type Fetched =
  | { row: DueRow; status: "updated"; card: WalletCard; link: WalletLink; lastModified: string | null }
  | { row: DueRow; status: "same" }
  | { row: DueRow; status: "error"; error: string };

/** 자동 갱신에 등록된 패스 전체 (wallet_sync_due는 cron_secret으로만 열린다) */
export async function loadDueRows(sb: SupabaseClient, cronSecret: string): Promise<DueRow[]> {
  const { data, error } = await sb.rpc("wallet_sync_due", { p_secret: cronSecret });
  if (error) throw new Error(`wallet_sync_due: ${error.message}`);
  return (data ?? []) as DueRow[];
}

type Download =
  | { status: "updated"; card: WalletCard; link: WalletLink; lastModified: string }
  | { status: "same" }
  | { status: "error"; error: string };

/** 패스 서버가 Last-Modified를 주지 않을 때(힐튼 등) 다음 If-Modified-Since로 쓸 시각: 받기 시작한 시각에서 10분 앞.
 *  시계가 조금 어긋나도 바뀐 패스를 놓치지 않게 앞당긴다 (그만큼 한 번 더 받는 건 괜찮다). */
const SKEW_MS = 10 * 60_000;

/** Apple PassKit 웹 서비스: GET {webServiceURL}/v1/passes/{passTypeIdentifier}/{serialNumber} */
async function downloadPass(link: WalletLink, walletKey: string, lastModified: string | null, force: boolean): Promise<Download> {
  const url = `${link.webServiceURL}/v1/passes/${encodeURIComponent(link.passTypeIdentifier)}/${encodeURIComponent(link.serialNumber)}`;
  const started = Date.now();
  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `ApplePass ${link.authenticationToken}`,
        // 사용자가 직접 [지금 갱신]을 누르면 If-Modified-Since 없이 새로 받는다 (서버 쪽 캐시 판단에 기대지 않게)
        ...(lastModified && !force ? { "If-Modified-Since": lastModified } : {}),
      },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if (res.status === 304) return { status: "same" };
    if (!res.ok) return { status: "error", error: `HTTP ${res.status}` };
    const parsed = await parsePkpass(await res.arrayBuffer());
    if (!parsed.link || parsed.card.walletKey !== walletKey) return { status: "error", error: "다른 패스가 돌아왔어요" };
    return {
      status: "updated",
      card: parsed.card,
      link: parsed.link,
      lastModified: res.headers.get("last-modified") ?? new Date(started - SKEW_MS).toUTCString(),
    };
  } catch (error) {
    return { status: "error", error: error instanceof Error ? error.message : String(error) };
  }
}

export async function fetchPass(row: DueRow, opts: { force?: boolean } = {}): Promise<Fetched> {
  const link: WalletLink = {
    webServiceURL: row.wallet_web_service_url,
    authenticationToken: row.wallet_auth_token,
    passTypeIdentifier: row.wallet_pass_type_id,
    serialNumber: row.wallet_serial_number,
  };
  return { row, ...(await downloadPass(link, row.wallet_key, row.last_modified, !!opts.force)) };
}

/**
 * 올린 .pkpass 파일이 예전에 받아 둔 것일 수 있다 → 웹 서비스가 있으면 회사 서버에서 지금 것을 받아 그걸로 연동한다
 * (예전 파일이 오늘 갱신된 포인트를 되돌리지 않게). 서버에 닿지 않으면 파일 그대로.
 */
export async function freshestPass(
  card: WalletCard,
  link: WalletLink,
): Promise<{ card: WalletCard; link: WalletLink; lastModified: string | null }> {
  const r = await downloadPass(link, card.walletKey ?? "", null, true);
  if (r.status === "updated") return { card: r.card, link: r.link, lastModified: r.lastModified };
  if (r.status === "error") console.warn("[wallet] latest pass fetch failed, using uploaded file:", r.error);
  return { card, link, lastModified: null };
}

/** wallet_passes에 결과를 남긴다: 새 토큰 · 값 · 시각, 또는 확인 시각 · 실패 사유 */
export async function recordResults(sb: SupabaseClient, cronSecret: string, household: string, list: Fetched[]): Promise<void> {
  for (const r of list) {
    if (r.status === "updated") {
      await saveWalletLink(sb, cronSecret, household, r.card, r.link, r.lastModified).catch((e) => console.warn("[wallet-sync] save failed:", e));
    } else {
      const { error } = await sb.rpc("wallet_sync_mark", { p_secret: cronSecret, p_id: r.row.id, p_error: r.status === "error" ? r.error : null });
      if (error) console.warn("[wallet-sync] mark failed:", error.message);
    }
  }
}
