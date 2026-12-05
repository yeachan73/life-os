import type { AppData } from "@/types";

/**
 * 데이터 접근 계층 계약.
 * UI는 이 인터페이스만 알고, 구현체(localStorage / Supabase)는 `getRepository()`에서 교체한다.
 */
export interface LifeRepository {
  /** local: 이 기기 localStorage / cloud: Supabase 내 공간(household)의 문서 1행 */
  kind: "local" | "cloud";
  /** 저장된 데이터가 없으면 null. 읽을 수 없는 상태(권한 · 더 새로운 스키마 등)면 throw — 덮어쓰기 방지 */
  load(): Promise<AppData | null>;
  /** force: 다른 기기의 변경을 무시하고 덮어쓴다 (동시 수정 충돌 해결용) */
  save(data: AppData, opts?: { force?: boolean }): Promise<void>;
  /** 대기 중인 저장을 즉시 보낸다 (화면을 떠날 때) */
  flush?(): Promise<void>;
  /**
   * 다른 기기 · 알림 버튼이 저장한 더 새 문서가 있으면 돌려준다 (대기 중인 내 저장이 있으면 undefined).
   * 화면에 반영할 때만 commit()을 불러 기준 버전을 옮긴다.
   */
  pull?(): Promise<{ data: AppData; commit: () => void } | undefined>;
  clear(): Promise<void>;
}

/** 다른 기기(배우자 등)가 먼저 저장해서 내 저장이 거절됨 */
export class SaveConflictError extends Error {
  constructor() {
    super("다른 기기에서 먼저 저장된 변경이 있어요");
    this.name = "SaveConflictError";
  }
}

/** 저장소를 읽을 수 없음 — 이 상태에서는 자동 저장을 멈춰 원본을 지킨다 */
export class LoadError extends Error {
  constructor(
    public reason: "not-member" | "newer-schema" | "corrupt" | "network",
    message: string,
  ) {
    super(message);
    this.name = "LoadError";
  }
}
