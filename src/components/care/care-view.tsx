"use client";

import { useState } from "react";
import { DetailButton } from "@/components/item-details";
import { ChevronDown, Link2, MessageCircle, Pencil, Phone, Plus, Repeat } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  FilterChips,
  Page,
  PageHeader,
  PageSkeleton,
  Pill,
  ProgressBar,
  StatusBadge,
  careTone,
} from "@/components/common";
import { CareFormDialog } from "@/components/care/care-form-dialog";
import { CompleteTodayButton } from "@/components/care/care-shared";
import { HealthSection } from "@/components/care/health-section";
import { CARE_CATEGORY_LABEL } from "@/lib/constants";
import { careInfo, sortCareByUrgency } from "@/lib/domain";
import { diffDays, formatMD, formatShort } from "@/lib/date";
import { useLife } from "@/lib/store";
import { setDateNote } from "@/lib/notes";
import { Field } from "@/components/form";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { CareCategory, CareItem } from "@/types";

type Filter = "all" | CareCategory;

/** 기록 날짜별 메모 — 가장 최근 기록에 한 줄 남기고, 지난 메모는 날짜와 함께 쌓아 보여준다 */
function CareNotes({ item }: { item: CareItem }) {
  const { patch } = useLife();
  const latest = item.history[0] ?? item.lastDoneAt;
  const saved = item.notes?.[latest] ?? "";
  const [text, setText] = useState(saved);
  const past = Object.entries(item.notes ?? {})
    .filter(([d]) => d !== latest)
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 6);
  const save = () => {
    if (text.trim() === saved) return;
    patch("careItems", item.id, (c) => ({ ...c, notes: setDateNote(c.notes, latest, text, !text.trim()) }));
    toast.success(text.trim() ? `${formatShort(latest)} 기록에 메모를 남겼어요` : "메모를 지웠어요");
  };
  return (
    <div className="mt-3 space-y-2">
      <Field label={`${formatShort(latest)} 기록 메모`} htmlFor={`care-note-${item.id}`}>
        <Input
          id={`care-note-${item.id}`}
          value={text}
          maxLength={200}
          placeholder="어디서 · 누구에게 · 어떻게 (예: OO헤어 · 김원장 · 펌)"
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) (e.target as HTMLInputElement).blur();
          }}
        />
      </Field>
      {past.length ? (
        <ul className="space-y-1">
          {past.map(([d, n]) => (
            <li key={d} className="flex gap-2 text-[13px] leading-relaxed">
              <span className="w-11 shrink-0 text-ink-3 tabular-nums">{formatShort(d)}</span>
              <span className="min-w-0 text-ink-2">{n}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function CareCard({ item, onEdit }: { item: CareItem; onEdit: () => void }) {
  const { today } = useLife();
  const [showHistory, setShowHistory] = useState(false);
  const info = careInfo(item, today);
  const dueText =
    info.remaining < 0
      ? `${-info.remaining}일 지남`
      : info.remaining === 0
        ? "오늘이 권장일"
        : `${info.remaining}일 남음`;

  return (
    <article id={item.id} className="flex scroll-mt-6 flex-col rounded-2xl border border-line bg-surface p-4 md:p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="truncate text-[17px] font-bold text-ink">{item.name}</h3>
            <StatusBadge status={info.status} />
          </div>
          <p className="mt-0.5 text-[13px] text-ink-3 tabular-nums">
            {CARE_CATEGORY_LABEL[item.category]} · 마지막 {formatMD(item.lastDoneAt)}
          </p>
        </div>
        <DetailButton entity="careItems" item={item} className="-mt-1" />
        <Button variant="ghost" size="icon" aria-label={`${item.name} 수정`} onClick={onEdit} className="-mt-2 -mr-2 text-ink-3">
          <Pencil strokeWidth={1.75} className="size-[18px]" />
        </Button>
      </div>

      <div className="mt-3 flex items-end justify-between gap-2">
        <p className="text-2xl font-bold tracking-tight text-ink tabular-nums">
          D+{info.elapsed}
          <span className="ml-1.5 text-sm font-medium text-ink-3">/ 권장 {item.intervalDays}일</span>
        </p>
        <span
          className={cn(
            "text-[13px] font-semibold tabular-nums",
            info.status === "overdue" ? "text-bad" : info.status === "soon" ? "text-warn" : "text-ink-3",
          )}
        >
          {dueText}
        </span>
      </div>
      <ProgressBar value={info.ratio} tone={careTone(info.status)} className="mt-2" label={`${item.name} 주기 진행률`} />

      {item.memo || item.action.bookingUrl || item.action.kakaoUrl || item.action.phone ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {item.action.bookingUrl ? (
            <Pill>
              <Link2 strokeWidth={1.75} className="mr-1 size-3" />
              예약 링크
            </Pill>
          ) : null}
          {item.action.kakaoUrl ? (
            <Pill>
              <MessageCircle strokeWidth={1.75} className="mr-1 size-3" />
              카톡 채널
            </Pill>
          ) : null}
          {item.action.phone ? (
            <Pill>
              <Phone strokeWidth={1.75} className="mr-1 size-3" />
              {item.action.phone}
            </Pill>
          ) : null}
          {item.memo ? <span className="min-w-0 truncate text-[13px] text-ink-3">{item.memo}</span> : null}
        </div>
      ) : null}

      <div className="mt-auto pt-4">
        <div className="flex gap-2">
          <CompleteTodayButton item={item} today={today} className="flex-1" />
          <Button
            variant="ghost"
            className="text-ink-3"
            aria-expanded={showHistory}
            onClick={() => setShowHistory((v) => !v)}
          >
            기록
            <ChevronDown strokeWidth={1.75} className={cn("transition-transform", showHistory && "rotate-180")} />
          </Button>
        </div>
        {showHistory ? (
          <div className="mt-3 animate-in fade-in-0 slide-in-from-top-1 duration-150">
            {item.history.length ? (
              <ul className="flex flex-wrap gap-1.5">
                {item.history.slice(0, 8).map((d, i) => (
                  <li key={d}>
                    <Pill className={cn(i === 0 && "bg-ink text-background")}>{formatShort(d)}</Pill>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[13px] text-ink-3">아직 기록이 없어요.</p>
            )}
            <CareNotes item={item} />
            {item.history.length >= 2 ? (
              <p className="mt-2 text-[13px] text-ink-3 tabular-nums">
                실제 평균 주기{" "}
                {Math.round(
                  diffDays(item.history[Math.min(item.history.length, 8) - 1], item.history[0]) /
                    (Math.min(item.history.length, 8) - 1),
                )}
                일
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function CareView() {
  const { ready, data, today } = useLife();
  const [filter, setFilter] = useState<Filter>("all");
  const [editing, setEditing] = useState<CareItem | undefined>();
  const [open, setOpen] = useState(false);

  if (!ready) return <PageSkeleton title="주기 · 관리" />;

  const sorted = sortCareByUrgency(data.careItems, today);
  const list = filter === "all" ? sorted : sorted.filter((c) => c.category === filter);
  const counts = { overdue: 0, soon: 0 };
  for (const c of data.careItems) {
    const s = careInfo(c, today).status;
    if (s === "overdue") counts.overdue += 1;
    if (s === "soon") counts.soon += 1;
  }

  const options: { value: Filter; label: string; count: number }[] = [
    { value: "all", label: "전체", count: data.careItems.length },
    ...(Object.keys(CARE_CATEGORY_LABEL) as CareCategory[]).map((k) => ({
      value: k as Filter,
      label: CARE_CATEGORY_LABEL[k],
      count: data.careItems.filter((c) => c.category === k).length,
    })),
  ];

  const openNew = () => {
    setEditing(undefined);
    setOpen(true);
  };

  return (
    <Page>
      <PageHeader
        title="주기 · 관리"
        subtitle={
          <span className="tabular-nums">
            초과 <b className="font-semibold text-bad">{counts.overdue}</b> · 임박{" "}
            <b className="font-semibold text-warn">{counts.soon}</b> · 전체 {data.careItems.length}개
          </span>
        }
        actions={
          <Button onClick={openNew} size="sm">
            <Plus strokeWidth={1.75} />
            주기 추가
          </Button>
        }
      />

      <FilterChips label="카테고리 필터" options={options} value={filter} onChange={setFilter} />

      {list.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface">
          <EmptyState
            icon={Repeat}
            title={filter === "all" ? "아직 주기 항목이 없어요" : `${CARE_CATEGORY_LABEL[filter]} 항목이 없어요`}
            description="반복해서 챙겨야 하는 일을 추가하면 경과일과 상태를 자동으로 계산해요."
            action={
              <Button onClick={openNew}>
                <Plus strokeWidth={1.75} />
                항목 추가
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
          {list.map((item) => (
            <CareCard
              key={item.id}
              item={item}
              onEdit={() => {
                setEditing(item);
                setOpen(true);
              }}
            />
          ))}
        </div>
      )}

      <HealthSection />

      <CareFormDialog
        open={open}
        onOpenChange={setOpen}
        item={editing}
        defaultCategory={filter === "all" ? "personal" : filter}
      />
    </Page>
  );
}
