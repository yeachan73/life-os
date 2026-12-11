/**
 * AI 브리핑 1차 필터링 + 규칙 기반 문장 생성 (서버/클라이언트 공용 순수 함수).
 *
 * extractCandidates가 6개 탭과 교차 인지 엔진(`cross-domain.ts`)에서 "말 걸 거리"를 뽑고,
 * Gemini를 쓰더라도 실행 메타데이터(URL/복사 문구)는 항상 여기서 만든 값을 쓰며 LLM은 문장만 다듬는다.
 *
 * 우선순위: 일정 충돌 > 현금흐름 집중 > 출발 전 개인관리 > 주기 > 가족·육아 > 여행 준비 > 돈 관련 > 취미 리마인드
 * 같은 대상은 한 장으로 합친다 (예: 치과 예약 일정 ↔ 치과 스케일링 주기, 여행 직전 머리 커트 ↔ 주기 카드).
 */
import type { AppData, CareItem, FixedCost, ISODate, Suggestion, SuggestionSeverity, SuggestionSource, Trip } from "@/types";
import {
  budgetStatus,
  careInfo,
  monthlyEquivalent,
  monthlyFixedTotal,
  nextBillingDate,
  occurrenceCount,
  renewalInfo,
  upcomingFamilyEvents,
  upcomingTrips,
} from "@/lib/domain";
import { cashflowForecast, detectConflicts, idleActivities, preTripCare, type ScheduleConflict } from "@/lib/cross-domain";
import { buildMilestones, nextMilestones } from "@/lib/family";
import { cardPromoInfo } from "@/lib/benefits";
import { addDays, diffDays, formatDot, formatMD, formatShort, fromISO, nextWeekday, relativeDay } from "@/lib/date";
import { formatNumber, formatWon, formatWonCompact } from "@/lib/utils";
import { scrubText, type RedactOptions } from "@/lib/ai/privacy";

export interface Candidate {
  suggestion: Suggestion;
  /** LLM에 전달할 사실 요약 (예약번호 등 식별정보 제외) */
  facts: string;
}

/** 제안함 최대 카드 수 — 너무 많으면 아무것도 안 읽게 된다 */
export const MAX_SUGGESTIONS = 18;

const SEVERITY_ORDER: Record<SuggestionSeverity, number> = { high: 0, mid: 1, low: 2 };
const SOURCE_ORDER: Record<SuggestionSource, number> = {
  conflict: 0,
  cashflow: 1,
  context: 2,
  care: 3,
  family: 4,
  baby: 5,
  trip: 6,
  renewal: 7,
  reward: 8,
  budget: 9,
  subscription: 10,
  hobby: 11,
  benefit: 4,
};

export function compareSuggestions(a: Suggestion, b: Suggestion): number {
  return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source];
}

/* ───────── 예약 희망일 추론 ───────── */

const DOW: Record<string, number> = { 일요일: 0, 월요일: 1, 화요일: 2, 수요일: 3, 목요일: 4, 금요일: 5, 토요일: 6 };

export function suggestSlot(item: CareItem, today: ISODate, before?: ISODate): { date: ISODate; time: string } {
  const pref = item.action.preferredTime?.trim() ?? "";
  const tomorrow = addDays(today, 1);
  let date = tomorrow;
  for (const [word, dow] of Object.entries(DOW)) {
    if (pref.includes(word)) {
      date = nextWeekday(tomorrow, dow);
      break;
    }
  }
  if (pref.includes("평일")) {
    date = tomorrow;
    while ([0, 6].includes(fromISO(date).getDay())) date = addDays(date, 1);
  } else if (pref.includes("주말") && ![0, 6].includes(fromISO(date).getDay())) {
    date = nextWeekday(tomorrow, 6);
  }
  // 마감(출발일)보다 늦으면 내일로 당긴다
  if (before && date >= before) date = tomorrow < before ? tomorrow : today;
  const time = pref.replace(/(일|월|화|수|목|금|토)요일|평일|주말/g, "").trim();
  return { date, time };
}

function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? "").replace(/\s{2,}/g, " ").trim();
}

export function josa(word: string, withBatchim: string, without: string): string {
  const last = word.charCodeAt(word.length - 1);
  if (last < 0xac00 || last > 0xd7a3) return without;
  return (last - 0xac00) % 28 > 0 ? withBatchim : without;
}

function whenText(date: ISODate, today: ISODate, time?: string): string {
  const rel = relativeDay(date, today);
  return `${rel === "오늘" || rel === "내일" || rel === "모레" ? rel : formatMD(date)}${time ? ` ${time}` : ""}`;
}

function inDays(days: number): string {
  return days === 0 ? "오늘" : days === 1 ? "내일" : `${days}일 뒤`;
}

/* ───────── 1. 일정 충돌 ───────── */

