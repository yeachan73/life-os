/**
 * AI가 다룰 수 있는 모든 데이터 종류의 목록표 (서버 · 클라이언트 공용, 순수 모듈).
 *
 * 하나의 목록표를 세 곳이 함께 쓴다:
 *  1) AI 지시문 — 어떤 종류 · 필드 · 선택지가 있는지 (`entityCatalogText`)
 *  2) 검증 — AI가 보낸 필드를 타입에 맞게 정리하고 모르는 필드는 버린다 (`coerceFields`)
 *  3) 확인 카드 UI — 필드 라벨 · 입력 형태 (`FieldSpec`)
 *
 * 새 필드를 앱에 추가하면 여기에도 한 줄 추가하면 AI가 바로 다룰 수 있다.
 */
import type { AppData, ISODate } from "@/types";
import { mergeExtras, type Extras } from "@/lib/extras";
import {
  ASSET_TYPE_LABEL,
  CARE_CATEGORY_LABEL,
  EXPENSE_CATEGORY_LABEL,
  FAMILY_CATEGORY_LABEL,
  FIXED_CATEGORY_LABEL,
  HABIT_AREA_LABEL,
  PRIORITY_LABEL,
  REWARD_GROUP_LABEL,
  REWARD_KIND_LABEL,
  ROUTINE_TIMING_LABEL,
} from "@/lib/constants";
import { CARD_STATUS_LABEL, RAFFLE_RESULT_LABEL } from "@/lib/benefits";
import { fromISO } from "@/lib/date";

export type FieldType = "text" | "number" | "money" | "date" | "time" | "bool" | "enum" | "url" | "tags";

export interface FieldSpec {
  /** 항목 안의 경로. "action.placeName"처럼 점으로 하위 객체를 가리킬 수 있다 */
  key: string;
  label: string;
  type: FieldType;
  options?: { value: string; label: string }[];
  /** 추가할 때 꼭 있어야 하는 필드 */
  required?: boolean;
  min?: number;
  max?: number;
}

export type EntityKey =
  | "careItems"
  | "healthMetrics"
  | "routines"
  | "expenses"
  | "assets"
  | "fixedCosts"
  | "rewards"
  | "wishlist"
  | "cardPromos"
  | "gifticons"
  | "raffles"
  | "trips"
  | "trips.flights"
  | "trips.stays"
  | "trips.cars"
  | "trips.plans"
  | "trips.checklist"
  | "familyEvents"
  | "familyEvents.checklist"
  | "childGrowth"
  | "habits"
  | "hobbies"
  | "hobbies.projects"
  | "hobbies.sessions"
  | "hobbies.logs"
  | "profile"
  | "child"
  | "milestones";

/** 최상위 컬렉션 (AppData의 배열) */
export type TopKey = Extract<EntityKey, keyof AppData>;

type Item = Record<string, unknown>;

export interface EntitySpec {
  key: EntityKey;
  label: string;
  /** 어느 탭에 있는지 (지시문 · 카드 표시용) */
  tab: string;
  /** 하위 컬렉션: 부모 컬렉션과 부모 안의 배열 이름 */
  parent?: { key: TopKey; field: string };
  /** 하나뿐인 설정 (profile · child): 추가 · 삭제 없이 수정만 */
  singleton?: boolean;
  fields: FieldSpec[];
  /** 추가할 때 필드 외에 채워야 하는 기본값 (빈 배열 등) */
  defaults?: (today: ISODate) => Item;
  /** 목록 · 대상 지정에 쓰는 한 줄 설명 (민감 정보 제외) */
  describe: (item: Item) => string;
  /** LOG(기록) 지원: 무엇을 기록하는지 */
  log?: { label: string; value?: string; note?: boolean };
  /** AI에 보여줄 목록 최대 개수 */
  indexLimit?: number;
}

const opts = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const won = (v: unknown) => (typeof v === "number" ? `${v.toLocaleString("ko-KR")}원` : "");
const withDate = (title: unknown, date: unknown) => (date ? `${s(title)} (${s(date)})` : s(title));

const HOBBY_KIND_LABEL = { freediving: "프리다이빙", piano: "피아노", reading: "독서", other: "기타" };

