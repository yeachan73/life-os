import "server-only";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isSessionAllowed } from "@/lib/supabase/allowlist";
import { createSupabaseServer } from "@/lib/supabase/server";

const unauthorized = (reason: string) =>
  Response.json({ error: "Unauthorized", reason }, { status: 401, headers: { "Cache-Control": "no-store" } });

/**
 * API 라우트 공통 인증 — 통과하면 null, 막아야 하면 401 Response를 돌려준다.
 *
 * - Supabase 설정됨: 세션 쿠키를 Supabase Auth 서버에 검증(getUser)하고, DB 허용 목록(allowed_emails)에 있어야 통과.
 * - Supabase 미설정 + 로컬 개발: 기존처럼 통과 (로컬 모드 폴백).
 * - Supabase 미설정 + Vercel 배포: 모두 401 — 환경변수 누락으로 Gemini 키가 무방비로 노출되는 것을 막는다.
 */
export async function requireApiUser(): Promise<Response | null> {
  if (!isSupabaseConfigured()) {
    return process.env.VERCEL ? unauthorized("auth-not-configured") : null;
  }
  try {
    const supabase = await createSupabaseServer();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return unauthorized("no-session");
    if (!(await isSessionAllowed(supabase))) return unauthorized("not-allowed");
    return null;
  } catch (error) {
    console.warn("[auth] session check failed:", error);
    return unauthorized("session-check-failed");
  }
}