function buildConflictCandidate(c: ScheduleConflict, today: ISODate): Candidate {
  const { anchor, other } = c;
  const otherWhen = whenText(other.date, today, other.time);
  let title: string;
  let body: string;
  if (c.kind === "overlap") {
    title = `${anchor.title} 기간에 ${other.label} 일정이 겹쳐요`;
    body = `${otherWhen} '${other.title}'${josa(other.title, "이", "가")} 여행 중(${formatShort(anchor.date)}~${formatShort(anchor.endDate ?? anchor.date)})이에요.`;
    body += other.movable ? ` ${other.source === "baby" || other.label === "병원·검진" ? "병원" : "일정"} 날짜를 조정할까요?` : " 여행 일정을 다시 확인해보세요.";
  } else if (c.kind === "tight") {
    const before = other.date < anchor.date;
    title = `${before ? "출발 전날" : "귀국 다음 날"}에 '${other.title}'${josa(other.title, "이", "가")} 있어요`;
    body = `${anchor.title} ${before ? "출발" : "귀국"}과 하루 차이라 빠듯해요. 짐 정리·이동 시간을 고려해 ${other.movable ? "날짜를 옮기거나 " : ""}준비를 미리 끝내두세요.`;
  } else if (c.kind === "trip-overlap") {
    title = `여행 두 개의 기간이 겹쳐요`;
    body = `'${anchor.title}'과(와) '${other.title}' 일정이 겹쳐 있어요. 날짜를 확인해주세요.`;
  } else {
    title = `${formatMD(other.date)}에 일정 두 개가 몰려 있어요`;
    body = `${anchor.time} '${anchor.title}'과(와) ${other.time} '${other.title}' 사이가 90분이 안 돼요. 이동 시간을 확인해보세요.`;
  }
  const copyText = [
    `[일정 조정 필요] ${title}`,
    `- ${anchor.label}: ${anchor.title} ${formatMD(anchor.date)}${anchor.endDate && anchor.endDate !== anchor.date ? ` ~ ${formatMD(anchor.endDate)}` : ""}${anchor.time ? ` ${anchor.time}` : ""}`,
    `- ${other.label}: ${other.title} ${formatMD(other.date)}${other.time ? ` ${other.time}` : ""}`,
  ].join("\n");
  const target = other.movable ? other : anchor;
  return {
    suggestion: {
      key: c.key,
      source: "conflict",
      refId: other.refId,
      severity: c.severity,
      title,
      body,
      actionLabel: `일정 요약 복사 + ${target.source === "trip" ? "여행" : target.source === "hobby" ? "성장·취미" : target.source === "care" ? "주기" : "가족·육아"} 탭에서 조정`,
      action: { copyText, href: target.href },
      completable: "dismiss",
    },
    facts: `[일정충돌] 유형=${c.kind}, 기준=${anchor.label} '${anchor.title}' ${formatMD(anchor.date)}${anchor.endDate ? `~${formatMD(anchor.endDate)}` : ""}, 겹침=${other.label} '${other.title}' ${formatMD(other.date)}${other.time ? ` ${other.time}` : ""}, 옮길수있음=${other.movable ? "예" : "아니오"}`,
  };
}

/* ───────── 약정 만료 · 연간 갱신 ───────── */

type Renewal = NonNullable<ReturnType<typeof renewalInfo>>;

function buildRenewalCandidate(s: FixedCost, r: Renewal): Candidate {
  const when = r.days === 0 ? "오늘" : `${r.days}일 뒤`;
  const price =
    s.cycle === "yearly" ? `연 ${formatWon(s.amount)}(월 ${formatWon(monthlyEquivalent(s))})` : `월 ${formatWon(s.amount)}`;

  let title: string;
  let body: string;
  let checklist: string[];
  if (s.category === "telecom" && r.kind === "contract") {
    title = `${s.name} 약정이 ${when} 만료돼요`;
    body = `재약정 혜택이나 통신사 이동을 알아볼까요? 지금 ${price}을 내고 있어요.`;
    checklist = ["현재 통신사 재약정 할인·사은품 문의", "타 통신사 신규 가입 혜택 비교", "결합할인 유지 조건 확인", "만료 전 해지 시 위약금 여부 확인"];
  } else if (s.category === "insurance") {
    title = r.days === 0 ? `${s.name} 갱신일이 오늘이에요` : `${s.name} 갱신일이 ${r.days}일 남았어요`;
    body = `현재 보험료는 ${price}이에요. 갱신 전에 다이렉트 견적을 2~3곳 비교해볼까요?`;
    checklist = ["현재 보장 내용·특약 확인", "다이렉트 보험사 2~3곳 견적 비교", "할인 특약(마일리지·블랙박스·자녀) 적용 확인", "갱신 보험료 납부 수단 확인"];
  } else if (r.kind === "contract") {
    title = `${s.name} 약정이 ${when} 만료돼요`;
    body = `만료 후 요금이 바뀔 수 있어요. 지금 ${price} 기준으로 계속 쓸지 정해볼까요?`;
    checklist = ["만료 후 적용 요금 확인", "더 저렴한 요금제·대체 서비스 비교", "해지 또는 재약정 결정"];
  } else {
    title = `${s.name} 연간 갱신이 ${r.days === 0 ? "오늘이에요" : `${when}예요`}`;
    body = `${formatShort(r.date)}에 ${formatWon(s.amount)}이 자동 결제돼요. 계속 쓸지 확인하고, 아니면 갱신 전에 해지하세요.`;
    checklist = ["최근 1년 실제 사용 빈도 확인", "월간 결제와 비용 비교", "필요 없으면 갱신 전 해지"];
  }

  const copyText = [
    `[${s.name} ${r.kind === "contract" ? "약정 만료" : "갱신"} 체크] ${formatDot(r.date)} (${when})`,
    `현재 ${price}${s.paymentMethod ? ` · ${s.paymentMethod}` : ""}`,
    s.memo ? `내용: ${s.memo}` : "",
    ...checklist.map((c) => `- ${c}`),
  ]
    .filter(Boolean)
    .join("\n");

  return {
    suggestion: {
      key: `renew:${s.id}:${r.date}`,
      source: "renewal",
      refId: s.id,
      severity: r.days <= 7 ? "high" : "mid",
      title,
      body,
      actionLabel: s.manageUrl ? "체크리스트 복사 + 관리 페이지 열기" : "체크리스트 복사",
      action: { copyText, url: s.manageUrl },
      completable: "dismiss",
    },
    facts: `[약정·갱신] 항목=${s.name}, 종류=${r.kind === "contract" ? "약정 만료" : "연간 갱신"}, ${r.days}일 후(${formatMD(r.date)}), 현재 ${price}`,
  };
}