export const ENTITIES: EntitySpec[] = [
  /* ── 주기 · 관리 ── */
  {
    key: "careItems",
    label: "주기 관리 항목",
    tab: "주기·관리",
    fields: [
      { key: "name", label: "이름", type: "text", required: true },
      { key: "category", label: "분류", type: "enum", options: opts(CARE_CATEGORY_LABEL) },
      { key: "intervalDays", label: "주기(일)", type: "number", required: true, min: 1, max: 3650 },
      { key: "lastDoneAt", label: "마지막으로 한 날", type: "date" },
      { key: "memo", label: "메모", type: "text" },
      { key: "action.placeName", label: "자주 가는 곳", type: "text" },
      { key: "action.phone", label: "전화번호", type: "text" },
      { key: "action.bookingUrl", label: "예약 링크", type: "url" },
      { key: "action.preferredTime", label: "선호 시간", type: "text" },
    ],
    defaults: (today) => ({ category: "personal", intervalDays: 30, lastDoneAt: today, history: [], action: {} }),
    describe: (i) => s(i.name),
    log: { label: "했다고 기록 (주기 초기화)", note: true },
  },
  {
    key: "healthMetrics",
    label: "건강 수치",
    tab: "주기·관리",
    fields: [
      { key: "label", label: "항목", type: "text", required: true },
      { key: "unit", label: "단위", type: "text", required: true },
      { key: "refMin", label: "정상 하한", type: "number" },
      { key: "refMax", label: "정상 상한", type: "number" },
      { key: "lowerIsBetter", label: "낮을수록 좋음", type: "bool" },
    ],
    defaults: () => ({ records: [] }),
    describe: (i) => `${s(i.label)}${i.unit ? ` (${s(i.unit)})` : ""}`,
    log: { label: "수치 기록", value: "측정값", note: true },
  },
  {
    key: "routines",
    label: "영양제 · 생활 루틴",
    tab: "주기·관리",
    fields: [
      { key: "name", label: "이름", type: "text", required: true },
      { key: "kind", label: "종류", type: "enum", options: [{ value: "supplement", label: "영양제" }, { value: "routine", label: "생활 루틴" }] },
      { key: "timing", label: "시간대", type: "enum", options: opts(ROUTINE_TIMING_LABEL) },
      { key: "dose", label: "용량", type: "text" },
    ],
    defaults: () => ({ kind: "routine", timing: "morning", log: [] }),
    describe: (i) => s(i.name),
    log: { label: "먹음 · 했음 체크", note: true },
  },

  /* ── 자산 · 소비 ── */
  {
    key: "expenses",
    label: "지출",
    tab: "자산·소비",
    fields: [
      { key: "title", label: "사용처", type: "text", required: true },
      { key: "amount", label: "금액", type: "money", required: true },
      { key: "category", label: "분류", type: "enum", options: opts(EXPENSE_CATEGORY_LABEL) },
      { key: "date", label: "날짜", type: "date", required: true },
      { key: "memo", label: "메모", type: "text" },
    ],
    defaults: (today) => ({ category: "etc", date: today }),
    describe: (i) => `${s(i.title)} ${won(i.amount)} ${s(i.date)}`.trim(),
    indexLimit: 40,
  },
  {
    key: "assets",
    label: "자산 · 부채",
    tab: "자산·소비",
    fields: [
      { key: "name", label: "이름", type: "text", required: true },
      { key: "institution", label: "기관", type: "text" },
      { key: "type", label: "종류", type: "enum", options: opts(ASSET_TYPE_LABEL) },
      { key: "amount", label: "금액", type: "money", required: true },
    ],
    defaults: () => ({ institution: "", type: "cash" }),
    describe: (i) => s(i.name),
  },
  {
    key: "fixedCosts",
    label: "고정비 · 구독",
    tab: "자산·소비",
    fields: [
      { key: "name", label: "이름", type: "text", required: true },
      { key: "category", label: "분류", type: "enum", options: opts(FIXED_CATEGORY_LABEL) },
      { key: "cycle", label: "결제 주기", type: "enum", options: [{ value: "monthly", label: "매월" }, { value: "yearly", label: "매년" }] },
      { key: "amount", label: "1회 금액", type: "money", required: true },
      { key: "billingDay", label: "결제일", type: "number", min: 1, max: 31 },
      { key: "billingMonth", label: "결제 월(연간)", type: "number", min: 1, max: 12 },
      { key: "paymentMethod", label: "결제 수단", type: "text" },
      { key: "contractEndsAt", label: "약정 만료일", type: "date" },
      { key: "memo", label: "메모", type: "text" },
      { key: "manageUrl", label: "관리 링크", type: "url" },
      { key: "active", label: "사용 중", type: "bool" },
    ],
    defaults: () => ({ category: "membership", cycle: "monthly", billingDay: 1, active: true }),
    describe: (i) => s(i.name),
  },
  {
    key: "rewards",
    label: "포인트 · 마일리지 · 멤버십",
    tab: "자산·소비 / 여행",
    fields: [
      { key: "name", label: "이름", type: "text", required: true },
      { key: "group", label: "표시 탭", type: "enum", options: opts(REWARD_GROUP_LABEL) },
      { key: "kind", label: "종류", type: "enum", options: opts(REWARD_KIND_LABEL) },
      { key: "tier", label: "등급", type: "text" },
      { key: "balance", label: "잔액", type: "number", min: 0 },
      { key: "unit", label: "단위", type: "text" },
      { key: "progressLabel", label: "등급 실적 이름", type: "text" },
      { key: "progressCurrent", label: "현재 실적", type: "number", min: 0 },
      { key: "progressTarget", label: "목표 실적", type: "number", min: 0 },
      { key: "progressUnit", label: "실적 단위", type: "text" },
      { key: "tierExpiresAt", label: "등급 만료일", type: "date" },
      { key: "expiringAmount", label: "소멸 예정량", type: "number", min: 0 },
      { key: "expiresAt", label: "소멸 예정일", type: "date" },
      { key: "url", label: "링크", type: "url" },
    ],
    defaults: () => ({ group: "life", kind: "shopping", balance: 0, unit: "P" }),
    describe: (i) => s(i.name),
  },
  {
    key: "wishlist",
    label: "위시리스트",
    tab: "자산·소비",
    fields: [
      { key: "name", label: "이름", type: "text", required: true },
      { key: "price", label: "가격", type: "money" },
      { key: "priority", label: "우선순위", type: "enum", options: opts(PRIORITY_LABEL) },
      { key: "targetDate", label: "구매 예정일", type: "date" },
      { key: "memo", label: "메모", type: "text" },
      { key: "link", label: "링크", type: "url" },
      { key: "purchased", label: "구매함", type: "bool" },
      { key: "purchasedAt", label: "구매일", type: "date" },
    ],
    defaults: () => ({ price: 0, priority: "mid", purchased: false }),
    describe: (i) => s(i.name),
  },
  {
    key: "cardPromos",
    label: "카드 실적 이벤트",
    tab: "자산·소비",
    fields: [
      { key: "cardName", label: "카드", type: "text", required: true },
      { key: "event", label: "이벤트 내용", type: "text" },
      { key: "targetAmount", label: "목표 실적", type: "money" },
      { key: "currentAmount", label: "현재 실적", type: "money" },
      { key: "deadline", label: "실적 마감일", type: "date", required: true },
      { key: "rewardDate", label: "혜택 지급일", type: "date" },
      { key: "cancelAfter", label: "해지 권장일", type: "date" },
      { key: "status", label: "상태", type: "enum", options: opts(CARD_STATUS_LABEL) },
      { key: "aliases", label: "문자 속 별칭", type: "tags" },
      { key: "memo", label: "메모", type: "text" },
    ],
    defaults: () => ({ event: "", targetAmount: 0, currentAmount: 0, status: "active" }),
    describe: (i) => s(i.cardName),
  },
  {
    key: "gifticons",
    label: "기프티콘",
    tab: "자산·소비",
    fields: [
      { key: "brand", label: "브랜드", type: "text", required: true },
      { key: "item", label: "상품", type: "text", required: true },
      { key: "amount", label: "금액", type: "money" },
      { key: "expiresAt", label: "유효기간", type: "date", required: true },
      { key: "memo", label: "메모", type: "text" },
      { key: "used", label: "사용함", type: "bool" },
      { key: "usedAt", label: "사용일", type: "date" },
    ],
    defaults: () => ({ used: false }),
    describe: (i) => `${s(i.brand)} ${s(i.item)}${i.used ? " (사용함)" : ""}`,
  },
  {
    key: "raffles",
    label: "리뷰 · 응모",
    tab: "자산·소비",
    fields: [
      { key: "title", label: "이벤트", type: "text", required: true },
      { key: "enteredAt", label: "참여일", type: "date" },
      { key: "announceAt", label: "발표일", type: "date", required: true },
      { key: "link", label: "링크", type: "url" },
      { key: "memo", label: "메모", type: "text" },
      { key: "result", label: "결과", type: "enum", options: opts(RAFFLE_RESULT_LABEL) },
    ],
    defaults: (today) => ({ enteredAt: today, result: "pending" }),
    describe: (i) => s(i.title),
  },

  /* ── 여행 ── */
  {
    key: "trips",
    label: "여행",
    tab: "여행",
    fields: [
      { key: "title", label: "여행 이름", type: "text", required: true },
      { key: "destination", label: "목적지", type: "text" },
      { key: "startDate", label: "시작일", type: "date", required: true },
      { key: "endDate", label: "종료일", type: "date", required: true },
      { key: "companions", label: "동행", type: "text" },
      { key: "budget", label: "예산", type: "money" },
      { key: "totalCost", label: "총 비용", type: "money" },
      { key: "memo", label: "메모", type: "text" },
    ],
    defaults: () => ({ destination: "", flights: [], stays: [], cars: [], plans: [], checklist: [] }),
    describe: (i) => withDate(i.title, i.startDate),
  },
  {
    key: "trips.flights",
    label: "항공편",
    tab: "여행",
    parent: { key: "trips", field: "flights" },
    fields: [
      { key: "airline", label: "항공사", type: "text", required: true },
      { key: "flightNo", label: "편명", type: "text" },
      { key: "date", label: "날짜", type: "date", required: true },
      { key: "from", label: "출발", type: "text" },
      { key: "to", label: "도착", type: "text" },
      { key: "departTime", label: "출발 시각", type: "time" },
      { key: "arriveTime", label: "도착 시각", type: "text" },
      { key: "pnr", label: "예약번호", type: "text" },
    ],
    defaults: () => ({ flightNo: "", from: "", to: "" }),
    describe: (i) => withDate(`${s(i.airline)} ${s(i.flightNo)}`.trim(), i.date),
  },
  {
    key: "trips.stays",
    label: "숙소",
    tab: "여행",
    parent: { key: "trips", field: "stays" },
    fields: [
      { key: "name", label: "숙소", type: "text", required: true },
      { key: "checkIn", label: "체크인", type: "date", required: true },
      { key: "checkOut", label: "체크아웃", type: "date", required: true },
      { key: "freeCancelUntil", label: "무료 취소 기한", type: "date" },
      { key: "paid", label: "결제 완료", type: "bool" },
      { key: "confirmations", label: "확인번호", type: "tags" },
      { key: "note", label: "메모", type: "text" },
    ],
    defaults: () => ({ confirmations: [], paid: false }),
    describe: (i) => withDate(i.name, i.checkIn),
  },
  {
    key: "trips.cars",
    label: "렌터카",
    tab: "여행",
    parent: { key: "trips", field: "cars" },
    fields: [
      { key: "company", label: "업체", type: "text", required: true },
      { key: "place", label: "장소", type: "text" },
      { key: "pickupDate", label: "인수일", type: "date", required: true },
      { key: "pickupTime", label: "인수 시각", type: "time" },
      { key: "returnDate", label: "반납일", type: "date", required: true },
      { key: "returnTime", label: "반납 시각", type: "time" },
      { key: "reservationNo", label: "예약번호", type: "text" },
      { key: "note", label: "메모", type: "text" },
    ],
    describe: (i) => withDate(i.company, i.pickupDate),
  },
  {
    key: "trips.plans",
    label: "여행 일정",
    tab: "여행",
    parent: { key: "trips", field: "plans" },
    fields: [
      { key: "title", label: "일정", type: "text", required: true },
      { key: "date", label: "날짜", type: "date", required: true },
      { key: "time", label: "시각", type: "time" },
      { key: "note", label: "메모", type: "text" },
    ],
    describe: (i) => withDate(i.title, i.date),
  },
  {
    key: "trips.checklist",
    label: "여행 준비물 · 할 일",
    tab: "여행",
    parent: { key: "trips", field: "checklist" },
    fields: [
      { key: "text", label: "내용", type: "text", required: true },
      { key: "done", label: "완료", type: "bool" },
    ],
    defaults: () => ({ done: false }),
    describe: (i) => s(i.text),
  },

  /* ── 가족 · 육아 ── */
  {
    key: "familyEvents",
    label: "일정 · 경조사",
    tab: "가족",
    fields: [
      { key: "title", label: "일정", type: "text", required: true },
      { key: "category", label: "분류", type: "enum", options: opts(FAMILY_CATEGORY_LABEL) },
      { key: "date", label: "날짜 · 시작일", type: "date", required: true },
      { key: "endDate", label: "종료일(며칠 · 몇 주 이어지는 일정만)", type: "date" },
      { key: "time", label: "시각", type: "time" },
      { key: "location", label: "장소", type: "text" },
      { key: "memo", label: "메모", type: "text" },
      { key: "giftMemo", label: "선물 · 경조사 메모", type: "text" },
      { key: "amount", label: "예산 · 축의금", type: "money" },
      { key: "repeatYearly", label: "매년 반복", type: "bool" },
      { key: "isBig", label: "큰 행사", type: "bool" },
      { key: "done", label: "완료", type: "bool" },
      { key: "doneAt", label: "완료일", type: "date" },
    ],
    defaults: () => ({ category: "gathering", repeatYearly: false, isBig: false, checklist: [] }),
    describe: (i) => `${withDate(i.title, i.date)}${i.done ? " (완료)" : ""}`,
    log: { label: "완료" },
  },
  {
    key: "familyEvents.checklist",
    label: "일정 준비 항목",
    tab: "가족",
    parent: { key: "familyEvents", field: "checklist" },
    fields: [
      { key: "text", label: "내용", type: "text", required: true },
      { key: "done", label: "완료", type: "bool" },
    ],
    defaults: () => ({ done: false }),
    describe: (i) => s(i.text),
  },
  {
    key: "childGrowth",
    label: "아이 성장 기록",
    tab: "가족",
    fields: [
      { key: "date", label: "날짜", type: "date", required: true },
      { key: "heightCm", label: "키(cm)", type: "number", min: 0, max: 250 },
      { key: "weightKg", label: "몸무게(kg)", type: "number", min: 0, max: 200 },
      { key: "note", label: "메모", type: "text" },
    ],
    defaults: (today) => ({ date: today }),
    describe: (i) => [s(i.date), i.heightCm ? `${s(i.heightCm)}cm` : "", i.weightKg ? `${s(i.weightKg)}kg` : ""].filter(Boolean).join(" "),
  },
  {
    key: "child",
    label: "아이 정보",
    tab: "가족",
    singleton: true,
    fields: [
      { key: "name", label: "이름 · 태명", type: "text", required: true },
      { key: "dueDate", label: "출산 예정일", type: "date", required: true },
      { key: "birthDate", label: "출생일", type: "date" },
    ],
    describe: () => "아이 정보",
  },
  {
    key: "milestones",
    label: "육아 체크포인트 (검진 · 접종 · 행정)",
    tab: "가족",
    fields: [
      { key: "date", label: "예약일", type: "date" },
      { key: "time", label: "시각", type: "time" },
      { key: "memo", label: "메모", type: "text" },
      { key: "done", label: "완료", type: "bool" },
      { key: "doneAt", label: "완료일", type: "date" },
    ],
    describe: (i) => s(i.title),
    log: { label: "완료 체크" },
    indexLimit: 60,
  },

  /* ── 성장 · 취미 ── */
  {
    key: "habits",
    label: "꾸준함 (학습 · 운동 습관)",
    tab: "성장",
    fields: [
      { key: "title", label: "이름", type: "text", required: true },
      { key: "area", label: "영역", type: "enum", options: opts(HABIT_AREA_LABEL) },
      { key: "weeklyTarget", label: "주간 목표 횟수", type: "number", min: 1, max: 7 },
    ],
    defaults: () => ({ area: "study", weeklyTarget: 3, checkIns: [] }),
    describe: (i) => s(i.title),
    log: { label: "체크인", note: true },
  },
  {
    key: "hobbies",
    label: "취미",
    tab: "성장",
    fields: [
      { key: "name", label: "이름", type: "text", required: true },
      { key: "kind", label: "종류", type: "enum", options: opts(HOBBY_KIND_LABEL) },
    ],
    defaults: () => ({ kind: "other", projects: [], logs: [], sessions: [] }),
    describe: (i) => s(i.name),
    log: { label: "활동 기록", value: "기록값 (수심 m · 연습 분 · 읽은 쪽)", note: true },
  },
  {
    key: "hobbies.projects",
    label: "취미 목표 · 곡 · 책",
    tab: "성장",
    parent: { key: "hobbies", field: "projects" },
    fields: [
      { key: "title", label: "이름", type: "text", required: true },
      { key: "subtitle", label: "저자 · 작곡가", type: "text" },
      { key: "status", label: "상태", type: "enum", options: [{ value: "active", label: "진행 중" }, { value: "done", label: "완료" }] },
      { key: "current", label: "진행량", type: "number", min: 0 },
      { key: "total", label: "전체량", type: "number", min: 0 },
      { key: "startedAt", label: "시작일", type: "date" },
      { key: "doneAt", label: "완료일", type: "date" },
    ],
    defaults: (today) => ({ status: "active", startedAt: today }),
    describe: (i) => s(i.title),
  },
  {
    key: "hobbies.sessions",
    label: "취미 예약 일정",
    tab: "성장",
    parent: { key: "hobbies", field: "sessions" },
    fields: [
      { key: "title", label: "일정", type: "text", required: true },
      { key: "date", label: "날짜", type: "date", required: true },
      { key: "time", label: "시각", type: "time" },
      { key: "place", label: "장소", type: "text" },
    ],
    describe: (i) => withDate(i.title, i.date),
  },
  {
    key: "hobbies.logs",
    label: "취미 활동 기록",
    tab: "성장",
    parent: { key: "hobbies", field: "logs" },
    fields: [
      { key: "date", label: "날짜", type: "date", required: true },
      { key: "value", label: "기록값", type: "number", min: 0 },
      { key: "note", label: "메모", type: "text" },
    ],
    defaults: (today) => ({ date: today }),
    describe: (i) => [s(i.date), i.value != null ? s(i.value) : "", s(i.note)].filter(Boolean).join(" "),
  },

  /* ── 설정 ── */
  {
    key: "profile",
    label: "내 정보 · 예산",
    tab: "설정",
    singleton: true,
    fields: [
      { key: "name", label: "이름", type: "text" },
      { key: "monthlyBudget", label: "월 변동지출 예산", type: "money" },
    ],
    describe: () => "내 정보",
  },
];

