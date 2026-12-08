"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUp, Bot, Check, ImagePlus, Loader2, Mic, RotateCcw, Square, Undo2, X } from "lucide-react";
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
import { keepParens } from "@/lib/text";

interface Message {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** 보낸 이미지 미리보기 (data URL) */
  images?: string[];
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

/** 한 번에 보낼 이미지 수 · base64 합계 (Vercel 요청 본문 한도 4.5MB에서 스냅샷 몫을 남긴다) — /api/ai/chat과 같은 값 */
const MAX_IMAGES = 10;
const MAX_TOTAL_B64 = 3_600_000;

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
        <div key={i} className="rounded-xl card-soft p-3">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
            <Check strokeWidth={1.75} className="size-4 text-good" />
            {batch.undone ? "되돌렸어요" : <span className="tabular-nums">{batch.lines.length}건 반영했어요</span>}
          </p>
          <ul className={cn("mt-1.5 space-y-0.5 text-[13px] leading-relaxed text-ink-3 tabular-nums", batch.undone && "line-through")}>
            {batch.lines.map((l, j) => (
              <li key={j} className="truncate">
                {keepParens(l)}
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
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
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
      <div className="flex min-h-11 items-center gap-2.5 rounded-2xl rounded-tl-md card-soft px-3.5 py-2.5" role="status">
        <span className="flex gap-1" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className="size-1.5 animate-pulse rounded-full bg-ink-3" style={{ animationDelay: `${i * 180}ms` }} />
          ))}
        </span>
        <span key={step} className="animate-in fade-in-0 text-[13px] text-ink-2 duration-200">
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
        <div className="max-w-[85%] min-w-0 rounded-2xl rounded-br-md bg-gradient-brand px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap text-white">
          {msg.images?.length === 1 ? (
            /* eslint-disable-next-line @next/next/no-img-element -- 로컬 data URL 미리보기 */
            <img src={msg.images[0]} alt="보낸 이미지" className="mb-2 max-h-40 rounded-lg" />
          ) : msg.images?.length ? (
            <div className="mb-2 grid grid-cols-3 gap-1">
              {msg.images.map((src, i) => (
                /* eslint-disable-next-line @next/next/no-img-element -- 로컬 data URL 미리보기 */
                <img key={i} src={src} alt={`보낸 이미지 ${i + 1}`} className="aspect-square w-full rounded-md object-cover" />
              ))}
            </div>
          ) : null}
          {keepParens(msg.text)}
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
        <div className="rounded-2xl rounded-tl-md card-soft px-3.5 py-2.5 text-[14px] leading-relaxed whitespace-pre-line text-ink tabular-nums">{keepParens(msg.text)}</div>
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
  const [images, setImages] = useState<ImageInput[]>([]);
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

  /* 음성: 말하는 동안 입력창에 받아쓰고, 정지하면 입력창에 채우기만 한다 (보내기는 사용자가 직접) */
  const voiceBaseRef = useRef(""); // 녹음 시작 전에 입력창에 있던 글
  const voiceActiveRef = useRef(false); // 이번 녹음이 입력창을 건드리는 중인지
  const joinVoice = (t: string) => {
    const base = voiceBaseRef.current.trimEnd();
    return base && t ? `${base} ${t}` : base || t;
  };
  const speech = useSpeechInput({
    onText: (t) => setInput(joinVoice(t)),
    onResult: (t) => {
      voiceActiveRef.current = false;
      setInput(joinVoice(t.trim()));
      // 읽고 고칠 수 있게 입력창 끝에 커서
      requestAnimationFrame(() => {
        const el = document.getElementById("assistant-input") as HTMLTextAreaElement | null;
        el?.focus();
        el?.setSelectionRange(el.value.length, el.value.length);
      });
    },
    // 취소되면 받아쓰던 글을 지우고 녹음 전 입력으로 되돌린다 (창 닫기 · 앱 전환 · 라우트 이동 · 취소 버튼)
    onCancel: () => {
      if (!voiceActiveRef.current) return;
      voiceActiveRef.current = false;
      setInput(voiceBaseRef.current);
    },
    onError: (m) => toast.error(m),
  });
  const { cancelRecording, start: startSpeech } = speech;
  const voiceBusy = speech.phase !== "idle";

  const startVoice = () => {
    voiceBaseRef.current = input;
    voiceActiveRef.current = startSpeech();
  };

