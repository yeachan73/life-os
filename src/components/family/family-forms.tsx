"use client";

import { useState } from "react";
import { Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field, NumberInput, SelectField, toNumber } from "@/components/form";
import { FAMILY_CATEGORY_LABEL, FAMILY_CATEGORY_ORDER } from "@/lib/constants";
import { formatMD } from "@/lib/date";
import type { Milestone } from "@/lib/family";
import { useLife } from "@/lib/store";
import { uid } from "@/lib/utils";
import type { ChecklistItem, ChildGrowthRecord, FamilyEvent, FamilyEventCategory } from "@/types";

function Footer({ canSave, label, onDelete, deleteLabel = "삭제" }: { canSave: boolean; label: string; onDelete?: () => void; deleteLabel?: string }) {
  return (
    <DialogFooter className="sm:justify-between">
      {onDelete ? (
        <Button type="button" variant="ghost" className="text-bad hover:text-bad" onClick={onDelete}>
          <Trash2 strokeWidth={1.75} />
          {deleteLabel}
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

/* ───────── 가족 일정 · 경조사 ───────── */

const CATEGORY_OPTIONS = FAMILY_CATEGORY_ORDER.map((v) => ({ value: v, label: FAMILY_CATEGORY_LABEL[v] }));

const TEMPLATES: Record<FamilyEventCategory, string[]> = {
  todo: [],
  birthday: ["선물 고르기", "케이크 예약", "식당 예약"],
  anniversary: ["레스토랑 예약", "선물 · 편지", "아이 돌봄 부탁"],
  occasion: ["축의금 · 부의금", "복장 준비", "교통편 확인"],
  gathering: ["선물 준비", "일정 공유"],
  hospital: ["신분증 · 수첩", "보험 청구 서류", "복용 중인 약 목록"],
};

export function FamilyEventForm({
  initial,
  defaultCategory = "gathering",
  onDone,
}: {
  initial?: FamilyEvent;
  defaultCategory?: FamilyEventCategory;
  onDone: () => void;
}) {
  const { upsert, remove, restore, data, today } = useLife();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [category, setCategory] = useState<FamilyEventCategory>(initial?.category ?? defaultCategory);
  const [date, setDate] = useState(initial?.date ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? "");
  const [time, setTime] = useState(initial?.time ?? "");
  const [location, setLocation] = useState(initial?.location ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [giftMemo, setGiftMemo] = useState(initial?.giftMemo ?? "");
  const [amount, setAmount] = useState<number | "">(initial?.amount ?? "");
  const [repeatYearly, setRepeatYearly] = useState(initial?.repeatYearly ?? (defaultCategory === "birthday" || defaultCategory === "anniversary"));
  const [isBig, setIsBig] = useState(initial?.isBig ?? false);
  const [careId, setCareId] = useState<string>(initial?.careId ?? "none");
  const [checklist, setChecklist] = useState<ChecklistItem[]>(initial?.checklist ?? []);
  const [draft, setDraft] = useState("");
  const endInvalid = !!endDate && !!date && endDate < date;
  const canSave = title.trim().length > 0 && !!date && !endInvalid;
  const careOptions = [{ value: "none", label: "연결 안 함" }, ...data.careItems.map((c) => ({ value: c.id, label: c.name }))];

  const addItem = (text: string) => {
    const t = text.trim();
    if (!t || checklist.some((c) => c.text === t)) return;
    setChecklist((l) => [...l, { id: uid(), text: t, done: false }]);
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("familyEvents", {
          id: initial?.id ?? uid(),
          title: title.trim(),
          category,
          date,
          endDate: !repeatYearly && endDate && endDate > date ? endDate : undefined,
          time: time || undefined,
          location: location.trim() || undefined,
          memo: memo.trim() || undefined,
          giftMemo: giftMemo.trim() || undefined,
          amount: amount === "" ? undefined : toNumber(amount),
          repeatYearly,
          isBig,
          checklist,
          careId: careId === "none" ? undefined : careId,
        });
        toast.success(initial ? "일정을 저장했어요" : `'${title.trim()}' 일정을 추가했어요`);
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="일정 이름" htmlFor="fe-title" className="col-span-2 sm:col-span-1">
          <Input id="fe-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 엄마 생신" autoFocus={!initial} />
        </Field>
        <Field label="분류" htmlFor="fe-cat" className="col-span-2 sm:col-span-1">
          <SelectField
            id="fe-cat"
            value={category}
            onChange={(c) => {
              setCategory(c);
              if (!initial) setRepeatYearly(c === "birthday" || c === "anniversary");
            }}
            options={CATEGORY_OPTIONS}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={repeatYearly ? "날짜 (처음 그날)" : endDate ? "시작일" : "날짜"} htmlFor="fe-date">
          <Input id="fe-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="시간" htmlFor="fe-time">
          <Input id="fe-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      {!repeatYearly ? (
        <Field label="종료일 (며칠 이어지는 일정만)" htmlFor="fe-end" hint={endInvalid ? "종료일이 시작일보다 앞서요" : "예: 산후조리원 · 입원처럼 기간이 있을 때"}>
          <Input id="fe-end" type="date" min={date} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
      ) : null}
      <Field label="장소" htmlFor="fe-loc">
        <Input id="fe-loc" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="선택" />
      </Field>
      {category !== "hospital" ? (
        <div className="grid grid-cols-[minmax(0,1fr)_9rem] gap-3">
          <Field label="선물 · 경조사 메모" htmlFor="fe-gift">
            <Input id="fe-gift" value={giftMemo} onChange={(e) => setGiftMemo(e.target.value)} placeholder="예: 금반지 반 돈" />
          </Field>
          <Field label="예산" htmlFor="fe-amount">
            <NumberInput id="fe-amount" value={amount} onChange={setAmount} suffix="원" />
          </Field>
        </div>
      ) : (
        <Field label="같은 대상의 주기 항목" htmlFor="fe-care" hint="연결하면 홈 제안함에서 두 카드를 한 장으로 합쳐 보여줘요">
          <SelectField id="fe-care" value={careId} onChange={setCareId} options={careOptions} />
        </Field>
      )}
      <Field label="메모" htmlFor="fe-memo">
        <Input id="fe-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="선택" />
      </Field>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
          <span>
            <span className="block text-[14px] font-medium text-ink">매년 반복</span>
            <span className="block text-[12px] text-ink-3">생일 · 기념일</span>
          </span>
          <Switch checked={repeatYearly} onCheckedChange={setRepeatYearly} />
        </label>
        <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
          <span>
            <span className="block text-[14px] font-medium text-ink">중요 일정</span>
            <span className="block text-[12px] text-ink-3">14일 전부터 알림</span>
          </span>
          <Switch checked={isBig} onCheckedChange={setIsBig} />
        </label>
      </div>

      <Field label={`준비 체크리스트${checklist.length ? ` (${checklist.length})` : ""}`} htmlFor="fe-chk">
        {checklist.length ? (
          <ul className="space-y-1">
            {checklist.map((c) => (
              <li key={c.id} className="flex min-h-11 items-center gap-2 rounded-lg bg-surface-2 pl-3">
                <span className="flex-1 truncate text-[14px] text-ink">{c.text}</span>
                <Button type="button" variant="ghost" size="icon" aria-label={`${c.text} 삭제`} className="text-ink-3" onClick={() => setChecklist((l) => l.filter((x) => x.id !== c.id))}>
                  <X strokeWidth={1.75} className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex gap-2">
          <Input
            id="fe-chk"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="준비할 것 추가"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                addItem(draft);
                setDraft("");
              }
            }}
          />
          <Button
            type="button"
            variant="outline"
            disabled={!draft.trim()}
            onClick={() => {
              addItem(draft);
              setDraft("");
            }}
          >
            추가
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {TEMPLATES[category]
            .filter((t) => !checklist.some((c) => c.text === t))
            .map((t) => (
              <button key={t} type="button" onClick={() => addItem(t)} className="h-11 rounded-lg border border-dashed border-line px-3 text-[13px] text-ink-2 transition-transform active:scale-[0.98]">
                + {t}
              </button>
            ))}
        </div>
      </Field>

      <Footer
        canSave={canSave}
        label={initial ? "저장" : "추가"}
        onDelete={
          initial
            ? () => {
                const index = data.familyEvents.findIndex((x) => x.id === initial.id);
                const removed = remove("familyEvents", initial.id);
                toast(`'${initial.title}' 일정을 삭제했어요`, {
                  action: removed ? { label: "되돌리기", onClick: () => restore("familyEvents", removed, index) } : undefined,
                });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

export function FamilyEventDialog({
  target,
  onClose,
}: {
  target: { item?: FamilyEvent; category?: FamilyEventCategory } | null;
  onClose: () => void;
}) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{target?.item ? "가족 일정 수정" : "가족 일정 추가"}</DialogTitle>
          <DialogDescription>7일 전(중요 일정은 14일 전)부터 홈 제안함이 준비물을 챙겨드려요.</DialogDescription>
        </DialogHeader>
        {target ? <FamilyEventForm key={target.item?.id ?? "new"} initial={target.item} defaultCategory={target.category} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/* ───────── 아이 기준 정보 ───────── */

function ChildForm({ onDone }: { onDone: () => void }) {
  const { data, setChild, today } = useLife();
  const child = data.child;
  const [name, setName] = useState(child?.name ?? "");
  const [dueDate, setDueDate] = useState(child?.dueDate ?? "");
  const [born, setBorn] = useState(!!child?.birthDate);
  const [birthDate, setBirthDate] = useState(child?.birthDate ?? today);
  const canSave = name.trim().length > 0 && !!dueDate && (!born || (!!birthDate && birthDate <= today));
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        setChild({ name: name.trim(), dueDate, birthDate: born ? birthDate : undefined });
        toast.success(born && !child?.birthDate ? "출생을 축하해요! 출생일 기준으로 일정을 다시 계산했어요" : "기준 정보를 저장했어요");
        onDone();
      }}
    >
      <Field label="이름 · 태명" htmlFor="ch-name">
        <Input id="ch-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 콩이" autoFocus={!child} />
      </Field>
      <Field label="출산 예정일" htmlFor="ch-due" hint="산전 검사 · 정기검진 주수를 이 날짜 기준으로 계산해요">
        <Input id="ch-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
      </Field>
      <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-line px-3 py-2">
        <span>
          <span className="block text-[14px] font-medium text-ink">출생일로 전환</span>
          <span className="block text-[12px] text-ink-3">출생 이후 <span className="whitespace-nowrap">일정(접종 · 검진 · 기념일)의</span> 기준일이 바뀌어요</span>
        </span>
        <Switch checked={born} onCheckedChange={setBorn} />
      </label>
      {born ? (
        <Field label="출생일" htmlFor="ch-birth">
          <Input id="ch-birth" type="date" max={today} value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
        </Field>
      ) : null}
      <Footer
        canSave={canSave}
        label="저장"
        deleteLabel="트래커 끄기"
        onDelete={
          child
            ? () => {
                const before = child;
                setChild(null);
                toast("아이 생애주기 트래커를 껐어요", { action: { label: "되돌리기", onClick: () => setChild(before) } });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

export function ChildDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>아이 기준 정보</DialogTitle>
          <DialogDescription>기준일 하나로 출산 전부터 36개월까지의 일정을 자동으로 계산해요.</DialogDescription>
        </DialogHeader>
        {open ? <ChildForm onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/* ───────── 마일스톤 예약일 ───────── */

function MilestoneForm({ milestone, onDone }: { milestone: Milestone; onDone: () => void }) {
  const { setMilestone } = useLife();
  const [date, setDate] = useState(milestone.effectiveDate);
  const [time, setTime] = useState(milestone.time ?? "");
  const [memo, setMemo] = useState(milestone.memo ?? "");
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!date) return;
        setMilestone(milestone.key, { date, time: time || undefined, memo: memo.trim() || undefined });
        toast.success(`${formatMD(date)}로 일정을 잡았어요`, { description: "여행 · 가족 일정과 겹치면 홈에서 알려드려요." });
        onDone();
      }}
    >
      <p className="rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-ink-2 tabular-nums">
        권장 시기 {milestone.whenLabel} · {formatMD(milestone.date)}
        {milestone.deadline ? ` ~ ${formatMD(milestone.deadline)}` : ""}
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="예약일" htmlFor="ms-date">
          <Input id="ms-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="시간" htmlFor="ms-time">
          <Input id="ms-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>
      <Field label="메모" htmlFor="ms-memo">
        <Input id="ms-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 미래여성병원 3층" />
      </Field>
      <Footer
        canSave={!!date}
        label="저장"
        deleteLabel="예약일 지우기"
        onDelete={
          milestone.scheduled
            ? () => {
                setMilestone(milestone.key, { date: undefined, time: undefined });
                toast("권장일 기준으로 되돌렸어요");
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

export function MilestoneDialog({ milestone, onClose }: { milestone: Milestone | null; onClose: () => void }) {
  return (
    <Dialog open={!!milestone} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{milestone?.title}</DialogTitle>
          <DialogDescription>{milestone?.detail ?? "병원 예약일이 정해지면 기록해두세요."}</DialogDescription>
        </DialogHeader>
        {milestone ? <MilestoneForm key={milestone.key} milestone={milestone} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/* ───────── 성장 기록 ───────── */

function decimal(v: string) {
  return v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
}

function GrowthRecordForm({ onDone }: { onDone: () => void }) {
  const { upsert, today, data } = useLife();
  const last = [...data.childGrowth].sort((a, b) => b.date.localeCompare(a.date))[0];
  const [date, setDate] = useState(today);
  const [height, setHeight] = useState("");
  const [weight, setWeight] = useState("");
  const [note, setNote] = useState("");
  const h = Number(height);
  const w = Number(weight);
  const canSave = !!date && date <= today && ((height !== "" && h > 0) || (weight !== "" && w > 0));
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        const rec: ChildGrowthRecord = {
          id: uid(),
          date,
          heightCm: height !== "" && h > 0 ? Math.round(h * 10) / 10 : undefined,
          weightKg: weight !== "" && w > 0 ? Math.round(w * 100) / 100 : undefined,
          note: note.trim() || undefined,
        };
        upsert("childGrowth", rec);
        toast.success("성장 기록을 남겼어요");
        onDone();
      }}
    >
      <Field label="측정일" htmlFor="gr-date">
        <Input id="gr-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="키 (cm)" htmlFor="gr-h" hint={last?.heightCm ? `지난 기록 ${last.heightCm}cm` : undefined}>
          <Input id="gr-h" inputMode="decimal" value={height} onChange={(e) => setHeight(decimal(e.target.value))} placeholder="예: 61.5" />
        </Field>
        <Field label="몸무게 (kg)" htmlFor="gr-w" hint={last?.weightKg ? `지난 기록 ${last.weightKg}kg` : undefined}>
          <Input id="gr-w" inputMode="decimal" value={weight} onChange={(e) => setWeight(decimal(e.target.value))} placeholder="예: 6.2" />
        </Field>
      </div>
      <Field label="메모" htmlFor="gr-note">
        <Input id="gr-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="예: 첫 뒤집기" />
      </Field>
      <Footer canSave={canSave} label="기록하기" />
    </form>
  );
}

export function GrowthRecordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>성장 기록</DialogTitle>
          <DialogDescription>키 · 몸무게 중 하나만 입력해도 돼요.</DialogDescription>
        </DialogHeader>
        {open ? <GrowthRecordForm onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
