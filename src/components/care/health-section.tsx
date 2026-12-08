"use client";

import { useState } from "react";
import { DetailButton } from "@/components/item-details";
import { Activity, Check, Flame, HeartPulse, Pencil, Pill as PillIcon, Plus, TrendingDown, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, ProgressBar } from "@/components/common";
import { HealthDialog, type HealthTarget } from "@/components/care/health-forms";
import { Sparkline } from "@/components/growth/sparkline";
import { ROUTINE_TIMING_LABEL, ROUTINE_TIMING_ORDER } from "@/lib/constants";
import { streak } from "@/lib/domain";
import { formatDot } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { HealthMetric } from "@/types";

function RoutinesCard({ onEdit }: { onEdit: (t: HealthTarget) => void }) {
  const { data, today, toggleRoutine } = useLife();
  const done = data.routines.filter((r) => r.log.includes(today)).length;
  const total = data.routines.length;
  return (
    <Card>
      <CardTitle
        icon={PillIcon}
        title="오늘의 영양제 · 루틴"
        meta={total ? `${done}/${total}` : undefined}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit({ type: "routine" })}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      {total ? <ProgressBar value={done / total} tone={done === total ? "good" : "brand"} className="mb-3" label="오늘 루틴 진행률" /> : null}
      {total === 0 ? (
        <EmptyState icon={PillIcon} title="등록된 루틴이 없어요" description="매일 먹는 영양제나 습관을 추가해보세요." className="py-6" />
      ) : (
        <div className="space-y-3">
          {ROUTINE_TIMING_ORDER.map((timing) => {
            const list = data.routines.filter((r) => r.timing === timing);
            if (!list.length) return null;
            return (
              <div key={timing}>
                <p className="mb-1 text-[13px] font-semibold text-ink-3">{ROUTINE_TIMING_LABEL[timing]}</p>
                <ul>
                  {list.map((r) => {
                    const checked = r.log.includes(today);
                    const s = streak(r.log, today);
                    return (
                      <li key={r.id} className="flex items-center">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={checked}
                          onClick={() => {
                            const added = toggleRoutine(r.id);
                            if (added) toast.success(`${r.name} 완료`, { description: s + 1 > 1 ? `${s + 1}일 연속이에요` : undefined });
                          }}
                          className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-lg text-left transition-transform active:scale-[0.99]"
                        >
                          <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors", checked ? "border-good bg-good text-white" : "border-input")}>
                            {checked ? <Check strokeWidth={2.5} className="size-3.5" /> : null}
                          </span>
                          <span className={cn("min-w-0 flex-1 truncate text-[14px] font-medium", checked ? "text-ink-3" : "text-ink")}>
                            {r.name}
                            {r.dose ? <span className="ml-1.5 text-[13px] font-normal text-ink-3">{r.dose}</span> : null}
                          </span>
                          {s > 1 ? (
                            <span className="flex shrink-0 items-center gap-0.5 text-[12px] text-ink-3 tabular-nums">
                              <Flame strokeWidth={1.75} className="size-3.5" />
                              {s}
                            </span>
                          ) : null}
                        </button>
                        <DetailButton entity="routines" item={r} />
                        <Button variant="ghost" size="icon" aria-label={`${r.name} 수정`} className="text-ink-3" onClick={() => onEdit({ type: "routine", item: r })}>
                          <Pencil strokeWidth={1.75} className="size-4" />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function metricStatus(m: HealthMetric, v: number): { label: string; className: string } {
  if (m.refMax !== undefined && v > m.refMax) return { label: "주의", className: "bg-warn-soft text-warn" };
  if (m.refMin !== undefined && v < m.refMin) return { label: "주의", className: "bg-warn-soft text-warn" };
  if (m.refMax === undefined && m.refMin === undefined) return { label: "기록", className: "bg-surface-2 text-ink-2" };
  return { label: "정상", className: "bg-good-soft text-good" };
}

function MetricTile({ metric, onRecord }: { metric: HealthMetric; onRecord: () => void }) {
  const last = metric.records[metric.records.length - 1];
  const prev = metric.records[metric.records.length - 2];
  const delta = last && prev ? Math.round((last.value - prev.value) * 10) / 10 : null;
  const good = delta !== null && (metric.lowerIsBetter ? delta < 0 : delta > 0);
  const st = last ? metricStatus(metric, last.value) : null;
  const range =
    metric.refMin !== undefined && metric.refMax !== undefined
      ? `정상 ${metric.refMin}–${metric.refMax}`
      : metric.refMax !== undefined
        ? `정상 ${metric.refMax} 미만`
        : metric.refMin !== undefined
          ? `정상 ${metric.refMin} 이상`
          : null;

  return (
    <article className="flex min-w-0 flex-col rounded-xl card-soft p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[14px] font-semibold text-ink">{metric.label}</p>
        <span className="flex shrink-0 items-center gap-1">
          <DetailButton entity="healthMetrics" item={metric} />
          {st ? <span className={cn("inline-flex h-6 shrink-0 items-center rounded-md px-2 text-xs font-semibold", st.className)}>{st.label}</span> : null}
        </span>
      </div>
      {last ? (
        <>
          <p className="mt-1 text-[21px] font-bold tracking-tight text-ink tabular-nums">
            {last.value}
            <span className="ml-1 text-[13px] font-medium text-ink-3">{metric.unit}</span>
          </p>
          <p className="flex items-center gap-1 text-[13px] text-ink-3 tabular-nums">
            {delta !== null && delta !== 0 ? (
              <span className={cn("flex items-center gap-0.5 font-semibold", good ? "text-good" : "text-warn")}>
                {delta > 0 ? <TrendingUp strokeWidth={1.75} className="size-3.5" /> : <TrendingDown strokeWidth={1.75} className="size-3.5" />}
                {delta > 0 ? "+" : ""}
                {delta}
              </span>
            ) : null}
            <span className="truncate">
              {formatDot(last.date)}
              {range ? ` · ${range}` : ""}
            </span>
          </p>
        </>
      ) : (
        <p className="mt-2 text-[13px] text-ink-3">아직 기록이 없어요</p>
      )}
      <div className="mt-4">
        <Sparkline metric={metric} height={56} />
      </div>
      <Button variant="outline" className="mt-4 w-full" onClick={onRecord}>
        <Plus strokeWidth={1.75} />
        기록 추가
      </Button>
    </article>
  );
}

/** 주기·관리 탭 하단: 본인 건강 기록 (영양제 루틴 + 검진 수치) */
export function HealthSection() {
  const { data } = useLife();
  const [target, setTarget] = useState<HealthTarget | null>(null);
  return (
    <section aria-labelledby="health-title" className="space-y-3">
      <div className="flex min-h-11 items-center gap-2">
        <HeartPulse strokeWidth={1.75} className="size-[18px] text-ink-3" />
        <h2 id="health-title" className="text-[16px] font-bold text-ink">
          본인 건강 기록
        </h2>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <RoutinesCard onEdit={setTarget} />
        </div>
        <Card className="lg:col-span-3">
          <CardTitle
            icon={Activity}
            title="건강검진 핵심 수치"
            action={
              <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => setTarget({ type: "metric" })}>
                <Plus strokeWidth={1.75} />
                추가
              </Button>
            }
          />
          {data.healthMetrics.length === 0 ? (
            <EmptyState icon={Activity} title="기록된 수치가 없어요" description="혈압, 혈당, 체중처럼 꾸준히 볼 지표를 추가해보세요." />
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {data.healthMetrics.map((m) => (
                <MetricTile key={m.id} metric={m} onRecord={() => setTarget({ type: "record", metric: m })} />
              ))}
            </div>
          )}
        </Card>
      </div>
      <HealthDialog target={target} onClose={() => setTarget(null)} />
    </section>
  );
}
