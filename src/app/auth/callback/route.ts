import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isSessionAllowed } from "@/lib/supabase/allowlist";
import { createSupabaseServer } from "@/lib/supabase/server";

/** 매직 링크로 돌아온 요청 — code를 세션으로 바꾸고 화이트리스트를 확인한다 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!isSupabaseConfigured()) return NextResponse.redirect(new URL("/", url));
  const code = url.searchParams.get("code");
  const next = safeNext(url.searchParams.get("next"));
  if (!code) return NextResponse.redirect(new URL("/login?error=link", url));

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) return NextResponse.redirect(new URL("/login?error=link", url));
  if (!(await isSessionAllowed(supabase))) {
    await supabase.auth.signOut();
    return NextResponse.redirect(new URL("/login?error=not_allowed", url));
  }
  return NextResponse.redirect(new URL(next, url));
}

function safeNext(v: string | null): string {
  return v && v.startsWith("/") && !v.startsWith("//") ? v : "/";
}
