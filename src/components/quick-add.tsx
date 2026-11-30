"use client";

import { useState } from "react";
import { Check, ChevronDown, Dumbbell, GraduationCap } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { SegmentedControl } from "@/components/form";
import { StatusBadge } from "@/components/common";
import { ExpenseForm } from "@/components/finance/finance-forms";
import { FamilyEventForm } from "@/components/family/family-forms";
import { HobbyLogForm } from "@/components/growth/growth-forms";
import { CompleteTodayButton } from "@/components/care/care-shared";
import { IngestPanel } from "@/components/ingest-panel";
import { HOBBY_KIND_META } from "@/lib/constants";
import { careInfo, habitWeekCount, sortCareByUrgency } from "@/lib/domain";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";

export type QuickKind = "expense" | "family" | "care" | "growth";

const OPTIONS: { value: QuickKind; label: string }[] = [
  { value: "expense", label: "지출" },
  { value: "family", label: "가족 일정" },
  { value: "care", label: "주기 완료" },
  { value: "growth", label: "성장 체크인" },
];

function CareComplete() {
  const { data, today } = useLife();
  const list = sortCareByUrgency(data.careItems, today);
  if (!list.length) return <p className="py-8 text-center text-[14px] text-ink-3">등록된 주기 항목이 없어요. 주기 · 관리 탭에서 추가해보세요.</p>;
  return (
    <ul className="divide-y divide-line">
      {list.map((c) => {
        const info = careInfo(c, today);
        return (
          <li key={c.id} className="flex min-h-14 items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[15px] font-semibold text-ink">{c.name}</span>
                <StatusBadge status={info.status} />
              </span>
              <span className="block text-[13px] text-ink-3 tabular-nums">
                D+{info.elapsed} · 권장 {c.intervalDays}일
              </span>
            </span>
            <CompleteTodayButton item={c} today={today} size="sm" className="shrink-0" />
          </li>
        );
      })}
    </ul>
  );
}

function GrowthCheckIn() {
  const { data, today, toggleHabit } = useLife();
  const [logOpen, setLogOpen] = useState<string | null>(null);
  return (
    <div className="space-y-5">
      <section>
        <h3 className="mb-1 text-[13px] font-semibold text-ink-3">꾸준함 트래커 · 오늘 체크인</h3>
        {data.habits.length === 0 ? (
          <p className="py-3 text-[14px] text-ink-3">등록된 습관이 없어요.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-2">
            {data.habits.map((h) => {
              const checked = h.checkIns.includes(today);
              const week = habitWeekCount(h, today);
              const Icon = h.area === "fitness" ? Dumbbell : GraduationCap;
              return (
                <li key={h.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => {
                      const added = toggleHabit(h.id);
                      toast[added ? "success" : "message"](added ? `${h.title} 체크인` : `${h.title} 체크인 취소`, {
                        description: `이번 주 ${added ? week + 1 : week - 1}/${h.weeklyTarget}회`,
                      });
                    }}
                    className={cn(
                      "flex min-h-14 w-full items-center gap-2.5 rounded-xl border px-3 text-left transition-[transform,background-color,border-color] active:scale-[0.98]",
                      checked ? "border-good bg-good-soft" : "border-line bg-surface",
                    )}
                  >
                    <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-full", checked ? "bg-good text-white" : "bg-surface-2 text-ink-3")}>
                      {checked ? <Check strokeWidth={2.5} className="size-4" /> : <Icon strokeWidth={1.75} className="size-4" />}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold text-ink">{h.title}</span>
                      <span className="block text-[12px] text-ink-3 tabular-nums">
                        이번 주 {week}/{h.weeklyTarget}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section>
        <h3 className="mb-1 text-[13px] font-semibold text-ink-3">취미 기록</h3>
        {data.hobbies.length === 0 ? (
          <p className="py-3 text-[14px] text-ink-3">등록된 취미가 없어요.</p>
        ) : (
          <ul className="divide-y divide-line rounded-xl border border-line">
            {data.hobbies.map((h) => {
              const open = logOpen === h.id;
              return (
                <li key={h.id}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setLogOpen(open ? null : h.id)}
                    className="flex min-h-12 w-full items-center justify-between gap-2 px-3 text-left transition-transform active:scale-[0.99]"
                  >
                    <span className="text-[15px] font-medium text-ink">
                      {h.name}
                      <span className="ml-1.5 text-[13px] font-normal text-ink-3">{HOBBY_KIND_META[h.kind].logValueLabel}</span>
                    </span>
                    <ChevronDown strokeWidth={1.75} className={cn("size-4 text-ink-3 transition-transform", open && "rotate-180")} />
                  </button>
                  {open ? (
                    <div className="animate-in fade-in-0 slide-in-from-top-1 px-3 pb-3 duration-150">
                      <HobbyLogForm hobby={h} compact onDone={() => setLogOpen(null)} />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/** 전역 + 빠른 기록 — 모바일 FAB · PC 사이드바 상단에서 연다 */
type QuickMode = "ai" | "manual";
const MODES: { value: QuickMode; label: string }[] = [
  { value: "ai", label: "AI 자동 인식" },
  { value: "manual", label: "직접 입력" },
];

export function QuickAddSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [mode, setMode] = useState<QuickMode>("ai");
  const [kind, setKind] = useState<QuickKind>("expense");
  const close = () => onOpenChange(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent aria-describedby="quick-add-desc">
        <div className="px-5 pt-4 pb-3">
          <SheetTitle className="text-[19px] font-bold text-ink">빠른 기록</SheetTitle>
          <SheetDescription id="quick-add-desc" className="mt-0.5 text-[13px] text-ink-3">
            {mode === "ai" ? "문자 · 메모 · 캡처를 던져 넣으면 알아서 분류해요." : "어느 탭에 있든 바로 기록해요."}
          </SheetDescription>
          <div className="mt-3 space-y-2">
            <SegmentedControl label="기록 방식" value={mode} onChange={setMode} options={MODES} />
            {mode === "manual" ? <SegmentedControl label="기록할 항목" value={kind} onChange={setKind} options={OPTIONS} /> : null}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(env(safe-area-inset-bottom)+20px)]">
          {open ? (
            <div key={mode === "ai" ? "ai" : kind} className="animate-in fade-in-0 duration-150">
              {mode === "ai" ? <IngestPanel onDone={close} /> : null}
              {mode === "manual" && kind === "expense" ? <ExpenseForm onDone={close} /> : null}
              {mode === "manual" && kind === "family" ? <FamilyEventForm onDone={close} /> : null}
              {mode === "manual" && kind === "care" ? <CareComplete /> : null}
              {mode === "manual" && kind === "growth" ? <GrowthCheckIn /> : null}
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
