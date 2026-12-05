import { NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServer } from "@/lib/supabase/server";

async function signOut(request: Request) {
  const url = new URL(request.url);
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServer();
    await supabase.auth.signOut();
  }
  const reason = url.searchParams.get("reason");
  return NextResponse.redirect(new URL(reason === "not_allowed" ? "/login?error=not_allowed" : "/login", url), { status: 303 });
}

/** 허용 목록 밖 계정은 로그인 · 콜백 단계에서 여기로 보내 세션을 지운 뒤 안내 화면으로 이동시킨다 */
export const GET = signOut;
export const POST = signOut;
