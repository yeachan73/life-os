import { requireApiUser } from "@/lib/supabase/api-guard";
import { createSupabaseServer } from "@/lib/supabase/server";
import { markRoutinesDone } from "@/lib/push/reminder";


const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * POST /api/push/act — 알림의 [다 했어요] 버튼 (서비스 워커가 로그인 쿠키와 함께 보낸다).
 * body: { kind: "routines", date, ids[] } → 내 공간 문서의 해당 루틴에 그날 체크를 더한다.
 * 앱이 열려 있는 기기는 다시 화면에 돌아올 때 최신 문서를 불러온다.
 */
export async function POST(request: Request) {
  const denied = await requireApiUser();
  if (denied) return denied;
  let body: { kind?: unknown; date?: unknown; ids?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "잘못된 요청이에요" }, { status: 400 });
  }
  const date = typeof body.date === "string" && DATE.test(body.date) ? body.date : null;
  const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string" && x.length <= 64).slice(0, 30) : [];
  if (body.kind !== "routines" || !date || !ids.length) return Response.json({ error: "잘못된 요청이에요" }, { status: 400 });

  const sb = await createSupabaseServer();
  const { data: info, error: infoError } = await sb.rpc("ensure_household");
  const householdId = (info as { id?: string } | null)?.id;
  if (infoError || !householdId) return Response.json({ error: "공간을 찾지 못했어요" }, { status: 500 });

  // 낙관적 동시성: 읽은 뒤 다른 기기가 저장했으면 다시 읽어 한 번 더
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data: row, error } = await sb.from("household_state").select("data, updated_at").eq("household_id", householdId).maybeSingle();
    if (error || !row) return Response.json({ error: "문서를 불러오지 못했어요" }, { status: 500 });
    const { doc, count } = markRoutinesDone(row.data, date, ids);
    if (!count) return Response.json({ ok: true, count: 0 });
    const { data: saved, error: saveError } = await sb
      .from("household_state")
      .update({ data: doc })
      .eq("household_id", householdId)
      .eq("updated_at", row.updated_at)
      .select("updated_at");
    if (saveError) return Response.json({ error: "저장하지 못했어요" }, { status: 500 });
    if (saved?.length) return Response.json({ ok: true, count });
  }
  return Response.json({ error: "다른 기기와 동시에 저장돼 실패했어요. 앱에서 체크해주세요" }, { status: 409 });
}
