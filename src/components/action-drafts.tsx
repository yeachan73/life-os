"use client";

/**
 * 실행 제안 카드 (자동 인식 · AI 비서 · 심층 큐레이션 공용).
 *
 * AI · 규칙 엔진이 만든 액션은 바로 저장하지 않고 Draft로 바꿔
 * ① 핵심 필드 인라인 편집 ② 항목별 포함/제외 ③ [반영하기] 뒤 토스트 [되돌리기]로 배치 전체 취소 를 거친다.
 */
import { mergeExtras } from "@/lib/extras";
import {
  CalendarClock,
  CalendarPlus,
  Check,
  CheckCheck,
  CreditCard,
  Dumbbell,
  Gift,
  Megaphone,
  PencilLine,
  Plus,
  RefreshCw,
  Ticket,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Field, NumberInput, SelectField, toNumber } from "@/components/form";
import { EXPENSE_CATEGORY_LABEL, FAMILY_CATEGORY_LABEL, FAMILY_CATEGORY_ORDER } from "@/lib/constants";
import { CARD_STATUS_LABEL, CARD_STATUS_ORDER, matchCardPromo } from "@/lib/benefits";
import { buildMilestones } from "@/lib/family";
import { actionLabel, matchCareName, type IngestAction } from "@/lib/ingest";
import { applyGeneric, BATCH, genericIssue, isGeneric, resolveGeneric } from "@/lib/ai/generic-actions";
import { redactNamesDeep } from "@/lib/ai/privacy";
import { privacyNames } from "@/lib/ai/snapshot";
import { GenericDraftBody } from "@/components/generic-draft";
import { ExtrasEditor } from "@/components/item-details";
import { useLife } from "@/lib/store";
import { cn, formatWon, uid } from "@/lib/utils";
import type { AppData, CardPromoStatus, ExpenseCategory, FamilyEventCategory, ISODate } from "@/types";

export { NONE } from "@/lib/ai/generic-actions";
import { NONE } from "@/lib/ai/generic-actions";
import { setDateNote } from "@/lib/notes";

export interface Draft {
  key: string;
  include: boolean;
  action: IngestAction;
  /** ADD_EXPENSE: 실적을 쌓을 카드 이벤트 */
  promoId: string;
  /** 기존 항목을 갱신하는 액션의 대상 id (주기 · 습관 · 기프티콘 · 카드 · 취미 · 범용 액션의 대상) */
  refId: string;
  /** 범용 액션이 하위 항목(여행 › 항공편 등)일 때 부모 id */
  parentId: string;
}

const TYPE_ICON = {
  ADD_EXPENSE: Wallet,
  ADD_GIFTICON: Gift,
  ADD_RAFFLE_EVENT: Megaphone,
  COMPLETE_CYCLE: RefreshCw,
  ADD_SCHEDULE: CalendarPlus,
  CHECK_HABIT: Dumbbell,
  USE_GIFTICON: Ticket,
  SET_CARD_STATUS: CreditCard,
  SCHEDULE_MILESTONE: CalendarClock,
  ADD_HOBBY_SESSION: CalendarPlus,
  CREATE: Plus,
  UPDATE: PencilLine,
  DELETE: Trash2,
  LOG: CheckCheck,
} as const;

const norm = (s: string) => s.replace(/[\s·()]/g, "").toLowerCase();
const loose = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return x.length >= 2 && y.length >= 2 && (x.includes(y) || y.includes(x));
};

