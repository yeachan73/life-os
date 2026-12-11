"use client";

import { useState, useSyncExternalStore } from "react";
import { DetailButton } from "@/components/item-details";
import Link from "next/link";
import { BenefitsPanel } from "@/components/finance/benefits-view";
import { CurationCard } from "@/components/assistant/curation-card";
import {
  CalendarClock,
  Check,
  ChevronRight,
  CreditCard,
  Gift,
  Landmark,
  MonitorPlay,
  PieChart,
  Plane,
  TrendingUp,
  Plus,
  Receipt,
  Settings2,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Wifi,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card, CardTitle, EmptyState, FilterChips, Metric, Page, PageHeader, PageSkeleton, Pill, ProgressBar } from "@/components/common";
import { EditDialog, QuickAddDialog, type EditTarget, type QuickAddType } from "@/components/finance/finance-forms";
import { RewardDialog } from "@/components/reward-form";
import { RewardSection } from "@/components/reward-section";
import { cashflowForecast, type CashflowItem } from "@/lib/cross-domain";
import {
  ASSET_TYPE_LABEL,
  EXPENSE_CATEGORY_LABEL,
  FIXED_CATEGORY_LABEL,
  FIXED_CATEGORY_ORDER,
  PRIORITY_LABEL,
} from "@/lib/constants";
import {
  budgetStatus,
  expenseByCategory,
  monthExpenses,
  monthlyEquivalent,
  monthlyFixedTotal,
  netWorth,
  nextBillingDate,
  renewalInfo,
} from "@/lib/domain";
import { dDay, diffDays, formatShort } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn, formatNumber, formatWon, formatWonCompact, uid } from "@/lib/utils";
import type { FixedCost, FixedCostCategory, RewardProgram, WishPriority } from "@/types";

/* ───────── 상단 요약 카드 3개 ───────── */

function SummaryShell({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col">
      <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-ink-3">
        <Icon strokeWidth={1.75} className="size-4 shrink-0" />
        {label}
      </p>
      {children}
    </Card>
  );
}

function SpendSummaryCard() {
  const { data, today } = useLife();
  const b = budgetStatus(data, today);
  const fast = b.ratio > b.monthProgress + 0.05;
  const tone = b.ratio >= 1 ? "bad" : fast ? "warn" : "brand";
  return (
    <SummaryShell icon={PieChart} label="이번 달 변동 지출">
      <div className="flex items-end justify-between gap-2">
        <p className="text-[23px] leading-none font-bold tracking-tight text-ink tabular-nums">{formatWon(b.spent)}</p>
        <p className="shrink-0 text-[13px] text-ink-3 tabular-nums">/ {formatWonCompact(b.budget)}</p>
      </div>
      <ProgressBar value={b.ratio} tone={tone} marker={b.monthProgress} className="mt-3 h-2.5" label="예산 사용률" />
      <p className="mt-auto pt-2.5 text-[13px] text-ink-3 tabular-nums">
        <span className={cn("font-semibold", b.ratio >= 1 ? "text-bad" : fast ? "text-warn" : "text-ink-2")}>예산의 {Math.round(b.ratio * 100)}%</span>
        {" · "}
        {b.remaining > 0 ? `하루 ${formatWon(Math.floor(b.dailyAllowance / 100) * 100)}씩 쓰면 OK` : `${formatWon(-b.remaining)} 초과`}
      </p>
    </SummaryShell>
  );
}

