"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Check, ImagePlus, Mic, RotateCcw, Square, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { DraftList, draftIssue, toDraft, useApplyDrafts, type Draft } from "@/components/action-drafts";
import { SUGGESTED_QUESTIONS } from "@/lib/ai/assistant-rules";
import { buildSnapshot, privacyNames } from "@/lib/ai/snapshot";
import { BATCH, buildEntityIndex, dropUnresolvedDuplicates, linkBatchParents } from "@/lib/ai/generic-actions";
import { redactNamesDeep } from "@/lib/ai/privacy";
import { getAiSettings, useAiSettings } from "@/lib/ai-settings";
import { useSpeechInput } from "@/lib/speech";
import { modelLabel } from "@/lib/ai/models";
import { downscaleImage } from "@/lib/image";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { ChatResponse } from "@/app/api/ai/chat/route";

interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  image?: string;
  drafts?: Draft[];
  /** 제안 카드 처리 결과 (남은 확인 카드 기준) */
  resolved?: "applied" | "dismissed";
  /** 이미 반영한 묶음들 (바로 반영 · 직접 반영) — 대화에서 되돌릴 수 있다 */
  applied?: { lines: string[]; undo: () => void; undone?: boolean }[];
  source?: ChatResponse["source"];
  /** 답변을 받아 쓰는 중 (카드는 아직) */
  streaming?: boolean;
}

type Status = { configured: boolean | null; lastError?: boolean; model?: string };

let seq = 0;
const nextId = () => `m${Date.now().toString(36)}${(seq++).toString(36)}`;

function StatusPill({ status }: { status: Status }) {
  const { fastModel } = useAiSettings();
  if (status.configured === null) return <span className="text-[12px] text-ink-3">상태 확인 중…</span>;
  const ok = status.configured && !status.lastError;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-[12px] text-ink-3">
      <span className={cn("size-1.5 shrink-0 rounded-full", ok ? "bg-good" : status.configured ? "bg-warn" : "bg-ink-3")} aria-hidden />
      <span className="truncate">
        {!status.configured
          ? "로컬 규칙 모드 · API 키 연결 시 AI 전환"
          : status.lastError
            ? "Gemini 응답 실패 · 규칙 모드로 답했어요"
            : `Gemini 연결됨 · ${status.model ?? modelLabel(fastModel)}`}
      </span>
    </span>
  );
}

