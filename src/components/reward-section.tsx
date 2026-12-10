"use client";

import { useState } from "react";
import { Award, BedDouble, CreditCard, Plane, Plus, QrCode, RefreshCw, ShoppingBag, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle, EmptyState, Pill, ProgressBar } from "@/components/common";
import { MembershipQrDialog } from "@/components/wallet/qr-dialog";
import { WalletImportButton } from "@/components/wallet/wallet-import";
import { syncLabel, WalletSyncPanel } from "@/components/wallet/wallet-sync";
import { REWARD_KIND_LABEL, REWARD_KINDS_BY_GROUP } from "@/lib/constants";
import { dDay, diffDays, formatShort } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn, formatNumber } from "@/lib/utils";
import type { RewardGroup, RewardKind, RewardProgram } from "@/types";

const ICON: Record<RewardKind, LucideIcon> = { hotel: BedDouble, airline: Plane, card: CreditCard, shopping: ShoppingBag };

/** 그룹별 알림 기준 — briefing.ts의 리워드 후보 규칙과 동일 */
export const REWARD_ALERT_DAYS: Record<RewardGroup, number> = { travel: 60, life: 30 };

function ExpiryLine({ label, date, today, amount, alertDays }: { label: string; date: string; today: string; amount?: string; alertDays: number }) {
  const days = diffDays(today, date);
  const tone = days < 0 ? "text-ink-3" : days <= 14 ? "text-bad font-semibold" : days <= alertDays ? "text-warn font-semibold" : "text-ink-3";
  return (
    <p className="flex items-center justify-between gap-2 text-[13px] tabular-nums">
      <span className="truncate text-ink-3">
        {label}
        {amount ? ` ${amount}` : ""}
      </span>
      <span className={cn("shrink-0", tone)}>
        {formatShort(date)} · {days < 0 ? "지남" : dDay(date, today)}
      </span>
    </p>
  );
}

function RewardTile({ rp, onOpen }: { rp: RewardProgram; onOpen: () => void }) {
  const { today, data } = useLife();
  const sync = syncLabel(rp, data.walletSync?.interval);
  const Icon = ICON[rp.kind];
  const hasProgress = !!rp.progressTarget && rp.progressCurrent !== undefined;
  const ratio = hasProgress ? rp.progressCurrent! / rp.progressTarget! : 0;
  const alertDays = REWARD_ALERT_DAYS[rp.group];
  const expiring = rp.expiresAt && (rp.expiringAmount ?? 0) > 0;
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        aria-label={rp.qrPayload ? `${rp.name} 체크인 QR 보기` : undefined}
        className="flex h-full w-full flex-col rounded-xl card-soft p-4 text-left transition-transform hover:border-ink-3/30 active:scale-[0.98]"
      >
        <span className="flex w-full items-center gap-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
            <Icon strokeWidth={1.75} className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-ink">{rp.name}</span>
            <span className="block text-[12px] text-ink-3">{REWARD_KIND_LABEL[rp.kind]}</span>
          </span>
          {rp.qrPayload ? <QrCode strokeWidth={1.75} aria-hidden className="size-4 shrink-0 text-ink-3" /> : null}
          {rp.tier ? <Pill className="bg-gradient-brand text-white">{rp.tier}</Pill> : null}
        </span>
        <span className="mt-3 block text-[21px] leading-none font-bold tracking-tight text-ink tabular-nums">
          {formatNumber(rp.balance)}
          <span className="ml-1 text-[13px] font-medium text-ink-3">{rp.unit}</span>
        </span>
        {hasProgress ? (
          <span className="mt-3 block w-full">
            <span className="mb-1.5 flex items-center justify-between gap-2 text-[13px] tabular-nums">
              <span className="truncate text-ink-2">{rp.progressLabel}</span>
              <span className="shrink-0 font-semibold text-ink">
                {formatNumber(rp.progressCurrent!)}/{formatNumber(rp.progressTarget!)}
                {rp.progressUnit}
              </span>
            </span>
            <ProgressBar value={ratio} tone={ratio >= 1 ? "good" : "brand"} label={`${rp.name} ${rp.progressLabel} 진행률`} />
          </span>
        ) : null}
        <span className="mt-auto block w-full space-y-1 pt-3">
          {rp.tierExpiresAt ? <ExpiryLine label="등급 만료" date={rp.tierExpiresAt} today={today} alertDays={alertDays} /> : null}
          {expiring ? (
            <ExpiryLine label="소멸" amount={`${formatNumber(rp.expiringAmount!)}${rp.unit}`} date={rp.expiresAt!} today={today} alertDays={alertDays} />
          ) : null}
          {!rp.tierExpiresAt && !expiring ? <span className="block text-[13px] text-ink-3">만료 예정 없음</span> : null}
          {sync ? (
            <span className="flex items-center gap-1 text-[12px] text-ink-3 tabular-nums">
              <RefreshCw strokeWidth={1.75} aria-hidden className="size-3 shrink-0" />
              {sync}
            </span>
          ) : null}
        </span>
      </button>
    </li>
  );
}

