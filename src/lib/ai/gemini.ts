import "server-only";
import type { BriefingItem } from "@/lib/ai/briefing";
import { callGeminiJSON } from "@/lib/ai/gemini-core";

export { isGeminiConfigured } from "@/lib/ai/gemini-core";

interface GeminiRewrite {
  headline: string;
  items: { key: string; title: string; body: string }[];
}

const SYSTEM_PROMPT = `너는 사용자의 개인 비서 "Life OS"야. 아래 사실(facts)만 근거로 홈 화면 상단에 띄울 액션 카드 문구를 다듬어.
규칙:
- 존댓말(해요체), 친근하지만 담백하게. 이모지·느낌표 남발 금지.
- title: 28자 이내, 핵심 숫자(경과일, 금액, D-Day)를 반드시 포함.
- body: 1~2문장, 70자 이내. 구체적인 다음 행동(언제/어디서)을 제안.
- 사실에 없는 장소·금액·날짜를 지어내지 마.
- [일정충돌]·[현금흐름]·[출발전관리]는 여러 영역을 엮은 경고야. 무엇과 무엇이 겹치는지 제목에 드러내고, 옮길 수 있는 쪽을 조정하자고 제안해.
- key 값은 입력 그대로 유지하고, 입력된 모든 key에 대해 하나씩 반환.
- headline: 오늘 브리핑 한 줄 요약(40자 이내).`;

export async function rewriteWithGemini(items: BriefingItem[], todayLabel: string, model: string): Promise<GeminiRewrite> {
  const facts = items.map((c) => `key=${c.key}\n${c.facts}`).join("\n\n");
  const parsed = await callGeminiJSON<GeminiRewrite>({
    model,
    system: SYSTEM_PROMPT,
    contents: [{ role: "user", parts: [{ text: `오늘: ${todayLabel}\n\n${facts}` }] }],
    temperature: 0.6,
    // Pro 계열은 응답이 느려 여유를 둔다
    timeoutMs: model.includes("pro") || model.startsWith("gemini-4") ? 25_000 : 12_000,
    schema: {
      type: "OBJECT",
      properties: {
        headline: { type: "STRING" },
        items: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: { key: { type: "STRING" }, title: { type: "STRING" }, body: { type: "STRING" } },
            required: ["key", "title", "body"],
          },
        },
      },
      required: ["headline", "items"],
    },
  });
  if (!parsed || !Array.isArray(parsed.items) || typeof parsed.headline !== "string") {
    throw new Error("Gemini returned an unexpected shape");
  }
  return parsed;
}
