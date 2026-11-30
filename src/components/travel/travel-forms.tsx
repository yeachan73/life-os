"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Field, NumberInput, SegmentedControl, toNumber } from "@/components/form";
import { useLife } from "@/lib/store";
import { uid } from "@/lib/utils";
import type { Trip } from "@/types";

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

/* ───────── 여행 기본 정보 ───────── */

function TripForm({ initial, past, onDone }: { initial?: Trip; past?: boolean; onDone: (id: string | null) => void }) {
  const { upsert, remove, restore, data, today } = useLife();
  const [title, setTitle] = useState(initial?.title ?? "");
  const [destination, setDestination] = useState(initial?.destination ?? "");
  const [startDate, setStartDate] = useState(initial?.startDate ?? today);
  const [endDate, setEndDate] = useState(initial?.endDate ?? today);
  const [companions, setCompanions] = useState(initial?.companions ?? "");
  const [budget, setBudget] = useState<number | "">(initial?.budget ?? "");
  const [totalCost, setTotalCost] = useState<number | "">(initial?.totalCost ?? "");
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const isPast = past ?? (initial ? initial.endDate < today : false);
  const datesInvalid = !!startDate && !!endDate && endDate < startDate;
  const canSave = title.trim().length > 0 && !!startDate && !!endDate && !datesInvalid;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave) return;
        const id = initial?.id ?? uid();
        upsert("trips", {
          id,
          title: title.trim(),
          destination: destination.trim() || title.trim(),
          startDate,
          endDate,
          companions: companions.trim() || undefined,
          budget: budget === "" ? undefined : toNumber(budget),
          totalCost: totalCost === "" ? undefined : toNumber(totalCost),
          memo: memo.trim() || undefined,
          flights: initial?.flights ?? [],
          stays: initial?.stays ?? [],
          cars: initial?.cars ?? [],
          plans: initial?.plans ?? [],
          checklist: initial?.checklist ?? [],
        });
        toast.success(initial ? "여행 정보를 저장했어요" : `'${title.trim()}' 여행을 추가했어요`);
        onDone(id);
      }}
    >
      <Field label="여행 이름" htmlFor="trip-title">
        <Input id="trip-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="예: 오사카 벚꽃 여행" autoFocus={!initial} />
      </Field>
      <Field label="여행지" htmlFor="trip-dest">
        <Input id="trip-dest" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder="예: 일본 오사카 · 교토" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="출발일" htmlFor="trip-start">
          <Input id="trip-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </Field>
        <Field label="귀국일" htmlFor="trip-end">
          <Input id="trip-end" type="date" min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </Field>
      </div>
      {datesInvalid ? <p className="text-[13px] text-bad">귀국일이 출발일보다 빨라요.</p> : null}
      <Field label="동행" htmlFor="trip-with">
        <Input id="trip-with" value={companions} onChange={(e) => setCompanions(e.target.value)} placeholder="예: 배우자, 가족 4인 (선택)" />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="예정 경비" htmlFor="trip-budget">
          <NumberInput id="trip-budget" value={budget} onChange={setBudget} suffix="원" />
        </Field>
        <Field label={isPast ? "실제 총 경비" : "실제 경비 (다녀온 뒤)"} htmlFor="trip-cost">
          <NumberInput id="trip-cost" value={totalCost} onChange={setTotalCost} suffix="원" />
        </Field>
      </div>
      <Field label="한 줄 메모" htmlFor="trip-memo">
        <Input id="trip-memo" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 렌터카 북부 일주 · 스노클링" />
      </Field>
      <Footer
        canSave={canSave}
        label={initial ? "저장" : "추가"}
        onDelete={
          initial
            ? () => {
                const index = data.trips.findIndex((x) => x.id === initial.id);
                const removed = remove("trips", initial.id);
                toast(`'${initial.title}'을(를) 삭제했어요`, {
                  action: removed ? { label: "되돌리기", onClick: () => restore("trips", removed, index) } : undefined,
                });
                onDone(null);
              }
            : undefined
        }
      />
    </form>
  );
}

