import { answerWithRules } from "@/lib/ai/assistant-rules";
import { callGemini, envModel, isGeminiConfigured, type GeminiContent, type GeminiPart } from "@/lib/ai/gemini-core";
import { actionItemSchema } from "@/lib/ai/gemini-ingest";
import { modelLabel, resolveModel } from "@/lib/ai/models";
import { coerceSnapshot } from "@/lib/ai/snapshot-guard";
import { sanitizeActions, type IngestAction, type IngestType } from "@/lib/ingest";
import { requireApiUser } from "@/lib/supabase/api-guard";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_IMAGE_B64 = 6_000_000;
const CHAT_TYPES: IngestType[] = [
  "ADD_EXPENSE",
  "ADD_GIFTICON",
  "ADD_RAFFLE_EVENT",
  "COMPLETE_CYCLE",
  "ADD_SCHEDULE",
  "CHECK_HABIT",
  "USE_GIFTICON",
  "SET_CARD_STATUS",
  "ADD_HOBBY_SESSION",
];

export interface ChatResponse {
  source: "gemini" | "rule";
  aiStatus: "gemini" | "no-key" | "gemini-error";
  model?: string;
  reply: string;
  proposedActions: IngestAction[];
}

const SYSTEM_PROMPT = `너는 개인 대시보드 "Life OS"에 내장된 AI 비서야. 아래 '데이터 스냅샷'(사용자의 실제 데이터를 요약한 JSON)만 근거로 답해.

답변 규칙:
- 존댓말(해요체), 담백하고 구체적으로. 이모지 금지. 4~8줄 이내, 필요하면 "- " 목록.
- 금액 · 날짜 · D-day는 스냅샷의 숫자를 그대로 인용. 답변 문장 속 날짜는 "12월 4일 (금)"처럼 쓰고 YYYY-MM-DD는 proposedActions에만 써. 금액은 "86,000원"처럼. 스냅샷에 없는 사실(장소, 금액, 일정)을 지어내지 마.
- 여러 영역을 엮어서 답하면 좋아(예: 기프티콘 만료 + 주말 일정, 카드 실적 + 예정된 지출).
- 모르는 건 모른다고 하고, 어떤 데이터를 추가하면 되는지 알려줘.

실행 제안(proposedActions) 규칙:
- 사용자가 무언가를 '기록/체크/완료/사용'하라고 시키거나, 카드 승인 문자 · 기프티콘 이미지 · 영수증을 던졌을 때만 만들어. 질문에는 빈 배열.
- 데이터는 절대 직접 바뀌지 않아. 사용자가 미리보기 카드에서 확인 후 반영해. reply에는 "아래처럼 반영할까요?" 정도로 안내해.
- 타입:
  ADD_EXPENSE(title, amount, category=food|cafe|transport|shopping|living|health|culture|family|etc, date, cardName)
  ADD_GIFTICON(brand, item, amount, expiresAt, memo)
  ADD_RAFFLE_EVENT(title, enteredAt, announceAt, link)
  COMPLETE_CYCLE(careName — 스냅샷 care[].name 중 하나, date)
  ADD_SCHEDULE(title, date, time, scheduleCategory=birthday|anniversary|occasion|gathering|hospital, location)
  CHECK_HABIT(habitTitle — growth.habits[].title 중 하나, date)
  USE_GIFTICON(brand, item — gifticons[] 중 하나)
  SET_CARD_STATUS(cardName — cards[].name 중 하나, status=active|achieved|cancel-wait|cancelled)
  ADD_HOBBY_SESSION(hobbyName — growth.hobbies[].name 중 하나, title, date, time)
- 날짜는 YYYY-MM-DD.`;

function str(v: unknown, max: number) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** GET — 채팅창 상단 상태 표시용 (키 존재 여부만, 키 값은 노출하지 않음) */
export async function GET() {
  const denied = await requireApiUser();
  if (denied) return denied;
  return Response.json({ configured: isGeminiConfigured() });
}

