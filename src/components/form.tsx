"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn, formatNumber } from "@/lib/utils";
import { keepParens } from "@/lib/text";

export function Field({
  label,
  htmlFor,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-[13px] font-medium text-ink-2">
        {keepParens(label)}
      </Label>
      {children}
      {hint ? <p className="text-[13px] text-ink-3">{keepParens(hint)}</p> : null}
    </div>
  );
}

/** 숫자 입력 — 천 단위 콤마 표시, 값은 number로 다룬다 */
export function NumberInput({
  id,
  value,
  onChange,
  suffix,
  placeholder,
  autoFocus,
}: {
  id?: string;
  value: number | "";
  onChange: (v: number | "") => void;
  suffix?: string;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const display = value === "" ? "" : formatNumber(value);
  return (
    <div className="relative">
      <Input
        id={id}
        inputMode="numeric"
        autoComplete="off"
        autoFocus={autoFocus}
        placeholder={placeholder}
        value={display}
        className={cn(suffix && "pr-12")}
        onChange={(e) => {
          const raw = e.target.value.replace(/[^\d]/g, "").slice(0, 13);
          if (raw === "") return onChange("");
          const n = Number(raw);
          if (!Number.isNaN(n)) onChange(n);
        }}
      />
      {suffix ? (
        <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[14px] text-ink-3">{suffix}</span>
      ) : null}
    </div>
  );
}

export function SelectField<T extends string>({
  id,
  value,
  onChange,
  options,
}: {
  id?: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid grid-cols-1 gap-1 rounded-xl bg-surface-2 p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn(
            "h-11 truncate rounded-lg px-2 text-[13px] font-medium transition-transform active:scale-[0.98]",
            o.value === value ? "bg-surface text-ink ring-1 ring-line" : "text-ink-3",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 숫자 필드 값 검증 */
export function toNumber(v: number | ""): number {
  return v === "" ? 0 : Number(v);
}
