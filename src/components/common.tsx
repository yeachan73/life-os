"use client";

import type { LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn, clamp } from "@/lib/utils";
import type { CareStatus } from "@/types";
import { keepParens, keepParensNode } from "@/lib/text";

/* ───────── Page ───────── */

export function Page({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("animate-page-in space-y-5 md:space-y-6", className)}>{children}</div>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-3 pt-2 md:pt-0">
      <div className="min-w-0">
        <h1 className="text-[23px] leading-tight font-bold tracking-tight text-ink md:text-[24px]">{title}</h1>
        {subtitle ? <p className="mt-1 text-[14px] text-ink-3">{keepParensNode(subtitle)}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
    </header>
  );
}

/* ───────── Card ───────── */

export function Card({
  children,
  className,
  as: Tag = "section",
  ...rest
}: React.HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "article" }) {
  return (
    <Tag className={cn("card-soft rounded-2xl p-4 md:p-5", className)} {...rest}>
      {children}
    </Tag>
  );
}

export function CardTitle({
  icon: Icon,
  title,
  meta,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  meta?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-3 flex min-h-11 items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2">
        {Icon ? <Icon strokeWidth={1.75} className="size-[18px] shrink-0 text-ink-3" /> : null}
        <h2 className="truncate text-[16px] font-bold text-ink">{title}</h2>
        {meta ? <span className="shrink-0 text-[13px] text-ink-3 tabular-nums">{meta}</span> : null}
      </div>
      {action}
    </div>
  );
}

/* ───────── Progress ───────── */

export type Tone = "brand" | "good" | "warn" | "bad" | "ink";

const TONE_BG: Record<Tone, string> = {
  brand: "bg-gradient-brand",
  good: "bg-good",
  warn: "bg-warn",
  bad: "bg-bad",
  ink: "bg-ink",
};

export function ProgressBar({
  value,
  tone = "brand",
  className,
  marker,
  label,
}: {
  /** 0~1 */
  value: number;
  tone?: Tone;
  className?: string;
  /** 0~1 위치에 얇은 기준선 (예: 이번 달 경과율) */
  marker?: number;
  label?: string;
}) {
  const pct = clamp(value, 0, 1) * 100;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-surface-2", className)}
    >
      <div
        className={cn("h-full rounded-full transition-[width] duration-500 ease-out", TONE_BG[tone])}
        style={{ width: `${pct}%` }}
      />
      {marker !== undefined ? (
        <div
          aria-hidden
          className="absolute top-0 h-full w-0.5 bg-ink/40"
          style={{ left: `calc(${clamp(marker, 0, 1) * 100}% - 1px)` }}
        />
      ) : null}
    </div>
  );
}

/* ───────── Status badge ───────── */

const STATUS_META: Record<CareStatus, { label: string; className: string }> = {
  ok: { label: "여유", className: "bg-good-soft text-good" },
  soon: { label: "임박", className: "bg-warn-soft text-warn" },
  overdue: { label: "초과", className: "bg-bad-soft text-bad" },
};

export function careTone(status: CareStatus): Tone {
  return status === "overdue" ? "bad" : status === "soon" ? "warn" : "good";
}

export function StatusBadge({ status }: { status: CareStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={cn("inline-flex h-6 shrink-0 items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap", m.className)}>
      {m.label}
    </span>
  );
}

export function Pill({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-md bg-surface-2 px-2 text-xs font-medium whitespace-nowrap text-ink-2 tabular-nums",
        className,
      )}
    >
      {children}
    </span>
  );
}

/* ───────── Filter chips ───────── */

export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-4 text-[14px] font-medium whitespace-nowrap transition-[transform,background-color,color,border-color] active:scale-[0.98]",
              active ? "border-transparent bg-gradient-brand text-white shadow-brand" : "border-[var(--edge)] bg-surface text-ink-2 shadow-soft-sm",
            )}
          >
            {o.label}
            {o.count !== undefined ? (
              <span className={cn("text-[13px] tabular-nums", active ? "text-white/75" : "text-ink-3")}>{o.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* ───────── Empty / Skeleton ───────── */

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-10 text-center", className)}>
      <div className="mb-3 flex size-12 items-center justify-center rounded-2xl bg-surface-2">
        <Icon strokeWidth={1.75} className="size-6 text-ink-3" />
      </div>
      <p className="text-[14px] font-semibold text-ink">{title}</p>
      {description ? <p className="mt-1 max-w-xs text-[13px] leading-relaxed text-ink-3">{keepParens(description)}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function CardSkeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn("rounded-2xl card-soft p-4 md:p-5", className)}>
      <Skeleton className="mb-4 h-5 w-32 rounded-md" />
      <div className="space-y-3">
        {Array.from({ length: lines }, (_, i) => (
          <Skeleton key={i} className={cn("h-4 rounded-md", i % 2 ? "w-2/3" : "w-full")} />
        ))}
      </div>
    </div>
  );
}

export function PageSkeleton({ title }: { title: string }) {
  return (
    <Page>
      <PageHeader title={title} subtitle={<span className="inline-block h-5" />} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="rounded-2xl card-soft p-4">
            <Skeleton className="mb-3 h-3.5 w-16 rounded" />
            <Skeleton className="h-6 w-24 rounded" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <CardSkeleton lines={4} />
        <CardSkeleton lines={4} />
      </div>
    </Page>
  );
}

/* ───────── Metric ───────── */

export function Metric({
  label,
  value,
  sub,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0 rounded-2xl card-soft p-4", className)}>
      <p className="truncate text-[13px] text-ink-3">{label}</p>
      <p className="mt-1 truncate text-[16px] font-bold text-ink tabular-nums md:text-[18px]">{value}</p>
      {sub ? <p className="mt-0.5 truncate text-[13px] text-ink-3 tabular-nums">{sub}</p> : null}
    </div>
  );
}
