/**
 * Supabase 연결 설정 (클라이언트 · 서버 공용).
 *
 * NEXT_PUBLIC_SUPABASE_URL + NEXT_PUBLIC_SUPABASE_ANON_KEY 가 모두 있어야 "클라우드 모드"로 동작한다.
 * 둘 중 하나라도 없으면 로그인 없이 localStorage만 쓰는 기존 "로컬 모드"로 폴백한다.
 */
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";

export function isSupabaseConfigured(): boolean {
  return SUPABASE_URL.startsWith("http") && SUPABASE_ANON_KEY.length > 20;
}


/** 로그인 없이 열리는 경로 */
export const PUBLIC_PATHS = ["/login", "/auth/callback", "/auth/signout"];
