"use client";

import { useState } from "react";
import { DetailButton } from "@/components/item-details";
import {
  BedDouble,
  CalendarRange,
  Car,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Copy,
  History,
  ListChecks,
  MapPin,
  Pencil,
  Plane,
  Plus,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Card, CardTitle, EmptyState, Page, PageHeader, PageSkeleton, Pill, ProgressBar } from "@/components/common";
import { BookingDialog, TripDialog, type BookingType } from "@/components/travel/travel-forms";
import { RewardDialog } from "@/components/reward-form";
import { RewardSection } from "@/components/reward-section";
import { tripSummaryText } from "@/lib/ai/briefing";
import { copyToClipboard } from "@/lib/actions";
import { pastTrips, tripLength, tripNights, tripsByYear, upcomingTrips } from "@/lib/domain";
import { dDay, diffDays, formatMD, formatShort, weekday } from "@/lib/date";
import { useLife } from "@/lib/store";
import { cn, formatWon, formatWonCompact, uid } from "@/lib/utils";
import type { RewardProgram, Trip } from "@/types";
import { formatExtraValue, type Extras } from "@/lib/extras";
import { keepParens } from "@/lib/text";

/* ───────── 공용 ───────── */

async function copyWithToast(text: string, label: string) {
  const ok = await copyToClipboard(text);
  if (ok) toast.success(`${label}을(를) 복사했어요`, { description: text.length > 40 ? undefined : text });
  else toast.error("복사하지 못했어요. 길게 눌러 직접 복사해주세요.");
}

/** 예약번호 원터치 복사 칩 */
function CopyCode({ code, label }: { code: string; label: string }) {
  return (
    <button
      type="button"
      onClick={() => copyWithToast(code, label)}
      aria-label={`${label} ${code} 복사`}
      className="inline-flex h-11 max-w-full items-center gap-1.5 rounded-lg border border-line bg-surface-2/60 px-3 font-mono text-[13px] font-semibold tracking-wide text-ink tabular-nums transition-transform hover:border-ink-3/40 active:scale-[0.98]"
    >
      <span className="truncate">{code}</span>
      <Copy strokeWidth={1.75} className="size-3.5 shrink-0 text-ink-3" />
    </button>
  );
}

function dateRange(start: string, end: string) {
  return start === end ? `${formatShort(start)} (${weekday(start)})` : `${formatShort(start)} (${weekday(start)}) – ${formatShort(end)} (${weekday(end)})`;
}

/* ───────── 2. 예정된 여행 ───────── */

function TripCard({ trip, onOpen }: { trip: Trip; onOpen: () => void }) {
  const { today } = useLife();
  const ongoing = trip.startDate <= today;
  const days = diffDays(today, trip.startDate);
  const done = trip.checklist.filter((c) => c.done).length;
  const counts = [
    trip.flights.length ? `항공 ${trip.flights.length}` : "",
    trip.stays.length ? `숙소 ${trip.stays.length}` : "",
    trip.cars.length ? `렌터카 ${trip.cars.length}` : "",
  ].filter(Boolean);
  return (
    <li className="min-w-0">
      <button
        type="button"
        onClick={onOpen}
        className="flex h-full w-full items-stretch gap-4 rounded-xl card-soft p-4 text-left transition-transform hover:border-ink-3/30 active:scale-[0.98]"
      >
        <span
          className={cn(
            "flex w-[72px] shrink-0 flex-col items-center justify-center rounded-xl text-center",
            ongoing ? "bg-good-soft text-good" : days <= 14 ? "bg-brand-soft text-brand" : "bg-surface-2 text-ink",
          )}
        >
          <span className="text-[18px] leading-none font-bold tracking-tight tabular-nums">{ongoing ? "여행 중" : dDay(trip.startDate, today)}</span>
          <span className="mt-1 text-[12px] font-medium text-ink-3 tabular-nums">{tripLength(trip)}</span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-bold text-ink">{trip.title}</span>
          <span className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-3">
            <MapPin strokeWidth={1.75} className="size-3.5 shrink-0" />
            <span className="truncate">{trip.destination}</span>
          </span>
          <span className="mt-0.5 block text-[13px] text-ink-2 tabular-nums">{dateRange(trip.startDate, trip.endDate)}</span>
          <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {counts.map((c) => (
              <Pill key={c} className="h-5 px-1.5 text-[11px]">
                {c}
              </Pill>
            ))}
            {trip.checklist.length ? (
              <span className={cn("text-[12px] tabular-nums", done === trip.checklist.length ? "text-good" : "text-ink-3")}>
                준비 {done}/{trip.checklist.length}
              </span>
            ) : null}
          </span>
        </span>
        <ChevronRight strokeWidth={1.75} className="size-4 shrink-0 self-center text-ink-3" />
      </button>
    </li>
  );
}

