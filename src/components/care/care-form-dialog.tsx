"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, NumberInput, SelectField, toNumber } from "@/components/form";
import { CARE_CATEGORY_LABEL } from "@/lib/constants";
import { useLife } from "@/lib/store";
import { uid } from "@/lib/utils";
import type { CareCategory, CareItem } from "@/types";

const CATEGORY_OPTIONS = (Object.keys(CARE_CATEGORY_LABEL) as CareCategory[]).map((v) => ({
  value: v,
  label: CARE_CATEGORY_LABEL[v],
}));

const INTERVAL_PRESETS = [7, 14, 30, 90, 180, 365];

function isValidUrl(v: string) {
  if (!v) return true;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function CareForm({
  initial,
  defaultCategory,
  onDone,
}: {
  initial?: CareItem;
  defaultCategory: CareCategory;
  onDone: () => void;
}) {
  const { upsert, remove, restore, today, data } = useLife();
  const [name, setName] = useState(initial?.name ?? "");
  const [category, setCategory] = useState<CareCategory>(initial?.category ?? defaultCategory);
  const [intervalDays, setIntervalDays] = useState<number | "">(initial?.intervalDays ?? 30);
  const [lastDoneAt, setLastDoneAt] = useState(initial?.lastDoneAt ?? today);
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [placeName, setPlaceName] = useState(initial?.action.placeName ?? "");
  const [bookingUrl, setBookingUrl] = useState(initial?.action.bookingUrl ?? "");
  const [kakaoUrl, setKakaoUrl] = useState(initial?.action.kakaoUrl ?? "");
  const [phone, setPhone] = useState(initial?.action.phone ?? "");
  const [preferredTime, setPreferredTime] = useState(initial?.action.preferredTime ?? "");
  const [bookingMessage, setBookingMessage] = useState(initial?.action.bookingMessage ?? "");

  const urlError = !isValidUrl(bookingUrl.trim()) || !isValidUrl(kakaoUrl.trim());
  const canSave = name.trim().length > 0 && toNumber(intervalDays) > 0 && !!lastDoneAt && lastDoneAt <= today && !urlError;

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    const t = (s: string) => s.trim() || undefined;
    const history = initial
      ? [lastDoneAt, ...initial.history.filter((h) => h !== lastDoneAt && h < lastDoneAt)]
      : [lastDoneAt];
    const item: CareItem = {
      id: initial?.id ?? uid(),
      name: name.trim(),
      category,
      intervalDays: toNumber(intervalDays),
      lastDoneAt,
      history: history.slice(0, 24),
      memo: t(memo),
      action: {
        placeName: t(placeName),
        bookingUrl: t(bookingUrl),
        kakaoUrl: t(kakaoUrl),
        phone: t(phone),
        preferredTime: t(preferredTime),
        bookingMessage: t(bookingMessage),
      },
    };
    upsert("careItems", item);
    toast.success(initial ? "변경사항을 저장했어요" : `'${item.name}' 주기를 추가했어요`);
    onDone();
  };

  const onDelete = () => {
    if (!initial) return;
    const index = data.careItems.findIndex((c) => c.id === initial.id);
    const removed = remove("careItems", initial.id);
    toast(`'${initial.name}'을(를) 삭제했어요`, {
      action: removed ? { label: "되돌리기", onClick: () => restore("careItems", removed, index) } : undefined,
    });
    onDone();
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label="항목 이름" htmlFor="care-name">
        <Input id="care-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 머리 커트" autoFocus={!initial} />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="카테고리" htmlFor="care-cat">
          <SelectField id="care-cat" value={category} onChange={setCategory} options={CATEGORY_OPTIONS} />
        </Field>
        <Field label="마지막 실행일" htmlFor="care-last">
          <Input id="care-last" type="date" max={today} value={lastDoneAt} onChange={(e) => setLastDoneAt(e.target.value)} />
        </Field>
      </div>
      <Field label="권장 주기" htmlFor="care-interval">
        <NumberInput id="care-interval" value={intervalDays} onChange={setIntervalDays} suffix="일" />
        <div className="flex flex-wrap gap-1.5 pt-1">
          {INTERVAL_PRESETS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setIntervalDays(d)}
              className="h-11 rounded-lg border border-line px-3 text-[13px] text-ink-2 tabular-nums transition-transform active:scale-[0.98] data-[on=true]:border-ink data-[on=true]:text-ink"
              data-on={intervalDays === d}
            >
              {d >= 365 ? "1년" : d >= 30 && d % 30 === 0 ? `${d / 30}개월` : `${d}일`}
            </button>
          ))}
        </div>
      </Field>
      <Field label="메모" htmlFor="care-memo">
        <Input id="care-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="선택" />
      </Field>

      <div className="space-y-4 rounded-xl border border-line bg-surface-2/50 p-4">
        <div>
          <p className="text-[14px] font-semibold text-ink">AI 실행 정보</p>
          <p className="mt-0.5 text-[13px] text-ink-3">AI 제안함의 [실행하기]가 이 정보로 예약 문구를 복사하고 링크를 열어요.</p>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="장소 이름" htmlFor="care-place">
            <Input id="care-place" value={placeName} onChange={(e) => setPlaceName(e.target.value)} placeholder="예: 연남 단골 미용실" />
          </Field>
          <Field label="선호 시간대" htmlFor="care-time" hint="요일·평일·주말을 적으면 날짜를 추천해요">
            <Input id="care-time" value={preferredTime} onChange={(e) => setPreferredTime(e.target.value)} placeholder="예: 토요일 오후 2시" />
          </Field>
        </div>
        <Field label="예약 URL" htmlFor="care-url">
          <Input id="care-url" type="url" inputMode="url" value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)} placeholder="https://" aria-invalid={!isValidUrl(bookingUrl.trim())} />
        </Field>
        <Field label="카카오톡 채널 URL" htmlFor="care-kakao">
          <Input id="care-kakao" type="url" inputMode="url" value={kakaoUrl} onChange={(e) => setKakaoUrl(e.target.value)} placeholder="https://pf.kakao.com/..." aria-invalid={!isValidUrl(kakaoUrl.trim())} />
        </Field>
        <Field label="전화번호" htmlFor="care-phone">
          <Input id="care-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="02-000-0000" />
        </Field>
        <Field label="예약 기본 문구" htmlFor="care-msg" hint="{date}, {time}, {place}는 추천 일정으로 자동 치환돼요">
          <Textarea id="care-msg" value={bookingMessage} onChange={(e) => setBookingMessage(e.target.value)} placeholder="안녕하세요! {date} {time}쯤 예약 가능할까요?" />
        </Field>
      </div>

      {urlError ? <p className="text-[13px] text-bad">URL은 https:// 로 시작하는 주소로 입력해주세요.</p> : null}

      <DialogFooter className="sm:justify-between">
        {initial ? (
          <Button type="button" variant="ghost" className="text-bad hover:text-bad" onClick={onDelete}>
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

export function CareFormDialog({
  open,
  onOpenChange,
  item,
  defaultCategory = "personal",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  item?: CareItem;
  defaultCategory?: CareCategory;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{item ? "주기 항목 수정" : "주기 항목 추가"}</DialogTitle>
          <DialogDescription>권장 주기를 넘기기 전에 AI가 먼저 알려드려요.</DialogDescription>
        </DialogHeader>
        {open ? (
          <CareForm key={item?.id ?? "new"} initial={item} defaultCategory={defaultCategory} onDone={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