  // 닫히는 모든 경로(닫기 버튼 · 배경 클릭 · ESC · 끌어내리기)는 onOpenChange(false)로 모인다 → 같은 이벤트 안에서 즉시 취소
  const handleOpenChange = (o: boolean) => {
    if (!o) cancelRecording();
    onOpenChange(o);
  };
  // 부모가 open을 false로 바꾼 경우(다른 시트를 띄우는 등)도 같은 정리. 언마운트는 훅이 직접 정리한다
  useEffect(() => {
    if (!open) cancelRecording();
  }, [open, cancelRecording]);
  // 라우트 이동(뒤로 가기 등) 시에도 녹음 중단
  const pathname = usePathname();
  useEffect(() => {
    cancelRecording();
  }, [pathname, cancelRecording]);

  const send = async (text: string, imagesOverride?: ImageInput[]) => {
    const message = text.trim();
    const imgs = imagesOverride ?? images;
    if ((!message && !imgs.length) || loading || voiceBusy) return;
    const userMsg: Message = {
      id: nextId(),
      role: "user",
      text: message || (imgs.length > 1 ? `(이미지 ${imgs.length}장)` : "(이미지)"),
      images: imgs.length ? imgs.map((i) => i.preview) : undefined,
    };
    const history = messages.map((m) => ({ role: m.role, text: m.text }));
    setMessages((list) => [...list, userMsg]);
    setInput("");
    setImages([]);
    setLoading(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          images: imgs.length ? imgs.map(({ mimeType, data }) => ({ mimeType, data })) : undefined,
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

  /** 고른 · 붙여넣은 · 끌어온 이미지를 최대 MAX_IMAGES장까지 더한다 */
  const takeFiles = async (list?: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const pics = files.filter((f) => f.type.startsWith("image/"));
    if (pics.length < files.length) toast.error("이미지 파일만 보낼 수 있어요");
    const room = MAX_IMAGES - images.length;
    if (room <= 0) return toast.error(`이미지는 한 번에 ${MAX_IMAGES}장까지 보낼 수 있어요`);
    if (pics.length > room) toast.error(`이미지는 한 번에 ${MAX_IMAGES}장까지예요 · ${room}장만 넣었어요`);
    const picked = pics.slice(0, room);
    if (!picked.length) return;
    // 한 장당 용량을 합계 한도의 1/10로 묶어 10장을 모두 넣어도 요청 하나(약 4.5MB) 안에 들게 한다
    const opts = { maxB64: Math.floor(MAX_TOTAL_B64 / MAX_IMAGES) };
    const added: ImageInput[] = [];
    for (const file of picked) {
      try {
        added.push(await downscaleImage(file, opts));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "이미지를 읽지 못했어요");
      }
    }
    // 합계 용량 안에 드는 만큼만 넣는다
    let total = images.reduce((n, i) => n + i.data.length, 0);
    const fit: ImageInput[] = [];
    for (const img of added) {
      if (total + img.data.length > MAX_TOTAL_B64) {
        toast.error("이미지 용량이 커서 일부는 넣지 못했어요");
        break;
      }
      fit.push(img);
      total += img.data.length;
    }
    if (fit.length) setImages((cur) => [...cur, ...fit].slice(0, MAX_IMAGES));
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
      if (text || img) void sendRef.current(text, img ? [img] : []);
    })();
  }, [open, incoming, onIncomingHandled]);

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent aria-describedby="assistant-desc" className="h-[92dvh] md:h-auto">
        <div data-sheet-drag className="touch-none border-b border-line px-5 pb-3 md:pt-4">
          <div className="flex min-h-11 items-center gap-2 pr-11">
            <SheetTitle className="text-[17px] font-bold text-ink">AI 비서</SheetTitle>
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
                <p className="mt-3 text-[15px] font-semibold text-ink">말로 기록하고, 고치고, 지우세요</p>
                <p className="mt-1 text-[13px] leading-relaxed text-ink-3">
                  오른쪽 아래 <Mic strokeWidth={1.75} className="inline size-4 align-[-3px]" aria-label="마이크" /> 버튼을 누르고 &ldquo;점심 김밥 4,500원, 비타민 먹었어&rdquo;처럼 말한 뒤, 입력창에 적힌 글을 확인하고 보내면 반영돼요. 영수증 · 예약 화면 사진도 돼요.
                </p>
              </div>
              <p className="mt-6 mb-2 text-[13px] font-semibold text-ink-3">이렇게 물어봐도 돼요</p>
              <ul className="space-y-2" aria-label="추천 질문">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <li key={q}>
                    <button
                      type="button"
                      disabled={loading || voiceBusy}
                      onClick={() => void send(q)}
                      className="flex min-h-11 w-full items-center rounded-xl card-soft px-3.5 py-2 text-left text-[13px] text-ink-2 transition-transform active:scale-[0.98] disabled:opacity-50"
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
            void takeFiles(e.dataTransfer.files);
          }}
        >
          {images.length ? (
            <div className="mb-2 rounded-lg bg-surface-2 p-1.5">
              <div className="flex min-h-11 items-center gap-2 pl-1.5">
                <span className="flex-1 text-[13px] text-ink-2 tabular-nums">
                  이미지 {images.length}장 <span className="text-ink-3">· 최대 {MAX_IMAGES}장</span>
                </span>
                <Button type="button" variant="ghost" size="sm" className="h-11 text-ink-3" onClick={() => setImages([])}>
                  모두 빼기
                </Button>
              </div>
              <ul className="-mx-1.5 flex gap-1.5 overflow-x-auto px-1.5 pb-0.5">
                {images.map((img, i) => (
                  <li key={i} className="relative shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 data URL 미리보기 */}
                    <img src={img.preview} alt={`첨부한 이미지 ${i + 1}`} className="size-14 rounded-md object-cover" />
                    <button
                      type="button"
                      aria-label={`첨부 이미지 ${i + 1} 빼기`}
                      className="absolute top-1 right-1 flex size-6 items-center justify-center rounded-full bg-ink/75 text-white transition-transform after:absolute after:-inset-2.5 active:scale-[0.95]"
                      onClick={() => setImages((list) => list.filter((_, j) => j !== i))}
                    >
                      <X strokeWidth={2} className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {voiceBusy ? (
            <div className="mb-1 flex min-h-11 items-center gap-2 px-1" role="status">
              {speech.listening ? (
                <p className="flex min-w-0 flex-1 items-center gap-2 text-[13px] font-medium text-bad">
                  <span className="size-2 shrink-0 animate-pulse rounded-full bg-bad" aria-hidden />
                  <span className="min-w-0">
                    듣고 있어요 · 다 말했으면 <Square strokeWidth={1.75} className="inline size-3.5 align-[-2px]" aria-label="정지" /> 버튼을 눌러 입력창에 넣어요
                  </span>
                </p>
              ) : (
                <p className="flex min-w-0 flex-1 items-center gap-2 text-[13px] font-medium text-ink-2">
                  <Loader2 strokeWidth={1.75} className="size-4 shrink-0 animate-spin" aria-hidden />
                  말한 내용을 글자로 바꾸는 중이에요
                </p>
              )}
              <Button type="button" variant="ghost" size="sm" className="h-11 shrink-0 text-ink-3" onClick={cancelRecording}>
                취소
              </Button>
            </div>
          ) : null}
          <div className="flex items-end gap-1.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              tabIndex={-1}
              onChange={(e) => void takeFiles(e.target.files).finally(() => (e.target.value = ""))}
            />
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
                const pics = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith("image/"));
                if (pics.length) {
                  e.preventDefault();
                  void takeFiles(pics);
                }
              }}
              onKeyDown={(e) => {
                // 모바일 키보드의 줄바꿈 키는 줄바꿈으로 두고, 보내기는 화살표 버튼으로
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia("(pointer: coarse)").matches) {
                  e.preventDefault();
                  void send(input);
                }
              }}
              placeholder={speech.listening ? "듣고 있어요…" : speech.transcribing ? "글자로 바꾸는 중…" : "한 일을 알려주세요"}
              readOnly={voiceBusy}
              aria-busy={speech.transcribing || undefined}
              className="field-sizing-content max-h-32 min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-input bg-surface px-3 py-2.5 text-[15px] leading-snug text-ink outline-none placeholder:text-ink-3 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30"
            />
            {/* 오른쪽 주 버튼: 듣는 중 → 정지(입력창에 넣기만), 바꾸는 중 → 대기, 쓴 내용이 있으면 → 마이크(이어 말하기) + 보내기, 비어 있으면 → 마이크 */}
            {speech.listening ? (
              <Button type="button" variant="destructive" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="음성 입력 끝내기 (보내지 않고 입력창에 넣어요)" onClick={speech.stop}>
                <Square strokeWidth={1.75} />
              </Button>
            ) : speech.transcribing ? (
              <Button type="button" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="글자로 바꾸는 중" disabled>
                <Loader2 strokeWidth={1.75} className="animate-spin" />
              </Button>
            ) : input.trim() || images.length ? (
              <>
                {speech.supported ? (
                  <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 rounded-xl text-ink-3" aria-label="음성으로 이어 말하기" onClick={startVoice}>
                    <Mic strokeWidth={1.75} />
                  </Button>
                ) : null}
                <Button type="submit" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="보내기" disabled={loading}>
                  <ArrowUp strokeWidth={1.75} />
                </Button>
              </>
            ) : (
              <Button type="button" size="icon" className="size-11 shrink-0 rounded-xl" aria-label="음성으로 말하기" onClick={startVoice}>
                <Mic strokeWidth={1.75} />
              </Button>
            )}
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
