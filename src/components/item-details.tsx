"use client";

/**
 * "핵심만 보여주고, 세부는 들어가서 본다".
 * - 카드에는 핵심 정보만. 추가 정보(extras) · 날짜별 메모가 쌓인 항목에만 작은 [자세히 · N] 버튼이 붙는다.
 * - [자세히]를 누르면 그 항목의 모든 칸 · 추가 정보 · 날짜별 메모를 한 화면에서 본다(목록표 entities.ts 기준이라 종류별로 따로 만들 필요 없음).
 * - 추가 정보는 여기서 고치거나 지우거나 직접 더할 수 있다.
 */
import { useState } from "react";
import { ChevronRight, NotebookText, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { entitySpec, getPath, type FieldSpec, type TopKey } from "@/lib/ai/entities";
import { cleanLabel, formatExtraValue, mergeExtras, type Extras } from "@/lib/extras";
import { formatMD } from "@/lib/date";
import { formatWon, cn } from "@/lib/utils";
import { useLife, type CollectionKey } from "@/lib/store";
import type { ID, ISODate } from "@/types";
import { keepParens } from "@/lib/text";

type Item = Record<string, unknown> & { id: ID };

/* ───────── 확인 카드용: AI가 붙인 추가 정보 고치기 ───────── */

export function ExtrasEditor({
  value,
  onChange,
  idPrefix,
}: {
  value: Record<string, string | null> | undefined;
  onChange: (v: Record<string, string | null> | undefined) => void;
  idPrefix: string;
}) {
  const rows = Object.entries(value ?? {}).filter(([, v]) => v !== null) as [string, string][];
  if (!rows.length) return null;
  const set = (k: string, v: string | null) => {
    const next = { ...(value ?? {}) };
    if (v === null) delete next[k];
    else next[k] = v;
    onChange(Object.keys(next).length ? next : undefined);
  };
  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-medium text-ink-3">추가 정보 · [자세히]에 보관돼요</p>
      {rows.map(([k, v], i) => (
        <div key={k} className="flex items-center gap-2">
          <label htmlFor={`${idPrefix}-x${i}`} className="w-20 shrink-0 truncate text-[13px] text-ink-2">
            {k}
          </label>
          <Input id={`${idPrefix}-x${i}`} value={v} onChange={(e) => set(k, e.target.value)} className="h-10" />
          <Button type="button" variant="ghost" size="icon" aria-label={`${k} 빼기`} className="shrink-0 text-ink-3" onClick={() => set(k, null)}>
            <X strokeWidth={1.75} />
          </Button>
        </div>
      ))}
    </div>
  );
}

/* ───────── 카드용: [자세히] 버튼 + 상세 시트 ───────── */

type DatedNote = { date: ISODate; text: string };

function datedNotes(item: Item): DatedNote[] {
  const out: DatedNote[] = [];
  const notes = item.notes as Record<ISODate, string> | undefined;
  if (notes) for (const [date, text] of Object.entries(notes)) out.push({ date, text });
  // 건강 수치처럼 기록마다 note가 붙는 경우
  for (const r of (item.records as { date?: ISODate; note?: string }[] | undefined) ?? []) if (r?.date && r.note) out.push({ date: r.date, text: r.note });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** 카드에 안 보이는 세부 정보 개수 (추가 정보 + 날짜별 메모) */
export function hiddenDetailCount(item: object): number {
  const it = item as Item;
  return Object.keys((it.extras as Extras | undefined) ?? {}).length + datedNotes(it).length;
}

function formatField(f: FieldSpec, v: unknown): string | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  switch (f.type) {
    case "money":
      return typeof v === "number" ? formatWon(v) : String(v);
    case "date":
      return typeof v === "string" ? formatMD(v) : undefined;
    case "bool":
      return v === true ? "예" : v === false ? "아니요" : undefined;
    case "enum":
      return f.options?.find((o) => o.value === v)?.label ?? String(v);
    case "tags":
      return Array.isArray(v) && v.length ? v.join(", ") : undefined;
    default:
      return typeof v === "object" ? undefined : String(v);
  }
}

