"use client";

/**
 * 기기별 AI 설정 (localStorage `life-os:ai-settings:v1`).
 * 앱 데이터(AppData)와 분리해 백업 · 초기화의 영향을 받지 않는다.
 */
import { useSyncExternalStore } from "react";
import { DEFAULT_MODELS, modelsFor, type ModelPurpose } from "@/lib/ai/models";

export interface AiSettings {
  fastModel: string;
  deepModel: string;
}

const KEY = "life-os:ai-settings:v1";
const EVENT = "life-os:ai-settings";
const DEFAULTS: AiSettings = { fastModel: DEFAULT_MODELS.fast, deepModel: DEFAULT_MODELS.deep };

let cache: { raw: string | null; value: AiSettings } | null = null;

function valid(id: unknown, purpose: ModelPurpose): id is string {
  return typeof id === "string" && modelsFor(purpose).some((m) => m.id === id);
}

export function getAiSettings(): AiSettings {
  if (typeof window === "undefined") return DEFAULTS;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return DEFAULTS;
  }
  if (cache && cache.raw === raw) return cache.value;
  let value = DEFAULTS;
  try {
    const o = raw ? (JSON.parse(raw) as Partial<AiSettings>) : {};
    value = {
      fastModel: valid(o.fastModel, "fast") ? o.fastModel : DEFAULTS.fastModel,
      deepModel: valid(o.deepModel, "deep") ? o.deepModel : DEFAULTS.deepModel,
    };
  } catch {
    value = DEFAULTS;
  }
  cache = { raw, value };
  return value;
}

export function setAiSettings(patch: Partial<AiSettings>) {
  const next = { ...getAiSettings(), ...patch };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 저장 실패 시에도 이번 세션 값은 유지 */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useAiSettings(): AiSettings {
  return useSyncExternalStore(subscribe, getAiSettings, () => DEFAULTS);
}
