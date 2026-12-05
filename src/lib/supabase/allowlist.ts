import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * 가입 · 로그인 허용 목록 — Supabase `allowed_emails` 테이블이 유일한 기준이다.
 * (지인을 추가할 때 재배포 없이 테이블에 이메일만 넣으면 된다. supabase/households.sql 참고)
 *
 * 테이블 자체는 RLS로 막혀 있고, security definer 함수로 true/false만 묻는다.
 * DB에 닿지 못하면 false (fail-closed).
 */

/** 로그인 전: 이 이메일이 가입 · 로그인할 수 있는지 */
export async function isEmailAllowed(supabase: SupabaseClient, email: string | null | undefined): Promise<boolean> {
  if (!email) return false;
  const { data, error } = await supabase.rpc("email_is_allowed", { p_email: email.trim().toLowerCase() });
  if (error) {
    console.warn("[allowlist] email_is_allowed failed:", error.code, error.message);
    return false;
  }
  return data === true;
}

/** 로그인 후: 지금 세션의 사용자가 허용 목록에 있는지 */
export async function isSessionAllowed(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc("is_allowed_user");
  if (error) {
    console.warn("[allowlist] is_allowed_user failed:", error.code, error.message);
    return false;
  }
  return data === true;
}
