"use client";

import type { SuggestionAction } from "@/types";

function legacyCopy(text: string): boolean {
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  return legacyCopy(text);
}

export interface ExecuteResult {
  copied: boolean;
  opened: "url" | "phone" | "href" | null;
}

/**
 * 제안 실행: 클립보드 복사 → 외부 링크 새 탭 / 전화 / 앱 내부 이동.
 * 클립보드 쓰기는 사용자 제스처 안에서 먼저 시작하고, 팝업 차단을 피하려고 새 탭은 await 이전에 연다.
 */
export async function executeAction(
  action: SuggestionAction,
  navigate: (href: string) => void,
): Promise<ExecuteResult> {
  const copyPromise = action.copyText ? copyToClipboard(action.copyText) : Promise.resolve(false);
  let opened: ExecuteResult["opened"] = null;
  if (action.url) {
    window.open(action.url, "_blank", "noopener,noreferrer");
    opened = "url";
  } else if (action.phone) {
    window.location.href = `tel:${action.phone.replace(/[^\d+]/g, "")}`;
    opened = "phone";
  } else if (action.href) {
    navigate(action.href);
    opened = "href";
  }
  const copied = await copyPromise;
  return { copied, opened };
}
