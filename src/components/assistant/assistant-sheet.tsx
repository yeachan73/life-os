"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Bot, Check, ImagePlus, RotateCcw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { DraftList, draftIssue, toDraft, useApplyDrafts, type Draft } from "@/components/action-drafts";
import { SUGGESTED_QUESTIONS } from "@/lib/ai/assistant-rules";
import { buildSnapshot } from "@/lib/ai/snapshot";
import { getAiSettings, useAiSettings } from "@/lib/ai-settings";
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
  /** 제안 카드 처리 결과 */
  resolved?: "applied" | "dismissed";
  source?: ChatResponse["source"];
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

function ProposalBlock({ msg, onUpdate }: { msg: Message; onUpdate: (m: Message) => void }) {
  const { data } = useLife();
  const apply = useApplyDrafts();
  const drafts = msg.drafts ?? [];
  if (!drafts.length) return null;
  if (msg.resolved) {
    return (
      <p className="mt-2 flex items-center gap-1.5 text-[13px] text-ink-3">
        <Check strokeWidth={1.75} className="size-4" />
        {msg.resolved === "applied" ? "반영했어요 · 되돌리기는 알림에서" : "넘어갔어요"}
      </p>
    );
  }
  const included = drafts.filter((d) => d.include);
  const canApply = included.length > 0 && included.every((d) => !draftIssue(d, data));
  return (
    <div className="mt-3 space-y-2">
      <p className="text-[12px] font-semibold text-ink-3">실행 제안 · 고친 뒤 반영할 수 있어요</p>
      <DraftList drafts={drafts} onChange={(next) => onUpdate({ ...msg, drafts: next })} />
      <div className="grid grid-cols-[auto_1fr] gap-2">
        <Button variant="ghost" className="text-ink-3" onClick={() => onUpdate({ ...msg, resolved: "dismissed" })}>
          넘어가기
        </Button>
        <Button
          disabled={!canApply}
          onClick={() => {
            if (apply(included) > 0) onUpdate({ ...msg, resolved: "applied" });
          }}
        >
          <Check strokeWidth={1.75} />
          {included.length ? <span className="tabular-nums">반영하기 ({included.length}건)</span> : "반영할 항목을 골라주세요"}
        </Button>
      </div>
    </div>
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
        <ProposalBlock msg={msg} onUpdate={onUpdate} />
      </div>
    </li>
  );
}

/** AI 비서 — 모바일: 풀스크린 시트 / PC: 오른쪽 슬라이드 패널 */
export function AssistantSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { data, today } = useLife();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<{ mimeType: string; data: string; preview: string } | null>(null);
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

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [messages.length, loading]);

  const update = (m: Message) => setMessages((list) => list.map((x) => (x.id === m.id ? m : x)));

  const send = async (text: string) => {
    const message = text.trim();
    if ((!message && !image) || loading) return;
    const userMsg: Message = { id: nextId(), role: "user", text: message || "(이미지)", image: image?.preview };
    const history = messages.map((m) => ({ role: m.role, text: m.text }));
    const img = image;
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
          snapshot: buildSnapshot(data, today),
          model: getAiSettings().fastModel,
        }),
      });
      const json = (await res.json()) as ChatResponse & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "답변을 받지 못했어요");
      setStatus({ configured: json.aiStatus !== "no-key", lastError: json.aiStatus === "gemini-error", model: json.model });
      setMessages((list) => [
        ...list,
        { id: nextId(), role: "assistant", text: json.reply, source: json.source, drafts: json.proposedActions.map((a) => toDraft(a, data)) },
      ]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "답변을 받지 못했어요";
      toast.error(msg);
      setMessages((list) => [...list, { id: nextId(), role: "assistant", text: `${msg}. 잠시 뒤 다시 시도해주세요.` }]);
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

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent aria-describedby="assistant-desc" className="h-[100dvh] max-h-[100dvh] rounded-t-none md:rounded-l-2xl">
        <div className="border-b border-line px-5 pt-[max(env(safe-area-inset-top),8px)] pb-3 md:pt-4">
          <div className="flex items-center gap-2 pr-10">
            <SheetTitle className="text-[19px] font-bold text-ink">AI 비서</SheetTitle>
            {messages.length ? (
              <Button variant="ghost" size="sm" className="ml-auto text-ink-3" onClick={() => setMessages([])}>
                <RotateCcw strokeWidth={1.75} />새 대화
              </Button>
            ) : null}
          </div>
          <SheetDescription id="assistant-desc" className="mt-0.5">
            <StatusPill status={status} />
          </SheetDescription>
          <div className="-mx-5 mt-3 flex gap-2 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none]" role="list" aria-label="추천 질문">
            {SUGGESTED_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                role="listitem"
                disabled={loading}
                onClick={() => void send(q)}
                className="h-11 shrink-0 rounded-full border border-line bg-surface px-3.5 text-[13px] font-medium text-ink-2 transition-transform active:scale-[0.98] disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="mx-auto max-w-sm py-8 text-center">
              <span className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-surface-2 text-ink-2">
                <Bot strokeWidth={1.75} className="size-6" />
              </span>
              <p className="mt-3 text-[16px] font-semibold text-ink">무엇이든 물어보거나 시켜보세요</p>
              <p className="mt-1 text-[14px] leading-relaxed text-ink-3">
                6개 탭 데이터를 읽고 답해요. &ldquo;오늘 일본어 공부 체크해 줘&rdquo;, 카드 승인 문자, 기프티콘 이미지를 보내면 반영 전에 확인 카드로 보여드려요.
              </p>
            </div>
          ) : (
            <ul className="space-y-4" aria-live="polite">
              {messages.map((m) => (
                <Bubble key={m.id} msg={m} onUpdate={update} />
              ))}
              {loading ? (
                <li className="flex gap-2" aria-label="답변 작성 중">
                  <span className="size-7 shrink-0 rounded-full bg-surface-2" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </li>
              ) : null}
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
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder="질문하거나 승인 문자를 붙여넣으세요"
              className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-input bg-surface px-3 py-2.5 text-[15px] leading-snug text-ink outline-none placeholder:text-ink-3 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
            />
            <Button type="submit" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="보내기" disabled={loading || (!input.trim() && !image)}>
              <ArrowUp strokeWidth={1.75} />
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