/** 반영한 내용 요약 + 대화에서 되돌리기 (알림이 사라진 뒤에도) */
function AppliedSummary({ msg, onUpdate }: { msg: Message; onUpdate: (m: Message) => void }) {
  if (!msg.applied?.length) return null;
  return (
    <div className="mt-2 space-y-2">
      {msg.applied.map((batch, i) => (
        <div key={i} className="rounded-xl border border-line bg-surface p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
            <Check strokeWidth={1.75} className="size-4 text-good" />
            {batch.undone ? "되돌렸어요" : <span className="tabular-nums">{batch.lines.length}건 반영했어요</span>}
          </p>
          <ul className={cn("mt-1.5 space-y-0.5 text-[13px] leading-relaxed text-ink-3 tabular-nums", batch.undone && "line-through")}>
            {batch.lines.map((l, j) => (
              <li key={j} className="truncate">
                {l}
              </li>
            ))}
          </ul>
          {!batch.undone ? (
            <Button
              variant="ghost"
              size="sm"
              className="mt-1 -ml-2 h-11 text-ink-3"
              onClick={() => {
                batch.undo();
                toast("반영한 내용을 되돌렸어요");
                onUpdate({ ...msg, applied: msg.applied!.map((b, k) => (k === i ? { ...b, undone: true } : b)) });
              }}
            >
              <Undo2 strokeWidth={1.75} />
              되돌리기
            </Button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ProposalBlock({ msg, onUpdate }: { msg: Message; onUpdate: (m: Message) => void }) {
  const { data, today } = useLife();
  const apply = useApplyDrafts();
  const drafts = msg.drafts ?? [];
  if (!drafts.length) return <AppliedSummary msg={msg} onUpdate={onUpdate} />;
  if (msg.resolved) {
    return (
      <>
        <AppliedSummary msg={msg} onUpdate={onUpdate} />
        {msg.resolved === "dismissed" ? (
          <p className="mt-2 flex items-center gap-1.5 text-[13px] text-ink-3">
            <Check strokeWidth={1.75} className="size-4" />
            넘어갔어요
          </p>
        ) : null}
      </>
    );
  }
  const included = drafts.filter((d) => d.include);
  const canApply = included.length > 0 && included.every((d) => !draftIssue(d, data, today));
  const hasDelete = included.some((d) => d.action.type === "DELETE");
  return (
    <>
      <AppliedSummary msg={msg} onUpdate={onUpdate} />
      <div className="mt-3 space-y-2">
        <p className="text-[12px] font-semibold text-ink-3">{hasDelete ? "삭제는 확인 후 반영해요" : "확인이 필요해요 · 고친 뒤 반영할 수 있어요"}</p>
        <DraftList drafts={drafts} onChange={(next) => onUpdate({ ...msg, drafts: next })} />
        <div className="grid grid-cols-[auto_1fr] gap-2">
          <Button variant="ghost" className="text-ink-3" onClick={() => onUpdate({ ...msg, resolved: "dismissed" })}>
            넘어가기
          </Button>
          <Button
            disabled={!canApply}
            variant={hasDelete ? "destructive" : "default"}
            onClick={() => {
              const r = apply(included, { quiet: true });
              if (r.count > 0) onUpdate({ ...msg, resolved: "applied", applied: [...(msg.applied ?? []), { lines: r.lines, undo: r.undo }] });
            }}
          >
            <Check strokeWidth={1.75} />
            {included.length ? <span className="tabular-nums">반영하기 ({included.length}건)</span> : "반영할 항목을 골라주세요"}
          </Button>
        </div>
      </div>
    </>
  );
}

/** 답변을 기다리는 동안 지금 무엇을 하는지 단계별로 보여준다 (보통 5~10초) */
const THINKING_STEPS: [number, string][] = [
  [0, "말씀을 읽고 있어요"],
  [2500, "앱 데이터와 맞춰보는 중이에요"],
  [6000, "반영할 내용을 정리하고 있어요"],
  [14000, "조금 오래 걸리네요. 거의 다 됐어요"],
];

/** NDJSON 응답 읽기: {t:"delta", text}는 onText로, {t:"done", ...}을 돌려준다 */
async function readChatStream(body: ReadableStream<Uint8Array>, onText: (text: string) => void): Promise<ChatResponse> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += decoder.decode(value, { stream: !done });
    // 끝났으면 줄바꿈 없는 마지막 줄까지 처리
    const lines = buf.split("\n");
    buf = done ? "" : (lines.pop() ?? "");
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const ev = JSON.parse(line) as { t: string; text?: string; error?: string } & ChatResponse;
      if (ev.t === "delta") onText(ev.text ?? "");
      else if (ev.t === "done") return ev;
      else if (ev.t === "error") throw new Error(ev.error ?? "답변을 받지 못했어요");
    }
    if (done) throw new Error("답변이 중간에 끊겼어요");
  }
}

function ThinkingBubble() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = THINKING_STEPS.slice(1).map(([ms], i) => window.setTimeout(() => setStep(i + 1), ms));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, []);
  return (
    <li className="flex gap-2" aria-label="답변 작성 중">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-2" aria-hidden>
        <Bot strokeWidth={1.75} className="size-4" />
      </span>
      <div className="flex min-h-11 items-center gap-2.5 rounded-2xl rounded-tl-md border border-line bg-surface px-3.5 py-2.5" role="status">
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-1.5 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 180}ms` }} />
          ))}
        </span>
        <span key={step} className="animate-in fade-in-0 text-[14px] text-ink-2 duration-200">
          {THINKING_STEPS[step][1]}
        </span>
      </div>
    </li>
  );
}

function Bubble({ msg, onUpdate }: { msg: Message; onUpdate: (m: Message) => void }) {
  if (msg.role === "user") {
    return (
      <li className="flex justify-end">
        <div className="max-w-[85%] min-w-0 rounded-2xl rounded-br-md bg-ink px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-background">
          {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 data URL 미리보기 */}
          {msg.image ? <img src={msg.image} alt="보낸 이미지" className="mb-2 max-h-40 rounded-lg" /> : null}
          {msg.text}
        </div>
      </li>
    );
  }
  return (
    <li className="flex gap-2">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-2" aria-hidden>
        <Bot strokeWidth={1.75} className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="rounded-2xl rounded-tl-md border border-line bg-surface px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-line text-ink tabular-nums">{msg.text}</div>
        {msg.streaming ? (
          <p className="mt-2 flex items-center gap-2 px-1 text-[13px] text-ink-3" role="status">
            <span className="flex gap-1" aria-hidden>
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-1 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 180}ms` }} />
              ))}
            </span>
            반영할 내용을 카드로 정리하고 있어요
          </p>
        ) : (
          <ProposalBlock msg={msg} onUpdate={onUpdate} />
        )}
      </div>
    </li>
  );
}

