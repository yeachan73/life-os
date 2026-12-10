import { requireApiUser } from "@/lib/supabase/api-guard";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServer } from "@/lib/supabase/server";
import { applyRefreshResults, type WalletRefreshResponse, type WalletRefreshResult } from "@/lib/wallet/card";
import { anonClient, editDoc } from "@/lib/wallet/db";
import { isSyncDue, parseWalletSync } from "@/lib/wallet/schedule";
import { fetchPass, loadDueRows, recordResults, type DueRow, type Fetched } from "@/lib/wallet/sync";
import type { RewardProgram } from "@/types";

export const maxDuration = 120;

const cronSecret = () => {
  const s = process.env.CRON_SECRET ?? "";
  return s.length >= 24 ? s : null;
};

/** 한 공간의 패스를 모두 받아 온다 (같은 시각으로 한꺼번에) */
function fetchAll(rows: DueRow[], force = false): Promise<Fetched[]> {
  return Promise.all(rows.map((r) => fetchPass(r, { force })));
}

/** 토큰 · 행 정보를 뺀 결과 (화면 · 문서 반영용) */
function toResult(r: Fetched): WalletRefreshResult {
  const walletKey = r.row.wallet_key;
  if (r.status === "updated") return { walletKey, status: "updated", card: r.card };
  if (r.status === "error") return { walletKey, status: "error", error: r.error };
  return { walletKey, status: "same" };
}

/**
 * GET /api/wallet/sync — 매일 06:00(KST) Vercel Cron이 부른다 (vercel.json). Authorization: Bearer $CRON_SECRET.
 * 공간마다 문서의 갱신 주기(walletSync: 매일 · 3일 · 매주 · 수동)를 보고, 갱신할 날이면 그 공간의 패스를 모두
 * 각 회사 서버에서 다시 받아 등급 · 포인트를 고치고, 모든 멤버십에 같은 동기화 시각을 남긴다.
 */
export async function GET(request: Request) {
  const secret = cronSecret();
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseConfigured()) return Response.json({ error: "supabase-not-configured" }, { status: 503 });

  const sb = anonClient();
  let rows: DueRow[];
  try {
    rows = await loadDueRows(sb, secret);
  } catch (error) {
    console.error("[wallet-sync]", error instanceof Error ? error.message : error);
    return Response.json({ error: "wallet_sync_due failed" }, { status: 500 });
  }

  const byHousehold = new Map<string, DueRow[]>();
  for (const r of rows) byHousehold.set(r.household_id, [...(byHousehold.get(r.household_id) ?? []), r]);

  const summary = { passes: rows.length, households: byHousehold.size, skipped: 0, updated: 0, same: 0, failed: 0, docErrors: 0 };
  const at = new Date();

  for (const [household, list] of byHousehold) {
    // 1) 이 공간의 갱신 주기 확인 (수동이거나 아직 주기가 안 됐으면 건너뜀)
    const { data, error } = await sb.rpc("wallet_doc_get", { p_secret: secret, p_household: household });
    const doc = (data as { data: Record<string, unknown> }[] | null)?.[0]?.data;
    if (error || !doc) {
      summary.docErrors++;
      continue;
    }
    const setting = doc.walletSync && typeof doc.walletSync === "object" ? parseWalletSync(doc.walletSync as Record<string, unknown>) : undefined;
    if (!isSyncDue(setting, at)) {
      summary.skipped += list.length;
      continue;
    }

    // 2) 패스를 모두 받아 문서에 한 번에 반영
    const results = await fetchAll(list);
    const now = new Date().toISOString();
    try {
      await editDoc(sb, secret, household, (d) => {
        const rewards = applyRefreshResults(d.rewards as RewardProgram[], results.map(toResult), now);
        const prev = d.walletSync && typeof d.walletSync === "object" ? parseWalletSync(d.walletSync as Record<string, unknown>) : { interval: "daily" as const };
        return { data: { ...d, rewards, walletSync: { ...prev, lastRunAt: now } }, result: true };
      });
    } catch (e) {
      summary.docErrors++;
      console.warn("[wallet-sync] doc update failed:", household, e instanceof Error ? e.message : e);
    }
    // 3) wallet_passes: 새 토큰 · 값 · 시각
    await recordResults(sb, secret, household, results);
    for (const r of results) summary[r.status === "error" ? "failed" : r.status]++;
  }
  return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/wallet/sync — [지금 갱신]. 로그인 세션 필요.
 * 본문 { walletKey?: string } — 없으면 내 공간의 모든 패스, 있으면 그 멤버십 하나.
 * 패스 서버에서 새로 받아 wallet_passes를 고치고, 멤버십 반영은 화면이 한다(편집 중인 내용과 충돌하지 않게 — 연동과 같은 방식).
 */
export async function POST(request: Request) {
  const denied = await requireApiUser();
  if (denied) return denied;
  if (!isSupabaseConfigured()) return Response.json({ error: "자동 갱신은 클라우드(로그인) 모드에서만 돼요." }, { status: 400 });
  const secret = cronSecret();
  if (!secret) return Response.json({ error: "서버에 CRON_SECRET이 없어 갱신할 수 없어요." }, { status: 503 });

  const body = (await request.json().catch(() => ({}))) as { walletKey?: unknown };
  const only = typeof body.walletKey === "string" ? body.walletKey : null;

  // 내 공간 (세션으로 확인)
  const session = await createSupabaseServer();
  const { data: mine, error: mineError } = await session.rpc("wallet_doc_get", { p_secret: null, p_household: null });
  const household = (mine as { household_id: string }[] | null)?.[0]?.household_id;
  if (mineError || !household) return Response.json({ error: "내 공간 정보를 확인하지 못했어요." }, { status: 403 });

  const sb = anonClient();
  let rows: DueRow[];
  try {
    rows = (await loadDueRows(sb, secret)).filter((r) => r.household_id === household && (!only || r.wallet_key === only));
  } catch (error) {
    console.error("[wallet-refresh]", error instanceof Error ? error.message : error);
    return Response.json({ error: "갱신 정보를 불러오지 못했어요 (supabase/wallet.sql · cron_secret 확인)." }, { status: 500 });
  }

  const results = await fetchAll(rows, true);
  await recordResults(sb, secret, household, results);
  const now = new Date().toISOString();
  return Response.json(
    { now, results: results.map(toResult) } satisfies WalletRefreshResponse,
    { headers: { "Cache-Control": "no-store" } },
  );
}
