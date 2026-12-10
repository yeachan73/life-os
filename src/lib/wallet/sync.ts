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

/** Apple PassKit 웹 서비스: GET {webServiceURL}/v1/passes/{passTypeIdentifier}/{serialNumber} */
export async function fetchPass(row: DueRow, opts: { force?: boolean } = {}): Promise<Fetched> {
  const url = `${row.wallet_web_service_url}/v1/passes/${encodeURIComponent(row.wallet_pass_type_id)}/${encodeURIComponent(row.wallet_serial_number)}`;
  try {
    const res = await fetch(url, {
      headers: {
        Authorization: `ApplePass ${row.wallet_auth_token}`,
        // 사용자가 직접 [지금 갱신]을 누르면 If-Modified-Since 없이 새로 받는다 (서버 쪽 캐시 판단에 기대지 않게)
        ...(row.last_modified && !opts.force ? { "If-Modified-Since": row.last_modified } : {}),
      },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if (res.status === 304) return { row, status: "same" };
    if (!res.ok) return { row, status: "error", error: `HTTP ${res.status}` };
    const { card, link } = await parsePkpass(await res.arrayBuffer());
    if (!link || card.walletKey !== row.wallet_key) return { row, status: "error", error: "다른 패스가 돌아왔어요" };
    return { row, status: "updated", card, link, lastModified: res.headers.get("last-modified") };
  } catch (error) {
    return { row, status: "error", error: error instanceof Error ? error.message : String(error) };
  }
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
