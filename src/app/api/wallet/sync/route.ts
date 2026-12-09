import { isSupabaseConfigured } from "@/lib/supabase/config";
import { applyWalletCard, type WalletCard } from "@/lib/wallet/card";
import { anonClient, editRewards, saveWalletLink } from "@/lib/wallet/db";
import { parsePkpass, type WalletLink } from "@/lib/wallet/pkpass";
import { uid } from "@/lib/utils";

export const maxDuration = 120;

interface DueRow {
  id: string;
  household_id: string;
  wallet_key: string;
  wallet_web_service_url: string;
  wallet_auth_token: string;
  wallet_pass_type_id: string;
  wallet_serial_number: string;
  last_modified: string | null;
}

type Fetched = { row: DueRow; status: "updated"; card: WalletCard; link: WalletLink; lastModified: string | null } | { row: DueRow; status: "same" } | { row: DueRow; status: "error"; error: string };

/** Apple PassKit 웹 서비스: GET {webServiceURL}/v1/passes/{passTypeIdentifier}/{serialNumber} */
async function fetchPass(row: DueRow): Promise<Fetched> {
  const url = `${row.wallet_web_service_url}/v1/passes/${encodeURIComponent(row.wallet_pass_type_id)}/${encodeURIComponent(row.wallet_serial_number)}`;
  try {
    const res = await fetch(url, {
      headers: { Authorization: `ApplePass ${row.wallet_auth_token}`, ...(row.last_modified ? { "If-Modified-Since": row.last_modified } : {}) },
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

/**
 * GET /api/wallet/sync — 매일 Vercel Cron이 부른다 (vercel.json). Authorization: Bearer $CRON_SECRET.
 * wallet_passes(supabase/wallet.sql)에 저장된 애플 월렛 패스를 각 회사 서버에서 다시 받아
 * 등급 · 포인트가 바뀌었으면 그 공간 문서의 멤버십을 고치고, 마지막 동기화 시각을 남긴다.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 24 || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseConfigured()) return Response.json({ error: "supabase-not-configured" }, { status: 503 });

  const sb = anonClient();
  const { data, error } = await sb.rpc("wallet_sync_due", { p_secret: secret });
  if (error) {
    console.error("[wallet-sync] wallet_sync_due failed:", error.message);
    return Response.json({ error: "wallet_sync_due failed" }, { status: 500 });
  }
  const rows = (data ?? []) as DueRow[];
  const results = await Promise.all(rows.map(fetchPass));

  const summary = { passes: rows.length, updated: 0, same: 0, failed: 0, docErrors: 0 };
  const byHousehold = new Map<string, Fetched[]>();
  for (const r of results) byHousehold.set(r.row.household_id, [...(byHousehold.get(r.row.household_id) ?? []), r]);

  for (const [household, list] of byHousehold) {
    const now = new Date().toISOString();
    // 1) 공간 문서: 바뀐 패스는 등급 · 포인트까지, 그대로인 패스는 마지막 동기화 시각만
    try {
      await editRewards(sb, secret, household, (rewards) => {
        let next = rewards;
        for (const r of list) {
          if (r.status === "updated") next = applyWalletCard(next, r.card, { now, newId: uid }).rewards;
          else if (r.status === "same") next = next.map((x) => (x.walletKey === r.row.wallet_key ? { ...x, lastSyncedAt: now } : x));
        }
        return next === rewards ? null : { rewards: next, result: true };
      });
    } catch (e) {
      summary.docErrors++;
      console.warn("[wallet-sync] doc update failed:", household, e instanceof Error ? e.message : e);
    }
    // 2) wallet_passes: 새 토큰 · 값 · 시각
    for (const r of list) {
      if (r.status === "updated") {
        summary.updated++;
        await saveWalletLink(sb, secret, household, r.card, r.link, r.lastModified).catch((e) => console.warn("[wallet-sync] save failed:", e));
      } else {
        if (r.status === "same") summary.same++;
        else summary.failed++;
        const { error: markError } = await sb.rpc("wallet_sync_mark", { p_secret: secret, p_id: r.row.id, p_error: r.status === "error" ? r.error : null });
        if (markError) console.warn("[wallet-sync] mark failed:", markError.message);
      }
    }
  }
  return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
}
