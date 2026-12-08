"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, NumberInput, SegmentedControl, SelectField, toNumber } from "@/components/form";
import {
  ASSET_TYPE_LABEL,
  EXPENSE_CATEGORY_LABEL,
  FIXED_CATEGORY_LABEL,
  FIXED_CATEGORY_ORDER,
  PRIORITY_LABEL,
} from "@/lib/constants";
import { useLife } from "@/lib/store";
import { formatWon, uid } from "@/lib/utils";
import type {
  Asset,
  AssetType,
  BillingCycle,
  ExpenseCategory,
  FixedCost,
  FixedCostCategory,
  WishItem,
  WishPriority,
} from "@/types";

export type QuickAddType = "expense" | "fixed" | "wish";

const TYPE_OPTIONS: { value: QuickAddType; label: string }[] = [
  { value: "expense", label: "지출" },
  { value: "fixed", label: "고정비" },
  { value: "wish", label: "위시" },
];

const EXPENSE_OPTIONS = (Object.keys(EXPENSE_CATEGORY_LABEL) as ExpenseCategory[]).map((v) => ({ value: v, label: EXPENSE_CATEGORY_LABEL[v] }));
const PRIORITY_OPTIONS = (Object.keys(PRIORITY_LABEL) as WishPriority[]).map((v) => ({ value: v, label: PRIORITY_LABEL[v] }));
const ASSET_OPTIONS = (Object.keys(ASSET_TYPE_LABEL) as AssetType[]).map((v) => ({ value: v, label: ASSET_TYPE_LABEL[v] }));

function FormFooter({ canSave, label, onDelete }: { canSave: boolean; label: string; onDelete?: () => void }) {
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

const QUICK_AMOUNTS = [5_000, 10_000, 30_000, 50_000];

/** 변동 지출 기록 — 자산 탭 빠른 추가와 전역 + 빠른 기록에서 공유 */
export function ExpenseForm({ onDone }: { onDone: () => void }) {
  const { upsert, remove, today } = useLife();
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState<number | "">("");
  const [category, setCategory] = useState<ExpenseCategory>("food");
  const [date, setDate] = useState(today);
  const [memo, setMemo] = useState("");
  const canSave = title.trim().length > 0 && toNumber(amount) > 0 && !!date;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        const id = uid();
        upsert("expenses", { id, title: title.trim(), amount: toNumber(amount), category, date, ...(memo.trim() ? { memo: memo.trim() } : {}) });
        toast.success(`${formatWon(toNumber(amount))} 지출을 기록했어요`, {
          action: { label: "되돌리기", onClick: () => remove("expenses", id) },
        });
        onDone();
      }}
    >
      <Field label="금액" htmlFor="exp-amount">
        <NumberInput id="exp-amount" value={amount} onChange={setAmount} suffix="원" placeholder="0" autoFocus />
        <div className="flex flex-wrap gap-1.5 pt-1">
          {QUICK_AMOUNTS.map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => setAmount(toNumber(amount) + a)}
              className="h-11 rounded-lg border border-line px-3 text-[13px] text-ink-2 tabular-nums transition-transform active:scale-[0.98]"
            >
              +{a / 10_000 >= 1 ? `${a / 10_000}만` : `${a / 1000}천`}
            </button>
          ))}
        </div>
      </Field>
      <Field label="내용" htmlFor="exp-title">
        <Input id="exp-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 점심 김치찌개" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="카테고리" htmlFor="exp-cat">
          <SelectField id="exp-cat" value={category} onChange={setCategory} options={EXPENSE_OPTIONS} />
        </Field>
        <Field label="날짜" htmlFor="exp-date">
          <Input id="exp-date" type="date" max={today} value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label="메모 (선택)" htmlFor="exp-memo">
        <Input id="exp-memo" value={memo} maxLength={200} onChange={(e) => setMemo(e.target.value)} placeholder="기억해둘 내용 (예: 김원장 · 펌)" />
      </Field>
      <FormFooter canSave={canSave} label="기록하기" />
    </form>
  );
}

const FIXED_CATEGORY_OPTIONS = FIXED_CATEGORY_ORDER.map((v) => ({ value: v, label: FIXED_CATEGORY_LABEL[v] }));

const NAME_PLACEHOLDER: Record<FixedCostCategory, string> = {
  insurance: "예: 실손의료보험",
  telecom: "예: 집 인터넷 + IPTV",
  ott: "예: 넷플릭스",
  membership: "예: 쿠팡 와우",
};

const MEMO_PLACEHOLDER: Record<FixedCostCategory, string> = {
  insurance: "보장 요약 (예: 급여 80% / 비급여 70%, 통원 자기부담 1만원)",
  telecom: "요금제·할인 (예: 5G 무제한, 선택약정 25%, 결합할인)",
  ott: "혜택·공유 정보 (예: 가족 2명 공유)",
  membership: "혜택 (예: 무료배송, 무료배달)",
};

