"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, NumberInput, SegmentedControl, toNumber } from "@/components/form";
import { REWARD_KIND_LABEL, REWARD_KINDS_BY_GROUP } from "@/lib/constants";
import { useLife } from "@/lib/store";
import { uid } from "@/lib/utils";
import type { RewardGroup, RewardKind, RewardProgram } from "@/types";

const isUrl = (v: string) => v.trim() === "" || /^https?:\/\/\S+$/i.test(v.trim());

const DEFAULT_UNIT: Record<RewardKind, string> = { airline: "마일", hotel: "P", card: "P", shopping: "P" };
const PROGRESS_UNIT: Record<RewardKind, string> = { airline: "마일", hotel: "박", card: "원", shopping: "원" };
const NAME_PLACEHOLDER: Record<RewardKind, string> = {
  airline: "예: 아시아나 클럽",
  hotel: "예: 힐튼 아너스",
  card: "예: 마이신한포인트",
  shopping: "예: CJ ONE",
};

/**
 * 포인트 · 마일리지 · 멤버십 통합 폼 (RewardProgram).
 * 여행 탭(group=travel: 호텔·항공·카드)과 자산 탭(group=life: 쇼핑·카드)에서 함께 쓴다.
 */
function RewardForm({ initial, group, onDone }: { initial?: RewardProgram; group: RewardGroup; onDone: () => void }) {
  const { upsert, remove, restore, data } = useLife();
  const g = initial?.group ?? group;
  const kinds = REWARD_KINDS_BY_GROUP[g];
  const [kind, setKind] = useState<RewardKind>(initial?.kind ?? kinds[0]);
  const [name, setName] = useState(initial?.name ?? "");
  const [tier, setTier] = useState(initial?.tier ?? "");
  const [balance, setBalance] = useState<number | "">(initial?.balance ?? "");
  const [unit, setUnit] = useState(initial?.unit ?? DEFAULT_UNIT[kinds[0]]);
  const [progressLabel, setProgressLabel] = useState(initial?.progressLabel ?? "");
  const [progressCurrent, setProgressCurrent] = useState<number | "">(initial?.progressCurrent ?? "");
  const [progressTarget, setProgressTarget] = useState<number | "">(initial?.progressTarget ?? "");
  const [progressUnit, setProgressUnit] = useState(initial?.progressUnit ?? PROGRESS_UNIT[kinds[0]]);
  const [tierExpiresAt, setTierExpiresAt] = useState(initial?.tierExpiresAt ?? "");
  const [expiringAmount, setExpiringAmount] = useState<number | "">(initial?.expiringAmount ?? "");
  const [expiresAt, setExpiresAt] = useState(initial?.expiresAt ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const overExpire = expiringAmount !== "" && balance !== "" && toNumber(expiringAmount) > toNumber(balance);
  const canSave = name.trim().length > 0 && balance !== "" && unit.trim().length > 0 && isUrl(url) && !overExpire;
  const showTier = g === "travel" || kind === "shopping" || !!initial?.tier;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        const hasProgress = progressTarget !== "" && toNumber(progressTarget) > 0;
        const hasExpiring = expiringAmount !== "" && toNumber(expiringAmount) > 0 && !!expiresAt;
        upsert("rewards", {
          // 연동 정보(회원번호 · QR · 월렛 키 · 동기화 시각) · 추가 정보는 이 폼에 없는 칸이라 그대로 둔다
          ...initial,
          id: initial?.id ?? uid(),
          group: g,
          kind,
          name: name.trim(),
          tier: tier.trim() || undefined,
          balance: toNumber(balance),
          unit: unit.trim(),
          progressLabel: hasProgress ? progressLabel.trim() || "등급 실적" : undefined,
          progressCurrent: hasProgress ? toNumber(progressCurrent) : undefined,
          progressTarget: hasProgress ? toNumber(progressTarget) : undefined,
          progressUnit: hasProgress ? progressUnit.trim() : undefined,
          tierExpiresAt: tierExpiresAt || undefined,
          expiringAmount: hasExpiring ? toNumber(expiringAmount) : undefined,
          expiresAt: hasExpiring ? expiresAt : undefined,
          url: url.trim() || undefined,
        });
        toast.success(initial ? "정보를 저장했어요" : `'${name.trim()}'을(를) 추가했어요`);
        onDone();
      }}
    >
      <SegmentedControl
        label="종류"
        value={kind}
        onChange={(k) => {
          setKind(k);
          if (!initial) {
            setUnit(DEFAULT_UNIT[k]);
            setProgressUnit(PROGRESS_UNIT[k]);
          }
        }}
        options={kinds.map((k) => ({ value: k, label: REWARD_KIND_LABEL[k] }))}
      />
      <div className="grid grid-cols-2 gap-3">
        <Field label="프로그램명" htmlFor="rw-name" className={showTier ? undefined : "col-span-2"}>
          <Input id="rw-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={NAME_PLACEHOLDER[kind]} autoFocus={!initial} />
        </Field>
        {showTier ? (
          <Field label="현재 등급" htmlFor="rw-tier">
            <Input id="rw-tier" value={tier} onChange={(e) => setTier(e.target.value)} placeholder="예: 골드 (선택)" />
          </Field>
        ) : null}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
        <Field label="보유량" htmlFor="rw-bal">
          <NumberInput id="rw-bal" value={balance} onChange={setBalance} />
        </Field>
        <Field label="단위" htmlFor="rw-unit">
          <Input id="rw-unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
        </Field>
      </div>

      {showTier ? (
        <fieldset className="space-y-3 rounded-xl border border-line p-3">
          <legend className="px-1 text-[13px] font-medium text-ink-2">등급 유지 · 승급 실적 (선택)</legend>
          <Field label="실적 이름" htmlFor="rw-plabel">
            <Input id="rw-plabel" value={progressLabel} onChange={(e) => setProgressLabel(e.target.value)} placeholder="예: 다이아몬드 유지" />
          </Field>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_5rem] gap-2">
            <Field label="현재" htmlFor="rw-pcur">
              <NumberInput id="rw-pcur" value={progressCurrent} onChange={setProgressCurrent} />
            </Field>
            <Field label="목표" htmlFor="rw-ptar">
              <NumberInput id="rw-ptar" value={progressTarget} onChange={setProgressTarget} />
            </Field>
            <Field label="단위" htmlFor="rw-punit">
              <Input id="rw-punit" value={progressUnit} onChange={(e) => setProgressUnit(e.target.value)} />
            </Field>
          </div>
          <Field label="등급 만료일" htmlFor="rw-tierexp">
            <Input id="rw-tierexp" type="date" value={tierExpiresAt} onChange={(e) => setTierExpiresAt(e.target.value)} />
          </Field>
        </fieldset>
      ) : null}

      <div className="grid grid-cols-2 gap-3">
        <Field label="소멸 예정량" htmlFor="rw-expamt">
          <NumberInput id="rw-expamt" value={expiringAmount} onChange={setExpiringAmount} suffix={unit} />
        </Field>
        <Field label="소멸 예정일" htmlFor="rw-expat">
          <Input id="rw-expat" type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </Field>
      </div>
      {overExpire ? (
        <p className="-mt-2 text-[13px] text-bad">소멸 예정량이 보유량보다 많아요.</p>
      ) : (
        <p className="-mt-2 text-[13px] text-ink-3">
          소멸일이 {g === "travel" ? "60" : "30"}일 안으로 들어오면 홈 제안함에서 알려드려요.
        </p>
      )}
      <Field label="사용 · 관리 페이지 URL" htmlFor="rw-url">
        <Input id="rw-url" type="url" inputMode="url" value={url} aria-invalid={!isUrl(url) || undefined} onChange={(e) => setUrl(e.target.value)} placeholder="https:// (선택)" />
      </Field>
      <DialogFooter className="sm:justify-between">
        {initial ? (
          <Button
            type="button"
            variant="ghost"
            className="text-bad hover:text-bad"
            onClick={() => {
              const index = data.rewards.findIndex((x) => x.id === initial.id);
              const removed = remove("rewards", initial.id);
              toast(`'${initial.name}'을(를) 삭제했어요`, {
                action: removed ? { label: "되돌리기", onClick: () => restore("rewards", removed, index) } : undefined,
              });
              onDone();
            }}
          >
            <Trash2 strokeWidth={1.75} />
            삭제
          </Button>
        ) : (
          <span />
        )}
        <Button type="submit" disabled={!canSave} className="sm:min-w-28">
          {initial ? "저장" : "추가"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function RewardDialog({
  target,
  onClose,
}: {
  target: { group: RewardGroup; item?: RewardProgram } | null;
  onClose: () => void;
}) {
  const title = target?.item ? "포인트 · 멤버십 수정" : target?.group === "travel" ? "멤버십 · 마일리지 추가" : "포인트 · 멤버십 추가";
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">{title}</DialogDescription>
        </DialogHeader>
        {target ? <RewardForm key={target.item?.id ?? `new-${target.group}`} initial={target.item} group={target.group} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
