"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, NumberInput, SegmentedControl, toNumber } from "@/components/form";
import { CARD_STATUS_LABEL, CARD_STATUS_ORDER, RAFFLE_RESULT_LABEL } from "@/lib/benefits";
import { addDays } from "@/lib/date";
import { useLife } from "@/lib/store";
import { formatWon, uid } from "@/lib/utils";
import type { CardPromo, CardPromoStatus, Gifticon, RaffleEvent, RaffleResult } from "@/types";

export type BenefitTarget =
  | { type: "card"; item?: CardPromo }
  | { type: "gift"; item?: Gifticon }
  | { type: "raffle"; item?: RaffleEvent };

const isUrl = (v: string) => v.trim() === "" || /^https?:\/\/\S+$/i.test(v.trim());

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

function useDelete<K extends "cardPromos" | "gifticons" | "raffles">(key: K, onDone: () => void) {
  const { data, remove, restore } = useLife();
  return (id: string, name: string) => {
    const index = (data[key] as { id: string }[]).findIndex((x) => x.id === id);
    const removed = remove(key, id);
    toast(`'${name}'을(를) 삭제했어요`, {
      action: removed ? { label: "되돌리기", onClick: () => restore(key, removed, index) } : undefined,
    });
    onDone();
  };
}

/* ───────── 신용카드 이벤트 ───────── */

function CardPromoForm({ initial, onDone }: { initial?: CardPromo; onDone: () => void }) {
  const { upsert, today } = useLife();
  const del = useDelete("cardPromos", onDone);
  const [cardName, setCardName] = useState(initial?.cardName ?? "");
  const [event, setEvent] = useState(initial?.event ?? "");
  const [target, setTarget] = useState<number | "">(initial?.targetAmount ?? "");
  const [current, setCurrent] = useState<number | "">(initial?.currentAmount ?? 0);
  const [deadline, setDeadline] = useState(initial?.deadline ?? addDays(today, 30));
  const [rewardDate, setRewardDate] = useState(initial?.rewardDate ?? "");
  const [cancelAfter, setCancelAfter] = useState(initial?.cancelAfter ?? "");
  const [status, setStatus] = useState<CardPromoStatus>(initial?.status ?? "active");
  const [aliases, setAliases] = useState((initial?.aliases ?? []).join(", "));
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const canSave = cardName.trim().length > 0 && event.trim().length > 0 && toNumber(target) > 0 && !!deadline;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        const brand = cardName.trim().split(/\s+/)[0];
        const list = aliases
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean);
        upsert("cardPromos", {
          id: initial?.id ?? uid(),
          cardName: cardName.trim(),
          event: event.trim(),
          targetAmount: toNumber(target),
          currentAmount: toNumber(current),
          deadline,
          rewardDate: rewardDate || undefined,
          cancelAfter: cancelAfter || undefined,
          status,
          aliases: list.length ? list : [brand, brand.replace(/카드$/, "")].filter((x, i, a) => x.length >= 2 && a.indexOf(x) === i),
          memo: memo.trim() || undefined,
        });
        toast.success(initial ? "카드 이벤트를 저장했어요" : `'${cardName.trim()}' 이벤트를 추가했어요`);
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="카드명" htmlFor="cp-name" className="col-span-2 sm:col-span-1">
          <Input id="cp-name" value={cardName} onChange={(e) => setCardName(e.target.value)} placeholder="예: 현대카드 M" autoFocus={!initial} />
        </Field>
        <Field label="승인 문자 매칭 키워드" htmlFor="cp-alias" className="col-span-2 sm:col-span-1" hint="쉼표로 구분 · 비우면 카드사명 자동">
          <Input id="cp-alias" value={aliases} onChange={(e) => setAliases(e.target.value)} placeholder="현대, 현대카드" />
        </Field>
      </div>
      <Field label="이벤트 내용" htmlFor="cp-event">
        <Input id="cp-event" value={event} onChange={(e) => setEvent(e.target.value)} placeholder="예: 3개월 30만원 이용 시 15만원 캐시백" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="목표 실적" htmlFor="cp-target">
          <NumberInput id="cp-target" value={target} onChange={setTarget} suffix="원" />
        </Field>
        <Field label="현재 누적 사용액" htmlFor="cp-current" hint={toNumber(target) > 0 ? `부족 ${formatWon(Math.max(0, toNumber(target) - toNumber(current)))}` : undefined}>
          <NumberInput id="cp-current" value={current} onChange={setCurrent} suffix="원" />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="실적 마감일" htmlFor="cp-deadline">
          <Input id="cp-deadline" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </Field>
        <Field label="혜택 지급일" htmlFor="cp-reward">
          <Input id="cp-reward" type="date" value={rewardDate} onChange={(e) => setRewardDate(e.target.value)} />
        </Field>
        <Field label="해지 권장일" htmlFor="cp-cancel">
          <Input id="cp-cancel" type="date" value={cancelAfter} onChange={(e) => setCancelAfter(e.target.value)} />
        </Field>
      </div>
      <Field label="상태" htmlFor="cp-status">
        <SegmentedControl label="상태" value={status} onChange={setStatus} options={CARD_STATUS_ORDER.map((s) => ({ value: s, label: CARD_STATUS_LABEL[s] }))} />
      </Field>
      <Field label="메모" htmlFor="cp-memo">
        <Input id="cp-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 자동이체는 실적 제외" />
      </Field>
      <Footer canSave={canSave} label={initial ? "저장" : "추가"} onDelete={initial ? () => del(initial.id, initial.cardName) : undefined} />
    </form>
  );
}