export const ENTITY_KEYS = ENTITIES.map((e) => e.key) as EntityKey[];

export function entitySpec(key: string): EntitySpec | undefined {
  return ENTITIES.find((e) => e.key === key);
}

/* ───────── 경로 읽기 · 쓰기 ("action.placeName") ───────── */

export function getPath(item: Item, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Item)[k] : undefined), item);
}

export function setPath<T extends Item>(item: T, path: string, value: unknown): T {
  const [head, ...rest] = path.split(".");
  if (!rest.length) {
    const next = { ...item } as Item;
    if (value === undefined) delete next[head];
    else next[head] = value;
    return next as T;
  }
  const child = (item[head] && typeof item[head] === "object" ? item[head] : {}) as Item;
  return { ...item, [head]: setPath(child, rest.join("."), value) } as T;
}

/** 필드 묶음을 항목에 덮어쓴다 (null/undefined 값은 그 필드를 지운다) */
export function applyFields<T extends Item>(item: T, fields: Item): T {
  let out = item;
  for (const [k, v] of Object.entries(fields)) {
    // 추가 정보는 통째로 바꾸지 않고 라벨별로 합친다 (null 라벨은 지우기)
    if (k === "extras") out = { ...out, extras: mergeExtras(out.extras as Extras | undefined, v as Record<string, string | null>) };
    else out = setPath(out, k, v === null ? undefined : v);
  }
  return out;
}

