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
/** 계정당 하루 AI 호출 한도 (환경변수 AI_DAILY_LIMIT로 조절) */
const DAILY_LIMIT = Math.max(1, Number(process.env.AI_DAILY_LIMIT) || 150);

/**
 * quota: true면 오늘 사용 횟수를 1 올리고, 한도를 넘으면 429.
 * DB에 consume_ai_quota 함수가 아직 없거나 일시 오류면 막지 않는다(앱이 멈추지 않게).
 */
export async function requireApiUser(opts: { quota?: boolean } = {}): Promise<Response | null> {
  if (!isSupabaseConfigured()) {
    return process.env.VERCEL ? unauthorized("auth-not-configured") : null;
  }
  try {
    const supabase = await createSupabaseServer();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return unauthorized("no-session");
    if (!(await isSessionAllowed(supabase))) return unauthorized("not-allowed");
    if (opts.quota) {
      const { data: q, error: qErr } = await supabase.rpc("consume_ai_quota", { p_limit: DAILY_LIMIT });
      if (qErr) console.warn("[quota] check skipped:", qErr.message);
      else if (q && (q as { allowed?: boolean }).allowed === false) {
        return Response.json(
          { error: `오늘 AI 사용 한도(${DAILY_LIMIT}회)를 다 썼어요. 내일 다시 이용해주세요`, reason: "quota" },
          { status: 429, headers: { "Cache-Control": "no-store" } },
        );
      }
    }
    return null;
  } catch (error) {
    console.warn("[auth] session check failed:", error);
    return unauthorized("session-check-failed");
  }
}
