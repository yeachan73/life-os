import type { BriefingResponse } from "@/types";
import { MAX_FACTS_LENGTH, MAX_SUGGESTIONS, type BriefingItem } from "@/lib/ai/briefing";
import { isGeminiConfigured, rewriteWithGemini } from "@/lib/ai/gemini";
import { envModel } from "@/lib/ai/gemini-core";
import { resolveModel } from "@/lib/ai/models";
import { scrubText } from "@/lib/ai/privacy";
import { requireApiUser } from "@/lib/supabase/api-guard";
import { formatMD } from "@/lib/date";

/** 클라이언트가 보낸 브리핑 스냅샷을 서버에서 한 번 더 검증 · 정리한다 */
function parseItems(raw: unknown): BriefingItem[] | null {
  if (!Array.isArray(raw)) return null;
  const items: BriefingItem[] = [];
  for (const x of raw.slice(0, MAX_SUGGESTIONS)) {
    const it = x as { key?: unknown; facts?: unknown } | null;
    if (!it || typeof it.key !== "string" || typeof it.facts !== "string") return null;
    const key = it.key.slice(0, 160);
    const facts = scrubText(it.facts.slice(0, MAX_FACTS_LENGTH)).trim();
    if (key && facts) items.push({ key, facts });
  }
  return items;
}

/**
 * POST /api/ai/briefing
 * body: { today: "YYYY-MM-DD", items: { key, facts }[], model? }
 *
 * 원본 AppData는 받지 않는다. 제안 카드는 클라이언트가 계산하고, 서버는 화면에 보이는 제안의
 * 사실 요약(facts)만 받아 Gemini로 문장을 다듬는다. 키가 없거나 실패하면 rewrites=[]로 응답하고
 * 클라이언트가 규칙 기반 문구 · 헤드라인을 그대로 쓴다.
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
  const b = body as { items?: unknown; today?: unknown; model?: unknown } | null;
  const today = b?.today;
  if (typeof today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    return Response.json({ error: "Invalid today" }, { status: 400 });
  }
  const items = parseItems(b?.items);
  if (!items) return Response.json({ error: "Invalid briefing payload" }, { status: 400 });

  const configured = isGeminiConfigured();
  const fallback: BriefingResponse = {
    source: "rule",
    aiStatus: configured ? "gemini" : "no-key",
    generatedAt: new Date().toISOString(),
    headline: "",
    rewrites: [],
  };
  if (!configured || items.length === 0) return Response.json(fallback);

  try {
    const rewrite = await rewriteWithGemini(items, formatMD(today), resolveModel(b?.model, "deep", envModel()));
    const allowed = new Set(items.map((i) => i.key));
    const rewrites = rewrite.items
      .filter((r) => allowed.has(r.key) && typeof r.title === "string" && typeof r.body === "string" && r.title.trim() && r.body.trim())
      .map((r) => ({ key: r.key, title: r.title.trim().slice(0, 80), body: r.body.trim().slice(0, 240) }));
    return Response.json({
      source: "gemini",
      aiStatus: "gemini",
      generatedAt: new Date().toISOString(),
      headline: rewrite.headline.trim().slice(0, 120),
      rewrites,
    } satisfies BriefingResponse);
  } catch (error) {
    console.warn("[briefing] Gemini failed, using rule-based fallback:", error);
    return Response.json({ ...fallback, aiStatus: "gemini-error" } satisfies BriefingResponse);
  }
}
