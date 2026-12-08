"use client";

import { useState } from "react";
import { DetailButton } from "@/components/item-details";
import { Check, ChevronDown, CreditCard, ExternalLink, Gift, Megaphone, Plus, Ticket } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, Metric, ProgressBar } from "@/components/common";
import { BenefitDialog, type BenefitTarget } from "@/components/finance/benefit-forms";
import { CARD_STATUS_LABEL, RAFFLE_RESULT_LABEL, cardPromoInfo, gifticonDays, sortCardPromos, sortGifticons, sortRaffles } from "@/lib/benefits";
import { dDay, diffDays, formatMD, formatShort } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn, formatWon, formatWonCompact } from "@/lib/utils";
import type { CardPromo, CardPromoStatus, Gifticon, RaffleEvent } from "@/types";

const STATUS_CLASS: Record<CardPromoStatus, string> = {
  active: "bg-brand-soft text-brand",
  achieved: "bg-good-soft text-good",
  "cancel-wait": "bg-warn-soft text-warn",
  cancelled: "bg-surface-2 text-ink-3",
};

function Badge({ className, children }: { className?: string; children: React.ReactNode }) {
  return <span className={cn("inline-flex h-6 shrink-0 items-center rounded-md px-2 text-xs font-semibold whitespace-nowrap tabular-nums", className)}>{children}</span>;
}

function DateRow({ label, date, today, tone }: { label: string; date?: string; today: string; tone?: "warn" | "bad" | "good" }) {
  if (!date) return null;
  const days = diffDays(today, date);
  return (
    <div className="flex min-w-0 items-center justify-between gap-2 text-[13px] tabular-nums">
      <dt className="text-ink-3">{label}</dt>
      <dd className={cn("truncate", tone === "bad" ? "font-semibold text-bad" : tone === "warn" ? "font-semibold text-warn" : tone === "good" ? "font-semibold text-good" : "text-ink-2")}>
        {formatShort(date)} · {days < 0 ? "지남" : dDay(date, today)}
      </dd>
    </div>
  );
}

/* ───────── 1. 신용카드 이벤트 · 해지 관리 ───────── */

