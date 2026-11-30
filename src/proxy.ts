import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { isSupabaseConfigured, PUBLIC_PATHS, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { isEmailAllowed } from "@/lib/supabase/allowlist";

/**
 * 1) Supabase 세션 쿠키를 갱신하고 2) 로그인 · 화이트리스트를 통과하지 못한 페이지 요청을 돌려보낸다.
 * API 라우트는 여기서 막지 않고 각 Route Handler의 `requireApiUser()`가 401을 반환한다 (리다이렉트 대신 JSON).
 * Supabase 환경변수가 없으면 아무것도 하지 않는다 (로컬 모드).
 */
export async function proxy(request: NextRequest) {
  if (!isSupabaseConfigured()) return NextResponse.next();

  let response = NextResponse.next({ request });
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        for (const [k, v] of Object.entries(headers ?? {})) response.headers.set(k, v);
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const user = data.user;
  const path = request.nextUrl.pathname;

  if (path.startsWith("/api/")) return response;

  const redirect = (to: string) => {
    const res = NextResponse.redirect(new URL(to, request.url));
    for (const c of response.cookies.getAll()) res.cookies.set(c);
    return res;
  };

  const isPublic = PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
  if (isPublic) {
    if (path === "/login" && user && isEmailAllowed(user.email)) return redirect("/");
    return response;
  }
  if (!user) {
    const next = path === "/" ? "" : `?next=${encodeURIComponent(path + request.nextUrl.search)}`;
    return redirect(`/login${next}`);
  }
  if (!isEmailAllowed(user.email)) return redirect("/auth/signout?reason=not_allowed");
  return response;
}

export const config = {
  // 정적 자산 · PWA 매니페스트 · 아이콘 · robots.txt는 로그인 없이 열려야 홈 화면 추가가 동작한다
  matcher: ["/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|robots.txt|icons/|.*\\.(?:png|jpg|jpeg|svg|webp|ico|webmanifest)$).*)"],
};