/* ───────── 검증 ───────── */

const isDate = (v: unknown): v is ISODate => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(fromISO(v).getTime());

function toNum(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d.-]/g, "")) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

/** 필드 하나를 타입에 맞게 정리. 맞지 않으면 undefined(버림), null은 '지우기' */
export function coerceValue(f: FieldSpec, v: unknown): unknown {
  if (v === null) return f.required ? undefined : null;
  switch (f.type) {
    case "text": {
      if (typeof v !== "string" && typeof v !== "number") return undefined;
      const t = String(v).trim().slice(0, 200);
      return t || undefined;
    }
    case "number":
    case "money": {
      let n = toNum(v);
      if (n === undefined) return undefined;
      if (f.type === "money") n = Math.max(0, Math.round(n));
      if (f.min !== undefined && n < f.min) return undefined;
      if (f.max !== undefined && n > f.max) return undefined;
      return n;
    }
    case "date":
      return isDate(v) ? v : undefined;
    case "time": {
      const t = typeof v === "string" ? v.trim() : "";
      const m = /^(\d{1,2}):(\d{2})$/.exec(t);
      return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? `${m[1].padStart(2, "0")}:${m[2]}` : undefined;
    }
    case "bool":
      if (typeof v === "boolean") return v;
      if (v === "true" || v === "예") return true;
      if (v === "false" || v === "아니요") return false;
      return undefined;
    case "enum":
      return typeof v === "string" && f.options?.some((o) => o.value === v) ? v : undefined;
    case "url": {
      const t = typeof v === "string" ? v.trim() : "";
      return /^https?:\/\/\S+$/i.test(t) ? t.slice(0, 500) : undefined;
    }
    case "tags": {
      const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[,\n]/) : [];
      const out = list.map((x) => (typeof x === "string" ? x.trim().slice(0, 60) : "")).filter(Boolean).slice(0, 10);
      return out.length ? out : undefined;
    }
  }
}