/* ───────── 기프티콘 ───────── */

function GifticonForm({ initial, onDone }: { initial?: Gifticon; onDone: () => void }) {
  const { upsert, today } = useLife();
  const del = useDelete("gifticons", onDone);
  const [brand, setBrand] = useState(initial?.brand ?? "");
  const [item, setItem] = useState(initial?.item ?? "");
  const [amount, setAmount] = useState<number | "">(initial?.amount ?? "");
  const [expiresAt, setExpiresAt] = useState(initial?.expiresAt ?? addDays(today, 30));
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [used, setUsed] = useState(initial?.used ?? false);
  const canSave = brand.trim().length > 0 && item.trim().length > 0 && !!expiresAt;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("gifticons", {
          id: initial?.id ?? uid(),
          brand: brand.trim(),
          item: item.trim(),
          amount: amount === "" ? undefined : toNumber(amount),
          expiresAt,
          memo: memo.trim() || undefined,
          used,
          usedAt: used ? (initial?.usedAt ?? today) : undefined,
        });
        toast.success(initial ? "기프티콘을 저장했어요" : "기프티콘을 등록했어요", { description: initial ? undefined : "만료 7일 전부터 홈에서 알려드려요." });
        onDone();
      }}
    >
      <div className="grid grid-cols-[8rem_minmax(0,1fr)] gap-3">
        <Field label="브랜드" htmlFor="gc-brand">
          <Input id="gc-brand" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder="스타벅스" autoFocus={!initial} />
        </Field>
        <Field label="상품명" htmlFor="gc-item">
          <Input id="gc-item" value={item} onChange={(e) => setItem(e.target.value)} placeholder="카페 아메리카노 T" />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="유효기간" htmlFor="gc-exp">
          <Input id="gc-exp" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </Field>
        <Field label="금액 (선택)" htmlFor="gc-amount">
          <NumberInput id="gc-amount" value={amount} onChange={setAmount} suffix="원" />
        </Field>
      </div>
      <Field label="메모" htmlFor="gc-memo">
        <Input id="gc-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="보낸 사람 등" />
      </Field>
      {initial ? (
        <SegmentedControl
          label="사용 여부"
          value={used ? "used" : "unused"}
          onChange={(v) => setUsed(v === "used")}
          options={[
            { value: "unused", label: "사용 전" },
            { value: "used", label: "사용 완료" },
          ]}
        />
      ) : null}
      <Footer canSave={canSave} label={initial ? "저장" : "등록"} onDelete={initial ? () => del(initial.id, `${initial.brand} ${initial.item}`) : undefined} />
    </form>
  );
}

