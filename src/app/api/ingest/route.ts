import { envModel, isGeminiConfigured } from "@/lib/ai/gemini-core";
import { resolveModel } from "@/lib/ai/models";
import { ingestWithGemini } from "@/lib/ai/gemini-ingest";
import { requireApiUser } from "@/lib/supabase/api-guard";
import { parseWithRules, sanitizeActions, type IngestContext, type IngestResponse } from "@/lib/ingest";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_IMAGE_B64 = 6_000_000; // 약 4.5MB
const MAX_TEXT = 4_000;

function strList(v: unknown, max = 60): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 40)).slice(0, max) : [];
}

/**
 * POST /api/ingest — 만능 투입구
 * body: { text?, image?: { mimeType, data(base64) }, today, context: { careNames, cardNames }, model? }
 *
 * GEMINI_API_KEY가 있으면 Gemini(텍스트 + 이미지 멀티모달)로, 없거나 실패하면 정규식 기반 규칙 파서로 분류한다.
 * 결과는 저장하지 않고 미리보기용 액션 배열로만 돌려준다 — 저장은 사용자가 확인한 뒤 클라이언트에서 한다.
 */
export async function POST(request: Request) {
  const denied = await requireApiUser({ quota: true });
  if (denied) return denied;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const b = (body ?? {}) as Record<string, unknown>;
  const today = b.today;
  if (typeof today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    return Response.json({ error: "Invalid today" }, { status: 400 });
  }
  const text = typeof b.text === "string" ? b.text.trim().slice(0, MAX_TEXT) : "";
  const img = b.image as { mimeType?: unknown; data?: unknown } | undefined;
  const image =
    img && typeof img.mimeType === "string" && IMAGE_TYPES.includes(img.mimeType) && typeof img.data === "string" && img.data.length <= MAX_IMAGE_B64
      ? { mimeType: img.mimeType, data: img.data }
      : undefined;
  if (img && !image) return Response.json({ error: "지원하지 않는 이미지예요 (JPG · PNG · WEBP, 4MB 이하)" }, { status: 400 });
  if (!text && !image) return Response.json({ error: "텍스트나 이미지를 넣어주세요" }, { status: 400 });

  const ctxRaw = (b.context ?? {}) as Record<string, unknown>;
  const context: IngestContext = { careNames: strList(ctxRaw.careNames), cardNames: strList(ctxRaw.cardNames) };

  const rule = (aiStatus: IngestResponse["aiStatus"], note?: string): IngestResponse => {
    const actions = text ? parseWithRules(text, today, context) : [];
    return {
      source: "rule",
      aiStatus,
      actions,
      note:
        note ??
        (actions.length ? undefined : "규칙 기반으로는 알아보지 못했어요. 금액 · 날짜를 넣어 다시 써보거나 직접 입력 탭을 이용해주세요."),
    };
  };

  if (!isGeminiConfigured()) {
    return Response.json(rule("no-key", image && !text ? "이미지 인식은 서버에 GEMINI_API_KEY가 있어야 해요. 지금은 텍스트만 규칙 기반으로 분류할 수 있어요." : undefined));
  }

  try {
    const res = await ingestWithGemini({ text: text || undefined, image, today, context }, resolveModel(b.model, "fast", envModel()));
    const actions = sanitizeActions(res.actions, today);
    if (!actions.length && text) {
      // Gemini가 아무것도 못 찾았으면 규칙 파서로 한 번 더 시도
      const fallback = rule("gemini");
      if (fallback.actions.length) return Response.json(fallback);
    }
    return Response.json({ source: "gemini", aiStatus: "gemini", actions, note: actions.length ? undefined : res.note } satisfies IngestResponse);
  } catch (error) {
    console.warn("[ingest] Gemini failed, using rule-based fallback:", error);
    return Response.json(rule("gemini-error", image && !text ? "Gemini 호출에 실패해 이미지를 읽지 못했어요. 잠시 뒤 다시 시도해주세요." : undefined));
  }
}