function FixedSummaryCard() {
  const { data } = useLife();
  const active = data.fixedCosts.filter((s) => s.active);
  const total = monthlyFixedTotal(data.fixedCosts);
  const yearlyCount = active.filter((s) => s.cycle === "yearly").length;
  const byCategory = FIXED_CATEGORY_ORDER.map((c) => ({
    category: c,
    amount: monthlyFixedTotal(active.filter((s) => s.category === c)),
  }));
  return (
    <SummaryShell icon={CreditCard} label="월 고정비 총합">
      <div className="flex items-end justify-between gap-2">
        <p className="text-[23px] leading-none font-bold tracking-tight text-ink tabular-nums">{formatWon(total)}</p>
        <p className="shrink-0 text-[13px] text-ink-3 tabular-nums">{active.length}개 항목</p>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1">
        {byCategory.map((row) => (
          <div key={row.category} className="flex min-w-0 items-center justify-between gap-2 text-[13px]">
            <dt className="truncate text-ink-3">{FIXED_CATEGORY_LABEL[row.category].replace(" 멤버십", "")}</dt>
            <dd className="shrink-0 font-medium text-ink-2 tabular-nums">{formatNumber(row.amount)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-auto pt-2.5 text-[13px] text-ink-3 tabular-nums">
        {yearlyCount > 0 ? `연간 결제 ${yearlyCount}건은 월 환산해 합산했어요` : "보험 · 통신 · 구독 · 멤버십 합계"}
      </p>
    </SummaryShell>
  );
}

function NetWorthSummaryCard() {
  const { data } = useLife();
  const nw = netWorth(data);
  return (
    <SummaryShell icon={Landmark} label="순자산">
      <p className="text-[23px] leading-none font-bold tracking-tight text-ink tabular-nums">{formatWon(nw.net)}</p>
      {nw.assets > 0 ? (
        <div className="mt-3 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full" aria-label="총자산 중 순자산 비율" role="img">
          <div className="h-full rounded-l-full bg-brand" style={{ width: `${Math.max(0, Math.min(100, (nw.net / nw.assets) * 100))}%` }} />
          <div className="h-full flex-1 rounded-r-full bg-surface-2" />
        </div>
      ) : null}
      <p className="mt-auto pt-2.5 text-[13px] text-ink-3 tabular-nums">
        자산 {formatWonCompact(nw.assets)} · 부채 {formatWonCompact(nw.debts)}
        {nw.assets > 0 ? ` · 부채비율 ${Math.round((nw.debts / nw.assets) * 100)}%` : ""}
      </p>
    </SummaryShell>
  );
}

/* ───────── 상세 카드 ───────── */

function NetWorthCard({ onEdit }: { onEdit: (t: EditTarget) => void }) {
  const { data } = useLife();
  const sorted = [...data.assets].sort((a, b) => (a.type === "loan" ? 1 : 0) - (b.type === "loan" ? 1 : 0) || b.amount - a.amount);
  return (
    <Card>
      <CardTitle
        icon={Landmark}
        title="자산 · 부채 내역"
        meta={`${data.assets.length}개`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit({ type: "asset" })}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      {sorted.length === 0 ? (
        <EmptyState icon={Landmark} title="등록된 자산이 없어요" description="통장, 투자, 대출을 추가하면 순자산을 계산해드려요." className="py-6" />
      ) : null}
      <ul className="divide-y divide-line">
        {sorted.map((a) => (
          <li key={a.id} className="flex items-center">
            <button
              type="button"
              onClick={() => onEdit({ type: "asset", item: a })}
              className="flex min-h-12 min-w-0 flex-1 items-center gap-3 py-2 text-left transition-transform active:scale-[0.98]"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-medium text-ink">{a.name}</span>
                <span className="block truncate text-[13px] text-ink-3">
                  {a.institution} · {ASSET_TYPE_LABEL[a.type]}
                </span>
              </span>
              <span className={cn("shrink-0 text-[14px] font-semibold tabular-nums", a.type === "loan" ? "text-bad" : "text-ink")}>
                {a.type === "loan" ? "-" : ""}
                {formatWon(a.amount)}
              </span>
              <ChevronRight strokeWidth={1.75} className="size-4 shrink-0 text-ink-3" />
            </button>
            <DetailButton compact entity="assets" item={a} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function BudgetCard({ onEdit }: { onEdit: (t: EditTarget) => void }) {
  const { data, today } = useLife();
  const b = budgetStatus(data, today);
  const breakdown = expenseByCategory(monthExpenses(data.expenses, today));
  const max = breakdown[0]?.amount ?? 1;
  return (
    <Card>
      <CardTitle
        icon={PieChart}
        title="변동 지출 상세"
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit({ type: "budget" })}>
            <Settings2 strokeWidth={1.75} />
            예산 설정
          </Button>
        }
      />
      <div className="grid grid-cols-3 gap-2">
        <div className="min-w-0 rounded-xl bg-surface-2 p-3">
          <p className="truncate text-[13px] text-ink-3">남은 예산</p>
          <p className={cn("mt-0.5 truncate text-[14px] font-bold tabular-nums", b.remaining < 0 ? "text-bad" : "text-ink")}>
            {formatWonCompact(b.remaining)}
          </p>
        </div>
        <div className="min-w-0 rounded-xl bg-surface-2 p-3">
          <p className="truncate text-[13px] text-ink-3">하루 권장</p>
          <p className="mt-0.5 truncate text-[14px] font-bold text-ink tabular-nums">{formatWon(Math.floor(b.dailyAllowance / 100) * 100)}</p>
        </div>
        <div className="min-w-0 rounded-xl bg-surface-2 p-3">
          <p className="truncate text-[13px] text-ink-3">월말 예상</p>
          <p className={cn("mt-0.5 truncate text-[14px] font-bold tabular-nums", b.projected > b.budget ? "text-bad" : "text-ink")}>
            {formatWonCompact(b.projected)}
          </p>
        </div>
      </div>
      <p className="mt-2 text-[13px] text-ink-3 tabular-nums">
        한 달의 {Math.round(b.monthProgress * 100)}%가 지났고, 예산 {formatWon(b.budget)} 중 {Math.round(b.ratio * 100)}%를 썼어요.
      </p>

      <h3 className="mt-5 mb-2 text-[13px] font-semibold text-ink-2">카테고리별 지출</h3>
      {breakdown.length === 0 ? (
        <p className="py-4 text-center text-[13px] text-ink-3">이번 달 지출 기록이 없어요.</p>
      ) : (
        <ul className="space-y-2.5">
          {breakdown.slice(0, 6).map((row) => (
            <li key={row.category} className="grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3">
              <span className="truncate text-[13px] text-ink-2">{EXPENSE_CATEGORY_LABEL[row.category]}</span>
              <div className="h-2 rounded-full bg-surface-2" title={`${EXPENSE_CATEGORY_LABEL[row.category]} ${formatWon(row.amount)}`}>
                <div className="h-full rounded-full bg-brand" style={{ width: `${Math.max(2, (row.amount / max) * 100)}%` }} />
              </div>
              <span className="text-right text-[13px] font-medium text-ink tabular-nums">
                {formatWon(row.amount)}
                <span className="ml-1 text-ink-3">{Math.round((row.amount / b.spent) * 100)}%</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function RecentExpenses({ onAdd }: { onAdd: () => void }) {
  const { data, today, remove, restore } = useLife();
  const [showAll, setShowAll] = useState(false);
  const list = monthExpenses(data.expenses, today).sort((a, b) => b.date.localeCompare(a.date));
  const visible = showAll ? list : list.slice(0, 6);
  return (
    <Card>
      <CardTitle
        icon={Receipt}
        title="이번 달 지출 내역"
        meta={`${list.length}건`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={onAdd}>
            <Plus strokeWidth={1.75} />
            기록
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState icon={Receipt} title="아직 지출 기록이 없어요" description="빠른 추가로 오늘 쓴 돈을 기록해보세요." className="py-6" />
      ) : (
        <>
          <ul className="divide-y divide-line">
            {visible.map((e) => (
              <li key={e.id} className="flex min-h-12 items-center gap-3 py-1.5">
                <span className="w-10 shrink-0 text-[13px] text-ink-3 tabular-nums">{formatShort(e.date)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-ink">{e.title}</span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {EXPENSE_CATEGORY_LABEL[e.category]}
                    {e.memo ? ` · ${e.memo}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-[14px] font-semibold text-ink tabular-nums">-{formatNumber(e.amount)}</span>
                <DetailButton compact entity="expenses" item={e} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${e.title} 삭제`}
                  className="-mr-2 text-ink-3 hover:text-bad"
                  onClick={() => {
                    const index = data.expenses.findIndex((x) => x.id === e.id);
                    const removed = remove("expenses", e.id);
                    toast("지출 기록을 삭제했어요", {
                      action: removed ? { label: "되돌리기", onClick: () => restore("expenses", removed, index) } : undefined,
                    });
                  }}
                >
                  <Trash2 strokeWidth={1.75} className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
          {list.length > 6 ? (
            <Button variant="ghost" className="mt-1 w-full text-ink-3" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "접기" : `${list.length - 6}건 더 보기`}
            </Button>
          ) : null}
        </>
      )}
    </Card>
  );
}

/* ───────── 고정비 · 구독 ───────── */

type FixedFilter = "all" | FixedCostCategory;

const FIXED_ICON: Record<FixedCostCategory, LucideIcon> = {
  insurance: ShieldCheck,
  telecom: Wifi,
  ott: MonitorPlay,
  membership: ShoppingBag,
};

function renewalLabel(s: FixedCost, kind: "contract" | "yearly"): string {
  if (kind === "yearly") return "연간 갱신";
  if (s.category === "insurance") return "보험 갱신";
  if (s.category === "telecom") return "약정 만료";
  return "약정·갱신";
}

function billingText(s: FixedCost): string {
  return s.cycle === "yearly" ? `매년 ${s.billingMonth ?? 1}월 ${s.billingDay}일` : `매월 ${s.billingDay}일`;
}

function FixedCostItem({ s, onEdit }: { s: FixedCost; onEdit: (t: EditTarget) => void }) {
  const { today, patch } = useLife();
  const Icon = FIXED_ICON[s.category];
  const billing = nextBillingDate(s, today);
  const billingDays = diffDays(today, billing);
  const renewal = renewalInfo(s, today);
  const renewalSoon = !!renewal && renewal.days >= 0 && renewal.days <= 30;
  const expired = !!renewal && renewal.days < 0;
  return (
    <li className={cn("flex min-w-0 items-stretch gap-1 rounded-xl card-soft", !s.active && "bg-surface-2/50")}>
      <button
        type="button"
        onClick={() => onEdit({ type: "fixed", item: s })}
        className={cn("flex min-w-0 flex-1 items-start gap-3 py-3 pl-3 text-left transition-transform active:scale-[0.98]", !s.active && "opacity-55")}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-ink-2">
          <Icon strokeWidth={1.75} className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-3">
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-semibold text-ink">{s.name}</span>
              <span className="block truncate text-[13px] text-ink-3 tabular-nums">
                {billingText(s)}
                {s.active && billingDays <= 7 ? (
                  <span className={cn(billingDays <= 3 && "font-semibold text-warn")}> · {billingDays === 0 ? "오늘 결제" : `${dDay(billing, today)} 결제`}</span>
                ) : null}
                {s.paymentMethod ? ` · ${s.paymentMethod}` : ""}
              </span>
            </span>
            <span className="shrink-0 text-right">
              <span className="block text-[14px] font-semibold text-ink tabular-nums">
                {formatWon(s.amount)}
                <span className="ml-0.5 text-[13px] font-medium text-ink-3">/{s.cycle === "yearly" ? "년" : "월"}</span>
              </span>
              {s.cycle === "yearly" ? (
                <span className="block text-[12px] text-ink-3 tabular-nums">월 {formatWon(monthlyEquivalent(s))}</span>
              ) : null}
            </span>
          </span>
          {renewal || s.memo || !s.active ? (
            <span className="mt-2 flex min-w-0 items-center gap-1.5">
              {!s.active ? <Pill className="h-5 shrink-0 px-1.5 text-[11px]">일시정지</Pill> : null}
              {renewal ? (
                <span
                  className={cn(
                    "inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[11px] font-semibold whitespace-nowrap tabular-nums",
                    expired
                      ? "bg-surface-2 text-ink-3"
                      : renewalSoon
                        ? renewal.days <= 7
                          ? "bg-bad-soft text-bad"
                          : "bg-warn-soft text-warn"
                        : "bg-surface-2 text-ink-2",
                  )}
                >
                  {expired
                    ? `${renewalLabel(s, renewal.kind)} 지남`
                    : `${renewalLabel(s, renewal.kind)} ${formatShort(renewal.date)} · ${dDay(renewal.date, today)}`}
                </span>
              ) : null}
              {s.memo ? <span className="min-w-0 truncate text-[13px] text-ink-3">{s.memo}</span> : null}
            </span>
          ) : null}
        </span>
      </button>
      <DetailButton compact entity="fixedCosts" item={s} className="self-center" />
      <label className="flex w-12 shrink-0 cursor-pointer items-center justify-center">
        <Switch
          checked={s.active}
          aria-label={`${s.name} ${s.active ? "일시정지" : "다시 켜기"}`}
          onCheckedChange={(v) => {
            patch("fixedCosts", s.id, (x) => ({ ...x, active: v }));
            toast(v ? `${s.name}을(를) 다시 합계에 넣었어요` : `${s.name}을(를) 합계·알림에서 제외했어요`);
          }}
        />
      </label>
    </li>
  );
}

function FixedCostSection({ onEdit, onAdd }: { onEdit: (t: EditTarget) => void; onAdd: (c?: FixedCostCategory) => void }) {
  const { data, today } = useLife();
  const [filter, setFilter] = useState<FixedFilter>("all");
  const all = data.fixedCosts;
  const list = (filter === "all" ? all : all.filter((s) => s.category === filter)).sort(
    (a, b) => Number(b.active) - Number(a.active) || nextBillingDate(a, today).localeCompare(nextBillingDate(b, today)),
  );
  const activeList = list.filter((s) => s.active);
  const subtotal = monthlyFixedTotal(list);
  const next = activeList[0];
  const renewals = activeList
    .map((s) => ({ s, r: renewalInfo(s, today) }))
    .filter((x) => x.r && x.r.days >= 0 && x.r.days <= 30)
    .sort((a, b) => a.r!.days - b.r!.days);
  const options: { value: FixedFilter; label: string; count: number }[] = [
    { value: "all", label: "전체", count: all.length },
    ...FIXED_CATEGORY_ORDER.map((c) => ({ value: c, label: FIXED_CATEGORY_LABEL[c], count: all.filter((s) => s.category === c).length })),
  ];
  const filterLabel = filter === "all" ? "전체" : FIXED_CATEGORY_LABEL[filter];

  return (
    <Card>
      <CardTitle
        icon={CreditCard}
        title="고정비 · 구독 관리"
        meta={`${all.length}개`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onAdd(filter === "all" ? undefined : filter)}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      <FilterChips label="고정비 카테고리" options={options} value={filter} onChange={setFilter} />

      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3">
        <Metric label={`${filterLabel} 월 합계`} value={formatWon(subtotal)} sub="연간 결제는 월 환산" className="border-0 bg-surface-2 p-3" />
        <Metric
          label="다음 결제"
          value={next ? dDay(nextBillingDate(next, today), today) : "-"}
          sub={next ? `${next.name} · ${formatWon(next.amount)}` : "활성 항목 없음"}
          className="border-0 bg-surface-2 p-3"
        />
        <Metric
          label="30일 내 약정·갱신"
          value={`${renewals.length}건`}
          sub={renewals[0] ? `${renewals[0].s.name} ${dDay(renewals[0].r!.date, today)}` : "임박한 만료 없음"}
          className={cn("col-span-2 border-0 bg-surface-2 p-3 md:col-span-1", renewals.length > 0 && "bg-warn-soft [&>p:nth-child(2)]:text-warn")}
        />
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={FIXED_ICON[filter === "all" ? "ott" : filter]}
          title={filter === "all" ? "등록된 고정비가 없어요" : `${filterLabel} 항목이 없어요`}
          description="보험료, 통신비, 구독료를 등록하면 월 고정비와 약정 만료를 챙겨드려요."
          action={
            <Button variant="secondary" onClick={() => onAdd(filter === "all" ? undefined : filter)}>
              <Plus strokeWidth={1.75} />
              {filter === "all" ? "고정비 추가" : `${filterLabel} 추가`}
            </Button>
          }
          className="py-8"
        />
      ) : (
        <ul className="mt-3 grid grid-cols-1 gap-2 lg:grid-cols-2">
          {list.map((s) => (
            <FixedCostItem key={s.id} s={s} onEdit={onEdit} />
          ))}
        </ul>
      )}
    </Card>
  );
}

const PRIORITY_RANK: Record<WishPriority, number> = { high: 0, mid: 1, low: 2 };
const PRIORITY_CLASS: Record<WishPriority, string> = {
  high: "bg-brand-soft text-brand",
  mid: "bg-surface-2 text-ink-2",
  low: "bg-surface-2 text-ink-3",
};

function WishlistCard({ onEdit, onAdd }: { onEdit: (t: EditTarget) => void; onAdd: () => void }) {
  const { data, today, patch, upsert } = useLife();
  const pending = data.wishlist.filter((w) => !w.purchased).sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || a.price - b.price);
  const bought = data.wishlist.filter((w) => w.purchased);
  const plannedTotal = pending.reduce((acc, w) => acc + w.price, 0);
  const b = budgetStatus(data, today);

  const toggle = (id: string, purchased: boolean) => {
    const item = data.wishlist.find((w) => w.id === id);
    patch("wishlist", id, (w) => ({ ...w, purchased, purchasedAt: purchased ? today : undefined }));
    if (purchased && item) {
      toast.success(`'${item.name}' 구매 완료!`, {
        description: "지출 내역에도 기록할까요?",
        action: {
          label: "지출로 기록",
          onClick: () => {
            upsert("expenses", { id: uid(), title: item.name, amount: item.price, category: "shopping", date: today });
            toast.success("지출 내역에 기록했어요");
          },
        },
      });
    }
  };

  return (
    <Card>
      <CardTitle
        icon={Gift}
        title="위시리스트 · 구매 계획"
        meta={`${pending.length}개 · ${formatWonCompact(plannedTotal)}`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={onAdd}>
            <Plus strokeWidth={1.75} />
            담기
          </Button>
        }
      />
      {pending.length > 0 && b.remaining > 0 ? (
        <p className="mb-3 rounded-xl bg-surface-2 px-3 py-2.5 text-[13px] text-ink-2 tabular-nums">
          이번 달 남은 예산은 {formatWon(b.remaining)}이에요.{" "}
          {pending[0].price <= b.remaining
            ? `'${pending[0].name}'은(는) 이번 달 안에 살 수 있어요.`
            : "우선순위 1순위는 다음 달 구매를 추천해요."}
        </p>
      ) : null}
      {pending.length === 0 && bought.length === 0 ? (
        <EmptyState icon={Gift} title="위시리스트가 비어 있어요" description="갖고 싶은 것과 예상 금액을 담아두면 예산에 맞춰 구매 시점을 알려드려요." />
      ) : (
        <ul className="grid grid-cols-1 gap-x-6 md:grid-cols-2">
          {[...pending, ...bought].map((w) => (
            <li key={w.id} className="flex min-h-14 items-center gap-2 border-b border-line py-1.5 last:border-b-0">
              <button
                type="button"
                role="checkbox"
                aria-checked={w.purchased}
                aria-label={`${w.name} 구매 완료 표시`}
                onClick={() => toggle(w.id, !w.purchased)}
                className="flex size-11 shrink-0 items-center justify-center transition-transform active:scale-[0.94]"
              >
                <span
                  className={cn(
                    "flex size-6 items-center justify-center rounded-full border-[1.5px] transition-colors",
                    w.purchased ? "border-good bg-good text-white" : "border-input",
                  )}
                >
                  {w.purchased ? <Check strokeWidth={2.5} className="size-3.5" /> : null}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onEdit({ type: "wish", item: w })}
                className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left transition-transform active:scale-[0.98]"
              >
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate text-[14px] font-medium", w.purchased ? "text-ink-3 line-through" : "text-ink")}>
                    {w.name}
                  </span>
                  <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-3">
                    {w.purchased ? (
                      <span className="tabular-nums">{w.purchasedAt ? `${formatShort(w.purchasedAt)} 구매` : "구매 완료"}</span>
                    ) : (
                      <span className={cn("shrink-0 rounded px-1.5 py-px text-[11px] font-semibold whitespace-nowrap", PRIORITY_CLASS[w.priority])}>
                        {PRIORITY_LABEL[w.priority]}
                      </span>
                    )}
                    {w.targetDate && !w.purchased ? <span className="shrink-0 tabular-nums">{formatShort(w.targetDate)} 예정</span> : null}
                    {w.memo ? <span className="truncate">{w.memo}</span> : null}
                  </span>
                </span>
                <span className={cn("shrink-0 text-[14px] font-semibold tabular-nums", w.purchased ? "text-ink-3" : "text-ink")}>
                  {formatWon(w.price)}
                </span>
              </button>
              <DetailButton compact entity="wishlist" item={w} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ───────── 다가오는 목돈 지출 (교차 인지: 연간 갱신 · 여행 경비 · 고가 위시) ───────── */

const CASHFLOW_ICON: Record<CashflowItem["source"], LucideIcon> = { renewal: CalendarClock, trip: Plane, wish: Gift };
const CASHFLOW_LABEL: Record<CashflowItem["source"], string> = { renewal: "연간 결제", trip: "여행 경비", wish: "구매 예정" };

function CashflowCard() {
  const { data, today } = useLife();
  const months = cashflowForecast(data, today, 4);
  const max = Math.max(1, ...months.map((m) => m.total));
  const [open, setOpen] = useState<string | null>(() => months.find((m) => m.heavy)?.month ?? months.find((m) => m.items.length)?.month ?? null);
  const selected = months.find((m) => m.month === open);
  return (
    <Card>
      <CardTitle
        icon={TrendingUp}
        title="다가오는 목돈 지출"
        meta="4개월"
      />
      <p className="-mt-1 mb-3 text-[13px] text-ink-3">연간 갱신료 · 여행 예산 · 구매 예정 위시를 월별로 모았어요.</p>
      <div className="grid grid-cols-4 gap-2" role="tablist" aria-label="월별 목돈 지출">
        {months.map((m) => {
          const active = m.month === open;
          return (
            <button
              key={m.month}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setOpen(m.month)}
              className={cn(
                "flex min-h-24 min-w-0 flex-col justify-end rounded-xl border p-2 text-left transition-[transform,border-color] active:scale-[0.98]",
                active ? "border-ink" : "border-line",
              )}
            >
              <span className="flex h-10 items-end" aria-hidden>
                <span
                  className={cn("w-full rounded-t-[4px]", m.heavy ? "bg-warn" : "bg-brand/70")}
                  style={{ height: `${m.total ? Math.max(8, (m.total / max) * 100) : 0}%` }}
                />
              </span>
              <span className="mt-1.5 block text-[12px] text-ink-3 tabular-nums">{Number(m.month.slice(5))}월</span>
              <span className={cn("block truncate text-[13px] font-semibold tabular-nums", m.heavy ? "text-warn" : "text-ink")}>
                {m.total ? formatWonCompact(m.total) : "-"}
              </span>
            </button>
          );
        })}
      </div>
      {selected ? (
        selected.items.length === 0 ? (
          <p className="mt-3 rounded-xl bg-surface-2 px-3 py-3 text-[13px] text-ink-3">{Number(selected.month.slice(5))}월에는 예정된 목돈 지출이 없어요.</p>
        ) : (
          <div className="mt-3">
            {selected.heavy ? (
              <p className="mb-2 rounded-xl bg-warn-soft px-3 py-2.5 text-[13px] font-medium text-warn tabular-nums">
                월 예산의 {Math.round(selected.ratio * 100)}%가 한 달에 몰려 있어요. 일부를 미루거나 미리 나눠 준비해두세요.
              </p>
            ) : null}
            <ul className="divide-y divide-line">
              {selected.items.map((it) => {
                const Icon = CASHFLOW_ICON[it.source];
                return (
                  <li key={`${it.source}:${it.refId}`}>
                    <Link href={it.href} className="flex min-h-12 items-center gap-3 py-1.5 transition-transform active:scale-[0.99]">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
                        <Icon strokeWidth={1.75} className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] text-ink">{it.title}</span>
                        <span className="block text-[12px] text-ink-3 tabular-nums">
                          {CASHFLOW_LABEL[it.source]} · {formatShort(it.date)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[14px] font-semibold text-ink tabular-nums">{formatWon(it.amount)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )
      ) : null}
    </Card>
  );
}

/* ───────── 서브 탭 (URL 해시로 유지: #summary · #fixed · #benefits) ───────── */

type FinanceTab = "summary" | "fixed" | "benefits";
const FINANCE_TABS: { value: FinanceTab; label: string }[] = [
  { value: "summary", label: "요약 · 지출" },
  { value: "fixed", label: "고정비 · 구독" },
  { value: "benefits", label: "카드 · 혜택" },
];

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

function useFinanceTab(): [FinanceTab, (t: FinanceTab) => void] {
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash.slice(1), () => "");
  const tab: FinanceTab = FINANCE_TABS.some((t) => t.value === hash) ? (hash as FinanceTab) : "summary";
  const setTab = (t: FinanceTab) => {
    window.history.replaceState(window.history.state, "", `${window.location.pathname}#${t}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  return [tab, setTab];
}

function FinanceTabs({ value, onChange }: { value: FinanceTab; onChange: (t: FinanceTab) => void }) {
  const { data, today } = useLife();
  const alerts =
    data.cardPromos.filter((p) => p.status === "active" && p.currentAmount < p.targetAmount && diffDays(today, p.deadline) >= 0 && diffDays(today, p.deadline) <= 7).length +
    data.gifticons.filter((g) => !g.used && diffDays(today, g.expiresAt) >= 0 && diffDays(today, g.expiresAt) <= 7).length;
  return (
    <div role="tablist" aria-label="자산 · 소비 하위 탭" className="sticky top-[env(safe-area-inset-top)] z-20 -mx-4 bg-background/95 px-4 py-2 backdrop-blur-md md:static md:mx-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-surface-2 p-1">
        {FINANCE_TABS.map((t) => {
          const active = t.value === value;
          return (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(t.value)}
              className={cn(
                "relative flex h-11 items-center justify-center gap-1 truncate rounded-lg px-1 text-[13px] font-medium transition-transform active:scale-[0.98]",
                active ? "bg-surface text-ink ring-1 ring-line" : "text-ink-3",
              )}
            >
              {t.label}
              {t.value === "benefits" && alerts ? (
                <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-bad px-1 text-[11px] font-semibold text-white tabular-nums">{alerts}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function FinanceView() {
  const { ready } = useLife();
  const [tab, setTab] = useFinanceTab();
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickType, setQuickType] = useState<QuickAddType>("expense");
  const [quickCategory, setQuickCategory] = useState<FixedCostCategory | undefined>();
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [reward, setReward] = useState<{ group: "life"; item?: RewardProgram } | null>(null);

  if (!ready) return <PageSkeleton title="자산 · 소비" />;

  const openQuick = (t: QuickAddType, category?: FixedCostCategory) => {
    setQuickType(t);
    setQuickCategory(category);
    setQuickOpen(true);
  };

  return (
    <Page>
      <PageHeader
        title="자산 · 소비"
        subtitle="돈의 흐름을 한눈에"
        actions={
          tab === "benefits" ? null : (
            <Button size="sm" onClick={() => openQuick(tab === "fixed" ? "fixed" : "expense")}>
              <Plus strokeWidth={1.75} />
              {tab === "fixed" ? "고정비 추가" : "빠른 추가"}
            </Button>
          )
        }
      />
      <CurationCard domain="finance" />
      <FinanceTabs value={tab} onChange={setTab} />
      <div key={tab} className="animate-page-in space-y-4 md:space-y-5">
        {tab === "summary" ? (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-4">
              <SpendSummaryCard />
              <FixedSummaryCard />
              <NetWorthSummaryCard />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <BudgetCard onEdit={setEdit} />
              <RecentExpenses onAdd={() => openQuick("expense")} />
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <CashflowCard />
              <NetWorthCard onEdit={setEdit} />
            </div>
            <WishlistCard onEdit={setEdit} onAdd={() => openQuick("wish")} />
          </>
        ) : null}
        {tab === "fixed" ? (
          <FixedCostSection onEdit={setEdit} onAdd={(c) => openQuick("fixed", c)} />
        ) : null}
        {tab === "benefits" ? (
          <>
            <BenefitsPanel />
            {/* 쇼핑 · 카드 포인트는 '혜택'이다 — 돈이 나가는 고정비 · 구독 탭에 있던 것을 옮김 */}
            <RewardSection group="life" onEdit={(item) => setReward({ group: "life", item })} />
          </>
        ) : null}
      </div>

      <QuickAddDialog open={quickOpen} onOpenChange={setQuickOpen} initialType={quickType} initialCategory={quickCategory} />
      <EditDialog target={edit} onClose={() => setEdit(null)} />
      <RewardDialog target={reward} onClose={() => setReward(null)} />
    </Page>
  );
}