export function TripDialog({
  target,
  onClose,
}: {
  target: { item?: Trip; past?: boolean } | null;
  /** 저장된 여행 id (삭제·취소 시 null) */
  onClose: (savedId: string | null) => void;
}) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose(null)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{target?.item ? "여행 정보 수정" : target?.past ? "다녀온 여행 기록" : "새 여행"}</DialogTitle>
          <DialogDescription className="sr-only">여행 기본 정보를 입력해요</DialogDescription>
        </DialogHeader>
        {target ? <TripForm key={target.item?.id ?? "new"} initial={target.item} past={target.past} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/* ───────── 예약 · 일정 추가 ───────── */

export type BookingType = "flight" | "stay" | "car" | "plan";

const BOOKING_LABEL: Record<BookingType, string> = { flight: "항공", stay: "숙소", car: "렌터카", plan: "일정" };

function BookingForm({ trip, initialType, onDone }: { trip: Trip; initialType: BookingType; onDone: () => void }) {
  const { patch } = useLife();
  const [type, setType] = useState<BookingType>(initialType);
  // 공통
  const [date, setDate] = useState(trip.startDate);
  const [date2, setDate2] = useState(trip.endDate);
  const [time, setTime] = useState("");
  const [time2, setTime2] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  // 항공
  const [flightNo, setFlightNo] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [paid, setPaid] = useState(false);

  const canSave =
    type === "flight"
      ? flightNo.trim() !== "" && from.trim() !== "" && to.trim() !== "" && !!date
      : type === "stay" || type === "car"
        ? name.trim() !== "" && !!date && !!date2 && date2 >= date
        : name.trim() !== "" && !!date;

  const submit = () => {
    const id = uid();
    patch("trips", trip.id, (t) => {
      if (type === "flight")
        return {
          ...t,
          flights: [...t.flights, { id, airline: name.trim(), flightNo: flightNo.trim().toUpperCase(), date, from: from.trim(), to: to.trim(), departTime: time || undefined, arriveTime: time2 || undefined, pnr: code.trim().toUpperCase() || undefined }].sort((a, b) => (a.date + (a.departTime ?? "")).localeCompare(b.date + (b.departTime ?? ""))),
        };
      if (type === "stay")
        return {
          ...t,
          stays: [...t.stays, { id, name: name.trim(), checkIn: date, checkOut: date2, confirmations: code.split(/[,\s]+/).map((c) => c.trim()).filter(Boolean), paid, note: note.trim() || undefined }].sort((a, b) => a.checkIn.localeCompare(b.checkIn)),
        };
      if (type === "car")
        return {
          ...t,
          cars: [...t.cars, { id, company: name.trim(), pickupDate: date, pickupTime: time || undefined, returnDate: date2, returnTime: time2 || undefined, reservationNo: code.trim() || undefined, note: note.trim() || undefined }],
        };
      return {
        ...t,
        plans: [...t.plans, { id, date, time: time || undefined, title: name.trim(), note: note.trim() || undefined }].sort((a, b) => (a.date + (a.time ?? "")).localeCompare(b.date + (b.time ?? ""))),
      };
    });
    toast.success(`${BOOKING_LABEL[type]} 정보를 추가했어요`);
    onDone();
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) submit();
      }}
    >
      <SegmentedControl label="추가할 항목" value={type} onChange={setType} options={(Object.keys(BOOKING_LABEL) as BookingType[]).map((v) => ({ value: v, label: BOOKING_LABEL[v] }))} />
      {type === "flight" ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="항공사" htmlFor="bk-airline">
              <Input id="bk-airline" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 대한항공" />
            </Field>
            <Field label="편명" htmlFor="bk-fno">
              <Input id="bk-fno" value={flightNo} onChange={(e) => setFlightNo(e.target.value)} placeholder="예: KE2189" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="출발 공항" htmlFor="bk-from">
              <Input id="bk-from" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="ICN T2" />
            </Field>
            <Field label="도착 공항" htmlFor="bk-to">
              <Input id="bk-to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="KMQ" />
            </Field>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Field label="날짜" htmlFor="bk-date">
              <Input id="bk-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="출발" htmlFor="bk-t1">
              <Input id="bk-t1" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
            <Field label="도착" htmlFor="bk-t2">
              <Input id="bk-t2" type="time" value={time2} onChange={(e) => setTime2(e.target.value)} />
            </Field>
          </div>
          <Field label="예약번호 (PNR)" htmlFor="bk-code">
            <Input id="bk-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="6자리 영문·숫자 (선택)" autoCapitalize="characters" />
          </Field>
        </>
      ) : null}
      {type === "stay" || type === "car" ? (
        <>
          <Field label={type === "stay" ? "숙소 이름" : "렌터카 회사"} htmlFor="bk-name">
            <Input id="bk-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={type === "stay" ? "예: 힐튼 다카야마 리조트" : "예: 토요타 렌터카"} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={type === "stay" ? "체크인" : "픽업일"} htmlFor="bk-d1">
              <Input id="bk-d1" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label={type === "stay" ? "체크아웃" : "반납일"} htmlFor="bk-d2">
              <Input id="bk-d2" type="date" min={date} value={date2} onChange={(e) => setDate2(e.target.value)} />
            </Field>
          </div>
          {type === "car" ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="픽업 시간" htmlFor="bk-ct1">
                <Input id="bk-ct1" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </Field>
              <Field label="반납 시간" htmlFor="bk-ct2">
                <Input id="bk-ct2" type="time" value={time2} onChange={(e) => setTime2(e.target.value)} />
              </Field>
            </div>
          ) : null}
          <Field
            label={type === "stay" ? "확인번호" : "예약번호"}
            htmlFor="bk-code2"
            hint={type === "stay" ? "1박씩 나눠 예약했다면 쉼표로 여러 개 입력하세요" : undefined}
          >
            <Input id="bk-code2" value={code} onChange={(e) => setCode(e.target.value)} placeholder="(선택)" />
          </Field>
          {type === "stay" ? (
            <SegmentedControl
              label="결제 상태"
              value={paid ? "paid" : "onsite"}
              onChange={(v) => setPaid(v === "paid")}
              options={[
                { value: "onsite", label: "현장 결제" },
                { value: "paid", label: "결제 완료" },
              ]}
            />
          ) : null}
          <Field label="메모" htmlFor="bk-note">
            <Input id="bk-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder={type === "stay" ? "예: 레이트 체크인 요청" : "예: 면책 풀커버 · 스노 타이어"} />
          </Field>
        </>
      ) : null}
      {type === "plan" ? (
        <>
          <Field label="일정" htmlFor="bk-plan">
            <Input id="bk-plan" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 시라카와고 당일치기" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="날짜" htmlFor="bk-pd">
              <Input id="bk-pd" type="date" min={trip.startDate} max={trip.endDate} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="시간" htmlFor="bk-pt">
              <Input id="bk-pt" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
        </>
      ) : null}
      <Footer canSave={canSave} label="추가" />
    </form>
  );
}

export function BookingDialog({ target, onClose }: { target: { trip: Trip; type: BookingType } | null; onClose: () => void }) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>예약 · 일정 추가</DialogTitle>
          <DialogDescription>{target?.trip.title}</DialogDescription>
        </DialogHeader>
        {target ? <BookingForm key={`${target.trip.id}:${target.type}`} trip={target.trip} initialType={target.type} onDone={onClose} /> : null}
      </DialogContent>
    </Dialog>
  );
}
