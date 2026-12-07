import { curateWithRules, type CurateResult } from "@/lib/ai/assistant-rules";
import { callGemini, envModel, isGeminiConfigured } from "@/lib/ai/gemini-core";
import { modelLabel, resolveModel } from "@/lib/ai/models";
import { coerceSnapshot } from "@/lib/ai/snapshot-guard";
import { requireApiUser } from "@/lib/supabase/api-guard";

export type CurateDomain = "family" | "finance" | "growth";

export interface CurateResponse extends CurateResult {
  domain: CurateDomain;
  source: "gemini" | "rule";
  aiStatus: "gemini" | "no-key" | "gemini-error";
  model?: string;
  generatedAt: string;
}

const FOCUS: Record<CurateDomain, string> = {
  family:
    "가족 · 육아 탭. 출산 예정일/현재 주수(또는 아이 개월 수) 기준으로 앞으로 30일 안에 미리 예약 · 준비해야 할 검진 · 검사 · 접종 · 행정 · 가족 행사를 짚어. 아직 예약 안 된(scheduled=false) 항목을 우선해.",
  finance:
    "자산 · 소비 탭. 이번 달 변동지출 페이스, 고정비, 예정된 목돈(cashflow), 진행 중 카드 이벤트(cards)를 종합해 '이번 달 우선 결제 카드 추천'과 '지출 리스크 진단'을 해.",
  growth:
    "성장 · 취미 탭. 최근 4주 꾸준함 달성률(weeks, rate4w)과 취미 공백(idleDays)을 분석해 다음 주(월~일) 현실적인 실천 스케줄을 요일까지 제안해. weekdayCounts(일=0)로 평소 잘 지키는 요일을 활용하고, agenda · trips 날짜는 피해.",
};

const SYSTEM_PROMPT = `너는 개인 대시보드 "Life OS"의 심층 큐레이터야. 주어진 탭 데이터 요약(JSON)과 규칙 엔진이 계산한 초안만 근거로 진단해.
- 존댓말(해요체), 담백하게, 이모지 금지.
- summary: 2~3문장, 핵심 숫자 포함.
- priorities: 정확히 3개. title 30자 이내, detail 1~2문장(구체적인 날짜 · 금액 · 행동).
- 데이터에 없는 금액 · 날짜 · 병원명을 지어내지 마.
- 날짜는 "12월 9일 (수)"처럼, 금액은 "86,000원"처럼 써. YYYY-MM-DD 표기 금지.`;

/**
 * POST /api/ai/curate — 탭별 심층 큐레이션 (사용자가 버튼을 눌렀을 때만 호출)
 * body: { domain, snapshot(해당 탭 요약만), model? }
 * 바로 추가 액션은 규칙 엔진이 계산한 것만 내려보낸다 (Gemini는 진단 문장만 — 실행 항목 환각 방지).
 */
export async function POST(request: Request) {
  const denied = await requireApiUser({ quota: true });
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const domain = body.domain;
  if (domain !== "family" && domain !== "finance" && domain !== "growth") {
    return Response.json({ error: "Invalid domain" }, { status: 400 });
  }
  const snapshot = coerceSnapshot(body.snapshot);
  if (!snapshot) return Response.json({ error: "Invalid snapshot" }, { status: 400 });

  let base: CurateResult;
  try {
    base = curateWithRules(domain, snapshot);
  } catch (error) {
    console.warn("[curate] rule engine failed:", error);
    return Response.json({ error: "진단을 만들지 못했어요" }, { status: 400 });
  }
  const generatedAt = new Date().toISOString();
  const fallback = (aiStatus: CurateResponse["aiStatus"]): CurateResponse => ({ ...base, domain, source: "rule", aiStatus, generatedAt });

  if (!isGeminiConfigured()) return Response.json(fallback("no-key"));

  const model = resolveModel(body.model, "deep", envModel());
  try {
    const { data: out, model: used } = await callGemini<{ summary?: unknown; priorities?: unknown }>({
      model,
      system: `${SYSTEM_PROMPT}\n\n초점: ${FOCUS[domain]}`,
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `오늘: ${snapshot.today} (${snapshot.weekday})\n\n데이터 요약:\n${JSON.stringify(snapshot)}\n\n규칙 엔진 초안:\n${JSON.stringify({ summary: base.summary, priorities: base.priorities })}`,
            },
          ],
        },
      ],
      temperature: 0.5,
      timeoutMs: model.includes("pro") || model.startsWith("gemini-4") ? 40_000 : 20_000,
      schema: {
        type: "OBJECT",
        properties: {
          summary: { type: "STRING" },
          priorities: {
            type: "ARRAY",
            items: { type: "OBJECT", properties: { title: { type: "STRING" }, detail: { type: "STRING" } }, required: ["title", "detail"] },
          },
        },
        required: ["summary", "priorities"],
      },
    });
    const summary = typeof out.summary === "string" ? out.summary.trim().slice(0, 600) : "";
    const priorities = (Array.isArray(out.priorities) ? out.priorities : [])
      .map((p) => p as { title?: unknown; detail?: unknown })
      .filter((p) => typeof p.title === "string" && typeof p.detail === "string")
      .slice(0, 3)
      .map((p) => ({ title: String(p.title).slice(0, 60), detail: String(p.detail).slice(0, 300) }));
    if (!summary || !priorities.length) throw new Error("unexpected shape");
    return Response.json({ ...base, summary, priorities, domain, source: "gemini", aiStatus: "gemini", model: modelLabel(used), generatedAt } satisfies CurateResponse);
  } catch (error) {
    console.warn("[curate] Gemini failed, using rule-based fallback:", error);
    return Response.json(fallback("gemini-error"));
  }
}