/** AI 비서 — 모바일: 풀스크린 시트 / PC: 오른쪽 슬라이드 패널 */
/** 다른 앱에서 공유받은 사진 · 글 (열리면 바로 보낸다) */
export interface IncomingShare {
  id: number;
  text: string;
  file: File | null;
  /** true면 보내지 않고 입력창에만 채운다 (사용 설명서의 예시 문장) */
  draft?: boolean;
}

type ImageInput = { mimeType: string; data: string; preview: string };

export function AssistantSheet({
  open,
  onOpenChange,
  incoming,
  onIncomingHandled,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  incoming?: IncomingShare | null;
  onIncomingHandled?: () => void;
}) {
  const { data, today } = useLife();
  const apply = useApplyDrafts();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<ImageInput | null>(null);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<Status>({ configured: null });
  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || status.configured !== null) return;
    let alive = true;
    fetch("/api/ai/chat")
      .then((r) => r.json() as Promise<{ configured: boolean }>)
      .then((j) => alive && setStatus((s) => ({ ...s, configured: j.configured })))
      .catch(() => alive && setStatus((s) => ({ ...s, configured: false })));
    return () => {
      alive = false;
    };
  }, [open, status.configured]);

  /** 답변이 흘러 들어오는 동안 줄이 늘면 아래로 따라간다 */
  const streamingLines = Math.ceil((messages.find((m) => m.streaming)?.text.length ?? 0) / 40);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, loading, streamingLines]);

  const update = (m: Message) => setMessages((list) => list.map((x) => (x.id === m.id ? m : x)));

  const send = async (text: string, imageOverride?: ImageInput | null) => {
    const message = text.trim();
    const img = imageOverride !== undefined ? imageOverride : image;
    if ((!message && !img) || loading) return;
    const userMsg: Message = { id: nextId(), role: "user", text: message || "(이미지)", image: img?.preview };
    const history = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((list) => [...list, userMsg]);
    setInput("");
    setImage(null);
    setLoading(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          image: img ? { mimeType: img.mimeType, data: img.data } : undefined,
          history,
          snapshot: { ...buildSnapshot(data, today), index: redactNamesDeep(buildEntityIndex(data, today), privacyNames(data)) },
          model: getAiSettings().fastModel,
          confirm: !getAiSettings().autoApply,
          stream: true,
        }),
      });
      const replyId = nextId();
      let json: ChatResponse & { error?: string };
      if (res.ok && res.body && res.headers.get("content-type")?.includes("ndjson")) {
        // 답변 문장은 쓰는 대로 보여주고, 카드는 마지막(done)에 붙인다
        const show = (text: string) =>
          setMessages((list) =>
            list.some((x) => x.id === replyId)
              ? list.map((x) => (x.id === replyId ? { ...x, text } : x))
              : text
                ? [...list, { id: replyId, role: "assistant", text, streaming: true }]
                : list,
          );
        json = await readChatStream(res.body, show);
      } else {
        json = (await res.json()) as ChatResponse & { error?: string };
        if (!res.ok) throw new Error(json.error ?? "답변을 받지 못했어요");
      }
      setStatus({ configured: json.aiStatus !== "no-key", lastError: json.aiStatus === "gemini-error", model: json.model });
      const drafts = dropUnresolvedDuplicates(linkBatchParents(json.proposedActions.map((a) => toDraft(a, data, today))));
      const reply: Message = { id: replyId, role: "assistant", text: json.reply, source: json.source, drafts };
      // 바로 반영: 문제없는 항목은 즉시 저장하고, 삭제 · 확인이 필요한 항목만 카드로 남긴다
      // 규칙 기반 예비 엔진(키 없음 · Gemini 실패)의 결과는 정확도가 낮아 항상 확인 후 반영한다
      if (getAiSettings().autoApply && json.source === "gemini" && drafts.length) {
        const ready = drafts.filter((d) => d.action.type !== "DELETE" && !draftIssue(d, data, today));
        const readyKeys = new Set(ready.map((d) => d.key));
        // 새 부모(예: 새 여행)가 확인 대기로 남으면 그 안에 넣을 항목도 함께 남긴다
        const auto = ready.filter((d) => !d.parentId.startsWith(BATCH) || readyKeys.has(d.parentId.slice(BATCH.length)));
        if (auto.length) {
          const r = apply(auto, { quiet: true });
          const autoKeys = new Set(auto.map((d) => d.key));
          reply.drafts = drafts.filter((d) => !autoKeys.has(d.key));
          if (r.count > 0) reply.applied = [{ lines: r.lines, undo: r.undo }];
        }
      }
      setMessages((list) => (list.some((x) => x.id === replyId) ? list.map((x) => (x.id === replyId ? reply : x)) : [...list, reply]));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "답변을 받지 못했어요";
      toast.error(msg);
      setMessages((list) => [...list.filter((x) => !x.streaming), { id: nextId(), role: "assistant", text: `${msg}. 잠시 뒤 다시 시도해주세요.` }]);
    } finally {
      setLoading(false);
    }
  };

  const takeFile = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("이미지 파일만 보낼 수 있어요");
    try {
      setImage(await downscaleImage(file));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "이미지를 읽지 못했어요");
    }
  };

  /* 공유받은 사진 · 글: 창이 열리면 한 번만 바로 보낸다 */
  const sendRef = useRef(send);
  useEffect(() => {
    sendRef.current = send;
  });
  const handledShare = useRef<number | null>(null);
  useEffect(() => {
    if (!open || !incoming || handledShare.current === incoming.id) return;
    handledShare.current = incoming.id;
    onIncomingHandled?.();
    if (incoming.draft) {
      // 시트가 열리는 애니메이션 뒤에 채우고 포커스 → 바로 고치거나 보낼 수 있게
      // (incoming이 바로 비워져 이 효과가 다시 돌기 때문에 타이머는 정리하지 않는다)
      const text = incoming.text;
      window.setTimeout(() => {
        setInput(text);
        requestAnimationFrame(() => {
          const el = document.getElementById("assistant-input") as HTMLTextAreaElement | null;
          el?.focus();
          el?.setSelectionRange(el.value.length, el.value.length);
        });
      }, 250);
      return;
    }
    void (async () => {
      let img: ImageInput | null = null;
      if (incoming.file) {
        try {
          img = await downscaleImage(incoming.file);
        } catch (e) {
          toast.error(e instanceof Error ? e.message : "공유받은 이미지를 읽지 못했어요");
        }
      }
      const text = incoming.text || (img ? "이 사진 내용을 앱에 기록해줘" : "");
      if (text || img) void sendRef.current(text, img);
    })();
  }, [open, incoming, onIncomingHandled]);

  /* 음성: 말하는 동안 입력창에 받아쓰고, 멈추면 바로 보낸다 */
  const speech = useSpeechInput({
    onText: (t) => setInput(t),
    onEnd: (t) => {
      if (t.trim()) void send(t);
    },
    onError: (m) => toast.error(m),
  });

  // 창을 닫으면 듣던 음성은 보내지 않고 멈춘다
  const { cancel: cancelSpeech } = speech;
  useEffect(() => {
    if (!open) cancelSpeech();
  }, [open, cancelSpeech]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent aria-describedby="assistant-desc" className="h-[92dvh] md:h-auto">
        <div data-sheet-drag className="touch-none border-b border-line px-5 pb-3 md:pt-4">
          <div className="flex min-h-11 items-center gap-2 pr-11">
            <SheetTitle className="text-[19px] font-bold text-ink">AI 비서</SheetTitle>
            {messages.length ? (
              <Button variant="ghost" size="sm" className="ml-auto text-ink-3" disabled={loading} onClick={() => setMessages([])}>
                <RotateCcw strokeWidth={1.75} />새 대화
              </Button>
            ) : null}
          </div>
          <SheetDescription id="assistant-desc" className="mt-0.5">
            <StatusPill status={status} />
          </SheetDescription>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-sm pt-4 pb-2">
              <div className="text-center">
                <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-ink-2">
                  <Bot strokeWidth={1.75} className="size-6" />
                </span>
                <p className="mt-3 text-[16px] font-semibold text-ink">말로 기록하고, 고치고, 지우세요</p>
                <p className="mt-1 text-[14px] leading-relaxed text-ink-3">
                  오른쪽 아래 <Mic strokeWidth={1.75} className="inline size-4 align-[-3px]" aria-label="마이크" /> 버튼을 누르고 &ldquo;점심 김밥 4,500원, 비타민 먹었어&rdquo;처럼 말하면 바로 반영돼요. 영수증 · 예약 화면 사진도 돼요.
                </p>
              </div>
              <p className="mt-6 mb-2 text-[13px] font-semibold text-ink-3">이렇게 물어봐도 돼요</p>
              <ul className="space-y-2" aria-label="추천 질문">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <li key={q}>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void send(q)}
                      className="flex min-h-11 w-full items-center rounded-xl border border-line bg-surface px-3.5 py-2 text-left text-[14px] text-ink-2 transition-transform active:scale-[0.98] disabled:opacity-50"
                    >
                      {q}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ul className="space-y-4" aria-live="polite">
              {messages.map((m) => (
                <Bubble key={m.id} msg={m} onUpdate={update} />
              ))}
              {loading && !messages.some((m) => m.streaming) ? <ThinkingBubble /> : null}
            </ul>
          )}
        </div>

        <form
          className="border-t border-line bg-popover px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+10px)]"
          onSubmit={(e) => {
            e.preventDefault();
            void send(input);
          }}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            void takeFile(e.dataTransfer.files[0]);
          }}
        >
          {image ? (
            <div className="mb-2 flex items-center gap-2 rounded-lg bg-surface-2 p-1.5">
              {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 data URL 미리보기 */}
              <img src={image.preview} alt="첨부한 이미지" className="size-11 rounded-md object-cover" />
              <span className="flex-1 text-[13px] text-ink-2">이미지 1장</span>
              <Button type="button" variant="ghost" size="icon" aria-label="첨부 이미지 빼기" onClick={() => setImage(null)}>
                <X strokeWidth={1.75} />
              </Button>
            </div>
          ) : null}
          {speech.listening ? (
            <p className="mb-2 flex items-center gap-2 px-1 text-[13px] font-medium text-bad" role="status">
              <span className="size-2 animate-pulse rounded-full bg-bad" aria-hidden />
              듣고 있어요 · 다 말했으면 <Square strokeWidth={1.75} className="inline size-3.5" aria-label="정지" /> 버튼을 눌러 보내요
            </p>
          ) : null}
          <div className="flex items-end gap-1.5">
            <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(e) => void takeFile(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
            <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 text-ink-3" aria-label="이미지 첨부" onClick={() => fileRef.current?.click()}>
              <ImagePlus strokeWidth={1.75} />
            </Button>
            <label htmlFor="assistant-input" className="sr-only">
              AI 비서에게 메시지
            </label>
            <textarea
              id="assistant-input"
              value={input}
              rows={1}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
                if (file) {
                  e.preventDefault();
                  void takeFile(file);
                }
              }}
              onKeyDown={(e) => {
                // 모바일 키보드의 줄바꿈 키는 줄바꿈으로 두고, 보내기는 화살표 버튼으로
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia("(pointer: coarse)").matches) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder={speech.listening ? "듣고 있어요…" : "한 일을 알려주세요"}
              readOnly={speech.listening}
              className="field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-input bg-surface px-3 py-2.5 text-[16px] leading-snug text-ink outline-none placeholder:text-ink-3 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
            />
            {/* 오른쪽 주 버튼: 듣는 중 → 정지(보내기), 쓴 내용이 있으면 → 보내기, 비어 있으면 → 마이크 */}
            {speech.listening ? (
              <Button type="button" variant="destructive" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="음성 입력 끝내고 보내기" onClick={speech.stop}>
                <Square strokeWidth={1.75} />
              </Button>
            ) : input.trim() || image ? (
              <Button type="submit" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="보내기" disabled={loading}>
                <ArrowUp strokeWidth={1.75} />
              </Button>
            ) : (
              <Button type="button" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="음성으로 말하기" disabled={loading} onClick={speech.start}>
                <Mic strokeWidth={1.75} />
              </Button>
            )}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