/** AI가 보낸 필드 묶음 → 목록표에 있는 필드만, 타입에 맞게 */
export function coerceFields(spec: EntitySpec, raw: unknown): Item {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Item) : {};
  const out: Item = {};
  for (const f of spec.fields) {
    const v = f.key in src ? src[f.key] : getPath(src, f.key);
    if (v === undefined) continue;
    const c = coerceValue(f, v);
    if (c !== undefined) out[f.key] = c;
  }
  return out;
}

/** 추가할 때 빠진 필수 필드 라벨 */
export function missingRequired(spec: EntitySpec, item: Item): string[] {
  return spec.fields.filter((f) => f.required && (getPath(item, f.key) === undefined || getPath(item, f.key) === "")).map((f) => f.label);
}

/* ───────── AI 지시문용 목록 ───────── */

export function entityCatalogText(): string {
  return ENTITIES.map((e) => {
    const fields = e.fields
      .map((f) => {
        const t = f.type === "enum" ? f.options!.map((o) => o.value).join("|") : f.type === "money" ? "원 정수" : f.type === "tags" ? "문자열 배열" : f.type === "date" ? "YYYY-MM-DD" : f.type === "time" ? "HH:mm" : f.type;
        return `${f.key}${f.required ? "*" : ""}(${f.label}: ${t})`;
      })
      .join(", ");
    const flags = [e.parent ? `부모=${e.parent.key}` : "", e.singleton ? "하나뿐 · UPDATE만" : "", e.log ? `LOG=${e.log.label}${e.log.value ? `, value=${e.log.value}` : ""}` : ""].filter(Boolean).join(" · ");
    return `- ${e.key} [${e.label} / ${e.tab}]${flags ? ` (${flags})` : ""}: ${fields}`;
  }).join("\n");
}
