"use client";

import { useRef, useState } from "react";
import { Check, CreditCard, ImagePlus, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { DraftList, NONE, draftIssue, toDraft, useApplyDrafts, type Draft } from "@/components/action-drafts";
import { getAiSettings } from "@/lib/ai-settings";
import { downscaleImage } from "@/lib/image";
import type { IngestResponse } from "@/lib/ingest";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";

const EXAMPLES = [
  "[Web발신] 현대카드 48,000원 일시불 쿠팡 승인",
  "방금 머리 잘랐어 3만원",
  "스타벅스 아메리카노 기프티콘 받음 12월 20일까지",
  "블로그 체험단 응모했어 12월 10일 발표",
];

/* ───────── 패널 ───────── */

export function IngestPanel({ onDone }: { onDone: () => void }) {
  const { data, today } = useLife();
  const apply = useApplyDrafts();
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [image, setImage] = useState<{ mimeType: string; data: string; preview: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ source: IngestResponse["source"]; note?: string } | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);

  const takeFile = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("이미지 파일만 넣을 수 있어요");
    try {
      setImage(await downscaleImage(file));
      setResult(null);
      setDrafts([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "이미지를 읽지 못했어요");
    }
  };

  const analyze = async () => {
    if (!text.trim() && !image) return;
    setLoading(true);
    setDrafts([]);
    setResult(null);
    try {
      const res = await fetch("/api/ingest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.trim() || undefined,
          image: image ? { mimeType: image.mimeType, data: image.data } : undefined,
          today,
          context: {
            careNames: data.careItems.map((c) => c.name),
            cardNames: data.cardPromos.filter((p) => p.status === "active").map((p) => p.cardName),
          },
          model: getAiSettings().fastModel,
        }),
      });
      const json = (await res.json()) as IngestResponse & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "분석에 실패했어요");
      setDrafts(json.actions.map((a) => toDraft(a, data, today)));
      setResult({ source: json.source, note: json.note });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "분석에 실패했어요", { description: "잠시 뒤 다시 시도하거나 직접 입력 탭을 이용해주세요." });
    } finally {
      setLoading(false);
    }
  };

  const included = drafts.filter((d) => d.include);
  const canApply = included.length > 0 && included.every((d) => !draftIssue(d, data, today));

  return (
    <div className="space-y-4">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void takeFile(e.dataTransfer.files[0]);
        }}
        className={cn("rounded-xl border bg-surface transition-colors", dragging ? "border-brand bg-brand-soft" : "border-line")}
      >
        <label htmlFor="ingest-text" className="sr-only">
          자동 인식할 내용
        </label>
        <Textarea
          id="ingest-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith("image/"));
            if (file) {
              e.preventDefault();
              void takeFile(file);
            }
          }}
          rows={3}
          placeholder={"카드 승인 문자, 기프티콘 문자, 한 줄 메모를 붙여넣으세요.\n이미지는 여기로 끌어다 놓거나 아래에서 올려요."}
          className="min-h-24 resize-none border-0 bg-transparent text-[15px] shadow-none focus-visible:ring-0"
        />
        {image ? (
          <div className="mx-3 mb-2 flex items-center gap-3 rounded-lg bg-surface-2 p-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- 로컬 data URL 미리보기 */}
            <img src={image.preview} alt="첨부한 이미지" className="size-14 rounded-md object-cover" />
            <span className="min-w-0 flex-1 text-[13px] text-ink-2">이미지 1장 첨부됨</span>
            <Button variant="ghost" size="icon" aria-label="첨부 이미지 빼기" onClick={() => setImage(null)}>
              <X strokeWidth={1.75} />
            </Button>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2 border-t border-line p-1.5">
          <input ref={fileRef} type="file" accept="image/*" className="sr-only" tabIndex={-1} onChange={(e) => void takeFile(e.target.files?.[0]).finally(() => (e.target.value = ""))} />
          <Button variant="ghost" className="text-ink-2" onClick={() => fileRef.current?.click()}>
            <ImagePlus strokeWidth={1.75} />
            이미지
          </Button>
          <Button onClick={analyze} disabled={loading || (!text.trim() && !image)} className="min-w-28">
            <Sparkles strokeWidth={1.75} />
            {loading ? "분석 중…" : "분석하기"}
          </Button>
        </div>
      </div>

      {!drafts.length && !loading && !result ? (
        <div>
          <p className="mb-2 text-[13px] font-semibold text-ink-3">이렇게 던져 넣어보세요</p>
          <div className="flex flex-wrap gap-2">
            {EXAMPLES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setText(ex)}
                className="min-h-11 max-w-full truncate rounded-lg border border-line bg-surface px-3 text-left text-[13px] text-ink-2 transition-transform active:scale-[0.98]"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-2" aria-busy="true" aria-label="분석 중">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-36 w-full rounded-xl" />
        </div>
      ) : null}

      {result && !loading ? (
        <section aria-label="자동 인식 결과" className="animate-in fade-in-0 space-y-3 duration-150">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold text-ink">AI가 이렇게 분류했어요</h3>
            <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-ink-3">{result.source === "gemini" ? "Gemini" : "규칙 기반"}</span>
          </div>
          {drafts.length ? (
            <>
              <p className="text-[13px] text-ink-3">틀린 부분은 바로 고치고, 넣지 않을 항목은 체크를 빼세요.</p>
              <DraftList drafts={drafts} onChange={setDrafts} />
              {drafts.some((d) => d.action.type === "ADD_EXPENSE" && d.include && d.promoId !== NONE) ? (
                <p className="flex items-center gap-1.5 text-[13px] text-ink-3">
                  <CreditCard strokeWidth={1.75} className="size-4" />
                  연결한 카드 이벤트의 누적 실적에도 더해요.
                </p>
              ) : null}
              <div className="sticky bottom-0 -mx-5 border-t border-line bg-background/95 px-5 pt-3 pb-1 backdrop-blur-md">
                <Button
                  className="w-full"
                  disabled={!canApply}
                  onClick={() => {
                    apply(included);
                    setDrafts([]);
                    setResult(null);
                    setText("");
                    setImage(null);
                    onDone();
                  }}
                >
                  <Check strokeWidth={1.75} />
                  {included.length ? <span className="tabular-nums">바로 반영하기 ({included.length}건)</span> : "반영할 항목을 골라주세요"}
                </Button>
              </div>
            </>
          ) : (
            <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[14px] leading-relaxed text-ink-3">{result.note ?? "알아볼 수 있는 내용이 없어요."}</p>
          )}
          {drafts.length && result.note ? <p className="text-[13px] text-ink-3">{result.note}</p> : null}
        </section>
      ) : null}
    </div>
  );
}