/* ───────── 여행 요약 (복사용) ───────── */

export function tripSummaryText(trip: Trip): string {
  const lines = [`[${trip.title}] ${formatMD(trip.startDate)} ~ ${formatMD(trip.endDate)}`];
  for (const f of trip.flights) {
    lines.push(`[항공] ${formatShort(f.date)} ${f.flightNo} ${f.from} ${f.departTime ?? ""} → ${f.to} ${f.arriveTime ?? ""}`.replace(/\s+/g, " ").trim() + (f.pnr ? ` / PNR ${f.pnr}` : ""));
  }
  for (const s of trip.stays) {
    lines.push(`[숙소] ${s.name} ${formatShort(s.checkIn)}~${formatShort(s.checkOut)}${s.confirmations.length ? ` / 확인번호 ${s.confirmations.join(", ")}` : ""}`);
  }
  for (const c of trip.cars) {
    lines.push(`[렌터카] ${c.company} ${formatShort(c.pickupDate)} ${c.pickupTime ?? ""} 픽업${c.reservationNo ? ` / 예약번호 ${c.reservationNo}` : ""}`.replace(/\s+/g, " "));
  }
  return lines.join("\n");
}

/* ───────── 주기 카드 ───────── */

function buildCareCandidate(item: CareItem, today: ISODate): Candidate {
  const info = careInfo(item, today);
  const { date, time } = suggestSlot(item, today);
  const place = item.action.placeName ?? "";
  const when = whenText(date, today, time);
  // "내일·모레"처럼 시간 부사로 끝나면 조사 "에"를 붙이지 않는다 ("내일에" → "내일")
  const whenAt = /^(오늘|내일|모레)$/.test(when) ? when : `${when}에`;
  const overdue = info.status === "overdue";
  const url = item.action.bookingUrl || item.action.kakaoUrl;
  const copyText = item.action.bookingMessage ? fillTemplate(item.action.bookingMessage, { date: formatMD(date), time, place }) : undefined;

  const title = overdue
    ? `${item.name}한 지 ${info.elapsed}일이 지났어요`
    : info.remaining === 0
      ? `오늘이 ${item.name} 권장일이에요`
      : `${item.name}까지 ${info.remaining}일 남았어요`;

  let body: string;
  if (overdue) {
    body = `권장 주기(${item.intervalDays}일)보다 ${-info.remaining}일 늦었어요.`;
    body += url || place ? ` ${whenAt} ${place ? `${place} ` : ""}예약할까요?` : ` ${whenAt} 30분만 시간을 내볼까요?`;
  } else {
    body = `마지막으로 한 지 ${info.elapsed}일째예요.`;
    body += url ? ` 미리 ${whenAt} 예약해두면 편해요.` : ` ${when}쯤 챙기면 딱 맞아요.`;
  }

  const actionLabel = url
    ? copyText
      ? "예약 문구 복사 + 예약 페이지 열기"
      : "예약 페이지 열기"
    : item.action.phone
      ? "전화로 예약하기"
      : copyText
        ? "메모 복사하기"
        : "주기 관리에서 보기";

  return {
    suggestion: {
      key: `care:${item.id}:${item.lastDoneAt}`,
      source: "care",
      refId: item.id,
      severity: overdue ? "high" : "mid",
      title,
      body,
      actionLabel,
      action: { copyText, url, phone: item.action.phone, href: !url && !item.action.phone && !copyText ? `/care#${item.id}` : undefined },
      completable: "care",
    },
    facts: `[주기] 항목=${item.name}, 경과=${info.elapsed}일, 권장주기=${item.intervalDays}일, 상태=${overdue ? "초과" : "임박"}, 제안일=${formatMD(date)}${time ? ` ${time}` : ""}${place ? `, 장소=${place}` : ""}`,
  };
}

/* ───────── 1차 필터링 ───────── */