/** 이름으로 온 액션을 실제 항목 id에 연결한다 (사용자가 카드에서 바꿀 수 있음) */
export function toDraft(a: IngestAction, data: AppData, today: ISODate): Draft {
  let promoId = NONE;
  let refId = NONE;
  if (isGeneric(a)) {
    const names = privacyNames(data);
    const r = resolveGeneric(a, data, today, (s) => redactNamesDeep(s, names));
    return {
      key: uid(),
      include: true,
      action: a,
      promoId,
      refId: r.refId,
      parentId: r.parentId,
    };
  }
  switch (a.type) {
    case "ADD_EXPENSE":
      promoId = matchCardPromo(data.cardPromos, a.cardName)?.id ?? NONE;
      break;
    case "COMPLETE_CYCLE": {
      const exact = data.careItems.find((c) => c.name === a.careName);
      const fuzzy = exact
        ? undefined
        : matchCareName(
            a.careName,
            data.careItems.map((c) => c.name),
          );
      refId = (exact ?? data.careItems.find((c) => c.name === fuzzy))?.id ?? NONE;
      break;
    }
    case "CHECK_HABIT":
      refId = (data.habits.find((h) => h.title === a.habitTitle) ?? data.habits.find((h) => loose(h.title, a.habitTitle)))?.id ?? NONE;
      break;
    case "USE_GIFTICON": {
      const live = data.gifticons.filter((g) => !g.used).sort((x, y) => x.expiresAt.localeCompare(y.expiresAt));
      const byBrand = live.filter((g) => loose(g.brand, a.brand));
      refId = (byBrand.find((g) => a.item && loose(g.item, a.item)) ?? byBrand[0])?.id ?? NONE;
      break;
    }
    case "SET_CARD_STATUS":
      refId = (data.cardPromos.find((p) => p.cardName === a.cardName) ?? data.cardPromos.find((p) => loose(p.cardName, a.cardName)))?.id ?? NONE;
      break;
    case "ADD_HOBBY_SESSION":
      refId = (data.hobbies.find((h) => h.name === a.hobbyName) ?? data.hobbies.find((h) => loose(h.name, a.hobbyName)))?.id ?? NONE;
      break;
  }
  return {
    key: uid(),
    include: true,
    action: a,
    promoId,
    refId,
    parentId: NONE,
  };
}

/** 반영할 수 없는 이유 (없으면 null) */
export function draftIssue(d: Draft, data: AppData, today: ISODate): string | null {
  const a = d.action;
  if (isGeneric(a)) return genericIssue(a, d.parentId, d.refId, data, today);
  switch (a.type) {
    case "ADD_EXPENSE":
      return a.title.trim() && a.amount > 0 && a.date ? null : "사용처 · 금액 · 날짜를 확인해주세요";
    case "ADD_GIFTICON":
      return a.brand.trim() && a.item.trim() && a.expiresAt ? null : "브랜드 · 상품명 · 유효기간을 확인해주세요";
    case "ADD_RAFFLE_EVENT":
      return a.title.trim() && a.announceAt ? null : "이벤트명 · 발표일을 확인해주세요";
    case "ADD_SCHEDULE":
      if (!a.title.trim() || !a.date) return "일정 이름 · 날짜를 확인해주세요";
      return a.endDate && a.endDate < a.date ? "종료일이 시작일보다 앞서요" : null;
    case "COMPLETE_CYCLE":
      return d.refId !== NONE && a.date ? null : "주기 항목을 골라주세요";
    case "CHECK_HABIT": {
      const h = data.habits.find((x) => x.id === d.refId);
      if (!h) return "습관을 골라주세요";
      return h.checkIns.includes(a.date) ? "이 날짜는 이미 체크돼 있어요" : null;
    }
    case "USE_GIFTICON":
      return data.gifticons.some((g) => g.id === d.refId && !g.used) ? null : "사용할 기프티콘을 골라주세요";
    case "SET_CARD_STATUS": {
      const p = data.cardPromos.find((x) => x.id === d.refId);
      if (!p) return "카드를 골라주세요";
      return p.status === a.status ? "이미 그 상태예요" : null;
    }
    case "SCHEDULE_MILESTONE":
      return data.child && a.date ? null : "아이 정보가 없어요";
    case "ADD_HOBBY_SESSION":
      return d.refId !== NONE && a.title.trim() && a.date ? null : "취미 · 날짜를 확인해주세요";
  }
}

/* ───────── 카드 ───────── */