/**
 * POST /api/ai/chat
 * body: { message, image?, history?: {role:"user"|"assistant", text}[], snapshot, today, model? }
 * → { source, aiStatus, model?, reply, proposedActions[] }
 * 데이터를 저장하지 않는다. proposedActions는 클라이언트 미리보기 카드 → 사용자가 [반영하기].
 */
export async function POST(request: Request) {
  const denied = await requireApiUser();
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const message = str(body.message, 2_000);
  const img = body.image as { mimeType?: unknown; data?: unknown } | undefined;
  const image =
    img && typeof img.mimeType === "string" && IMAGE_TYPES.includes(img.mimeType) && typeof img.data === "string" && img.data.length <= MAX_IMAGE_B64
      ? { mimeType: img.mimeType, data: img.data }
      : undefined;
  if (img && !image) return Response.json({ error: "지원하지 않는 이미지예요 (JPG · PNG · WEBP, 4MB 이하)" }, { status: 400 });
  if (!message && !image) return Response.json({ error: "메시지를 입력해주세요" }, { status: 400 });

  const snapshot = coerceSnapshot(body.snapshot);
  if (!snapshot) return Response.json({ error: "Invalid snapshot" }, { status: 400 });
  const today = snapshot.today;

  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-12)
    .map((h) => h as { role?: unknown; text?: unknown })
    .filter((h) => (h.role === "user" || h.role === "assistant") && typeof h.text === "string" && h.text.trim())
    .map((h) => ({ role: h.role as "user" | "assistant", text: str(h.text, 1_500) }));

  const rule = (aiStatus: ChatResponse["aiStatus"]): ChatResponse => {
    if (!message && image) {
      return {
        source: "rule",
        aiStatus,
        reply:
          aiStatus === "no-key"
            ? "이미지 인식은 서버에 GEMINI_API_KEY를 연결하면 쓸 수 있어요. 지금은 로컬 규칙 모드라 텍스트만 이해해요. 기프티콘이라면 '스타벅스 아메리카노 기프티콘 12월 20일까지'처럼 적어주세요."
            : "Gemini 호출에 실패해 이미지를 읽지 못했어요. 잠시 뒤 다시 보내거나 내용을 글로 적어주세요.",
        proposedActions: [],
      };
    }
    const r = answerWithRules(message, snapshot as Parameters<typeof answerWithRules>[1]);
    return { source: "rule", aiStatus, reply: r.reply, proposedActions: r.actions };
  };

  if (!isGeminiConfigured()) {
    try {
      return Response.json(rule("no-key"));
    } catch (error) {
      console.warn("[chat] rule engine failed:", error);
      return Response.json({ error: "답변을 만들지 못했어요" }, { status: 400 });
    }
  }

  const model = resolveModel(body.model, "fast", envModel());
  try {
    const contents: GeminiContent[] = history.map((h) => ({ role: h.role === "user" ? "user" : "model", parts: [{ text: h.text }] }));
    const parts: GeminiPart[] = [{ text: message || "(이미지를 보냈어요. 내용을 읽고 필요한 실행을 제안해줘.)" }];
    if (image) parts.push({ inlineData: image });
    contents.push({ role: "user", parts });
    const { data: out, model: used } = await callGemini<{ reply?: unknown; proposedActions?: unknown }>({
      model,
      system: `${SYSTEM_PROMPT}\n\n오늘: ${today} (${snapshot.weekday})\n데이터 스냅샷:\n${JSON.stringify(snapshot)}`,
      contents,
      temperature: 0.4,
      timeoutMs: 15_000,
      schema: {
        type: "OBJECT",
        properties: { reply: { type: "STRING" }, proposedActions: { type: "ARRAY", items: actionItemSchema(CHAT_TYPES) } },
        required: ["reply"],
      },
    });
    const reply = str(out.reply, 3_000);
    if (!reply) throw new Error("empty reply");
    return Response.json({
      source: "gemini",
      aiStatus: "gemini",
      model: modelLabel(used),
      reply,
      proposedActions: sanitizeActions(out.proposedActions, today),
    } satisfies ChatResponse);
  } catch (error) {
    console.warn("[chat] Gemini failed, using rule-based fallback:", error);
    return Response.json(rule("gemini-error"));
  }
}