export function extractCandidates(data: AppData, today: ISODate): Candidate[] {
  const out: Candidate[] = [];
  const handledCare = new Set<string>();

  /* 1. 일정 충돌 (교차) */
  const conflicts = detectConflicts(data, today).slice(0, 3);
  const conflictedKeys = new Set(conflicts.map((c) => c.other.key));
  for (const c of conflicts) out.push(buildConflictCandidate(c, today));

  /* 2. 현금흐름 집중 (교차) */
  const heavy = cashflowForecast(data, today).filter((m) => m.heavy).slice(0, 2);
  for (const m of heavy) {
    const monthLabel = `${Number(m.month.slice(5))}월`;
    const isNear = diffDays(today, `${m.month}-01`) <= 31;
    const lines = m.items.map((x) => `${formatShort(x.date)} ${x.title} ${formatWon(x.amount)}`);
    out.push({
      suggestion: {
        key: `cashflow:${m.month}:${Math.round(m.total / 100_000)}`,
        source: "cashflow",
        refId: m.month,
        severity: isNear && m.ratio >= 1 ? "high" : "mid",
        title: `${monthLabel}에 목돈 ${formatWonCompact(m.total)}이 몰려요`,
        body: `${m.items.map((x) => x.title).slice(0, 3).join(" · ")}${m.items.length > 3 ? " 외" : ""}이 한 달에 겹쳐요. 월 예산의 ${Math.round(m.ratio * 100)}%라 미리 비상금이나 분할 결제를 정해두세요.`,
        actionLabel: "목돈 일정 복사 + 자산 탭에서 보기",
        action: { copyText: [`[${monthLabel} 목돈 지출 예정] 합계 ${formatWon(m.total)}`, ...lines].join("\n"), href: "/finance#fixed" },
        completable: "dismiss",
      },
      facts: `[현금흐름] ${monthLabel} 합계=${formatWon(m.total)}, 월예산대비=${Math.round(m.ratio * 100)}%, 항목=${m.items.map((x) => `${x.title}(${formatWonCompact(x.amount)}, ${formatShort(x.date)})`).join("/")}`,
    });
  }

  /* 3. 여행 출발 전 개인관리 (교차: 일정 × 주기) — 해당 주기 카드는 이 카드로 합친다 */
  const pre = preTripCare(data, today);
  if (pre) {
    const first = pre.items[0].item;
    const names = pre.items.map((x) => x.item.name);
    const { date, time } = suggestSlot(first, today, pre.trip.startDate);
    const url = first.action.bookingUrl || first.action.kakaoUrl;
    const copyText = first.action.bookingMessage
      ? fillTemplate(first.action.bookingMessage, { date: formatMD(date), time, place: first.action.placeName ?? "" })
      : undefined;
    for (const x of pre.items) handledCare.add(x.item.id);
    out.push({
      suggestion: {
        key: `context:${pre.trip.id}:${pre.items.map((x) => `${x.item.id}@${x.item.lastDoneAt}`).join(",")}`,
        source: "context",
        refId: first.id,
        severity: pre.days <= 2 || pre.items.some((x) => x.overdue) ? "high" : "mid",
        title: `${pre.trip.title} 출발 전에 ${names.slice(0, 2).join(" · ")}${names.length > 2 ? " 외" : ""} 챙기세요`,
        body: `${inDays(pre.days)} 출발이에요. ${pre.items
          .slice(0, 2)
          .map((x) => `${x.item.name}${x.overdue ? "은(는) 이미 주기가 지났고" : `은(는) ${formatShort(x.dueDate)}이 권장일이라`}`)
          .join(", ")} 여행 중엔 하기 어려워요. ${whenText(date, today, time)}로 예약해둘까요?`,
        actionLabel: url ? (copyText ? "예약 문구 복사 + 예약 페이지 열기" : "예약 페이지 열기") : "주기 관리에서 보기",
        action: { copyText, url, href: url ? undefined : `/care#${first.id}` },
        completable: "care",
      },
      facts: `[출발전관리] 여행=${pre.trip.title}, ${pre.days}일 후 출발, 챙길 항목=${pre.items.map((x) => `${x.item.name}(${x.overdue ? "초과" : `권장일 ${formatShort(x.dueDate)}`})`).join("/")}, 제안일=${formatMD(date)}`,
    });
  }

  /* 4. 가족 일정 (7일 이내, 빅 이벤트 14일) — 연결된 주기 항목은 한 장으로 */
  const familyCands: Candidate[] = [];
  for (const { ev, date } of upcomingFamilyEvents(data.familyEvents, today)) {
    const days = diffDays(today, date);
    if (days > (ev.isBig ? 14 : 7)) continue;
    if (conflictedKeys.has(`family:${ev.id}:${date}`) && days > 1) continue;
    const linked = ev.careId ? data.careItems.find((c) => c.id === ev.careId) : undefined;
    if (linked) handledCare.add(linked.id);
    const pending = ev.checklist.filter((c) => !c.done);
    const nth = ev.repeatYearly ? occurrenceCount(ev, date) : 0;
    const name = nth > 0 && ev.category === "anniversary" ? `${ev.title} (${nth}주년)` : ev.title;
    const timeText = ev.time ? ` ${ev.time}` : "";
    const parts: string[] = [];
    if (pending.length) parts.push(`준비 ${pending.length}개 남음: ${pending.map((p) => p.text).slice(0, 3).join(", ")}${pending.length > 3 ? " 외" : ""}.`);
    if (ev.giftMemo) parts.push(`선물 메모: ${ev.giftMemo}.`);
    if (ev.amount) parts.push(`예산 ${formatWon(ev.amount)}.`);
    if (linked) {
      const li = careInfo(linked, today);
      parts.push(`'${linked.name}' 주기(${li.elapsed}일 경과)도 이날 함께 처리하면 돼요.`);
    }
    if (!parts.length) parts.push(`준비할 건 모두 끝났어요.${ev.location ? ` 장소는 ${ev.location}이에요.` : ""}`);
    familyCands.push({
      suggestion: {
        key: `family:${ev.id}:${date}`,
        source: "family",
        refId: ev.id,
        severity: days <= 1 ? "high" : "mid",
        title: `${relativeDay(date, today)}${timeText} ${name}${josa(name, "이", "가")} 있어요`,
        body: parts.join(" "),
        actionLabel: "일정 요약 복사 (가족 공유용)",
        action: {
          copyText: [`[가족 일정] ${formatMD(date)}${timeText} ${name}`, ev.location ? `장소: ${ev.location}` : "", pending.length ? `준비: ${pending.map((p) => p.text).join(", ")}` : "", ev.giftMemo ? `선물: ${ev.giftMemo}` : ""]
            .filter(Boolean)
            .join("\n"),
          href: "/family",
        },
        completable: "dismiss",
      },
      facts: `[가족] ${name}, ${relativeDay(date, today)}(${formatMD(date)})${timeText}, 미완료 준비=${pending.map((p) => p.text).join("/") || "없음"}${ev.giftMemo ? ", 선물메모있음" : ""}${linked ? `, 함께처리할주기=${linked.name}` : ""}`,
    });
  }

  /* 5. 주기 초과 / 임박 (다른 카드에 합쳐진 항목 제외) */
  // 30일 안에 연결된 가족 일정(예: 치과 예약)이 있으면 그 일정 카드가 대신 알려준다
  for (const ev of data.familyEvents) {
    if (ev.careId && ev.date >= today && diffDays(today, ev.date) <= 30) handledCare.add(ev.careId);
  }
  const careRanked = data.careItems
    .filter((item) => !handledCare.has(item.id))
    .map((item) => ({ item, info: careInfo(item, today) }))
    .filter(({ info }) => info.status !== "ok")
    .sort((a, b) => b.info.ratio - a.info.ratio)
    .slice(0, 3);
  for (const { item } of careRanked) out.push(buildCareCandidate(item, today));
  out.push(...familyCands.slice(0, 3));

  /* 6. 아이 생애주기 — 지금 할 일 / 14일 안에 다가오는 마일스톤 */
  if (data.child) {
    const list = nextMilestones(buildMilestones(data.child, data.milestones, today), today, 6)
      .filter((m) => !conflictedKeys.has(`baby:${m.key}:${m.effectiveDate}`))
      .filter((m) => m.status !== "upcoming" || diffDays(today, m.effectiveDate) <= 14)
      .slice(0, 2);
    for (const m of list) {
      const days = diffDays(today, m.effectiveDate);
      const deadlineDays = m.deadline ? diffDays(today, m.deadline) : undefined;
      const title =
        m.status === "overdue"
          ? `${m.title} 시기가 지났어요`
          : m.status === "now"
            ? deadlineDays !== undefined
              ? `${m.title}, ${deadlineDays}일 안에 챙기세요`
              : `오늘 ${m.title}이에요`
            : `${inDays(days)} ${m.title}`;
      out.push({
        suggestion: {
          key: `baby:${m.key}:${m.effectiveDate}`,
          source: "baby",
          refId: m.key,
          severity: m.status === "overdue" || (deadlineDays !== undefined && deadlineDays <= 7) ? "high" : "mid",
          title,
          body: `${data.child.name} · ${m.whenLabel}${m.detail ? ` · ${m.detail}` : ""}. ${m.scheduled ? `${formatMD(m.effectiveDate)}${m.time ? ` ${m.time}` : ""}로 예약돼 있어요.` : "병원 예약일이 정해지면 날짜를 기록해두세요."}`,
          actionLabel: "가족·육아 탭에서 보기",
          action: { href: "/family" },
          completable: "milestone",
        },
        facts: `[육아] ${m.title}, 시기=${m.whenLabel}, 상태=${m.status}, 날짜=${formatMD(m.effectiveDate)}${m.deadline ? `, 마감=${formatMD(m.deadline)}` : ""}`,
      });
    }
  }

  /* 7. 포인트 · 마일리지 · 등급 (통합 리워드) */
  const rewardCands: Candidate[] = [];
  for (const r of data.rewards) {
    if (r.expiresAt && (r.expiringAmount ?? 0) > 0) {
      const days = diffDays(today, r.expiresAt);
      const windowDays = r.group === "travel" ? 60 : 30;
      if (days >= 0 && days <= windowDays) {
        const amount = `${formatNumber(r.expiringAmount!)}${r.unit}`;
        const tip =
          r.kind === "airline"
            ? "보너스 좌석이 어렵다면 호텔·쇼핑 전환으로 먼저 써두세요."
            : r.kind === "hotel"
              ? "숙박 예약이나 제휴 전환으로 소멸 전에 써두세요."
              : "소멸분만이라도 먼저 써두세요.";
        rewardCands.push({
          suggestion: {
            key: `reward:pts:${r.id}:${r.expiresAt}`,
            source: "reward",
            refId: r.id,
            severity: days <= 7 ? "high" : days <= 30 ? "mid" : "low",
            title: `${r.name} ${amount}이 ${inDays(days)} 소멸돼요`,
            body: `${formatShort(r.expiresAt)} 소멸 예정 · 보유 ${formatNumber(r.balance)}${r.unit}. ${tip}`,
            actionLabel: r.url ? "사용처 열기" : r.group === "travel" ? "여행 탭에서 보기" : "자산 탭에서 보기",
            action: r.url ? { url: r.url } : { href: r.group === "travel" ? "/travel" : BENEFIT_HREF },
            completable: "dismiss",
          },
          facts: `[포인트] ${r.name}, 소멸예정=${amount}, ${days}일 후, 보유=${formatNumber(r.balance)}${r.unit}`,
        });
      }
    }
    if (r.tierExpiresAt && r.tier) {
      const days = diffDays(today, r.tierExpiresAt);
      if (days >= 0 && days <= 60) {
        const hasProgress = !!r.progressTarget && r.progressCurrent !== undefined;
        const left = hasProgress ? Math.max(0, r.progressTarget! - r.progressCurrent!) : 0;
        // 긴급도: 실적이 모자라고 30일 이내면 mid, 그 외는 참고(low). 등급 만료로 "지금 챙기기"를 띄우지 않는다.
        const severity: SuggestionSeverity = left > 0 && days <= 30 ? "mid" : "low";
        rewardCands.push({
          suggestion: {
            key: `reward:tier:${r.id}:${r.tierExpiresAt}`,
            source: "reward",
            refId: r.id,
            severity,
            title: `${r.name} ${r.tier} 등급 만료까지 ${days}일`,
            body: hasProgress
              ? left > 0
                ? `${r.progressLabel ?? "등급 유지"}까지 ${formatNumber(left)}${r.progressUnit ?? ""} 남았어요 (${formatNumber(r.progressCurrent!)}/${formatNumber(r.progressTarget!)}). 남은 여행 일정에 실적을 몰아 넣을 수 있는지 확인해볼까요?`
                : `${r.progressLabel ?? "등급 유지"} 실적은 이미 채웠어요. 갱신 후 혜택을 다시 확인해보세요.`
              : "갱신 조건과 혜택을 한 번 확인해보세요.",
            actionLabel: r.url ? "멤버십 페이지 열기" : "여행 탭에서 보기",
            action: r.url ? { url: r.url } : { href: "/travel" },
            completable: "dismiss",
          },
          facts: `[등급] ${r.name} ${r.tier}, 만료 ${days}일 후${hasProgress ? `, 실적 ${r.progressCurrent}/${r.progressTarget}${r.progressUnit ?? ""}` : ""}`,
        });
      }
    }
  }
  out.push(...rewardCands.sort((a, b) => compareSuggestions(a.suggestion, b.suggestion)).slice(0, 3));

  /* 8. 3일 이내 결제 (OTT·멤버십만 — 보험료·통신비는 해지 대상이 아님) */
  const fixedTotal = monthlyFixedTotal(data.fixedCosts);
  for (const s of data.fixedCosts.filter((s) => s.active && (s.category === "ott" || s.category === "membership"))) {
    const billing = nextBillingDate(s, today);
    const days = diffDays(today, billing);
    if (days > 3) continue;
    const cycleText = s.cycle === "yearly" ? "연간 " : "";
    out.push({
      suggestion: {
        key: `sub:${s.id}:${billing}`,
        source: "subscription",
        refId: s.id,
        severity: "low",
        title: `${s.name} ${cycleText}${formatWon(s.amount)}이 ${relativeDay(billing, today)} 결제돼요`,
        body: `월 고정비는 총 ${formatWon(fixedTotal)}이에요. 요즘 잘 안 쓴다면 결제 전에 해지하거나 요금제를 낮춰보세요.`,
        actionLabel: s.manageUrl ? "구독 관리 페이지 열기" : "자산 탭에서 보기",
        action: s.manageUrl ? { url: s.manageUrl } : { href: "/finance#fixed" },
        completable: "dismiss",
      },
      facts: `[구독] ${s.name}, ${cycleText}${formatWon(s.amount)}, ${days}일 후 결제, 월 고정비 합계=${formatWon(fixedTotal)}`,
    });
  }

  /* 9. 약정 만료 · 연간 갱신 30일 이내 */
  for (const { s, r } of data.fixedCosts
    .filter((s) => s.active)
    .map((s) => ({ s, r: renewalInfo(s, today) }))
    .filter((x): x is { s: FixedCost; r: Renewal } => !!x.r && x.r.days >= 0 && x.r.days <= 30)
    .sort((a, b) => a.r.days - b.r.days)
    .slice(0, 3)) {
    out.push(buildRenewalCandidate(s, r));
  }

  /* 10. 14일 이내 출발 여행 — 준비물 · 현장결제 숙소 */
  for (const trip of upcomingTrips(data.trips, today)
    .filter((t) => t.startDate >= today && diffDays(today, t.startDate) <= 14)
    .slice(0, 2)) {
    const days = diffDays(today, trip.startDate);
    const pending = trip.checklist.filter((c) => !c.done);
    const unpaid = trip.stays.filter((s) => !s.paid);
    const parts: string[] = [];
    if (pending.length) parts.push(`준비물 ${pending.length}개가 남았어요: ${pending.slice(0, 3).map((p) => p.text).join(", ")}${pending.length > 3 ? " 외" : ""}.`);
    if (unpaid.length) parts.push(`현장 결제 숙소가 ${unpaid.length}곳 있어요.`);
    if (!parts.length) parts.push("준비물은 모두 챙겼어요. 예약번호만 한 번 더 확인해두세요.");
    out.push({
      suggestion: {
        key: `trip:${trip.id}:${trip.startDate}`,
        source: "trip",
        refId: trip.id,
        severity: days <= 3 ? "high" : "mid",
        title: days === 0 ? `오늘 ${trip.title} 출발이에요` : `${trip.title} 출발까지 ${days}일 남았어요`,
        body: parts.join(" "),
        actionLabel: "예약번호 요약 복사",
        action: { copyText: tripSummaryText(trip), href: "/travel" },
        completable: "dismiss",
      },
      facts: `[여행] ${trip.title}(${trip.destination}), ${days}일 후 출발, 미완료 준비물=${pending.map((p) => p.text).join("/") || "없음"}, 현장결제 숙소=${unpaid.length}곳`,
    });
  }

  /* 11. 2주 이상 멈춘 운동 · 취미 (교차: 성장 × 시간) */
  for (const a of idleActivities(data, today).slice(0, 2)) {
    out.push({
      suggestion: {
        key: `idle:${a.id}:${a.last ?? "none"}`,
        source: "hobby",
        refId: a.id,
        severity: "low",
        title: a.last ? `${a.name} 기록이 ${a.idleDays}일째 비어 있어요` : `${a.name}을(를) 아직 시작하지 않았어요`,
        body: a.kind === "habit" ? "이번 주는 20분짜리 가벼운 한 번으로 다시 리듬을 만들어볼까요?" : "이번 주말에 30분만 다시 잡아볼까요? 짧게라도 기록하면 흐름이 이어져요.",
        actionLabel: "성장·취미 탭에서 기록하기",
        action: { href: "/growth" },
        completable: "dismiss",
      },
      facts: `[리마인드] ${a.name}, 마지막 기록=${a.last ? formatMD(a.last) : "없음"}, ${a.idleDays}일 공백`,
    });
  }

  /* 11-b. 카드 · 혜택 — 실적 부족 / 해지 권장 / 기프티콘 만료 / 응모 발표 */
  out.push(...benefitCandidates(data, today));

  /* 12. 예산 페이스 */
  const b = budgetStatus(data, today);
  if (b.budget > 0 && (b.ratio >= 0.9 || b.ratio - b.monthProgress >= 0.08)) {
    const pct = Math.round(b.ratio * 100);
    out.push({
      suggestion: {
        key: `budget:${today.slice(0, 7)}:${Math.floor(pct / 10)}`,
        source: "budget",
        refId: "budget",
        severity: b.ratio >= 1 ? "high" : "mid",
        title: b.ratio >= 1 ? `이번 달 예산을 ${formatWon(-b.remaining)} 넘었어요` : `이번 달 예산의 ${pct}%를 썼어요`,
        body:
          b.ratio >= 1
            ? `남은 ${b.daysLeft}일은 꼭 필요한 지출만 기록해볼까요? 위시리스트 구매는 다음 달로 미뤄두는 걸 추천해요.`
            : `한 달의 ${Math.round(b.monthProgress * 100)}%가 지난 시점이라 조금 빨라요. 남은 ${b.daysLeft}일은 하루 ${formatWon(Math.floor(b.dailyAllowance / 100) * 100)} 안에서 쓰면 예산을 지킬 수 있어요.`,
        actionLabel: "지출 내역 보기",
        action: { href: "/finance" },
        completable: "dismiss",
      },
      facts: `[예산] 사용률=${pct}%, 월경과=${Math.round(b.monthProgress * 100)}%, 남은일=${b.daysLeft}, 하루권장=${formatWon(Math.round(b.dailyAllowance))}`,
    });
  }

  return out.sort((a, b) => compareSuggestions(a.suggestion, b.suggestion));
}