const COPY: Record<RewardGroup, { title: string; emptyTitle: string; emptyDesc: string }> = {
  travel: {
    title: "티어 · 마일리지",
    emptyTitle: "등록된 멤버십이 없어요",
    emptyDesc: "호텔 멤버십과 항공 마일리지를 등록하면 등급 만료와 소멸을 미리 알려드려요.",
  },
  life: {
    title: "포인트 · 멤버십",
    emptyTitle: "등록된 포인트가 없어요",
    emptyDesc: "쇼핑 · 카드 포인트를 등록하면 소멸 30일 전에 알려드려요.",
  },
};

/** 통합 리워드 모델(RewardProgram)의 그룹별 섹션 — 여행 탭(travel) · 자산 탭(life) */
export function RewardSection({ group, onEdit }: { group: RewardGroup; onEdit: (item?: RewardProgram) => void }) {
  const { data, today } = useLife();
  const order = REWARD_KINDS_BY_GROUP[group];
  const list = data.rewards.filter((r) => r.group === group).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  const alertDays = REWARD_ALERT_DAYS[group];
  const soon = list.filter((rp) =>
    [rp.tierExpiresAt, (rp.expiringAmount ?? 0) > 0 ? rp.expiresAt : undefined].some((d) => d && diffDays(today, d) >= 0 && diffDays(today, d) <= alertDays),
  ).length;
  const copy = COPY[group];
  const [qr, setQr] = useState<RewardProgram | null>(null);
  const lastSyncedAt = list.map((r) => r.lastSyncedAt).filter((x): x is string => !!x).sort().at(-1);
  return (
    <Card>
      <CardTitle
        icon={Award}
        title={copy.title}
        meta={soon ? <span className="font-semibold text-warn">{alertDays}일 내 만료 {soon}건</span> : `${list.length}개`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => onEdit()}>
            <Plus strokeWidth={1.75} />
            추가
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState icon={Award} title={copy.emptyTitle} description={copy.emptyDesc} className="py-6" />
      ) : (
        <ul className={cn("grid grid-cols-1 gap-3 sm:grid-cols-2", group === "travel" ? "xl:grid-cols-4" : "lg:grid-cols-4")}>
          {list.map((rp) => (
            <RewardTile key={rp.id} rp={rp} onOpen={() => (rp.qrPayload ? setQr(rp) : onEdit(rp))} />
          ))}
        </ul>
      )}
      <WalletSyncPanel list={list} />
      <WalletImportButton lastSyncedAt={list.some((r) => r.walletKey) ? undefined : lastSyncedAt} />
      <MembershipQrDialog
        reward={qr}
        onClose={() => setQr(null)}
        onEdit={(r) => {
          setQr(null);
          onEdit(r);
        }}
      />
    </Card>
  );
}
