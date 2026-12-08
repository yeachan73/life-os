"use client";

/**
 * 음성 받아쓰기 (브라우저 내장 Web Speech API, 한국어).
 * - Chrome · Edge · Android · iOS Safari 지원. 지원하지 않으면 supported=false → 키보드 마이크 안내.
 * - 마이크 스트림은 브라우저가 직접 열고 닫는다 (getUserMedia · MediaRecorder를 쓰지 않음).
 *
 * 상태: idle → listening(듣는 중) → transcribing(마지막 문장 받아쓰는 중) → idle
 * - stop(): 듣기를 끝내고 최종 문장을 onResult로 넘긴다 (보내지는 않는다: 보내기는 화면이 정한다).
 * - cancelRecording(): 즉시 멈추고 모든 상태를 지운다. 이후 늦게 오는 콜백은 무시한다.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type RecognitionCtor = new () => Recognition;

export type SpeechPhase = "idle" | "listening" | "transcribing";
type MicPermission = "granted" | "denied" | "prompt" | "unknown";

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

/** 정지 후 마지막 결과(onend)를 기다리는 최대 시간. iOS는 onend가 안 올 때가 있어 직접 마무리한다 */
const FINALIZE_TIMEOUT_MS = 3000;

const DENIED_MESSAGE = "마이크 권한이 꺼져 있어요. 브라우저(또는 iOS 설정 › Safari › 마이크)에서 허용해주세요.";

const noop = () => () => {};

export function useSpeechInput(opts: {
  /** 말하는 동안의 중간 문장 (입력창 미리보기용) */
  onText: (text: string) => void;
  /** 정지 후 최종 문장. 빈 문자열일 수도 있다 */
  onResult: (finalText: string) => void;
  /** 듣던 중 취소됨 (창 닫기 · 앱 전환 등). 받아쓰던 글을 되돌릴 때 쓴다 */
  onCancel?: () => void;
  onError?: (message: string) => void;
}) {
  const supported = useSyncExternalStore(noop, () => getCtor() !== null, () => false);
  const [phase, setPhase] = useState<SpeechPhase>("idle");
  const recRef = useRef<Recognition | null>(null);
  const textRef = useRef("");
  /** 취소되면 늦게 오는 onresult · onend · onerror가 아무것도 반영하지 못하게 막는다 */
  const isCancelledRef = useRef(false);
  const finalizeTimer = useRef<number | null>(null);
  /** 권한 상태 (확인만 하고 요청하지 않는다: permissions.query는 팝업을 띄우지 않음) */
  const permRef = useRef<MicPermission>("unknown");
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  const clearFinalizeTimer = () => {
    if (finalizeTimer.current !== null) {
      window.clearTimeout(finalizeTimer.current);
      finalizeTimer.current = null;
    }
  };

  /** 인식기 연결을 끊고 마이크를 놓는다 (콜백을 먼저 떼서 늦은 이벤트가 오지 않게) */
  const release = (rec: Recognition | null) => {
    if (!rec) return;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      rec.abort();
    } catch {
      /* 이미 끝난 인식기 */
    }
  };

  /** 공용 정리: 즉시 멈추고 처음 상태로. 결과 반영 · 전송은 절대 일어나지 않는다 */
  const cancelRecording = useCallback(() => {
    isCancelledRef.current = true;
    clearFinalizeTimer();
    const rec = recRef.current;
    recRef.current = null;
    release(rec);
    textRef.current = "";
    setPhase("idle");
    if (rec) optsRef.current.onCancel?.();
  }, []);

  /** 정지 후 최종 문장을 한 번만 넘기고 idle로 */
  const finalize = useCallback((rec: Recognition) => {
    if (recRef.current !== rec || isCancelledRef.current) return;
    clearFinalizeTimer();
    recRef.current = null;
    release(rec);
    const text = textRef.current;
    textRef.current = "";
    setPhase("idle");
    optsRef.current.onResult(text);
  }, []);

  /** 정지(네모): 듣기를 끝내고 남은 말을 글자로 바꾼다. 보내지 않는다 */
  const stop = useCallback(() => {
    const rec = recRef.current;
    if (!rec) return;
    setPhase("transcribing");
    try {
      rec.stop();
    } catch {
      finalize(rec);
      return;
    }
    clearFinalizeTimer();
    finalizeTimer.current = window.setTimeout(() => finalize(rec), FINALIZE_TIMEOUT_MS);
  }, [finalize]);

  /** 마이크 버튼을 누른 이벤트 안에서만 호출한다 (권한 요청은 여기서 한 번). 시작했으면 true */
  const start = useCallback((): boolean => {
    const Ctor = getCtor();
    if (!Ctor) {
      optsRef.current.onError?.("이 브라우저는 음성 입력을 지원하지 않아요. 키보드의 마이크 버튼으로 받아쓰기 해주세요.");
      return false;
    }
    if (recRef.current) return false; // 이미 듣는 중: 중복 시작(=중복 권한 요청) 방지
    if (permRef.current === "denied") {
      optsRef.current.onError?.(DENIED_MESSAGE);
      return false;
    }
    const rec = new Ctor();
    rec.lang = "ko-KR";
    rec.continuous = true;
    rec.interimResults = true;
    textRef.current = "";
    isCancelledRef.current = false;
    rec.onresult = (e) => {
      if (recRef.current !== rec || isCancelledRef.current) return;
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      textRef.current = text.trim();
      optsRef.current.onText(textRef.current);
    };
    rec.onerror = (e) => {
      if (recRef.current !== rec || isCancelledRef.current) return;
      if (e.error === "no-speech" || e.error === "aborted") return;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        permRef.current = "denied";
        optsRef.current.onError?.(DENIED_MESSAGE);
      } else {
        optsRef.current.onError?.("음성을 알아듣지 못했어요. 다시 시도해주세요.");
      }
    };
    // 정지 · 오류 · 침묵으로 끝나면 지금까지 받아쓴 문장을 넘긴다 (취소된 경우는 위에서 걸러짐)
    rec.onend = () => finalize(rec);
    recRef.current = rec;
    try {
      rec.start();
      setPhase("listening");
      return true;
    } catch {
      recRef.current = null;
      release(rec);
      setPhase("idle");
      optsRef.current.onError?.("음성 입력을 시작하지 못했어요.");
      return false;
    }
  }, [finalize]);

  /* 권한 상태 확인 (지원하는 브라우저만). 확인 자체는 팝업을 띄우지 않는다 */
  useEffect(() => {
    let status: PermissionStatus | null = null;
    let alive = true;
    const sync = () => {
      if (status) permRef.current = status.state as MicPermission;
    };
    try {
      navigator.permissions
        ?.query({ name: "microphone" as PermissionName })
        .then((s) => {
          if (!alive) return;
          status = s;
          sync();
          s.addEventListener("change", sync);
        })
        .catch(() => {
          /* Firefox 등 microphone 조회 미지원 → unknown 그대로 */
        });
    } catch {
      /* permissions API 자체가 없는 환경 */
    }
    return () => {
      alive = false;
      status?.removeEventListener("change", sync);
    };
  }, []);

  /* 앱이 백그라운드로 가거나 페이지를 떠나면 바로 멈춘다 (iOS 마이크 표시 남는 것 방지) */
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && recRef.current) cancelRecording();
    };
    const onPageHide = () => recRef.current && cancelRecording();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [cancelRecording]);

  /* 언마운트: 결과를 반영하지 않고 정리 */
  useEffect(() => () => cancelRecording(), [cancelRecording]);

  return { supported, phase, listening: phase === "listening", transcribing: phase === "transcribing", start, stop, cancelRecording };
}
