import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { applyWalletCard, type WalletCard } from "@/lib/wallet/card";
import type { WalletLink } from "@/lib/wallet/pkpass";
import type { RewardProgram } from "@/types";
import { uid } from "@/lib/utils";

/** 로그인 세션이 없는 서버 작업(단축어 · 크론)용 — 권한은 비밀값을 받는 security definer 함수가 확인한다 */
export function anonClient(): SupabaseClient {
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * 패스의 자동 갱신 연결 정보를 wallet_passes에 저장.
 * secret이 null이면 로그인 세션(sb는 쿠키 클라이언트)의 공간에 저장한다.
 */
export async function saveWalletLink(
  sb: SupabaseClient,
  secret: string | null,
  household: string | null,
  card: WalletCard,
  link: WalletLink,
  lastModified?: string | null,
): Promise<void> {
  const { error } = await sb.rpc("wallet_pass_save", {
    p_secret: secret,
    p_household: household,
    p_pass: {
      wallet_key: card.walletKey,
      brand: card.brand,
      tier: card.tier ?? null,
      points: card.points ?? null,
      member_number: card.memberNumber ?? null,
      member_name: card.memberName ?? null,
      qr_payload: card.qrPayload ?? null,
      wallet_web_service_url: link.webServiceURL,
      wallet_auth_token: link.authenticationToken,
      wallet_pass_type_id: link.passTypeIdentifier,
      wallet_serial_number: link.serialNumber,
      last_modified: lastModified ?? null,
    },
  });
  if (error) throw new Error(`wallet_pass_save: ${error.message}`);
}

export class DocError extends Error {}

/**
 * 공간 문서(household_state) 전체를 고쳐 저장한다. 다른 기기가 그 사이 저장했으면 다시 읽어 최대 3번.
 * 앱이 열려 있는 기기는 화면에 돌아올 때 새 문서를 불러온다.
 * edit가 null을 돌려주면 바꿀 것이 없다는 뜻 — 저장하지 않는다.
 */
export async function editDoc<T>(
  sb: SupabaseClient,
  secret: string,
  household: string | null,
  edit: (data: Record<string, unknown>) => { data: Record<string, unknown>; result: T } | null,
): Promise<T | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await sb.rpc("wallet_doc_get", { p_secret: secret, p_household: household });
    if (error) throw new DocError(error.message.includes("forbidden") ? "forbidden" : `wallet_doc_get: ${error.message}`);
    const row = (data as { household_id: string; data: Record<string, unknown>; updated_at: string }[] | null)?.[0];
    if (!row || !row.data || typeof row.data !== "object" || !Array.isArray(row.data.rewards)) throw new DocError("no-doc");
    const out = edit(row.data);
    if (!out) return null;
    const { data: at, error: putError } = await sb.rpc("wallet_doc_put", {
      p_secret: secret,
      p_household: row.household_id,
      p_data: out.data,
      p_version: row.updated_at,
    });
    if (putError) throw new DocError(`wallet_doc_put: ${putError.message}`);
    if (at) return out.result;
  }
  throw new DocError("conflict");
}

/** 문서의 rewards[]만 고친다 */
export function editRewards<T>(
  sb: SupabaseClient,
  secret: string,
  household: string | null,
  edit: (rewards: RewardProgram[]) => { rewards: RewardProgram[]; result: T } | null,
): Promise<T | null> {
  return editDoc(sb, secret, household, (data) => {
    const out = edit(data.rewards as RewardProgram[]);
    return out ? { data: { ...data, rewards: out.rewards }, result: out.result } : null;
  });
}

/** 카드 한 장을 문서에 반영 (단축어 · 크론) */
export function applyToDoc(sb: SupabaseClient, secret: string, household: string | null, card: WalletCard) {
  return editRewards(sb, secret, household, (rewards) => {
    const r = applyWalletCard(rewards, card, { now: new Date().toISOString(), newId: uid });
    return { rewards: r.rewards, result: r };
  });
}