/* ───────── 리뷰 · 응모 ───────── */

function RaffleForm({ initial, onDone }: { initial?: RaffleEvent; onDone: () => void }) {
  const { upsert, today } = useLife();
  const del = useDelete("raffles", onDone);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [enteredAt, setEnteredAt] = useState(initial?.enteredAt ?? today);
  const [announceAt, setAnnounceAt] = useState(initial?.announceAt ?? addDays(today, 7));
  const [link, setLink] = useState(initial?.link ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [result, setResult] = useState<RaffleResult>(initial?.result ?? "pending");
  const canSave = title.trim().length > 0 && !!enteredAt && !!announceAt && isUrl(link);
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        upsert("raffles", {
          id: initial?.id ?? uid(),
          title: title.trim(),
          enteredAt,
          announceAt,
          link: link.trim() || undefined,
          memo: memo.trim() || undefined,
          result,
        });
        toast.success(initial ? "응모 기록을 저장했어요" : "응모 이벤트를 추가했어요", { description: initial ? undefined : "발표 전날과 당일에 알려드려요." });
        onDone();
      }}
    >
      <Field label="이벤트명" htmlFor="rf-title">
        <Input id="rf-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 블로그 체험단 · 브런치 카페" autoFocus={!initial} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="참여일" htmlFor="rf-enter">
          <Input id="rf-enter" type="date" value={enteredAt} onChange={(e) => setEnteredAt(e.target.value)} />
        </Field>
        <Field label="당첨자 발표일" htmlFor="rf-ann">
          <Input id="rf-ann" type="date" value={announceAt} onChange={(e) => setAnnounceAt(e.target.value)} />
        </Field>
      </div>
      <Field label="확인 링크" htmlFor="rf-link">
        <Input id="rf-link" type="url" inputMode="url" value={link} aria-invalid={!isUrl(link) || undefined} onChange={(e) => setLink(e.target.value)} placeholder="https:// (선택)" />
      </Field>
      <Field label="메모" htmlFor="rf-memo">
        <Input id="rf-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 포토 리뷰 작성 완료" />
      </Field>
      <Field label="결과" htmlFor="rf-result">
        <SegmentedControl label="결과" value={result} onChange={setResult} options={(Object.keys(RAFFLE_RESULT_LABEL) as RaffleResult[]).map((r) => ({ value: r, label: RAFFLE_RESULT_LABEL[r] }))} />
      </Field>
      <Footer canSave={canSave} label={initial ? "저장" : "추가"} onDelete={initial ? () => del(initial.id, initial.title) : undefined} />
    </form>
  );
}

const TITLE: Record<BenefitTarget["type"], [string, string]> = {
  card: ["신용카드 이벤트 추가", "신용카드 이벤트 수정"],
  gift: ["기프티콘 등록", "기프티콘 수정"],
  raffle: ["리뷰 · 응모 이벤트 추가", "리뷰 · 응모 이벤트 수정"],
};

export function BenefitDialog({ target, onClose }: { target: BenefitTarget | null; onClose: () => void }) {
  const title = target ? TITLE[target.type][target.item ? 1 : 0] : "";
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </DialogHeader>
        {target?.type === "card" ? <CardPromoForm key={target.item?.id ?? "new"} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "gift" ? <GifticonForm key={target.item?.id ?? "new"} initial={target.item} onDone={onClose} /> : null}
        {target?.type === "raffle" ? <RaffleForm key={target.item?.id ?? "new"} initial={target.item} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
