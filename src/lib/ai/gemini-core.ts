import "server-only";
import { ALTERNATE_MODEL, FALLBACK_MODEL } from "@/lib/ai/models";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models";

export type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };
export interface GeminiContent {
  role: "user" | "model";
  parts: GeminiPart[];
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/** 서버 환경변수 GEMINI_MODEL (화이트리스트 검증은 resolveModel에서) */
export function envModel(): string | undefined {
  return process.env.GEMINI_MODEL?.trim() || undefined;
}

class GeminiHttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface CallOpts {
  model: string;
  system: string;
  contents: GeminiContent[];
  schema: Record<string, unknown>;
  temperature?: number;
  timeoutMs?: number;
  maxOutputTokens?: number;
  /** 있으면 스트리밍으로 받으며, 지금까지 받은 응답 원문(JSON 조각)을 매번 넘긴다 */
  onText?: (raw: string) => void;
}

async function callOnce<T>(opts: CallOpts): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  const stream = Boolean(opts.onText);
  const url = stream ? `${ENDPOINT}/${opts.model}:streamGenerateContent?alt=sse` : `${ENDPOINT}/${opts.model}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 20_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: opts.system }] },
      contents: opts.contents,
      generationConfig: {
        temperature: opts.temperature ?? 0.4,
        responseMimeType: "application/json",
        responseSchema: opts.schema,
        // 같은 글자를 끝없이 되풀이하는 폭주 응답을 일찍 끊는다 (정상 응답은 2천 토큰 안쪽)
        maxOutputTokens: opts.maxOutputTokens ?? 6000,
        // 4세대는 기본으로 오래 생각해서(1분 가까이) 채팅에 못 쓴다 → 생각을 낮게
        ...(opts.model.startsWith("gemini-4") ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
      },
    }),
  });
  if (!res.ok) throw new GeminiHttpError(res.status, `Gemini ${opts.model} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  type Chunk = { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
  const partText = (j: Chunk) => j.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("") ?? "";
  let text = "";
  if (stream && res.body) {
    // SSE: "data: {…}" 줄마다 응답 조각이 온다
    opts.onText?.("");
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      let nl: number;
      let changed = false;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        try {
          text += partText(JSON.parse(line.slice(5)) as Chunk);
          changed = true;
        } catch {
          /* 깨진 조각은 건너뛴다 — 끝에서 JSON 전체 검사 */
        }
      }
      if (changed) opts.onText?.(text);
    }
  } else {
    text = partText((await res.json()) as Chunk);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    if (process.env.CHAT_DEBUG) console.log(`[gemini] bad JSON from ${opts.model} (${text.length}자):`, text.slice(0, 400), "…", text.slice(-200));
    throw new GeminiHttpError(502, `Gemini ${opts.model} 응답이 잘렸어요`);
  }
}

/** 혼잡(503) · 할당량(429) · 미제공(404) · 타임아웃이면 다른 모델로 바꿔볼 가치가 있다. 키 오류(400/401/403)는 아니다 */
function retryable(e: unknown): boolean {
  if (e instanceof GeminiHttpError) return e.status === 404 || e.status === 429 || e.status >= 500;
  return e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
}

/**
 * Gemini generateContent → responseSchema JSON 파싱. 실제로 응답한 모델명도 돌려준다.
 * 고른 모델이 일시적으로 안 되면 FALLBACK_MODEL로 한 번 더 시도하고, 그래도 실패하면 throw —
 * 호출부에서 규칙 기반 폴백으로 넘어간다.
 */
export async function callGemini<T>(opts: CallOpts): Promise<{ data: T; model: string }> {
  try {
    return { data: await callOnce<T>(opts), model: opts.model };
  } catch (error) {
    if (!retryable(error)) throw error;
    // 이미 대체 모델(Flash-Lite)이 혼잡 · 시간 초과면: 같은 모델을 또 기다리지 말고 다른 모델로 한 번 더
    if (opts.model === FALLBACK_MODEL) {
      console.warn(`[gemini] ${opts.model} unavailable, retrying with ${ALTERNATE_MODEL}:`, error instanceof Error ? error.message : error);
      try {
        return { data: await callOnce<T>({ ...opts, model: ALTERNATE_MODEL, timeoutMs: Math.min(opts.timeoutMs ?? 20_000, 20_000) }), model: ALTERNATE_MODEL };
      } catch (altError) {
        // 다른 모델도 막혔고(할당량 등) 처음 실패가 일시 혼잡(503 · 429)이었다면 잠깐 쉬고 원래 모델로 한 번 더
        if (!(error instanceof GeminiHttpError && (error.status === 503 || error.status === 429))) throw altError;
        await new Promise((r) => setTimeout(r, 1000));
        return { data: await callOnce<T>({ ...opts, timeoutMs: Math.min(opts.timeoutMs ?? 20_000, 15_000) }), model: opts.model };
      }
    }
    console.warn(`[gemini] ${opts.model} unavailable, retrying with ${FALLBACK_MODEL}:`, error instanceof Error ? error.message : error);
    return { data: await callOnce<T>({ ...opts, model: FALLBACK_MODEL, timeoutMs: Math.min(opts.timeoutMs ?? 20_000, 20_000) }), model: FALLBACK_MODEL };
  }
}

/** 응답 모델명이 필요 없는 호출용 */
export async function callGeminiJSON<T>(opts: CallOpts): Promise<T> {
  return (await callGemini<T>(opts)).data;
}