function CardPromoItem({ p, onEdit }: { p: CardPromo; onEdit: () => void }) {
  const { today, patch } = useLife();
  const info = cardPromoInfo(p, today);
  const urgent = p.status === "active" && !info.met && info.daysLeft >= 0 && info.daysLeft <= 7;
  const cancelDue = (p.status === "achieved" || p.status === "cancel-wait") && info.cancelDays !== undefined && info.cancelDays <= 7 && (!p.rewardDate || p.rewardDate <= today);
  const setStatus = (status: CardPromoStatus, msg: string) => {
    const before = p.status;
    patch("cardPromos", p.id, (x) => ({ ...x, status }));
    toast.success(msg, { action: { label: "되돌리기", onClick: () => patch("cardPromos", p.id, (x) => ({ ...x, status: before })) } });
  };
  return (
    <li className={cn("flex min-w-0 flex-col rounded-xl border bg-surface", urgent || cancelDue ? "border-warn/40" : "border-line", p.status === "cancelled" && "opacity-60")}>
      <button type="button" onClick={onEdit} className="min-w-0 p-4 text-left transition-transform active:scale-[0.99]">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate text-[14px] font-bold text-ink">{p.cardName}</span>
            <span className="mt-0.5 block text-[13px] leading-snug text-ink-2">{p.event}</span>
          </span>
          <Badge className={STATUS_CLASS[p.status]}>{CARD_STATUS_LABEL[p.status]}</Badge>
        </span>
        <span className="mt-3 flex items-baseline justify-between gap-2 text-[13px] tabular-nums">
          <span className="text-ink-3">
            실적 <b className="text-[14px] font-bold text-ink">{formatWon(p.currentAmount)}</b> / {formatWonCompact(p.targetAmount)}
          </span>
          <span className={cn("font-semibold", info.met ? "text-good" : urgent ? "text-warn" : "text-ink-2")}>
            {info.met ? "달성" : `${formatWon(info.shortfall)} 부족`}
          </span>
        </span>
        <ProgressBar value={info.ratio} tone={info.met ? "good" : urgent ? "warn" : "brand"} className="mt-1.5" label={`${p.cardName} 실적 진행률`} />
        <dl className="mt-3 space-y-1">
          <DateRow label="실적 마감" date={p.deadline} today={today} tone={urgent ? (info.daysLeft <= 3 ? "bad" : "warn") : undefined} />
          <DateRow label="혜택 지급" date={p.rewardDate} today={today} />
          <DateRow label="해지 권장일" date={p.cancelAfter} today={today} tone={cancelDue ? "warn" : undefined} />
        </dl>
        {p.memo ? <span className="mt-2 block truncate text-[12px] text-ink-3">{p.memo}</span> : null}
      </button>
      <DetailButton entity="cardPromos" item={p} className="-mt-3 mb-1 self-start px-4" />
      {p.status === "active" && info.met ? (
        <div className="border-t border-line p-2">
          <Button variant="outline" className="w-full" onClick={() => setStatus("achieved", `${p.cardName} 조건달성으로 바꿨어요`)}>
            <Check strokeWidth={1.75} />
            조건달성 처리
          </Button>
        </div>
      ) : p.status === "achieved" || p.status === "cancel-wait" ? (
        <div className="grid grid-cols-2 gap-2 border-t border-line p-2">
          <Button variant="ghost" className="text-ink-2" disabled={p.status === "cancel-wait"} onClick={() => setStatus("cancel-wait", "해지대기로 옮겼어요")}>
            해지대기
          </Button>
          <Button variant={cancelDue ? "default" : "outline"} onClick={() => setStatus("cancelled", `${p.cardName} 해지 완료로 기록했어요`)}>
            해지 완료
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function CardPromoSection({ onEdit }: { onEdit: (t: BenefitTarget) => void }) {
  const { data } = useLife();
  const [showDone, setShowDone] = useState(false);
  const all = sortCardPromos(data.cardPromos);
  const live = all.filter((p) => p.status !== "cancelled");
  const done = all.filter((p) => p.status === "cancelled");
  return (
    <Card>
      <CardTitle
        icon={CreditCard}
        title="신용카드 이벤트 · 해지"
        meta={`${live.length}개`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit({ type: "card" })}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      {all.length === 0 ? (
        <EmptyState icon={CreditCard} title="진행 중인 카드 이벤트가 없어요" description="신규 발급 캐시백을 등록하면 실적 마감과 해지 시점을 챙겨드려요." className="py-6" />
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {(showDone ? all : live).map((p) => (
              <CardPromoItem key={p.id} p={p} onEdit={() => onEdit({ type: "card", item: p })} />
            ))}
          </ul>
          {done.length ? (
            <Button variant="ghost" className="mt-2 w-full text-ink-3" aria-expanded={showDone} onClick={() => setShowDone((v) => !v)}>
              {showDone ? "해지 완료 숨기기" : <span className="tabular-nums">해지 완료 {done.length}개 보기</span>}
              <ChevronDown strokeWidth={1.75} className={cn("transition-transform", showDone && "rotate-180")} />
            </Button>
          ) : null}
        </>
      )}
    </Card>
  );
}

/* ───────── 2. 기프티콘 · 쿠폰 ───────── */

function GifticonItem({ g, onEdit }: { g: Gifticon; onEdit: () => void }) {
  const { today, patch } = useLife();
  const days = gifticonDays(g, today);
  const expired = !g.used && days < 0;
  const soon = !g.used && days >= 0 && days <= 7;
  const toggle = () => {
    const used = !g.used;
    patch("gifticons", g.id, (x) => ({ ...x, used, usedAt: used ? today : undefined }));
    toast.success(used ? `${g.brand} ${g.item} 사용 완료` : "사용 전으로 되돌렸어요", {
      action: used ? { label: "되돌리기", onClick: () => patch("gifticons", g.id, (x) => ({ ...x, used: false, usedAt: undefined })) } : undefined,
    });
  };
  return (
    <li className={cn("flex min-w-0 items-stretch rounded-xl border bg-surface", soon ? "border-warn/40" : "border-line", (g.used || expired) && "bg-surface-2/50")}>
      <button type="button" onClick={onEdit} className={cn("flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 text-left transition-transform active:scale-[0.99]", (g.used || expired) && "opacity-55")}>
        <span
          className={cn(
            "flex h-11 w-14 shrink-0 flex-col items-center justify-center rounded-lg text-[13px] font-bold tabular-nums",
            g.used ? "bg-surface-2 text-ink-3" : expired ? "bg-surface-2 text-ink-3" : days <= 2 ? "bg-bad-soft text-bad" : soon ? "bg-warn-soft text-warn" : "bg-surface-2 text-ink-2",
          )}
        >
          {g.used ? "사용" : expired ? "만료" : dDay(g.expiresAt, today)}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn("block truncate text-[14px] font-semibold text-ink", g.used && "line-through")}>
            {g.brand} <span className="font-medium text-ink-2">{g.item}</span>
          </span>
          <span className="block truncate text-[13px] text-ink-3 tabular-nums">
            {formatMD(g.expiresAt)}까지{g.amount ? ` · ${formatWon(g.amount)}` : ""}
            {g.memo ? ` · ${g.memo}` : ""}
          </span>
        </span>
      </button>
      <DetailButton compact entity="gifticons" item={g} className="self-center" />
      <button
        type="button"
        role="checkbox"
        aria-checked={g.used}
        aria-label={`${g.brand} ${g.item} 사용 완료`}
        onClick={toggle}
        className="flex w-[4.5rem] shrink-0 flex-col items-center justify-center gap-0.5 border-l border-line text-[11px] font-medium text-ink-3 transition-transform active:scale-[0.96]"
      >
        <span className={cn("flex size-6 items-center justify-center rounded-full border-[1.5px] transition-colors", g.used ? "border-good bg-good text-white" : "border-input")}>
          {g.used ? <Check strokeWidth={2.5} className="size-3.5" /> : null}
        </span>
        {g.used ? "사용함" : "사용 완료"}
      </button>
    </li>
  );
}

function GifticonSection({ onEdit }: { onEdit: (t: BenefitTarget) => void }) {
  const { data, today } = useLife();
  const [showUsed, setShowUsed] = useState(false);
  const all = sortGifticons(data.gifticons);
  const live = all.filter((g) => !g.used && gifticonDays(g, today) >= 0);
  const rest = all.filter((g) => !live.includes(g));
  const total = live.reduce((s, g) => s + (g.amount ?? 0), 0);
  return (
    <Card>
      <CardTitle
        icon={Gift}
        title="기프티콘 · 쿠폰"
        meta={live.length ? `${live.length}장 · ${formatWonCompact(total)}` : undefined}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit({ type: "gift" })}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      {all.length === 0 ? (
        <EmptyState icon={Gift} title="등록된 기프티콘이 없어요" description="+ 빠른 기록에 기프티콘 캡처를 던져 넣으면 유효기간까지 자동으로 읽어요." className="py-6" />
      ) : (
        <>
          {live.length === 0 ? <p className="py-3 text-center text-[13px] text-ink-3">쓸 수 있는 기프티콘을 모두 썼어요.</p> : null}
          <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {(showUsed ? [...live, ...rest] : live).map((g) => (
              <GifticonItem key={g.id} g={g} onEdit={() => onEdit({ type: "gift", item: g })} />
            ))}
          </ul>
          {rest.length ? (
            <Button variant="ghost" className="mt-2 w-full text-ink-3" aria-expanded={showUsed} onClick={() => setShowUsed((v) => !v)}>
              {showUsed ? "사용 · 만료 숨기기" : <span className="tabular-nums">사용 · 만료 {rest.length}장 보기</span>}
              <ChevronDown strokeWidth={1.75} className={cn("transition-transform", showUsed && "rotate-180")} />
            </Button>
          ) : null}
        </>
      )}
    </Card>
  );
}

/* ───────── 3. 리뷰 · 응모 이벤트 ───────── */

const RESULT_CLASS = { pending: "bg-surface-2 text-ink-2", won: "bg-good-soft text-good", lost: "bg-surface-2 text-ink-3" } as const;

function RaffleItem({ r, onEdit }: { r: RaffleEvent; onEdit: () => void }) {
  const { today, patch } = useLife();
  const days = diffDays(today, r.announceAt);
  const announcing = r.result === "pending" && days <= 1;
  const setResult = (result: RaffleEvent["result"]) => {
    patch("raffles", r.id, (x) => ({ ...x, result }));
    toast.success(result === "won" ? `축하해요! '${r.title}' 당첨` : "결과를 기록했어요", {
      action: { label: "되돌리기", onClick: () => patch("raffles", r.id, (x) => ({ ...x, result: "pending" })) },
    });
  };
  return (
    <li className={cn("flex min-w-0 flex-col rounded-xl border bg-surface", announcing ? "border-brand/40" : "border-line")}>
      <div className="flex min-w-0 items-stretch">
        <button type="button" onClick={onEdit} className="min-w-0 flex-1 p-3 text-left transition-transform active:scale-[0.99]">
          <span className="flex items-center gap-1.5">
            <Badge className={RESULT_CLASS[r.result]}>{RAFFLE_RESULT_LABEL[r.result]}</Badge>
            {r.result === "pending" ? (
              <span className={cn("text-[13px] font-semibold tabular-nums", announcing ? "text-brand" : "text-ink-3")}>
                발표 {days < 0 ? `${-days}일 지남` : days === 0 ? "오늘" : dDay(r.announceAt, today)}
              </span>
            ) : null}
          </span>
          <span className={cn("mt-1 block text-[14px] leading-snug font-semibold text-ink", r.result === "lost" && "text-ink-3")}>{r.title}</span>
          <span className="mt-0.5 block truncate text-[13px] text-ink-3 tabular-nums">
            참여 {formatShort(r.enteredAt)} · 발표 {formatShort(r.announceAt)}
            {r.memo ? ` · ${r.memo}` : ""}
          </span>
        </button>
        <DetailButton compact entity="raffles" item={r} className="self-center" />
        {r.link ? (
          <a
            href={r.link}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${r.title} 확인 페이지 열기`}
            className="flex w-12 shrink-0 items-center justify-center text-ink-3 transition-transform active:scale-[0.94]"
          >
            <ExternalLink strokeWidth={1.75} className="size-4" />
          </a>
        ) : null}
      </div>
      {r.result === "pending" && days <= 0 ? (
        <div className="grid grid-cols-2 gap-2 border-t border-line p-2">
          <Button variant="outline" onClick={() => setResult("won")}>
            당첨
          </Button>
          <Button variant="ghost" className="text-ink-2" onClick={() => setResult("lost")}>
            미당첨
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function RaffleSection({ onEdit }: { onEdit: (t: BenefitTarget) => void }) {
  const { data } = useLife();
  const list = sortRaffles(data.raffles);
  const won = data.raffles.filter((r) => r.result === "won").length;
  return (
    <Card>
      <CardTitle
        icon={Megaphone}
        title="리뷰 · 응모 이벤트"
        meta={data.raffles.length ? `당첨 ${won} / ${data.raffles.length}` : undefined}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit({ type: "raffle" })}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState icon={Megaphone} title="응모한 이벤트가 없어요" description="체험단 · 리뷰 이벤트를 기록하면 발표일에 결과 확인을 알려드려요." className="py-6" />
      ) : (
        <ul className="grid grid-cols-1 gap-2 lg:grid-cols-2">
          {list.map((r) => (
            <RaffleItem key={r.id} r={r} onEdit={() => onEdit({ type: "raffle", item: r })} />
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ───────── 탭 ───────── */

export function BenefitsPanel() {
  const { data, today } = useLife();
  const [target, setTarget] = useState<BenefitTarget | null>(null);
  const pendingCash = data.cardPromos.filter((p) => p.status === "active").reduce((s, p) => s + Math.max(0, p.targetAmount - p.currentAmount), 0);
  const soonGifts = data.gifticons.filter((g) => !g.used && gifticonDays(g, today) >= 0 && gifticonDays(g, today) <= 7).length;
  const pendingRaffles = data.raffles.filter((r) => r.result === "pending").length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-2 md:gap-3">
        <Metric label="남은 카드 실적" value={pendingCash ? formatWonCompact(pendingCash) : "없음"} sub="진행중 합계" />
        <Metric label="7일 내 만료" value={`${soonGifts}장`} sub="기프티콘" className={soonGifts ? "[&>p:nth-child(2)]:text-warn" : undefined} />
        <Metric label="발표 대기" value={`${pendingRaffles}건`} sub="리뷰 · 응모" />
      </div>
      <CardPromoSection onEdit={setTarget} />
      <GifticonSection onEdit={setTarget} />
      <RaffleSection onEdit={setTarget} />
      <p className="flex items-center justify-center gap-1.5 text-[13px] text-ink-3">
        <Ticket strokeWidth={1.75} className="size-4" />
        승인 문자 · 기프티콘 캡처는 + 빠른 기록에 던져 넣으면 자동으로 정리돼요
      </p>
      <BenefitDialog target={target} onClose={() => setTarget(null)} />
    </div>
  );
}
