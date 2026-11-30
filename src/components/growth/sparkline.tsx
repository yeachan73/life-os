"use client";

import { useState } from "react";
import type { HealthMetric } from "@/types";
import { formatShort } from "@/lib/date";

/**
 * 단일 지표 추이 (실측 기록만 사용). 정상 범위는 옅은 밴드, 선 2px, 마커 8px + 표면색 링.
 * 호버/탭 시 해당 시점 값 툴팁.
 */
export function Sparkline({ metric, height = 72 }: { metric: HealthMetric; height?: number }) {
  const [active, setActive] = useState<number | null>(null);
  const recs = metric.records;
  if (recs.length < 2) {
    return (
      <div className="flex items-center justify-center rounded-xl bg-surface-2 text-[13px] text-ink-3" style={{ height }}>
        기록이 2개 이상이면 추이를 보여드려요
      </div>
    );
  }
  const W = 300;
  const H = height;
  const padX = 10;
  const padY = 10;
  const values = recs.map((r) => r.value);
  const lo = Math.min(...values, metric.refMin ?? Infinity);
  const hi = Math.max(...values, metric.refMax ?? -Infinity);
  const span = hi - lo || 1;
  const min = lo - span * 0.15;
  const max = hi + span * 0.15;
  const x = (i: number) => padX + (i / (recs.length - 1)) * (W - padX * 2);
  const y = (v: number) => padY + (1 - (v - min) / (max - min)) * (H - padY * 2);
  const path = recs.map((r, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(r.value).toFixed(1)}`).join(" ");
  const bandTop = metric.refMax !== undefined ? y(metric.refMax) : padY;
  const bandBottom = metric.refMin !== undefined ? y(metric.refMin) : H - padY;
  const hasBand = metric.refMax !== undefined || metric.refMin !== undefined;
  const a = active !== null ? recs[active] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block w-full overflow-visible"
        style={{ height }}
        role="img"
        aria-label={`${metric.label} 추이: ${recs.map((r) => `${formatShort(r.date)} ${r.value}${metric.unit}`).join(", ")}`}
        onMouseLeave={() => setActive(null)}
      >
        {hasBand ? (
          <rect x={0} y={Math.min(bandTop, bandBottom)} width={W} height={Math.abs(bandBottom - bandTop)} className="fill-good-soft" />
        ) : null}
        <path d={path} fill="none" className="stroke-brand" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
        {recs.map((r, i) => (
          <g key={r.date}>
            <rect
              x={x(i) - (W / recs.length) / 2}
              y={0}
              width={W / recs.length}
              height={H}
              fill="transparent"
              onMouseEnter={() => setActive(i)}
              onClick={() => setActive(i)}
            />
          </g>
        ))}
      </svg>
      {/* 마커는 HTML로 그려 비율 왜곡 없이 원형 유지 */}
      {recs.map((r, i) => {
        const last = i === recs.length - 1;
        if (!last && active !== i && recs.length > 6) return null;
        return (
          <span
            key={r.date}
            aria-hidden
            className={`pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${active === i || last ? "bg-brand" : "bg-brand/70"}`}
            style={{ left: `${(x(i) / W) * 100}%`, top: y(r.value) }}
          />
        );
      })}
      {a && active !== null ? (
        <div
          className="pointer-events-none absolute -top-9 z-10 -translate-x-1/2 rounded-lg border border-line bg-surface px-2 py-1 text-xs whitespace-nowrap text-ink tabular-nums"
          style={{ left: `${Math.min(85, Math.max(15, (x(active) / W) * 100))}%` }}
        >
          <span className="text-ink-3">{formatShort(a.date)}</span> <b>{a.value}</b>
          {metric.unit}
        </div>
      ) : null}
    </div>
  );
}
