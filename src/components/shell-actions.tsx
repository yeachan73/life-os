"use client";

import { createContext, useContext } from "react";

/** 화면 어디서든 앱 공통 창(사용 설명서 · AI 비서)을 여는 동작 — AppShell이 제공한다 */
export interface ShellActions {
  openGuide: () => void;
  /** AI 비서를 열고 입력창에 문장을 채워둔다(보내지는 않음) */
  openAssistantWith: (text: string) => void;
}

const noop = () => {};
export const ShellActionsContext = createContext<ShellActions>({ openGuide: noop, openAssistantWith: noop });

export function useShellActions() {
  return useContext(ShellActionsContext);
}
