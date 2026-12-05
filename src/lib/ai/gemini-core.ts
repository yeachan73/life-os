import "server-only";
import { FALLBACK_MODEL } from "@/lib/ai/models";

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
}

async function callOnce<T>(opts: CallOpts): Promise<T> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  const res = await fetch(`${ENDPOINT}/${opts.model}:generateContent`, {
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
      },
    }),
  });
  if (!res.ok) throw new GeminiHttpError(res.status, `Gemini ${opts.model} ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const json = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  return JSON.parse(text) as T;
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
    // 이미 대체 모델이면: 일시 혼잡(503 등)일 때만 잠깐 쉬고 한 번 더
    if (opts.model === FALLBACK_MODEL) {
      if (!(error instanceof GeminiHttpError && (error.status >= 500 || error.status === 429))) throw error;
      await new Promise((r) => setTimeout(r, 800));
      return { data: await callOnce<T>({ ...opts, timeoutMs: Math.min(opts.timeoutMs ?? 20_000, 20_000) }), model: opts.model };
    }
    console.warn(`[gemini] ${opts.model} unavailable, retrying with ${FALLBACK_MODEL}:`, error instanceof Error ? error.message : error);
    return { data: await callOnce<T>({ ...opts, model: FALLBACK_MODEL, timeoutMs: Math.min(opts.timeoutMs ?? 20_000, 20_000) }), model: FALLBACK_MODEL };
  }
}

/** 응답 모델명이 필요 없는 호출용 */
export async function callGeminiJSON<T>(opts: CallOpts): Promise<T> {
  return (await callGemini<T>(opts)).data;
}