/** 고정비 · 구독 추가/수정 폼 — 모든 필드 입력 가능 */
export function FixedCostForm({
  initial,
  initialCategory = "ott",
  onDone,
}: {
  initial?: FixedCost;
  initialCategory?: FixedCostCategory;
  onDone: () => void;
}) {
  const { upsert, remove, restore, data, today } = useLife();
  const [name, setName] = useState(initial?.name ?? "");
  const [category, setCategory] = useState<FixedCostCategory>(initial?.category ?? initialCategory);
  const [cycle, setCycle] = useState<BillingCycle>(initial?.cycle ?? "monthly");
  const [amount, setAmount] = useState<number | "">(initial?.amount ?? "");
  const [billingMonth, setBillingMonth] = useState<number | "">(initial?.billingMonth ?? Number(today.slice(5, 7)));
  const [billingDay, setBillingDay] = useState<number | "">(initial?.billingDay ?? 1);
  const [paymentMethod, setPaymentMethod] = useState(initial?.paymentMethod ?? "");
  const [contractEndsAt, setContractEndsAt] = useState(initial?.contractEndsAt ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [manageUrl, setManageUrl] = useState(initial?.manageUrl ?? "");

  const day = toNumber(billingDay);
  const month = toNumber(billingMonth);
  const urlInvalid = manageUrl.trim() !== "" && !/^https?:\/\/\S+$/i.test(manageUrl.trim());
  const canSave =
    name.trim().length > 0 &&
    toNumber(amount) > 0 &&
    day >= 1 &&
    day <= 31 &&
    (cycle === "monthly" || (month >= 1 && month <= 12)) &&
    !urlInvalid;
  const yearly = cycle === "yearly";

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("fixedCosts", {
          id: initial?.id ?? uid(),
          name: name.trim(),
          category,
          cycle,
          amount: toNumber(amount),
          billingDay: day,
          billingMonth: yearly ? month : undefined,
          paymentMethod: paymentMethod.trim() || undefined,
          contractEndsAt: contractEndsAt || undefined,
          memo: memo.trim() || undefined,
          manageUrl: manageUrl.trim() || undefined,
          active: initial?.active ?? true,
        });
        toast.success(initial ? "고정비 정보를 저장했어요" : `'${name.trim()}'을(를) 고정비에 추가했어요`);
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="항목명" htmlFor="sub-name" className="col-span-2 sm:col-span-1">
          <Input id="sub-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={NAME_PLACEHOLDER[category]} autoFocus={!initial} />
        </Field>
        <Field label="카테고리" htmlFor="sub-cat" className="col-span-2 sm:col-span-1">
          <SelectField id="sub-cat" value={category} onChange={setCategory} options={FIXED_CATEGORY_OPTIONS} />
        </Field>
      </div>
      <SegmentedControl
        label="결제 주기"
        value={cycle}
        onChange={setCycle}
        options={[
          { value: "monthly", label: "월간 결제" },
          { value: "yearly", label: "연간 결제" },
        ]}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={yearly ? "연 금액" : "월 금액"}
          htmlFor="sub-amount"
          className={yearly ? "col-span-2" : undefined}
          hint={yearly && toNumber(amount) > 0 ? `월 환산 ${formatWon(Math.round(toNumber(amount) / 12))}` : undefined}
        >
          <NumberInput id="sub-amount" value={amount} onChange={setAmount} suffix="원" />
        </Field>
        {yearly ? (
          <Field label="결제 월" htmlFor="sub-month">
            <NumberInput id="sub-month" value={billingMonth} onChange={(v) => setBillingMonth(v === "" ? "" : Math.min(12, v))} suffix="월" />
          </Field>
        ) : null}
        <Field label={yearly ? "결제일" : "결제일 (매월)"} htmlFor="sub-day">
          <NumberInput id="sub-day" value={billingDay} onChange={(v) => setBillingDay(v === "" ? "" : Math.min(31, v))} suffix="일" />
        </Field>
      </div>
      <Field label="결제 수단" htmlFor="sub-pay">
        <Input id="sub-pay" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} placeholder="예: 현대카드 M, 국민은행 자동이체 (선택)" />
      </Field>
      <Field label="약정 · 갱신 만료일" htmlFor="sub-end" hint="만료 30일 전부터 홈 AI 제안함에서 알려드려요 (선택)">
        <div className="flex gap-2">
          <Input id="sub-end" type="date" value={contractEndsAt} onChange={(e) => setContractEndsAt(e.target.value)} className="flex-1" />
          {contractEndsAt ? (
            <Button type="button" variant="ghost" className="shrink-0 text-ink-3" onClick={() => setContractEndsAt("")}>
              지우기
            </Button>
          ) : null}
        </div>
      </Field>
      <Field label="메모" htmlFor="sub-memo">
        <Textarea id="sub-memo" rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder={MEMO_PLACEHOLDER[category]} className="min-h-11" />
      </Field>
      <Field label="관리 페이지 URL" htmlFor="sub-url">
        <Input
          id="sub-url"
          type="url"
          inputMode="url"
          value={manageUrl}
          aria-invalid={urlInvalid || undefined}
          onChange={(e) => setManageUrl(e.target.value)}
          placeholder="https:// (선택)"
        />
        {urlInvalid ? <p className="text-[13px] text-bad">https://로 시작하는 주소를 입력해주세요.</p> : null}
      </Field>
      <FormFooter
        canSave={canSave}
        label={initial ? "저장" : "추가"}
        onDelete={
          initial
            ? () => {
                const index = data.fixedCosts.findIndex((s) => s.id === initial.id);
                const removed = remove("fixedCosts", initial.id);
                toast(`'${initial.name}'을(를) 삭제했어요`, {
                  action: removed ? { label: "되돌리기", onClick: () => restore("fixedCosts", removed, index) } : undefined,
                });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

export function WishForm({ initial, onDone }: { initial?: WishItem; onDone: () => void }) {
  const { upsert, remove, restore, data } = useLife();
  const [name, setName] = useState(initial?.name ?? "");
  const [price, setPrice] = useState<number | "">(initial?.price ?? "");
  const [priority, setPriority] = useState<WishPriority>(initial?.priority ?? "mid");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [link, setLink] = useState(initial?.link ?? "");
  const [targetDate, setTargetDate] = useState(initial?.targetDate ?? "");
  const canSave = name.trim().length > 0 && toNumber(price) > 0;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("wishlist", {
          id: initial?.id ?? uid(),
          name: name.trim(),
          price: toNumber(price),
          priority,
          targetDate: targetDate || undefined,
          memo: memo.trim() || undefined,
          link: link.trim() || undefined,
          purchased: initial?.purchased ?? false,
          purchasedAt: initial?.purchasedAt,
        });
        toast.success(initial ? "위시 항목을 저장했어요" : "위시리스트에 담았어요");
        onDone();
      }}
    >
      <Field label="갖고 싶은 것" htmlFor="wish-name">
        <Input id="wish-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 로봇청소기" autoFocus={!initial} />
      </Field>
      <Field label="예상 금액" htmlFor="wish-price">
        <NumberInput id="wish-price" value={price} onChange={setPrice} suffix="원" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="우선순위" htmlFor="wish-pri">
          <SelectField id="wish-pri" value={priority} onChange={setPriority} options={PRIORITY_OPTIONS} />
        </Field>
        <Field label="구매 예정일" htmlFor="wish-date">
          <Input id="wish-date" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
        </Field>
      </div>
      {toNumber(price) >= 300_000 ? (
        <p className="-mt-2 text-[13px] text-ink-3">예정일을 넣으면 같은 달 갱신료 · 여행 경비와 겹칠 때 미리 알려드려요.</p>
      ) : null}
      <Field label="메모" htmlFor="wish-memo">
        <Input id="wish-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="사이즈, 모델명 등 (선택)" />
      </Field>
      <Field label="상품 링크" htmlFor="wish-link">
        <Input id="wish-link" type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https:// (선택)" />
      </Field>
      <FormFooter
        canSave={canSave}
        label={initial ? "저장" : "담기"}
        onDelete={
          initial
            ? () => {
                const index = data.wishlist.findIndex((w) => w.id === initial.id);
                const removed = remove("wishlist", initial.id);
                toast(`'${initial.name}'을(를) 삭제했어요`, {
                  action: removed ? { label: "되돌리기", onClick: () => restore("wishlist", removed, index) } : undefined,
                });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

export function QuickAddDialog({
  open,
  onOpenChange,
  initialType = "expense",
  initialCategory,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  initialType?: QuickAddType;
  /** 고정비 추가 시 기본 카테고리 (현재 필터) */
  initialCategory?: FixedCostCategory;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>빠른 추가</DialogTitle>
          <DialogDescription>지출, 고정비, 위시를 한 번에 기록해요.</DialogDescription>
        </DialogHeader>
        {open ? (
          <QuickAddBody
            key={`${initialType}:${initialCategory ?? ""}`}
            initialType={initialType}
            initialCategory={initialCategory}
            onDone={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function QuickAddBody({
  initialType,
  initialCategory,
  onDone,
}: {
  initialType: QuickAddType;
  initialCategory?: FixedCostCategory;
  onDone: () => void;
}) {
  const [type, setType] = useState<QuickAddType>(initialType);
  return (
    <div className="space-y-4">
      <SegmentedControl label="추가할 항목" value={type} onChange={setType} options={TYPE_OPTIONS} />
      {type === "expense" ? <ExpenseForm onDone={onDone} /> : null}
      {type === "fixed" ? <FixedCostForm initialCategory={initialCategory} onDone={onDone} /> : null}
      {type === "wish" ? <WishForm onDone={onDone} /> : null}
    </div>
  );
}

/** 고정비/위시/자산/예산 수정용 다이얼로그 (포인트·멤버십은 공용 RewardDialog) */
export type EditTarget =
  | { type: "fixed"; item: FixedCost }
  | { type: "wish"; item: WishItem }
  | { type: "asset"; item?: Asset }
  | { type: "budget" };

const EDIT_TITLE: Record<EditTarget["type"], string> = {
  fixed: "고정비 · 구독 수정",
  wish: "위시 수정",
  asset: "자산 · 부채",
  budget: "월 예산 설정",
};

export function EditDialog({ target, onClose }: { target: EditTarget | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{target ? (target.type === "asset" && !target.item ? "자산 · 부채 추가" : EDIT_TITLE[target.type]) : ""}</DialogTitle>
          <DialogDescription className="sr-only">항목 정보를 수정해요</DialogDescription>
        </DialogHeader>
        {target?.type === "fixed" ? <FixedCostForm key={target.item.id} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "wish" ? <WishForm key={target.item.id} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "asset" ? <AssetForm key={target.item?.id ?? "new"} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "budget" ? <BudgetForm onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function AssetForm({ initial, onDone }: { initial?: Asset; onDone: () => void }) {
  const { upsert, remove, restore, data } = useLife();
  const [name, setName] = useState(initial?.name ?? "");
  const [institution, setInstitution] = useState(initial?.institution ?? "");
  const [type, setType] = useState<AssetType>(initial?.type ?? "cash");
  const [amount, setAmount] = useState<number | "">(initial?.amount ?? "");
  const canSave = name.trim().length > 0 && amount !== "";
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("assets", {
          id: initial?.id ?? uid(),
          name: name.trim(),
          institution: institution.trim(),
          type,
          amount: toNumber(amount),
        });
        toast.success(initial ? "금액을 업데이트했어요" : "자산을 추가했어요");
        onDone();
      }}
    >
      <Field label="금액" htmlFor="as-amount" hint={type === "loan" ? "대출은 남은 원금을 입력하세요" : undefined}>
        <NumberInput id="as-amount" value={amount} onChange={setAmount} suffix="원" autoFocus />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="이름" htmlFor="as-name">
          <Input id="as-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 생활비 통장" />
        </Field>
        <Field label="기관" htmlFor="as-inst">
          <Input id="as-inst" value={institution} onChange={(e) => setInstitution(e.target.value)} placeholder="예: 토스뱅크" />
        </Field>
      </div>
      <Field label="종류" htmlFor="as-type">
        <SelectField id="as-type" value={type} onChange={setType} options={ASSET_OPTIONS} />
      </Field>
      <FormFooter
        canSave={canSave}
        label={initial ? "저장" : "추가"}
        onDelete={
          initial
            ? () => {
                const index = data.assets.findIndex((a) => a.id === initial.id);
                const removed = remove("assets", initial.id);
                toast(`'${initial.name}'을(를) 삭제했어요`, {
                  action: removed ? { label: "되돌리기", onClick: () => restore("assets", removed, index) } : undefined,
                });
                onDone();
              }
            : undefined
        }
      />
    </form>
  );
}

function BudgetForm({ onDone }: { onDone: () => void }) {
  const { data, setBudget } = useLife();
  const [amount, setAmount] = useState<number | "">(data.profile.monthlyBudget);
  const presets = [1_500_000, 2_000_000, 2_500_000, 3_000_000];
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (toNumber(amount) <= 0) return;
        setBudget(toNumber(amount));
        toast.success(`월 예산을 ${formatWon(toNumber(amount))}으로 설정했어요`);
        onDone();
      }}
    >
      <Field label="한 달 생활비 예산" htmlFor="budget">
        <NumberInput id="budget" value={amount} onChange={setAmount} suffix="원" autoFocus />
        <div className="grid grid-cols-4 gap-1.5 pt-1">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setAmount(p)}
              className="h-11 rounded-lg border border-line text-[13px] text-ink-2 tabular-nums transition-transform active:scale-[0.98]"
            >
              {p / 10_000}만
            </button>
          ))}
        </div>
      </Field>
      <FormFooter canSave={toNumber(amount) > 0} label="저장" />
    </form>
  );
}