const BENEFIT_HREF = "/finance#benefits";

function benefitCandidates(data: AppData, today: ISODate): Candidate[] {
  const out: Candidate[] = [];

  // 실적 마감 7일 이내인데 목표가 부족한 카드
  for (const p of data.cardPromos) {
    if (p.status !== "active") continue;
    const info = cardPromoInfo(p, today);
    if (info.met || info.daysLeft < 0 || info.daysLeft > 7) continue;
    out.push({
      suggestion: {
        key: `card-short:${p.id}:${p.deadline}`,
        source: "benefit",
        refId: p.id,
        severity: info.daysLeft <= 3 ? "high" : "mid",
        title: `${p.cardName} 실적 ${formatWon(info.shortfall)} 부족 · 마감 ${info.daysLeft === 0 ? "오늘" : `D-${info.daysLeft}`}`,
        body: `'${p.event}' 조건까지 ${formatWon(info.shortfall)} 남았어요. ${whenText(p.deadline, today)}까지 장보기·생활비 결제를 ${p.cardName}로 몰아주세요.`,
        actionLabel: "카드·혜택 탭에서 실적 보기",
        action: { href: BENEFIT_HREF },
        completable: "dismiss",
      },
      facts: `[카드실적] ${p.cardName}, 이벤트=${p.event}, 목표=${formatWon(p.targetAmount)}, 현재=${formatWon(p.currentAmount)}, 부족=${formatWon(info.shortfall)}, 마감=${formatMD(p.deadline)}(${info.daysLeft}일 남음)`,
    });
  }

  // 혜택 지급이 끝났고 해지 권장일이 다가온(지난) 카드
  for (const p of data.cardPromos) {
    if (p.status === "cancelled" || p.status === "active" || !p.cancelAfter) continue;
    if (p.rewardDate && p.rewardDate > today) continue;
    const days = diffDays(today, p.cancelAfter);
    if (days > 7) continue;
    out.push({
      suggestion: {
        key: `card-cancel:${p.id}:${p.cancelAfter}`,
        source: "benefit",
        refId: p.id,
        severity: days <= 0 ? "high" : "mid",
        title: days <= 0 ? `${p.cardName} 이제 해지해도 돼요` : `${p.cardName} 해지 권장일 D-${days}`,
        body: `혜택 지급${p.rewardDate ? `(${formatShort(p.rewardDate)})` : ""}이 끝났어요. ${days <= 0 ? "유지 조건 기간이 지났으니" : `${formatMD(p.cancelAfter)} 이후`} 해지하면 다음 연회비를 아낄 수 있어요. 자동이체·간편결제 등록을 먼저 옮겨두세요.`,
        actionLabel: "해지 체크리스트 복사",
        action: {
          copyText: [
            `[${p.cardName} 해지 전 체크]`,
            "- 자동이체 · 정기결제 다른 카드로 변경",
            "- 간편결제(쿠페이·네이버페이 등) 등록 카드 교체",
            "- 남은 포인트 사용 또는 전환",
            "- 할부 잔액 확인",
            `- 해지 권장일: ${formatMD(p.cancelAfter)}`,
          ].join("\n"),
          href: BENEFIT_HREF,
        },
        completable: "dismiss",
      },
      facts: `[카드해지] ${p.cardName}, 혜택지급=${p.rewardDate ? formatMD(p.rewardDate) : "완료"}, 해지권장일=${formatMD(p.cancelAfter)}(${days}일)`,
    });
  }

  // 유효기간 7일 이내 기프티콘
  const gifts = data.gifticons
    .filter((g) => !g.used && diffDays(today, g.expiresAt) >= 0 && diffDays(today, g.expiresAt) <= 7)
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt))
    .slice(0, 3);
  for (const g of gifts) {
    const days = diffDays(today, g.expiresAt);
    out.push({
      suggestion: {
        key: `gift:${g.id}:${g.expiresAt}`,
        source: "benefit",
        refId: g.id,
        severity: days <= 2 ? "high" : "mid",
        title: `${g.brand} ${g.item} ${days === 0 ? "오늘 만료" : `D-${days}`}`,
        body: `${formatMD(g.expiresAt)}까지 쓸 수 있는 기프티콘이에요${g.amount ? `(${formatWon(g.amount)})` : ""}. ${days <= 2 ? "오늘 외출길에 바로 쓰는 걸 추천해요." : "이번 주 안에 들러보세요."} 사용했다면 [완료 처리]로 체크해두세요.`,
        actionLabel: "가까운 매장 찾기",
        action: { url: `https://map.naver.com/p/search/${encodeURIComponent(g.brand)}` },
        completable: "gifticon",
      },
      facts: `[기프티콘] ${g.brand} ${g.item}, 만료=${formatMD(g.expiresAt)}(${days}일)${g.amount ? `, 금액=${formatWon(g.amount)}` : ""}`,
    });
  }

  // 당첨자 발표 오늘 / 내일 (지났는데 결과 미입력이면 3일까지 확인 요청)
  for (const r of data.raffles) {
    if (r.result !== "pending") continue;
    const days = diffDays(today, r.announceAt);
    if (days > 1 || days < -3) continue;
    out.push({
      suggestion: {
        key: `raffle:${r.id}:${r.announceAt}`,
        source: "benefit",
        refId: r.id,
        severity: days >= 0 ? "mid" : "low",
        title: days === 0 ? `오늘 '${r.title}' 발표일이에요` : days === 1 ? `내일 '${r.title}' 발표예요` : `'${r.title}' 결과를 확인해보셨나요?`,
        body: `${formatMD(r.announceAt)} 당첨자 발표예요. ${r.link ? "확인 페이지를 열어" : "응모한 곳에서"} 결과를 확인하고 카드·혜택 탭에 당첨 여부를 기록해두세요.`,
        actionLabel: r.link ? "결과 확인 페이지 열기" : "카드·혜택 탭에서 기록하기",
        action: r.link ? { url: r.link } : { href: BENEFIT_HREF },
        completable: "dismiss",
      },
      facts: `[응모] ${r.title}, 발표=${formatMD(r.announceAt)}(${days}일)`,
    });
  }
  return out;
}