/** compact: 목록 줄 끝에 붙는 아이콘형 (좁은 줄용) */
export function DetailButton({ entity, item, className, compact = false }: { entity: TopKey; item: object; className?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const count = hiddenDetailCount(item);
  if (!count) return null;
  const sheet = <DetailSheet entity={entity} id={(item as Item).id} open={open} onOpenChange={setOpen} />;
  if (compact)
    return (
      <>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`자세히 보기 · 쌓인 정보 ${count}개`}
          className={cn("flex min-h-11 w-11 shrink-0 flex-col items-center justify-center text-ink-3 transition-transform active:scale-[0.94]", className)}
        >
          <NotebookText strokeWidth={1.75} className="size-4" />
          <span className="text-[11px] leading-tight tabular-nums">{count}</span>
        </button>
        {sheet}
      </>
    );
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn("-my-1 inline-flex min-h-11 items-center gap-0.5 text-[13px] font-medium text-ink-3 transition-transform active:scale-[0.98]", className)}
      >
        자세히 <span className="tabular-nums">· {count}</span>
        <ChevronRight strokeWidth={1.75} className="size-3.5" />
      </button>
      {sheet}
    </>
  );
}

export function DetailSheet({ entity, id, open, onOpenChange }: { entity: TopKey; id: ID; open: boolean; onOpenChange: (v: boolean) => void }) {
  const { data, today, patch } = useLife();
  const spec = entitySpec(entity);
  const item = ((data as unknown as Record<string, Item[]>)[entity] ?? []).find((x) => x.id === id);
  const [newLabel, setNewLabel] = useState("");
  const [newValue, setNewValue] = useState("");
  if (!spec || !item) return null;

  const extras = Object.entries((item.extras as Extras | undefined) ?? {});
  const notes = datedNotes(item);
  const basics = spec.fields.map((f) => [f, formatField(f, f.key in item ? item[f.key] : getPath(item, f.key))] as const).filter(([, v]) => v !== undefined);
  const title = String(item.title ?? item.name ?? item.label ?? item.cardName ?? (item.brand ? `${item.brand} ${item.item ?? ""}`.trim() : spec.label));

  const setExtras = (p: Record<string, string | null>, message?: string) => {
    const before = item.extras as Extras | undefined;
    patch(entity as CollectionKey, id, ((x: Item) => ({ ...x, extras: mergeExtras(x.extras as Extras | undefined, p) })) as never);
    if (message)
      toast.success(message, {
        action: { label: "되돌리기", onClick: () => patch(entity as CollectionKey, id, ((x: Item) => ({ ...x, extras: before })) as never) },
      });
  };
  const add = () => {
    const label = cleanLabel(newLabel);
    const value = newValue.trim();
    if (!label || !value) return;
    setExtras({ [label]: value }, `'${label}'을(를) 추가했어요`);
    setNewLabel("");
    setNewValue("");
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent aria-describedby={`detail-desc-${id}`} className="max-h-[88dvh]">
        <div data-sheet-drag className="touch-none border-b border-line px-5 pb-3 md:pt-4">
          <div className="flex min-h-11 items-center pr-11">
            <SheetTitle className="truncate text-[17px] font-bold text-ink">{title}</SheetTitle>
          </div>
          <SheetDescription id={`detail-desc-${id}`} className="text-[13px] text-ink-3">
            {spec.label} · 쌓아둔 정보 전체
          </SheetDescription>
        </div>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
          {basics.length ? (
            <section aria-labelledby={`detail-basic-${id}`}>
              <h3 id={`detail-basic-${id}`} className="mb-1.5 text-[13px] font-semibold text-ink-3">
                기본 정보
              </h3>
              <dl className="divide-y divide-line rounded-xl card-soft">
                {basics.map(([f, v]) => (
                  <div key={f.key} className="flex gap-3 px-3.5 py-2.5 text-[13px]">
                    <dt className="w-24 shrink-0 text-ink-3">{f.label.split(" (")[0].split("(")[0]}</dt>
                    <dd className="min-w-0 flex-1 break-words text-ink tabular-nums">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}

          <section aria-labelledby={`detail-extra-${id}`}>
            <h3 id={`detail-extra-${id}`} className="mb-1.5 text-[13px] font-semibold text-ink-3">
              추가 정보
            </h3>
            <div className="divide-y divide-line rounded-xl card-soft">
              {extras.map(([k, v], i) => (
                <ExtraRow key={k} id={`${id}-e${i}`} label={k} value={v} today={today} onSave={(nv) => setExtras({ [k]: nv }, `'${k}'을(를) 고쳤어요`)} onRemove={() => setExtras({ [k]: null }, `'${k}'을(를) 지웠어요`)} />
              ))}
              <form
                className="flex items-center gap-2 px-3 py-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  add();
                }}
              >
                <Input aria-label="새 정보 이름" placeholder="이름 (예: 담당)" value={newLabel} maxLength={20} onChange={(e) => setNewLabel(e.target.value)} className="h-10 w-28 shrink-0" />
                <Input aria-label="새 정보 내용" placeholder="내용" value={newValue} maxLength={200} onChange={(e) => setNewValue(e.target.value)} className="h-10" />
                <Button type="submit" variant="ghost" size="icon" aria-label="추가 정보 더하기" disabled={!newLabel.trim() || !newValue.trim()} className="shrink-0">
                  <Plus strokeWidth={1.75} />
                </Button>
              </form>
            </div>
            {!extras.length ? <p className="mt-1.5 text-[12px] text-ink-3">AI 비서에게 말하면 맞는 칸이 없는 정보가 여기에 쌓여요.</p> : null}
          </section>

          {notes.length ? (
            <section aria-labelledby={`detail-notes-${id}`}>
              <h3 id={`detail-notes-${id}`} className="mb-1.5 text-[13px] font-semibold text-ink-3">
                날짜별 메모 <span className="tabular-nums">{notes.length}</span>
              </h3>
              <ul className="divide-y divide-line rounded-xl card-soft">
                {notes.map((n) => (
                  <li key={n.date + n.text} className="flex gap-3 px-3.5 py-2.5 text-[13px]">
                    <span className="w-24 shrink-0 text-ink-3 tabular-nums">{formatMD(n.date, false)}</span>
                    <span className="min-w-0 flex-1 break-words text-ink">{keepParens(n.text)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function ExtraRow({ id, label, value, today, onSave, onRemove }: { id: string; label: string; value: string; today: ISODate; onSave: (v: string) => void; onRemove: () => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  return (
    <div className="flex min-h-11 items-center gap-2 px-3.5 py-1">
      <span className="w-24 shrink-0 truncate text-[13px] text-ink-3">{label}</span>
      {editing ? (
        <Input
          id={id}
          aria-label={`${label} 고치기`}
          autoFocus
          value={text}
          maxLength={200}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            setEditing(false);
            if (text.trim() && text.trim() !== value) onSave(text.trim());
            else setText(value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) (e.target as HTMLInputElement).blur();
          }}
          className="h-10"
        />
      ) : (
        <button type="button" className="min-h-11 min-w-0 flex-1 text-left text-[13px] break-words text-ink tabular-nums" aria-label={`${label}: ${value} (눌러서 고치기)`} onClick={() => setEditing(true)}>
          {formatExtraValue(value, today)}
        </button>
      )}
      <Button type="button" variant="ghost" size="icon" aria-label={`${label} 지우기`} className="shrink-0 text-ink-3" onClick={onRemove}>
        <X strokeWidth={1.75} />
      </Button>
    </div>
  );
}
