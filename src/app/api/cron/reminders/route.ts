import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/config";
import { buildReminder, todayKST } from "@/lib/push/reminder";
import { pushConfigured, sendPush } from "@/lib/push/server";

export const maxDuration = 60;

/**
 * GET /api/cron/reminders — Vercel Cron이 매일 저녁(한국 21시) 부른다 (vercel.json).
 * Vercel이 Authorization: Bearer $CRON_SECRET 을 붙여 보낸다. 같은 값이 DB app_config.cron_secret 에 있어야
 * push_due가 구독 · 문서를 돌려준다 (로그인 세션 없는 서버 작업).
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (secret.length < 24 || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseConfigured() || !pushConfigured()) {
    return Response.json({ error: "push-not-configured" }, { status: 503 });
  }
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: rows, error } = await sb.rpc("push_due", { p_secret: secret });
  if (error) {
    console.error("[cron] push_due failed:", error.message);
    return Response.json({ error: "push_due failed" }, { status: 500 });
  }

  const date = todayKST();
  const result = { sent: 0, skipped: 0, removed: 0, failed: 0 };
  for (const row of (rows ?? []) as { endpoint: string; p256dh: string; auth: string; data: unknown }[]) {
    const payload = buildReminder(row.data, date);
    if (!payload) {
      result.skipped++;
      continue;
    }
    const r = await sendPush(row, payload);
    if (r === "ok") result.sent++;
    else if (r === "gone") {
      result.removed++;
      await sb.rpc("push_forget", { p_secret: secret, p_endpoint: row.endpoint });
    } else result.failed++;
  }
  return Response.json({ date, ...result }, { headers: { "Cache-Control": "no-store" } });
}
