"use client";

/**
 * 음성 받아쓰기 (브라우저 내장 Web Speech API, 한국어).
 * - Chrome · Edge · Android · iOS Safari 지원. 지원하지 않으면 supported=false → 키보드 마이크 안내.
 * - 말하는 동안 중간 결과를 계속 넘겨주고, 끝나면(onEnd) 최종 문장을 넘긴다.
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

function getCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noop = () => () => {};

export function useSpeechInput(opts: { onText: (text: string) => void; onEnd: (finalText: string) => void; onError?: (message: string) => void }) {
  const supported = useSyncExternalStore(noop, () => getCtor() !== null, () => false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const textRef = useRef("");
  const optsRef = useRef(opts);
  useEffect(() => {
    optsRef.current = opts;
  });

  const cancelled = useRef(false);
  const stop = useCallback(() => recRef.current?.stop(), []);
  /** 보내지 않고 그만 듣기 (창을 닫을 때) */
  const cancel = useCallback(() => {
    if (!recRef.current) return;
    cancelled.current = true;
    recRef.current.abort();
  }, []);

  const start = useCallback(() => {
    const Ctor = getCtor();
    if (!Ctor) {
      optsRef.current.onError?.("이 브라우저는 음성 입력을 지원하지 않아요. 키보드의 마이크 버튼으로 받아쓰기 해주세요.");
      return;
    }
    recRef.current?.abort();
    const rec = new Ctor();
    rec.lang = "ko-KR";
    rec.continuous = true;
    rec.interimResults = true;
    textRef.current = "";
    cancelled.current = false;
    rec.onresult = (e) => {
      let text = "";
      for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
      textRef.current = text.trim();
      optsRef.current.onText(textRef.current);
    };
    rec.onerror = (e) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      optsRef.current.onError?.(
        e.error === "not-allowed" || e.error === "service-not-allowed"
          ? "마이크 권한이 꺼져 있어요. 브라우저 설정에서 마이크를 허용해주세요."
          : "음성을 알아듣지 못했어요. 다시 시도해주세요.",
      );
    };
    rec.onend = () => {
      setListening(false);
      recRef.current = null;
      if (cancelled.current) {
        cancelled.current = false;
        return;
      }
      optsRef.current.onEnd(textRef.current);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      optsRef.current.onError?.("음성 입력을 시작하지 못했어요.");
    }
  }, []);

  useEffect(() => () => recRef.current?.abort(), []);

  return { supported, listening, start, stop, cancel };
}
