/**
 * Gemini 모델 화이트리스트 (서버 · 클라이언트 공용).
 *
 * - fast: 일상 대화 · 자동 인식 (`/api/ai/chat`, `/api/ingest`)
 * - deep: 브리핑 · 심층 큐레이션 (`/api/ai/briefing`, `/api/ai/curate`)
 * 클라이언트는 설정에서 고른 모델 id를 보내고, 서버는 `resolveModel`로 목록 밖의 값을 걸러낸다.
 *
 * 2.5 세대는 신규 키에서 404(제공 종료)라 3.x 세대로 교체했다.
 * 고른 모델이 혼잡(503) · 할당량 초과(429) · 미제공(404)이면 서버가 FALLBACK_MODEL로 한 번 더 시도한다.
 */
export type ModelPurpose = "fast" | "deep";

export interface AiModelOption {
  id: string;
  label: string;
  hint: string;
}

export const FAST_MODELS: AiModelOption[] = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", hint: "기본 · 빠르고 안정적" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", hint: "더 정확 · 혼잡하면 Flash-Lite로 자동 전환" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", hint: "4세대 · 가장 똑똑하지만 느림(몇 초)" },
];

export const DEEP_MODELS: AiModelOption[] = [
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", hint: "기본 · 혼잡하면 Flash-Lite로 자동 전환" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen", hint: "4세대 · 더 깊게 분석" },
  { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (미리보기)", hint: "고성능 · 유료 플랜 할당량 필요" },
];

export const DEFAULT_MODELS: Record<ModelPurpose, string> = {
  fast: "gemini-3.5-flash-lite",
  deep: "gemini-3.8-flash",
};

/** 고른 모델이 실패할 때 한 번 더 시도하는 가볍고 안정적인 모델 */
export const FALLBACK_MODEL = "gemini-3.5-flash-lite";

/** 대체 모델(Flash-Lite)마저 혼잡할 때 마지막으로 시도하는 다른 모델 (할당량 · 혼잡이 따로라 같이 막히는 일이 드묾) */
export const ALTERNATE_MODEL = "gemini-3.8-flash";

export function modelsFor(purpose: ModelPurpose): AiModelOption[] {
  return purpose === "fast" ? FAST_MODELS : DEEP_MODELS;
}

/** 요청 모델 → 화이트리스트 검증. 없으면 GEMINI_MODEL 환경변수(허용 목록 안일 때) → 기본값 */
export function resolveModel(requested: unknown, purpose: ModelPurpose, envModel?: string): string {
  const allowed = modelsFor(purpose).map((m) => m.id);
  if (typeof requested === "string" && allowed.includes(requested)) return requested;
  if (envModel && allowed.includes(envModel)) return envModel;
  return DEFAULT_MODELS[purpose];
}

export function modelLabel(id: string): string {
  return [...FAST_MODELS, ...DEEP_MODELS].find((m) => m.id === id)?.label ?? (id === FALLBACK_MODEL ? "Gemini 3.5 Flash-Lite" : id);
}