/** 브리핑 요청 1건 — 서버/Gemini로 가는 것은 key와 정리된 사실 요약 한 줄뿐이다 */
export interface BriefingItem {
  key: string;
  facts: string;
}

export const MAX_FACTS_LENGTH = 500;

/**
 * `/api/ai/briefing` 전송용 스냅샷. 원본 AppData 대신 화면에 보이는 제안의 사실 요약만 보낸다.
 * 메모 원문 · 예약번호 · 자산 내역 · 아이 이름은 facts 단계에서 빠지고, scrubText로 한 번 더 가린다.
 */
export function buildBriefingItems(candidates: Candidate[], visibleKeys: string[], opts: RedactOptions = {}): BriefingItem[] {
  const byKey = new Map(candidates.map((c) => [c.suggestion.key, c]));
  return visibleKeys
    .map((key) => byKey.get(key))
    .filter((c): c is Candidate => !!c)
    .slice(0, MAX_SUGGESTIONS)
    .map((c) => ({ key: c.suggestion.key, facts: scrubText(c.facts, opts).slice(0, MAX_FACTS_LENGTH) }));
}

/** 현재 보이는 제안 목록으로 헤드라인을 만든다 (완료·미루기 즉시 반영) */
export function buildRuleHeadline(list: Suggestion[]): string {
  const count = (...src: Suggestion["source"][]) => list.filter((s) => src.includes(s.source)).length;
  const parts: string[] = [];
  const conflict = count("conflict");
  const care = count("care", "context");
  const family = count("family", "baby");
  const travel = count("trip");
  const renewal = count("renewal");
  const money = count("cashflow", "reward", "subscription", "budget");
  const hobby = count("hobby");
  const benefit = count("benefit");
  if (conflict) parts.push(`일정 충돌 ${conflict}건`);
  if (care) parts.push(`챙길 주기 ${care}건`);
  if (family) parts.push(`가족·육아 ${family}건`);
  if (travel) parts.push(`여행 준비 ${travel}건`);
  if (renewal) parts.push(`약정·갱신 ${renewal}건`);
  if (money) parts.push(`돈 관련 ${money}건`);
  if (benefit) parts.push(`놓치면 아까운 혜택 ${benefit}건`);
  if (hobby) parts.push(`취미 리마인드 ${hobby}건`);
  if (!parts.length) return "오늘은 급하게 챙길 일이 없어요. 여유로운 하루 보내세요.";
  return `${parts.join(", ")}이 있어요. ${conflict ? "겹치는 일정부터 확인해주세요." : "중요한 것부터 정리해뒀어요."}`;
}
