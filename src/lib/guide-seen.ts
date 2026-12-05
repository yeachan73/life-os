"use client";

import { useSyncExternalStore } from "react";

/** 사용 설명서를 한 번이라도 열었거나 안내를 닫았는지 — 기기별(localStorage) */
const KEY = "life-os:guide-seen:v1";
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return true; // 저장소를 못 쓰면 안내를 띄우지 않는다
  }
}

export function markGuideSeen() {
  try {
    localStorage.setItem(KEY, "1");
  } catch {
    /* 무시 */
  }
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** 서버 렌더 · 첫 그림에서는 '봤음'으로 두어 안내 카드가 깜빡이지 않게 한다 */
export function useGuideSeen() {
  return useSyncExternalStore(subscribe, read, () => true);
}