function UpcomingSection({ onOpen, onAdd }: { onOpen: (id: string) => void; onAdd: () => void }) {
  const { data, today } = useLife();
  const list = upcomingTrips(data.trips, today);
  return (
    <Card>
      <CardTitle
        icon={Plane}
        title="예정된 여행"
        meta={`${list.length}건`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={onAdd}>
            <Plus strokeWidth={1.75} />
            새 여행
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState
          icon={Plane}
          title="예정된 여행이 없어요"
          description="항공·숙소·렌터카 예약번호를 한곳에 모아두면 출발 전 AI 제안함이 준비물을 챙겨드려요."
          action={
            <Button variant="secondary" onClick={onAdd}>
              <Plus strokeWidth={1.75} />
              여행 추가
            </Button>
          }
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {list.map((t) => (
            <TripCard key={t.id} trip={t} onOpen={() => onOpen(t.id)} />
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ───────── 상세 드로어 ───────── */

function SheetSection({
  icon: Icon,
  title,
  onAdd,
  children,
  empty,
}: {
  icon: LucideIcon;
  title: string;
  onAdd: () => void;
  children: React.ReactNode;
  empty: boolean;
}) {
  return (
    <section className="border-t border-line px-5 py-4">
      <div className="mb-2 flex min-h-11 items-center justify-between">
        <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
          <Icon strokeWidth={1.75} className="size-[18px] text-ink-3" />
          {title}
        </h3>
        <Button variant="ghost" size="sm" className="text-ink-3" onClick={onAdd} aria-label={`${title} 추가`}>
          <Plus strokeWidth={1.75} />
          추가
        </Button>
      </div>
      {empty ? <p className="pb-1 text-[13px] text-ink-3">아직 등록된 {title}이(가) 없어요.</p> : children}
    </section>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" aria-label={`${label} 삭제`} className="-mr-2 shrink-0 text-ink-3 hover:text-bad" onClick={onClick}>
      <Trash2 strokeWidth={1.75} className="size-4" />
    </Button>
  );
}

/* ───────── 예약 카드: 핵심만 바깥에, 예약번호 · 세부는 눌러서 ───────── */

const ROOM_KEY = /객실|룸|room/i;

/** 추가 정보 중 객실 타입 (숙소 카드 바깥에 보인다) */
function roomOf(extras: Extras | undefined) {
  const key = extras ? Object.keys(extras).find((k) => ROOM_KEY.test(k)) : undefined;
  return key && extras ? { key, value: extras[key] } : undefined;
}

function BookingCard({ summary, children }: { summary: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-xl bg-surface-2/60">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 w-full items-start gap-2 p-3 text-left transition-transform active:scale-[0.99]"
      >
        <div className="min-w-0 flex-1">{summary}</div>
        <ChevronDown strokeWidth={1.75} aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-ink-3 transition-transform", open && "rotate-180")} />
        <span className="sr-only">{open ? "접기" : "예약번호 · 자세히 보기"}</span>
      </button>
      {open ? <div className="border-t border-line px-3 pt-1.5 pb-1">{children}</div> : null}
    </li>
  );
}

/** 세부 한 줄. stack: 긴 글(메모)은 라벨 아래에 전체 폭으로 */
function DetailRow({ label, children, stack = false }: { label: string; children: React.ReactNode; stack?: boolean }) {
  if (stack)
    return (
      <div className="py-1.5 text-[13px]">
        <p className="text-ink-3">{label}</p>
        <div className="mt-0.5 text-ink tabular-nums">{children}</div>
      </div>
    );
  return (
    <div className="flex min-h-9 items-center gap-3 text-[13px]">
      <span className="w-16 shrink-0 text-ink-3">{label}</span>
      <div className="min-w-0 flex-1 py-1 text-ink tabular-nums">{children}</div>
    </div>
  );
}

function ExtrasRows({ extras, skip, today }: { extras: Extras | undefined; skip?: string; today: string }) {
  const rows = Object.entries(extras ?? {}).filter(([k]) => k !== skip);
  return rows.map(([k, v]) => (
    <DetailRow key={k} label={k}>
      {keepParens(formatExtraValue(v, today))}
    </DetailRow>
  ));
}

function FreeCancel({ until, today }: { until: string; today: string }) {
  const left = diffDays(today, until);
  if (left < 0) return <p className="mt-0.5 text-[12px] text-ink-3 tabular-nums">무료 취소 기간 지남 · {formatShort(until)}까지였어요</p>;
  return (
    <p className={cn("mt-0.5 text-[12px] tabular-nums", left <= 3 ? "font-semibold text-warn" : "text-ink-3")}>
      무료 취소 {formatShort(until)} ({weekday(until)})까지 · {left === 0 ? "오늘 마감" : dDay(until, today)}
    </p>
  );
}

function DeleteButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="flex justify-end pt-1">
      <Button variant="ghost" size="sm" className="text-ink-3 hover:text-bad" onClick={onClick} aria-label={`${label} 삭제`}>
        <Trash2 strokeWidth={1.75} />
        삭제
      </Button>
    </div>
  );
}

function TripDetailSheet({
  tripId,
  onClose,
  onEdit,
  onAddBooking,
}: {
  tripId: string | null;
  onClose: () => void;
  onEdit: (t: Trip) => void;
  onAddBooking: (t: Trip, type: BookingType) => void;
}) {
  const { data, today, patch } = useLife();
  const [newItem, setNewItem] = useState("");
  const trip = tripId ? data.trips.find((t) => t.id === tripId) : undefined;

  const removeFrom = <K extends "flights" | "stays" | "cars" | "plans" | "checklist">(key: K, id: string, label: string) => {
    if (!trip) return;
    const before = trip[key];
    patch("trips", trip.id, (t) => ({ ...t, [key]: (t[key] as { id: string }[]).filter((x) => x.id !== id) }));
    toast(`${label}을(를) 삭제했어요`, {
      action: { label: "되돌리기", onClick: () => patch("trips", trip.id, (t) => ({ ...t, [key]: before })) },
    });
  };

  const days = trip ? diffDays(today, trip.startDate) : 0;
  const planDays = trip
    ? [...new Set(trip.plans.map((p) => p.date))].sort().map((date) => ({ date, items: trip.plans.filter((p) => p.date === date) }))
    : [];
  const done = trip ? trip.checklist.filter((c) => c.done).length : 0;

  return (
    <Sheet open={!!trip} onOpenChange={(o) => !o && onClose()}>
      <SheetContent aria-describedby="trip-sheet-desc">
        {trip ? (
          <>
            <header className="shrink-0 px-5 pt-4 pb-4 md:pt-6">
              <p className="text-[13px] font-semibold text-brand tabular-nums">
                {trip.startDate <= today ? (trip.endDate >= today ? "여행 중" : "다녀온 여행") : dDay(trip.startDate, today)}
                <span className="ml-1.5 font-medium text-ink-3">{tripLength(trip)}</span>
              </p>
              <SheetTitle className="mt-1 pr-10 text-[20px] leading-tight font-bold tracking-tight text-ink">{trip.title}</SheetTitle>
              <SheetDescription id="trip-sheet-desc" className="mt-1 text-[13px] text-ink-3 tabular-nums">
                {trip.destination} · {dateRange(trip.startDate, trip.endDate)}
                {trip.companions ? ` · ${trip.companions}` : ""}
              </SheetDescription>
              {trip.budget ? <p className="mt-1 text-[13px] text-ink-3 tabular-nums">예정 경비 {formatWon(trip.budget)}</p> : null}
              <DetailButton entity="trips" item={trip} />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button variant="default" onClick={() => copyWithToast(tripSummaryText(trip), "예약번호 요약")}>
                  <ClipboardList strokeWidth={1.75} />
                  예약 요약 복사
                </Button>
                <Button variant="secondary" onClick={() => onEdit(trip)}>
                  <Pencil strokeWidth={1.75} />
                  기본 정보 수정
                </Button>
              </div>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto pb-[calc(env(safe-area-inset-bottom)+16px)]">
              <SheetSection icon={Plane} title="항공편" empty={!trip.flights.length} onAdd={() => onAddBooking(trip, "flight")}>
                <ul className="space-y-2">
                  {[...trip.flights]
                    .sort((x, y) => (x.date + (x.departTime ?? "")).localeCompare(y.date + (y.departTime ?? "")))
                    .map((f) => (
                      <BookingCard
                        key={f.id}
                        summary={
                          <>
                            <p className="text-[13px] text-ink-3 tabular-nums">
                              {formatShort(f.date)} ({weekday(f.date)}) · {f.airline} <span className="font-semibold text-ink-2">{f.flightNo}</span>
                            </p>
                            <div className="mt-1 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                              <div className="min-w-0">
                                <p className="text-[18px] font-bold text-ink tabular-nums">{f.departTime ?? "--:--"}</p>
                                <p className="truncate text-[13px] text-ink-2">{f.from}</p>
                              </div>
                              <Plane strokeWidth={1.75} className="size-4 text-ink-3" />
                              <div className="min-w-0 text-right">
                                <p className="text-[18px] font-bold text-ink tabular-nums">{f.arriveTime ?? "--:--"}</p>
                                <p className="truncate text-[13px] text-ink-2">{f.to}</p>
                              </div>
                            </div>
                          </>
                        }
                      >
                        {f.pnr ? (
                          <DetailRow label="예약번호">
                            <CopyCode code={f.pnr} label="항공 예약번호" />
                          </DetailRow>
                        ) : null}
                        <ExtrasRows extras={f.extras} today={today} />
                        <DeleteButton label={`${f.flightNo || f.airline} 항공편`} onClick={() => removeFrom("flights", f.id, `${f.flightNo || f.airline} 항공편`)} />
                      </BookingCard>
                    ))}
                </ul>
              </SheetSection>

              <SheetSection icon={BedDouble} title="숙소" empty={!trip.stays.length} onAdd={() => onAddBooking(trip, "stay")}>
                <ul className="space-y-2">
                  {[...trip.stays]
                    .sort((x, y) => x.checkIn.localeCompare(y.checkIn))
                    .map((s) => {
                      const room = roomOf(s.extras);
                      return (
                        <BookingCard
                          key={s.id}
                          summary={
                            <>
                              <p className="text-[15px] font-semibold text-ink">{keepParens(s.name)}</p>
                              <p className="mt-0.5 text-[13px] text-ink-2 tabular-nums">
                                {dateRange(s.checkIn, s.checkOut)} · {tripNights({ startDate: s.checkIn, endDate: s.checkOut })}박
                              </p>
                              {room ? <p className="mt-0.5 text-[13px] text-ink-2">{keepParens(room.value)}</p> : null}
                              {s.freeCancelUntil ? <FreeCancel until={s.freeCancelUntil} today={today} /> : null}
                            </>
                          }
                        >
                          {s.confirmations.length ? (
                            <DetailRow label="확인번호">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {s.confirmations.map((code) => (
                                  <CopyCode key={code} code={code} label="숙소 확인번호" />
                                ))}
                                {s.confirmations.length > 1 ? (
                                  <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => copyWithToast(s.confirmations.join(", "), "확인번호 전체")}>
                                    모두 복사
                                  </Button>
                                ) : null}
                              </div>
                            </DetailRow>
                          ) : null}
                          <DetailRow label="결제">
                            <button
                              type="button"
                              onClick={() => patch("trips", trip.id, (t) => ({ ...t, stays: t.stays.map((x) => (x.id === s.id ? { ...x, paid: !x.paid } : x)) }))}
                              className="-my-1 inline-flex min-h-11 items-center gap-1.5 text-[13px] transition-transform active:scale-[0.98]"
                              aria-label={`${s.name} 결제 상태 바꾸기`}
                            >
                              <span className={cn("font-semibold", s.paid ? "text-good" : "text-warn")}>{s.paid ? "결제 완료" : "현장 결제"}</span>
                              <span className="text-ink-3">· 바꾸기</span>
                            </button>
                          </DetailRow>
                          {s.note ? <DetailRow label="메모" stack>{keepParens(s.note)}</DetailRow> : null}
                          <ExtrasRows extras={s.extras} skip={room?.key} today={today} />
                          <DeleteButton label={s.name} onClick={() => removeFrom("stays", s.id, s.name)} />
                        </BookingCard>
                      );
                    })}
                </ul>
              </SheetSection>

              <SheetSection icon={Car} title="렌터카" empty={!trip.cars.length} onAdd={() => onAddBooking(trip, "car")}>
                <ul className="space-y-2">
                  {[...trip.cars]
                    .sort((x, y) => (x.pickupDate + (x.pickupTime ?? "")).localeCompare(y.pickupDate + (y.pickupTime ?? "")))
                    .map((c) => (
                      <BookingCard
                        key={c.id}
                        summary={
                          <>
                            <p className="text-[15px] font-semibold text-ink">{keepParens(c.company)}</p>
                            <p className="mt-0.5 text-[13px] text-ink-2 tabular-nums">
                              픽업 {formatShort(c.pickupDate)} ({weekday(c.pickupDate)}){c.pickupTime ? ` ${c.pickupTime}` : ""} → 반납 {formatShort(c.returnDate)} ({weekday(c.returnDate)})
                              {c.returnTime ? ` ${c.returnTime}` : ""}
                            </p>
                            {c.place ? <p className="mt-0.5 text-[13px] text-ink-3">{keepParens(c.place)}</p> : null}
                          </>
                        }
                      >
                        {c.reservationNo ? (
                          <DetailRow label="예약번호">
                            <CopyCode code={c.reservationNo} label="렌터카 예약번호" />
                          </DetailRow>
                        ) : null}
                        {c.note ? <DetailRow label="메모" stack>{keepParens(c.note)}</DetailRow> : null}
                        <ExtrasRows extras={c.extras} today={today} />
                        <DeleteButton label={c.company} onClick={() => removeFrom("cars", c.id, c.company)} />
                      </BookingCard>
                    ))}
                </ul>
              </SheetSection>

              <SheetSection icon={CalendarRange} title="핵심 일정" empty={!trip.plans.length} onAdd={() => onAddBooking(trip, "plan")}>
                <ol className="space-y-3">
                  {planDays.map(({ date, items }) => (
                    <li key={date}>
                      <p className="mb-1 text-[12px] font-semibold text-ink-3 tabular-nums">
                        Day {diffDays(trip.startDate, date) + 1} · {formatMD(date)}
                      </p>
                      <ul className="divide-y divide-line">
                        {items.map((p) => (
                          <li key={p.id} className="flex min-h-11 items-center gap-3">
                            <span className="w-12 shrink-0 text-[13px] font-semibold text-ink-2 tabular-nums">{p.time ?? "종일"}</span>
                            <span className="min-w-0 flex-1 text-[14px] text-ink">{p.title}</span>
                            <RemoveButton label={p.title} onClick={() => removeFrom("plans", p.id, p.title)} />
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              </SheetSection>

              <section className="border-t border-line px-5 py-4">
                <div className="mb-2 flex min-h-11 items-center justify-between">
                  <h3 className="flex items-center gap-2 text-[14px] font-bold text-ink">
                    <ListChecks strokeWidth={1.75} className="size-[18px] text-ink-3" />
                    준비물 체크리스트
                  </h3>
                  <span className="text-[13px] text-ink-3 tabular-nums">
                    {done}/{trip.checklist.length}
                  </span>
                </div>
                {trip.checklist.length ? <ProgressBar value={done / trip.checklist.length} tone={done === trip.checklist.length ? "good" : "brand"} className="mb-2" label="준비 진행률" /> : null}
                <ul>
                  {trip.checklist.map((c) => (
                    <li key={c.id} className="flex items-center gap-1">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={c.done}
                        onClick={() => patch("trips", trip.id, (t) => ({ ...t, checklist: t.checklist.map((x) => (x.id === c.id ? { ...x, done: !x.done } : x)) }))}
                        className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left transition-transform active:scale-[0.98]"
                      >
                        <span
                          className={cn(
                            "flex size-5 shrink-0 items-center justify-center rounded-md border-[1.5px] transition-colors",
                            c.done ? "border-good bg-good text-white" : "border-input",
                          )}
                        >
                          {c.done ? <Check strokeWidth={2.5} className="size-3.5" /> : null}
                        </span>
                        <span className={cn("text-[14px]", c.done ? "text-ink-3 line-through" : "text-ink")}>{c.text}</span>
                      </button>
                      <RemoveButton label={c.text} onClick={() => removeFrom("checklist", c.id, c.text)} />
                    </li>
                  ))}
                </ul>
                <form
                  className="mt-2 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = newItem.trim();
                    if (!text) return;
                    patch("trips", trip.id, (t) => ({ ...t, checklist: [...t.checklist, { id: uid(), text, done: false }] }));
                    setNewItem("");
                  }}
                >
                  <Input value={newItem} onChange={(e) => setNewItem(e.target.value)} placeholder="준비물 추가 (예: 여권)" aria-label="준비물 추가" />
                  <Button type="submit" variant="secondary" disabled={!newItem.trim()}>
                    추가
                  </Button>
                </form>
                {days > 0 && days <= 14 ? (
                  <p className="mt-3 text-[12px] text-ink-3">출발 14일 전부터 남은 준비물을 홈 AI 제안함에서 알려드려요.</p>
                ) : null}
              </section>
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/* ───────── 3. 과거 여행 아카이브 ───────── */

function PastSection({ onEdit, onAdd }: { onEdit: (t: Trip) => void; onAdd: () => void }) {
  const { data, today } = useLife();
  const past = pastTrips(data.trips, today);
  const years = tripsByYear(past);
  return (
    <Card>
      <CardTitle
        icon={History}
        title="과거 여행 아카이브"
        meta={`${past.length}회`}
        action={
          <Button variant="ghost" size="sm" className="text-ink-3" onClick={onAdd}>
            <Plus strokeWidth={1.75} />
            기록
          </Button>
        }
      />
      {past.length === 0 ? (
        <EmptyState icon={History} title="아직 다녀온 여행 기록이 없어요" description="여행이 끝나면 자동으로 이곳에 쌓여요." className="py-6" />
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {years.map((y) => (
              <li key={y.year} className="min-w-0 rounded-xl bg-surface-2 p-3">
                <p className="text-[13px] text-ink-3 tabular-nums">{y.year}년</p>
                <p className="mt-0.5 text-[16px] font-bold text-ink tabular-nums">
                  {y.count}회<span className="ml-1 text-[13px] font-medium text-ink-3">· {y.nights}박</span>
                </p>
                <p className="truncate text-[13px] text-ink-3 tabular-nums">{y.cost ? `경비 ${formatWonCompact(y.cost)}` : "경비 기록 없음"}</p>
              </li>
            ))}
          </ul>
          <div className="mt-4 space-y-4">
            {years.map((y) => (
              <div key={y.year}>
                <h3 className="mb-1 text-[13px] font-semibold text-ink-3 tabular-nums">{y.year}</h3>
                <ul className="divide-y divide-line">
                  {y.trips.map((t) => (
                    <li key={t.id}>
                      <button
                        type="button"
                        onClick={() => onEdit(t)}
                        className="grid min-h-14 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-2 text-left transition-transform active:scale-[0.98] md:grid-cols-[minmax(0,14rem)_9.5rem_minmax(0,1fr)_7rem]"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-semibold text-ink">{t.title}</span>
                          <span className="block truncate text-[12px] text-ink-3">{t.destination}</span>
                        </span>
                        <span className="text-right text-[13px] text-ink-2 tabular-nums md:text-left">
                          {formatShort(t.startDate)}–{formatShort(t.endDate)}
                          <span className="ml-1 text-ink-3">· {tripNights(t)}박</span>
                        </span>
                        <span className="col-span-1 mt-0.5 truncate text-[13px] text-ink-3 md:mt-0">{t.memo ?? ""}</span>
                        <span className="mt-0.5 text-right text-[13px] font-semibold text-ink tabular-nums md:mt-0">
                          {t.totalCost ? formatWon(t.totalCost) : "-"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

/* ───────── 페이지 ───────── */

export function TravelView() {
  const { ready, data, today } = useLife();
  const [openTrip, setOpenTrip] = useState<string | null>(null);
  const [tripForm, setTripForm] = useState<{ item?: Trip; past?: boolean } | null>(null);
  const [booking, setBooking] = useState<{ trip: Trip; type: BookingType } | null>(null);
  const [rewardForm, setRewardForm] = useState<{ group: "travel"; item?: RewardProgram } | null>(null);

  if (!ready) return <PageSkeleton title="여행" />;

  const next = upcomingTrips(data.trips, today)[0];

  return (
    <Page>
      <PageHeader
        title="여행"
        subtitle={next ? (next.startDate <= today ? "지금 여행 중이에요" : `다음 여행까지 ${dDay(next.startDate, today)}`) : "예약번호부터 마일리지까지 한곳에"}
        actions={
          <Button size="sm" onClick={() => setTripForm({})}>
            <Plus strokeWidth={1.75} />
            새 여행
          </Button>
        }
      />
      {/* 다가오는 여행(일정 · 예약)을 첫 화면에 — 멤버십 타일이 길어 여행이 화면 밖으로 밀리던 문제 */}
      <UpcomingSection onOpen={setOpenTrip} onAdd={() => setTripForm({})} />
      <RewardSection group="travel" onEdit={(item) => setRewardForm({ group: "travel", item })} />
      <PastSection onEdit={(t) => setTripForm({ item: t })} onAdd={() => setTripForm({ past: true })} />

      <TripDetailSheet
        tripId={openTrip}
        onClose={() => setOpenTrip(null)}
        onEdit={(t) => setTripForm({ item: t })}
        onAddBooking={(trip, type) => setBooking({ trip, type })}
      />
      <TripDialog
        target={tripForm}
        onClose={(savedId) => {
          const wasNew = !tripForm?.item;
          setTripForm(null);
          if (savedId === null && tripForm?.item) setOpenTrip(null);
          // 새로 만든 예정 여행은 바로 상세를 열어 예약 정보를 채우게 한다
          if (savedId && wasNew && !tripForm?.past) setOpenTrip(savedId);
        }}
      />
      <BookingDialog target={booking} onClose={() => setBooking(null)} />
      <RewardDialog target={rewardForm} onClose={() => setRewardForm(null)} />
    </Page>
  );
}
