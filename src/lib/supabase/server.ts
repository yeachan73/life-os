import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";

/** Route Handler · Server Action용 Supabase 클라이언트 (요청 쿠키의 세션을 사용) */
export async function createSupabaseServer() {
  const store = await cookies();
  return createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Server Component에서는 쿠키를 쓸 수 없다 — proxy.ts가 세션을 갱신하므로 무시해도 된다
        }
      },
    },
  });
}
