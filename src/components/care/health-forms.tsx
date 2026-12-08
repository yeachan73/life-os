"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, NumberInput, SegmentedControl } from "@/components/form";
import { ROUTINE_TIMING_LABEL, ROUTINE_TIMING_ORDER } from "@/lib/constants";
import { formatMD } from "@/lib/date";
import { useLife } from "@/lib/store";
import { uid } from "@/lib/utils";
import type { HealthMetric, Routine, RoutineTiming } from "@/types";

export type HealthTarget = { type: "routine"; item?: Routine } | { type: "record"; metric: HealthMetric } | { type: "metric" };

function Footer({ canSave, label, onDelete }: { canSave: boolean; label: string; onDelete?: () => void }) {
  return (
    <DialogFooter className="sm:justify-between">
      {onDelete ? (
        <Button type="button" variant="ghost" className="text-bad hover:text-bad" onClick={onDelete}>
          <Trash2 strokeWidth={1.75} />
          삭제
        </Button>
      ) : (
        <span />
      )}
      <Button type="submit" disabled={!canSave} className="sm:min-w-28">
        {label}
      </Button>
    </DialogFooter>
  );
}

function RoutineForm({ initial, onDone }: { initial?: Routine; onDone: () => void }) {
  const { upsert, remove, restore, data } = useLife();
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<Routine["kind"]>(initial?.kind ?? "supplement");
  const [timing, setTiming] = useState<RoutineTiming>(initial?.timing ?? "morning");
  const [dose, setDose] = useState(initial?.dose ?? "");
  const canSave = name.trim().length > 0;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("routines", { id: initial?.id ?? uid(), name: name.trim(), kind, timing, dose: dose.trim() || undefined, log: initial?.log ?? [] });
        toast.success(initial ? "루틴을 저장했어요" : "오늘부터 체크할 수 있어요");
        onDone();
      }}
    >
      <SegmentedControl
        label="종류"
        value={kind}
        onChange={setKind}
        options={[
          { value: "supplement", label: "영양제" },
          { value: "routine", label: "생활 루틴" },
        ]}
      />
      <Field label="이름" htmlFor="rt-name">
        <Input id="rt-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === "supplement" ? "예: 비타민D" : "예: 10분 명상"} autoFocus={!initial} />
      </Field>
      <Field label="시간대" htmlFor="rt-timing">
        <SegmentedControl label="시간대" value={timing} onChange={setTiming} options={ROUTINE_TIMING_ORDER.map((t) => ({ value: t, label: ROUTINE_TIMING_LABEL[t] }))} />
      </Field>
      {kind === "supplement" ? (
        <Field label="복용량" htmlFor="rt-dose">
          <Input id="rt-dose" value={dose} onChange={(e) => setDose(e.target.value)} placeholder="예: 1정" />
        </Field>
      ) : null}
      <Footer
        canSave={canSave}
        label={initial ? "저장" : "추가"}
        onDelete={
          initial
            ? () => {
                const index = data.routines.findIndex((r) => r.id === initial.id);
                const removed = remove("routines", initial.id);
                toast(`'${initial.name}'을(를) 삭제했어요`, { action: removed ? { label: "되돌리기", onClick: () => restore("routines", removed, index) } : undefined });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

function RecordForm({ metric, onDone }: { metric: HealthMetric; onDone: () => void }) {
  const { addHealthRecord, today } = useLife();
  const last = metric.records[metric.records.length - 1];
  const [value, setValue] = useState(last ? String(last.value) : "");
  const [date, setDate] = useState(today);
  const n = Number(value);
  const canSave = value.trim() !== "" && Number.isFinite(n) && n > 0 && !!date && date <= today;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        addHealthRecord(metric.id, date, Math.round(n * 10) / 10);
        toast.success(`${metric.label} ${n}${metric.unit} 기록했어요`, { description: formatMD(date) });
        onDone();
      }}
    >
      <Field label={`${metric.label} (${metric.unit})`} htmlFor="rec-value" hint={last ? `지난 기록 ${last.value}${metric.unit} · ${formatMD(last.date)}` : undefined}>
        <div className="relative">
          <Input
            id="rec-value"
            inputMode="decimal"
            value={value}
            autoFocus
            className="pr-16"
            onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"))}
          />
          <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[14px] text-ink-3">{metric.unit}</span>
        </div>
      </Field>
      <Field label="측정일" htmlFor="rec-date">
        <Input id="rec-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <Footer canSave={canSave} label="기록하기" />
    </form>
  );
}

function MetricForm({ onDone }: { onDone: () => void }) {
  const { upsert, today } = useLife();
  const [label, setLabel] = useState("");
  const [unit, setUnit] = useState("");
  const [refMin, setRefMin] = useState<number | "">("");
  const [refMax, setRefMax] = useState<number | "">("");
  const [value, setValue] = useState("");
  const n = Number(value);
  const canSave = label.trim().length > 0 && unit.trim().length > 0 && (value === "" || Number.isFinite(n));
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("healthMetrics", {
          id: uid(),
          label: label.trim(),
          unit: unit.trim(),
          refMin: refMin === "" ? undefined : refMin,
          refMax: refMax === "" ? undefined : refMax,
          lowerIsBetter: refMax !== "" && refMin === "",
          records: value !== "" && n > 0 ? [{ date: today, value: n }] : [],
        });
        toast.success(`'${label.trim()}' 지표를 추가했어요`);
        onDone();
      }}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-3">
        <Field label="지표 이름" htmlFor="m-label">
          <Input id="m-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="예: 중성지방" autoFocus />
        </Field>
        <Field label="단위" htmlFor="m-unit">
          <Input id="m-unit" value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="mg/dL" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="정상 하한" htmlFor="m-min">
          <NumberInput id="m-min" value={refMin} onChange={setRefMin} placeholder="선택" />
        </Field>
        <Field label="정상 상한" htmlFor="m-max">
          <NumberInput id="m-max" value={refMax} onChange={setRefMax} placeholder="선택" />
        </Field>
      </div>
      <Field label="오늘 측정값" htmlFor="m-value">
        <Input id="m-value" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} placeholder="선택" />
      </Field>
      <Footer canSave={canSave} label="추가" />
    </form>
  );
}

export function HealthDialog({ target, onClose }: { target: HealthTarget | null; onClose: () => void }) {
  const title = !target
    ? ""
    : target.type === "routine"
      ? `루틴 ${target.item ? "수정" : "추가"}`
      : target.type === "record"
        ? `${target.metric.label} 기록`
        : "건강 지표 추가";
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </DialogHeader>
        {target?.type === "routine" ? <RoutineForm key={target.item?.id ?? "new"} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "record" ? <RecordForm key={target.metric.id} metric={target.metric} onDone={onClose} /> : null}
        {target?.type === "metric" ? <MetricForm onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
