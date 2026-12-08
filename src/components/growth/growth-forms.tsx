"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, NumberInput, SegmentedControl, SelectField, toNumber } from "@/components/form";
import { HABIT_AREA_LABEL, HOBBY_KIND_META } from "@/lib/constants";
import { useLife } from "@/lib/store";
import { uid } from "@/lib/utils";
import type { Habit, HabitArea, Hobby, HobbyKind, HobbyProject } from "@/types";

export type GrowthTarget =
  | { type: "habit"; item?: Habit }
  | { type: "hobby"; item?: Hobby }
  | { type: "project"; hobby: Hobby; item?: HobbyProject }
  | { type: "log"; hobby: Hobby }
  | { type: "session"; hobby: Hobby };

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

/* ───────── 꾸준함 트래커 ───────── */

function HabitForm({ initial, onDone }: { initial?: Habit; onDone: () => void }) {
  const { upsert, remove, restore, data } = useLife();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [area, setArea] = useState<HabitArea>(initial?.area ?? "study");
  const [target, setTarget] = useState<number | "">(initial?.weeklyTarget ?? 3);
  const canSave = title.trim().length > 0 && toNumber(target) >= 1 && toNumber(target) <= 7;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("habits", { id: initial?.id ?? uid(), title: title.trim(), area, weeklyTarget: toNumber(target), checkIns: initial?.checkIns ?? [] });
        toast.success(initial ? "습관을 저장했어요" : "오늘부터 체크인할 수 있어요");
        onDone();
      }}
    >
      <SegmentedControl label="분야" value={area} onChange={setArea} options={(Object.keys(HABIT_AREA_LABEL) as HabitArea[]).map((v) => ({ value: v, label: HABIT_AREA_LABEL[v] }))} />
      <Field label="이름" htmlFor="hb-title">
        <Input id="hb-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={area === "study" ? "예: 일본어 공부 30분" : "예: 러닝 5km"} autoFocus={!initial} />
      </Field>
      <Field label="주간 목표 횟수" htmlFor="hb-target" hint="하루 한 번 체크인 · 최근 4주 달성률로 보여드려요">
        <div className="grid grid-cols-7 gap-1">
          {[1, 2, 3, 4, 5, 6, 7].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={toNumber(target) === n}
              onClick={() => setTarget(n)}
              className={
                toNumber(target) === n
                  ? "h-11 rounded-lg bg-gradient-brand text-[14px] font-semibold text-white tabular-nums"
                  : "h-11 rounded-lg border border-line text-[14px] text-ink-2 tabular-nums transition-transform active:scale-[0.98]"
              }
            >
              {n}
            </button>
          ))}
        </div>
      </Field>
      <Footer
        canSave={canSave}
        label={initial ? "저장" : "시작하기"}
        onDelete={
          initial
            ? () => {
                const index = data.habits.findIndex((g) => g.id === initial.id);
                const removed = remove("habits", initial.id);
                toast(`'${initial.title}'을(를) 삭제했어요`, { action: removed ? { label: "되돌리기", onClick: () => restore("habits", removed, index) } : undefined });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

/* ───────── 취미 ───────── */

const KIND_OPTIONS = (Object.keys(HOBBY_KIND_META) as HobbyKind[]).map((v) => ({ value: v, label: HOBBY_KIND_META[v].label }));

function HobbyForm({ initial, onDone }: { initial?: Hobby; onDone: () => void }) {
  const { upsert, remove, restore, data } = useLife();
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<HobbyKind>(initial?.kind ?? "other");
  const canSave = name.trim().length > 0;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("hobbies", {
          id: initial?.id ?? uid(),
          name: name.trim(),
          kind,
          projects: initial?.projects ?? [],
          logs: initial?.logs ?? [],
          sessions: initial?.sessions ?? [],
        });
        toast.success(initial ? "취미 정보를 저장했어요" : `'${name.trim()}'을(를) 추가했어요`);
        onDone();
      }}
    >
      <Field label="종류" htmlFor="hob-kind" hint="종류에 따라 기록 단위가 달라져요 (수심 · 연습 시간 · 읽은 쪽)">
        <SelectField
          id="hob-kind"
          value={kind}
          onChange={(k) => {
            setKind(k);
            if (!initial && (!name.trim() || KIND_OPTIONS.some((o) => o.label === name.trim()))) setName(k === "other" ? "" : HOBBY_KIND_META[k].label);
          }}
          options={KIND_OPTIONS}
        />
      </Field>
      <Field label="이름" htmlFor="hob-name">
        <Input id="hob-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 클라이밍" autoFocus={!initial} />
      </Field>
      <Footer
        canSave={canSave}
        label={initial ? "저장" : "추가"}
        onDelete={
          initial
            ? () => {
                const index = data.hobbies.findIndex((h) => h.id === initial.id);
                const removed = remove("hobbies", initial.id);
                toast(`'${initial.name}'을(를) 삭제했어요`, { action: removed ? { label: "되돌리기", onClick: () => restore("hobbies", removed, index) } : undefined });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

function ProjectForm({ hobby, initial, onDone }: { hobby: Hobby; initial?: HobbyProject; onDone: () => void }) {
  const { patch, today } = useLife();
  const meta = HOBBY_KIND_META[hobby.kind];
  const [title, setTitle] = useState(initial?.title ?? "");
  const [subtitle, setSubtitle] = useState(initial?.subtitle ?? "");
  const [status, setStatus] = useState<HobbyProject["status"]>(initial?.status ?? "active");
  const [current, setCurrent] = useState<number | "">(initial?.current ?? "");
  const [total, setTotal] = useState<number | "">(initial?.total ?? (meta.progressUnit === "%" ? 100 : ""));
  const canSave = title.trim().length > 0 && (total === "" || current === "" || toNumber(current) <= toNumber(total));
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        const item: HobbyProject = {
          id: initial?.id ?? uid(),
          title: title.trim(),
          subtitle: subtitle.trim() || undefined,
          status,
          current: current === "" ? undefined : toNumber(current),
          total: total === "" ? undefined : toNumber(total),
          startedAt: initial?.startedAt ?? today,
          doneAt: status === "done" ? (initial?.doneAt ?? today) : undefined,
        };
        patch("hobbies", hobby.id, (h) => ({
          ...h,
          projects: h.projects.some((p) => p.id === item.id) ? h.projects.map((p) => (p.id === item.id ? item : p)) : [item, ...h.projects],
        }));
        toast.success(initial ? `${meta.projectNoun} 정보를 저장했어요` : `${meta.projectNoun}을(를) 추가했어요`);
        onDone();
      }}
    >
      <SegmentedControl
        label="상태"
        value={status}
        onChange={setStatus}
        options={[
          { value: "active", label: meta.activeLabel },
          { value: "done", label: meta.doneLabel },
        ]}
      />
      <Field label={meta.projectNoun} htmlFor="pj-title">
        <Input id="pj-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={hobby.kind === "piano" ? "예: 녹턴 Op.9 No.2" : hobby.kind === "reading" ? "예: 불편한 편의점" : "예: AIDA 3 자격 과정"} autoFocus={!initial} />
      </Field>
      <Field label={hobby.kind === "reading" ? "저자" : hobby.kind === "piano" ? "작곡가" : "설명"} htmlFor="pj-sub">
        <Input id="pj-sub" value={subtitle} onChange={(e) => setSubtitle(e.target.value)} placeholder="선택" />
      </Field>
      {status === "active" ? (
        <div className="grid grid-cols-2 gap-3">
          <Field label={`현재 (${meta.progressUnit})`} htmlFor="pj-cur">
            <NumberInput id="pj-cur" value={current} onChange={setCurrent} suffix={meta.progressUnit} />
          </Field>
          <Field label={`목표 (${meta.progressUnit})`} htmlFor="pj-total">
            <NumberInput id="pj-total" value={total} onChange={setTotal} suffix={meta.progressUnit} />
          </Field>
        </div>
      ) : null}
      <Footer
        canSave={canSave}
        label={initial ? "저장" : "추가"}
        onDelete={
          initial
            ? () => {
                const before = hobby.projects;
                patch("hobbies", hobby.id, (h) => ({ ...h, projects: h.projects.filter((p) => p.id !== initial.id) }));
                toast(`'${initial.title}'을(를) 삭제했어요`, { action: { label: "되돌리기", onClick: () => patch("hobbies", hobby.id, (h) => ({ ...h, projects: before })) } });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

/** 취미 활동 기록 — 빠른 기록 시트에서도 재사용 */
export function HobbyLogForm({ hobby, onDone, compact = false }: { hobby: Hobby; onDone: () => void; compact?: boolean }) {
  const { patch, today } = useLife();
  const meta = HOBBY_KIND_META[hobby.kind];
  const [date, setDate] = useState(today);
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const n = Number(value);
  const canSave = !!date && date <= today && (value === "" || (Number.isFinite(n) && n >= 0));
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        const id = uid();
        const v = value === "" ? undefined : Math.round(n * 10) / 10;
        const prevBest = Math.max(-Infinity, ...hobby.logs.map((l) => l.value ?? -Infinity));
        patch("hobbies", hobby.id, (h) => ({
          ...h,
          logs: [{ id, date, value: v, note: note.trim() || undefined }, ...h.logs].sort((a, b) => b.date.localeCompare(a.date)),
        }));
        const pb = meta.showPB && v !== undefined && v > prevBest && Number.isFinite(prevBest);
        toast.success(pb ? `새 기록! ${meta.logValueLabel} ${v}${meta.logUnit}` : `${hobby.name} 기록을 남겼어요`, {
          action: { label: "되돌리기", onClick: () => patch("hobbies", hobby.id, (h) => ({ ...h, logs: h.logs.filter((l) => l.id !== id) })) },
        });
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="날짜" htmlFor={`log-date-${hobby.id}`}>
          <Input id={`log-date-${hobby.id}`} type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label={`${meta.logValueLabel}${meta.logUnit ? ` (${meta.logUnit})` : ""}`} htmlFor={`log-val-${hobby.id}`}>
          <Input id={`log-val-${hobby.id}`} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1"))} placeholder="선택" />
        </Field>
      </div>
      <Field label="메모" htmlFor={`log-note-${hobby.id}`}>
        <Input id={`log-note-${hobby.id}`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={hobby.kind === "freediving" ? "예: K-26 FIM, 이퀄 컨디션 좋음" : "선택"} />
      </Field>
      {compact ? (
        <Button type="submit" className="w-full" disabled={!canSave}>
          기록하기
        </Button>
      ) : (
        <Footer canSave={canSave} label="기록하기" />
      )}
    </form>
  );
}

function SessionForm({ hobby, onDone }: { hobby: Hobby; onDone: () => void }) {
  const { patch, today } = useLife();
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [place, setPlace] = useState("");
  const canSave = title.trim().length > 0 && !!date;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        patch("hobbies", hobby.id, (h) => ({
          ...h,
          sessions: [...h.sessions, { id: uid(), date, time: time || undefined, title: title.trim(), place: place.trim() || undefined }].sort((a, b) => a.date.localeCompare(b.date)),
        }));
        toast.success("일정을 추가했어요", { description: "여행 · 가족 일정과 겹치면 홈에서 알려드려요." });
        onDone();
      }}
    >
      <Field label="일정 이름" htmlFor="ss-title">
        <Input id="ss-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={hobby.kind === "freediving" ? "예: 풀 트레이닝" : "예: 레슨"} autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="날짜" htmlFor="ss-date">
          <Input id="ss-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="시간" htmlFor="ss-time">
          <Input id="ss-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <Field label="장소" htmlFor="ss-place">
        <Input id="ss-place" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="선택" />
      </Field>
      <Footer canSave={canSave} label="추가" />
    </form>
  );
}

function titleOf(t: GrowthTarget): string {
  switch (t.type) {
    case "habit":
      return t.item ? "습관 수정" : "꾸준함 트래커 추가";
    case "hobby":
      return t.item ? "취미 수정" : "취미 추가";
    case "project":
      return `${HOBBY_KIND_META[t.hobby.kind].projectNoun} ${t.item ? "수정" : "추가"}`;
    case "log":
      return `${t.hobby.name} 기록`;
    case "session":
      return `${t.hobby.name} 일정 추가`;
  }
}

export function GrowthDialog({ target, onClose }: { target: GrowthTarget | null; onClose: () => void }) {
  const title = target ? titleOf(target) : "";
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </DialogHeader>
        {target?.type === "habit" ? <HabitForm key={target.item?.id ?? "new"} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "hobby" ? <HobbyForm key={target.item?.id ?? "new"} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "project" ? <ProjectForm key={target.item?.id ?? "new"} hobby={target.hobby} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "log" ? <HobbyLogForm key={target.hobby.id} hobby={target.hobby} onDone={onClose} /> : null}
        {target?.type === "session" ? <SessionForm key={target.hobby.id} hobby={target.hobby} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
