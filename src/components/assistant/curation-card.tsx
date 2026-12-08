"use client";

import { useState, useSyncExternalStore } from "react";
import { Check, ChevronDown, RefreshCw, ScanSearch } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/common";
import { DraftList, draftIssue, toDraft, useApplyDrafts, type Draft } from "@/components/action-drafts";
import { buildSnapshot, pickDomainSnapshot, type CurateDomain } from "@/lib/ai/snapshot";
import { getAiSettings } from "@/lib/ai-settings";
import { formatMD } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { CurateResponse } from "@/app/api/ai/curate/route";

/* ───────── 로컬 캐시 (localStorage `life-os:curate:v1`) ───────── */

const KEY = "life-os:curate:v1";
const EVENT = "life-os:curate";
type Cache = Partial<Record<CurateDomain, CurateResponse & { open?: boolean }>>;
let memo: { raw: string | null; value: Cache } | null = null;

function readCache(): Cache {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    return {};
  }
  if (memo && memo.raw === raw) return memo.value;
  let value: Cache = {};
  try {
    value = raw ? (JSON.parse(raw) as Cache) : {};
  } catch {
    value = {};
  }
  memo = { raw, value };
  return value;
}

function writeCache(domain: CurateDomain, entry: (CurateResponse & { open?: boolean }) | undefined) {
  const next = { ...readCache(), [domain]: entry };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* 캐시 실패는 무시 — 다음에 다시 분석하면 된다 */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

const EMPTY: Cache = {};

function timeLabel(iso: string, today: string): string {
  const d = new Date(iso);
  const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return date === today ? `오늘 ${hm}` : `${formatMD(date, false)} ${hm}`;
}

const META: Record<CurateDomain, { title: string; focus: string; actionLabel: string }> = {
  family: { title: "육아 30일 준비 진단", focus: "주수 · 개월 수 기준으로 앞으로 30일 동안 예약 · 준비할 것을 짚어드려요.", actionLabel: "일정에 바로 추가" },
  finance: { title: "이번 달 결제 카드 · 지출 리스크", focus: "변동지출 · 고정비 · 목돈 · 카드 실적을 종합해 우선 결제 카드와 위험 요소를 알려드려요.", actionLabel: "바로 반영" },
  growth: { title: "다음 주 실천 스케줄", focus: "최근 4주 달성률과 취미 공백을 보고 무리 없는 다음 주 계획을 짜드려요.", actionLabel: "일정에 바로 추가" },
};

/**
 * 탭 상단 '심층 큐레이션' 카드 — 버튼을 눌렀을 때만 `/api/ai/curate` 호출, 결과는 기기에 캐싱.
 */
export function CurationCard({ domain }: { domain: CurateDomain }) {
  const { data, today } = useLife();
  const apply = useApplyDrafts();
  const cache = useSyncExternalStore(subscribe, readCache, () => EMPTY);
  const result = cache[domain];
  const [loading, setLoading] = useState(false);
  const [drafts, setDrafts] = useState<{ at: string; list: Draft[] } | null>(null);
  const meta = META[domain];
  const open = result?.open ?? true;

  // 결과가 바뀌면 제안 카드를 새로 만든다 (렌더 중 파생 — 편집 상태는 같은 결과 동안 유지)
  const currentDrafts = result && drafts?.at === result.generatedAt ? drafts.list : (result?.actions ?? []).map((a) => toDraft(a, data, today));
  const setCurrent = (list: Draft[]) => result && setDrafts({ at: result.generatedAt, list });

  const analyze = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/ai/curate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain, snapshot: pickDomainSnapshot(buildSnapshot(data, today), domain), model: getAiSettings().deepModel }),
      });
      const json = (await res.json()) as CurateResponse & { error?: string };
      if (!res.ok) throw new Error(json.error ?? "분석에 실패했어요");
      writeCache(domain, { ...json, open: true });
      setDrafts(null);
      toast.success("심층 큐레이션을 업데이트했어요", { description: json.source === "gemini" ? json.model : "로컬 규칙 기반 분석" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "분석에 실패했어요");
    } finally {
      setLoading(false);
    }
  };

  const included = currentDrafts.filter((d) => d.include);
  const canApply = included.length > 0 && included.every((d) => !draftIssue(d, data, today));

  return (
    <Card className="p-0 md:p-0">
      <div className="flex items-start gap-3 p-4 md:p-5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <ScanSearch strokeWidth={1.75} className="size-[18px]" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold text-ink-3">AI 심층 큐레이션</p>
          <h2 className="text-[15px] font-bold text-ink">{meta.title}</h2>
          {!result ? <p className="mt-1 hidden text-[13px] leading-relaxed text-ink-3 md:block">{meta.focus}</p> : !open ? <p className="mt-1 line-clamp-1 text-[13px] text-ink-3 tabular-nums">{result.summary}</p> : null}
        </div>
        {!result && !loading ? (
          // 모바일: 설명 · 큰 버튼 대신 머리 줄 오른쪽 버튼 하나로 (첫 화면 공간 절약)
          <Button variant="outline" size="sm" className="shrink-0 self-center md:hidden" onClick={analyze}>
            받기
          </Button>
        ) : null}
        {result ? (
          <Button variant="ghost" size="icon" className="size-11 shrink-0 text-ink-3" aria-expanded={open} aria-label={open ? "큐레이션 접기" : "큐레이션 펼치기"} onClick={() => writeCache(domain, { ...result, open: !open })}>
            <ChevronDown strokeWidth={1.75} className={cn("transition-transform", open && "rotate-180")} />
          </Button>
        ) : null}
      </div>

      {!result ? (
        <div className={cn("px-4 pb-4 md:block md:px-5 md:pb-5", !loading && "hidden")}>
          {loading ? (
            <div className="space-y-2" aria-busy="true" aria-label="분석 중">
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-16 w-full rounded-xl" />
            </div>
          ) : (
            <Button className="w-auto" onClick={analyze}>
              <ScanSearch strokeWidth={1.75} />
              AI 큐레이션 받기
            </Button>
          )}
        </div>
      ) : open ? (
        <div className={cn("animate-in fade-in-0 space-y-4 px-4 pb-4 duration-150 md:px-5 md:pb-5", loading && "opacity-50")} aria-busy={loading}>
          <p className="text-[14px] leading-relaxed text-ink tabular-nums">{result.summary}</p>
          <ol className="grid grid-cols-1 gap-2 md:grid-cols-3">
            {result.priorities.map((p, i) => (
              <li key={i} className="flex min-w-0 gap-2.5 rounded-xl bg-surface-2/60 p-3">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-gradient-brand text-[12px] font-bold text-white tabular-nums">{i + 1}</span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-ink tabular-nums">{p.title}</span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-2 tabular-nums">{p.detail}</span>
                </span>
              </li>
            ))}
          </ol>
          {currentDrafts.length ? (
            <div className="space-y-2">
              <p className="text-[12px] font-semibold text-ink-3">원클릭 추가 · 날짜를 고친 뒤 반영할 수 있어요</p>
              <DraftList drafts={currentDrafts} onChange={setCurrent} />
              <Button
                className="w-full md:w-auto"
                disabled={!canApply}
                onClick={() => {
                  if (apply(included).count > 0) {
                    // 반영한 제안은 카드에서 빼고 나머지만 캐시에 남긴다
                    const rest = currentDrafts.filter((d) => !d.include).map((d) => d.action);
                    writeCache(domain, { ...result, actions: rest });
                    setDrafts(null);
                  }
                }}
              >
                <Check strokeWidth={1.75} />
                {included.length ? <span className="tabular-nums">{meta.actionLabel} ({included.length}건)</span> : "추가할 항목을 골라주세요"}
              </Button>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <span className="text-[12px] text-ink-3 tabular-nums">
              마지막 분석 {timeLabel(result.generatedAt, today)} · {result.source === "gemini" ? result.model : "로컬 규칙 기반"}
            </span>
            <Button variant="ghost" size="sm" className="text-ink-3" disabled={loading} onClick={analyze}>
              <RefreshCw strokeWidth={1.75} className={cn(loading && "animate-spin")} />
              {loading ? "분석 중…" : "다시 분석"}
            </Button>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