export function DraftCard({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const { data, today } = useLife();
  const a = draft.action;
  const set = (patch: Partial<IngestAction>) => onChange({ ...draft, action: { ...a, ...patch } as IngestAction });
  const setRef = (refId: string) => onChange({ ...draft, refId });
  const Icon = TYPE_ICON[a.type];
  const id = (f: string) => `dr-${draft.key}-${f}`;
  const issue = draftIssue(draft, data, today);
  const promos = data.cardPromos.filter((p) => p.status === "active");
  const dateField = (label: string, value: string, onValue: (v: string) => void, f = "d") => (
    <Field label={label} htmlFor={id(f)}>
      <Input id={id(f)} type="date" value={value} onChange={(e) => onValue(e.target.value)} />
    </Field>
  );
  const timeField = (value: string | undefined, onValue: (v: string | undefined) => void) => (
    <Field label="시간" htmlFor={id("tm")}>
      <Input id={id("tm")} type="time" value={value ?? ""} onChange={(e) => onValue(e.target.value || undefined)} />
    </Field>
  );
  return (
    <li
      className={cn(
        "min-w-0 rounded-xl border bg-surface transition-opacity",
        draft.include ? (issue ? "border-warn/50" : "border-line") : "border-line opacity-55",
      )}
    >
      <div className="flex items-center gap-2 border-b border-line py-1 pr-3 pl-1">
        <button
          type="button"
          role="checkbox"
          aria-checked={draft.include}
          aria-label={`${actionLabel(a)} 항목 반영하기`}
          onClick={() => onChange({ ...draft, include: !draft.include })}
          className="flex size-11 shrink-0 items-center justify-center transition-transform active:scale-[0.94]"
        >
          <span
            className={cn(
              "flex size-[22px] items-center justify-center rounded-md border-[1.5px] transition-colors",
              draft.include ? "border-brand bg-brand text-white" : "border-input bg-surface",
            )}
          >
            {draft.include ? <Check strokeWidth={2.5} className="size-3.5" /> : null}
          </span>
        </button>
        <Icon strokeWidth={1.75} className="size-4 shrink-0 text-ink-3" />
        <span className={cn("truncate text-[13px] font-semibold", a.type === "DELETE" ? "text-bad" : "text-ink")}>{actionLabel(a)}</span>
        {!draft.include ? (
          <span className="ml-auto shrink-0 text-[12px] text-ink-3">제외됨</span>
        ) : issue ? (
          <span className="ml-auto shrink-0 text-[12px] font-medium text-warn">확인 필요</span>
        ) : null}
      </div>
      {draft.include ? (
        <div className="space-y-3 p-3">
          {issue ? <p className="text-[12px] text-warn">{issue}</p> : null}
          {a.type === "ADD_EXPENSE" ? (
            <>
              <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-2">
                <Field label="사용처" htmlFor={id("t")}>
                  <Input id={id("t")} value={a.title} onChange={(e) => set({ title: e.target.value })} />
                </Field>
                <Field label="금액" htmlFor={id("a")}>
                  <NumberInput id={id("a")} value={a.amount || ""} onChange={(v) => set({ amount: toNumber(v) })} suffix="원" />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {dateField("날짜", a.date, (v) => set({ date: v }))}
                <Field label="분류" htmlFor={id("c")}>
                  <SelectField
                    id={id("c")}
                    value={a.category}
                    onChange={(v: ExpenseCategory) => set({ category: v })}
                    options={(Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[]).map((c) => ({
                      value: c,
                      label: EXPENSE_CATEGORY_LABEL[c],
                    }))}
                  />
                </Field>
              </div>
              <Field
                label="카드 실적 반영"
                htmlFor={id("p")}
                hint={a.cardName ? `인식한 카드: ${a.cardName}` : promos.length ? "결제 카드를 고르면 해당 이벤트 실적에 더해요" : undefined}
              >
                <SelectField
                  id={id("p")}
                  value={draft.promoId}
                  onChange={(v) => onChange({ ...draft, promoId: v })}
                  options={[
                    { value: NONE, label: "반영 안 함" },
                    ...promos.map((p) => ({
                      value: p.id,
                      label: `${p.cardName} · ${p.event}`,
                    })),
                  ]}
                />
              </Field>
            </>
          ) : null}
          {a.type === "ADD_GIFTICON" ? (
            <>
              <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-2">
                <Field label="브랜드" htmlFor={id("b")}>
                  <Input id={id("b")} value={a.brand} onChange={(e) => set({ brand: e.target.value })} />
                </Field>
                <Field label="상품명" htmlFor={id("i")}>
                  <Input id={id("i")} value={a.item} onChange={(e) => set({ item: e.target.value })} />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {dateField("유효기간", a.expiresAt, (v) => set({ expiresAt: v }), "e")}
                <Field label="금액 (선택)" htmlFor={id("a")}>
                  <NumberInput id={id("a")} value={a.amount ?? ""} onChange={(v) => set({ amount: v === "" ? undefined : v })} suffix="원" />
                </Field>
              </div>
            </>
          ) : null}
          {a.type === "ADD_RAFFLE_EVENT" ? (
            <>
              <Field label="이벤트명" htmlFor={id("t")}>
                <Input id={id("t")} value={a.title} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                {dateField("참여일", a.enteredAt, (v) => set({ enteredAt: v }), "en")}
                {dateField("당첨자 발표일", a.announceAt, (v) => set({ announceAt: v }), "an")}
              </div>
            </>
          ) : null}
          {a.type === "COMPLETE_CYCLE" ? (
            <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-2">
              <Field label="주기 항목" htmlFor={id("ref")} hint={draft.refId === NONE ? `'${a.careName}'와 맞는 항목을 골라주세요` : undefined}>
                <SelectField
                  id={id("ref")}
                  value={draft.refId}
                  onChange={setRef}
                  options={[
                    { value: NONE, label: "선택" },
                    ...data.careItems.map((c) => ({
                      value: c.id,
                      label: c.name,
                    })),
                  ]}
                />
              </Field>
              {dateField("한 날", a.date, (v) => set({ date: v }))}
            </div>
          ) : null}
          {a.type === "ADD_SCHEDULE" ? (
            <>
              <Field label="일정" htmlFor={id("t")}>
                <Input id={id("t")} value={a.title} onChange={(e) => set({ title: e.target.value })} />
              </Field>
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
                {dateField(a.endDate ? "시작일" : "날짜", a.date, (v) => set({ date: v }))}
                {timeField(a.time, (v) => set({ time: v }))}
              </div>
              {a.endDate ? dateField("종료일", a.endDate, (v) => set({ endDate: v || undefined }), "end") : null}
              <Field label="분류" htmlFor={id("c")}>
                <SelectField
                  id={id("c")}
                  value={a.category}
                  onChange={(v: FamilyEventCategory) => set({ category: v })}
                  options={FAMILY_CATEGORY_ORDER.map((c) => ({
                    value: c,
                    label: FAMILY_CATEGORY_LABEL[c],
                  }))}
                />
              </Field>
            </>
          ) : null}
          {a.type === "CHECK_HABIT" ? (
            <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-2">
              <Field label="습관" htmlFor={id("ref")}>
                <SelectField
                  id={id("ref")}
                  value={draft.refId}
                  onChange={setRef}
                  options={[
                    { value: NONE, label: "선택" },
                    ...data.habits.map((h) => ({
                      value: h.id,
                      label: h.title,
                    })),
                  ]}
                />
              </Field>
              {dateField("체크할 날", a.date, (v) => set({ date: v }))}
            </div>
          ) : null}
          {a.type === "USE_GIFTICON" ? (
            <Field label="사용 완료할 기프티콘" htmlFor={id("ref")}>
              <SelectField
                id={id("ref")}
                value={draft.refId}
                onChange={setRef}
                options={[
                  { value: NONE, label: "선택" },
                  ...data.gifticons
                    .filter((g) => !g.used)
                    .map((g) => ({
                      value: g.id,
                      label: `${g.brand} ${g.item} · ${g.expiresAt.slice(5).replace("-", "/")}까지`,
                    })),
                ]}
              />
            </Field>
          ) : null}
          {a.type === "SET_CARD_STATUS" ? (
            <div className="grid grid-cols-[minmax(0,1fr)_8rem] gap-2">
              <Field label="카드" htmlFor={id("ref")}>
                <SelectField
                  id={id("ref")}
                  value={draft.refId}
                  onChange={setRef}
                  options={[
                    { value: NONE, label: "선택" },
                    ...data.cardPromos.map((p) => ({
                      value: p.id,
                      label: p.cardName,
                    })),
                  ]}
                />
              </Field>
              <Field label="바꿀 상태" htmlFor={id("st")}>
                <SelectField
                  id={id("st")}
                  value={a.status}
                  onChange={(v: CardPromoStatus) => set({ status: v })}
                  options={CARD_STATUS_ORDER.map((s) => ({
                    value: s,
                    label: CARD_STATUS_LABEL[s],
                  }))}
                />
              </Field>
            </div>
          ) : null}
          {a.type === "SCHEDULE_MILESTONE" ? (
            <>
              <p className="text-[14px] font-semibold text-ink">{a.title}</p>
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
                {dateField("예약일", a.date, (v) => set({ date: v }))}
                {timeField(a.time, (v) => set({ time: v }))}
              </div>
            </>
          ) : null}
          {isGeneric(a) ? <GenericDraftBody draft={draft} action={a} onChange={onChange} /> : null}
          {a.type === "ADD_SCHEDULE" || a.type === "ADD_EXPENSE" || a.type === "ADD_GIFTICON" ? <ExtrasEditor idPrefix={id("ex")} value={a.extras} onChange={(v) => set({ extras: v })} /> : null}
          {a.type === "ADD_HOBBY_SESSION" ? (
            <>
              <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-2">
                <Field label="취미" htmlFor={id("ref")}>
                  <SelectField
                    id={id("ref")}
                    value={draft.refId}
                    onChange={setRef}
                    options={[
                      { value: NONE, label: "선택" },
                      ...data.hobbies.map((h) => ({
                        value: h.id,
                        label: h.name,
                      })),
                    ]}
                  />
                </Field>
                <Field label="일정 이름" htmlFor={id("t")}>
                  <Input id={id("t")} value={a.title} onChange={(e) => set({ title: e.target.value })} />
                </Field>
              </div>
              <div className="grid grid-cols-[minmax(0,1fr)_6.5rem] gap-2">
                {dateField("날짜", a.date, (v) => set({ date: v }))}
                {timeField(a.time, (v) => set({ time: v }))}
              </div>
            </>
          ) : null}
          {a.type === "ADD_EXPENSE" || a.type === "COMPLETE_CYCLE" || a.type === "CHECK_HABIT" ? (
            <Field label="메모 (선택)" htmlFor={id("memo")}>
              <Input
                id={id("memo")}
                value={a.memo ?? ""}
                placeholder={a.type === "COMPLETE_CYCLE" ? "어디서 · 누구에게 · 어떻게" : "기억해둘 내용"}
                onChange={(e) => set({ memo: e.target.value || undefined })}
              />
            </Field>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

export function DraftList({ drafts, onChange }: { drafts: Draft[]; onChange: (next: Draft[]) => void }) {
  return (
    <ul className="space-y-2">
      {drafts.map((d) => (
        <DraftCard key={d.key} draft={d} onChange={(next) => onChange(drafts.map((x) => (x.key === d.key ? next : x)))} />
      ))}
    </ul>
  );
}

/* ───────── 반영 (+ 일괄 되돌리기) ───────── */

export interface AppliedBatch {
  count: number;
  /** 반영한 항목 요약 (토스트 · 대화에 표시) */
  lines: string[];
  /** 이 배치 전체를 되돌린다 */
  undo: () => void;
}

export function useApplyDrafts() {
  const { data, today, upsert, remove, patch, restore, setMilestone, setChild, setProfile } = useLife();
  /** 반영한 건수 · 요약 · 배치 전체 되돌리기를 돌려준다 */
  /** quiet: 대화창처럼 결과와 되돌리기를 화면에 따로 보여줄 때는 토스트를 띄우지 않는다 */
  return (drafts: Draft[], opts: { quiet?: boolean } = {}): AppliedBatch => {
    const undos: (() => void)[] = [];
    const lines: string[] = [];
    /** 이 배치에서 새로 만든 항목: draft key → 실제 id (하위 항목이 부모로 쓴다) */
    const created = new Map<string, string>();
    const store = {
      upsert,
      remove,
      restore,
      patch,
      setChild,
      setProfile,
      setMilestone,
    } as never;
    // 새 부모 안에 넣는 항목은 부모를 만든 뒤에
    const ordered = [...drafts].sort((x, y) => Number(x.parentId.startsWith(BATCH)) - Number(y.parentId.startsWith(BATCH)));
    for (const d of ordered) {
      if (draftIssue(d, data, today)) continue;
      const a = d.action;
      if (isGeneric(a)) {
        // 함수형 patch로 반영하므로 같은 배치의 앞 항목이 바꾼 내용 위에 이어서 적용된다
        const fresh = d.parentId.startsWith(BATCH);
        const parentId = fresh ? created.get(d.parentId.slice(BATCH.length)) : d.parentId;
        if (!parentId) continue;
        const r = applyGeneric(a, parentId, d.refId, data, today, store, fresh);
        if (r) {
          undos.push(r.undo);
          lines.push(r.line);
          if (r.createdId) created.set(d.key, r.createdId);
        }
        continue;
      }
      switch (a.type) {
        case "ADD_EXPENSE": {
          const id = uid();
          upsert("expenses", {
            id,
            title: a.title.trim(),
            amount: a.amount,
            category: a.category,
            date: a.date,
            ...(a.memo?.trim() ? { memo: a.memo.trim() } : {}),
            extras: mergeExtras(undefined, a.extras),
          });
          undos.push(() => remove("expenses", id));
          const promo = data.cardPromos.find((p) => p.id === d.promoId);
          if (promo) {
            patch("cardPromos", promo.id, (p) => ({
              ...p,
              currentAmount: p.currentAmount + a.amount,
            }));
            undos.push(() =>
              patch("cardPromos", promo.id, (p) => ({
                ...p,
                currentAmount: Math.max(0, p.currentAmount - a.amount),
              })),
            );
            const after = promo.currentAmount + a.amount;
            lines.push(
              after >= promo.targetAmount
                ? `${promo.cardName} 실적 목표 달성`
                : `${promo.cardName} 실적 +${formatWon(a.amount)} (${formatWon(promo.targetAmount - after)} 남음)`,
            );
          } else lines.push(`지출 ${a.title} ${formatWon(a.amount)}`);
          break;
        }
        case "ADD_GIFTICON": {
          const id = uid();
          upsert("gifticons", {
            id,
            brand: a.brand.trim(),
            item: a.item.trim(),
            amount: a.amount,
            expiresAt: a.expiresAt,
            memo: a.memo,
            extras: mergeExtras(undefined, a.extras),
            used: false,
          });
          undos.push(() => remove("gifticons", id));
          lines.push(`기프티콘 ${a.brand} ${a.item}`);
          break;
        }
        case "ADD_RAFFLE_EVENT": {
          const id = uid();
          upsert("raffles", {
            id,
            title: a.title.trim(),
            enteredAt: a.enteredAt,
            announceAt: a.announceAt,
            link: a.link,
            memo: a.memo,
            result: "pending",
          });
          undos.push(() => remove("raffles", id));
          lines.push(`응모 ${a.title}`);
          break;
        }
        case "COMPLETE_CYCLE": {
          const before = data.careItems.find((c) => c.id === d.refId);
          if (!before) break;
          patch("careItems", before.id, (c) => ({
            ...c,
            lastDoneAt: a.date > c.lastDoneAt ? a.date : c.lastDoneAt,
            history: [...new Set([a.date, ...c.history])].sort((x, y) => y.localeCompare(x)).slice(0, 24),
            notes: setDateNote(c.notes, a.date, a.memo),
          }));
          undos.push(() => upsert("careItems", before));
          lines.push(`${before.name} 완료`);
          break;
        }
        case "ADD_SCHEDULE": {
          const id = uid();
          upsert("familyEvents", {
            id,
            title: a.title.trim(),
            category: a.category,
            date: a.date,
            endDate: a.endDate && a.endDate > a.date ? a.endDate : undefined,
            time: a.time,
            location: a.location,
            extras: mergeExtras(undefined, a.extras),
            repeatYearly: false,
            isBig: false,
            checklist: [],
          });
          undos.push(() => remove("familyEvents", id));
          lines.push(`일정 ${a.title}`);
          break;
        }
        case "CHECK_HABIT": {
          const h = data.habits.find((x) => x.id === d.refId);
          if (!h) break;
          patch("habits", h.id, (x) => ({
            ...x,
            checkIns: [...new Set([...x.checkIns, a.date])].sort(),
            notes: setDateNote(x.notes, a.date, a.memo),
          }));
          undos.push(() =>
            patch("habits", h.id, (x) => ({
              ...x,
              checkIns: x.checkIns.filter((c) => c !== a.date),
              notes: a.memo?.trim() ? setDateNote(x.notes, a.date, undefined, true) : x.notes,
            })),
          );
          lines.push(`${h.title} 체크인`);
          break;
        }
        case "USE_GIFTICON": {
          const g = data.gifticons.find((x) => x.id === d.refId);
          if (!g) break;
          patch("gifticons", g.id, (x) => ({
            ...x,
            used: true,
            usedAt: today,
          }));
          undos.push(() =>
            patch("gifticons", g.id, (x) => ({
              ...x,
              used: false,
              usedAt: undefined,
            })),
          );
          lines.push(`${g.brand} ${g.item} 사용 완료`);
          break;
        }
        case "SET_CARD_STATUS": {
          const p = data.cardPromos.find((x) => x.id === d.refId);
          if (!p) break;
          const before = p.status;
          patch("cardPromos", p.id, (x) => ({ ...x, status: a.status }));
          undos.push(() => patch("cardPromos", p.id, (x) => ({ ...x, status: before })));
          lines.push(`${p.cardName} → ${CARD_STATUS_LABEL[a.status]}`);
          break;
        }
        case "SCHEDULE_MILESTONE": {
          if (!data.child || !buildMilestones(data.child, data.milestones, a.date).some((m) => m.key === a.milestoneKey)) break;
          const before = setMilestone(a.milestoneKey, {
            date: a.date,
            time: a.time,
          });
          undos.push(() => {
            setMilestone(a.milestoneKey, null);
            if (before) setMilestone(a.milestoneKey, before);
          });
          lines.push(`${a.title} 예약`);
          break;
        }
        case "ADD_HOBBY_SESSION": {
          const h = data.hobbies.find((x) => x.id === d.refId);
          if (!h) break;
          const id = uid();
          patch("hobbies", h.id, (x) => ({
            ...x,
            sessions: [...x.sessions, { id, date: a.date, time: a.time, title: a.title.trim() }],
          }));
          undos.push(() =>
            patch("hobbies", h.id, (x) => ({
              ...x,
              sessions: x.sessions.filter((s) => s.id !== id),
            })),
          );
          lines.push(`${a.title} 일정`);
          break;
        }
      }
    }
    const undoAll = () => [...undos].reverse().forEach((u) => u());
    if (!lines.length) {
      toast.message("반영할 수 있는 항목이 없어요");
      return { count: 0, lines, undo: undoAll };
    }
    if (!opts.quiet)
      toast.success(`${lines.length}건을 반영했어요`, {
        description: lines.slice(0, 3).join(" · ") + (lines.length > 3 ? ` 외 ${lines.length - 3}건` : ""),
        duration: 8000,
        action: {
          label: "되돌리기",
          onClick: () => {
            undoAll();
            toast("방금 반영한 내용을 모두 되돌렸어요");
          },
        },
      });
    return { count: lines.length, lines, undo: undoAll };
  };
}
