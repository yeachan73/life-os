/**
 * Life OS 도메인 타입 (schema v4).
 *
 * - 모든 엔티티 id는 완전한 UUID(`crypto.randomUUID()`)다. 시드 데이터도 생성 시점에 UUID로 바뀐다.
 * - 날짜는 로컬 기준 `YYYY-MM-DD` 문자열(ISODate).
 * - 저장 단위는 `AppData` 문서 하나다. Supabase 1단계에서는 `life_documents(user_id uuid pk, data jsonb, updated_at)`
 *   1행으로 그대로 옮기고, 2단계에서 컬렉션별 테이블로 쪼갠다. (docs: PROGRESS.md "Supabase 이관 계획")
 */

import type { Extras } from "@/lib/extras";

export type ID = string;
/** 로컬 날짜 `YYYY-MM-DD` */
export type ISODate = string;

/* ───────────────────────── 주기 · 관리 ───────────────────────── */

export type CareCategory = "personal" | "home" | "vehicle" | "health";

/** AI 액티브 제안의 [실행하기]에서 사용하는 실행 메타데이터 */
export interface CareActionMeta {
  placeName?: string;
  bookingUrl?: string;
  kakaoUrl?: string;
  phone?: string;
  /** 예: "토요일 오후 2시 이후" */
  preferredTime?: string;
  /** 예약 기본 문구. {date}, {time}, {place} 치환자 지원 */
  bookingMessage?: string;
}

export interface CareItem {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  name: string;
  category: CareCategory;
  /** 권장 주기(일) */
  intervalDays: number;
  lastDoneAt: ISODate;
  /** 최근 실행 이력 (최신순) */
  history: ISODate[];
  /** 한 날짜별 메모 (어디서 · 누구에게 · 어떻게) — 나중에 제안 · 판단에 쓰려고 쌓아둔다 */
  notes?: Record<ISODate, string>;
  memo?: string;
  action: CareActionMeta;
}

export type CareStatus = "ok" | "soon" | "overdue";

export interface HealthRecord {
  date: ISODate;
  value: number;
  note?: string;
}

/** 본인 건강검진 핵심 수치 (주기·관리 탭 > 건강 기록) */
export interface HealthMetric {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  label: string;
  unit: string;
  refMin?: number;
  refMax?: number;
  /** 값이 낮을수록 좋은 지표인지 (콜레스테롤 등) */
  lowerIsBetter?: boolean;
  records: HealthRecord[];
}

export type RoutineTiming = "morning" | "lunch" | "evening" | "night";

/** 영양제 · 생활 루틴 (주기·관리 탭 > 건강 기록) */
export interface Routine {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  name: string;
  kind: "supplement" | "routine";
  timing: RoutineTiming;
  dose?: string;
  log: ISODate[];
  /** 체크한 날짜별 메모 */
  notes?: Record<ISODate, string>;
}

/* ───────────────────────── 자산 · 소비 ───────────────────────── */

export type ExpenseCategory =
  | "food"
  | "cafe"
  | "transport"
  | "shopping"
  | "living"
  | "health"
  | "culture"
  | "family"
  | "etc";

/** 변동 지출. 고정비(보험·통신·구독)는 `FixedCost`로만 관리해 이중 집계를 막는다. */
export interface Expense {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  title: string;
  amount: number;
  category: ExpenseCategory;
  date: ISODate;
  memo?: string;
}

export type AssetType = "cash" | "savings" | "investment" | "pension" | "realestate" | "loan";

export interface Asset {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  name: string;
  institution: string;
  type: AssetType;
  /** 대출은 양수로 저장하고 type으로 부채 처리 */
  amount: number;
}

/** 고정비 카테고리 — 보험 / 통신·인터넷 / OTT·디지털 / 쇼핑·배달 멤버십 */
export type FixedCostCategory = "insurance" | "telecom" | "ott" | "membership";
export type BillingCycle = "monthly" | "yearly";

/** 고정비 (보험료, 통신비, 구독, 멤버십) */
export interface FixedCost {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  name: string;
  category: FixedCostCategory;
  cycle: BillingCycle;
  /** 1회 결제 금액 (월간이면 월 금액, 연간이면 연 금액) */
  amount: number;
  /** 결제일 (1~31). 월간: 매월 N일 / 연간: billingMonth월 N일 */
  billingDay: number;
  /** 연간 결제 월 (1~12) */
  billingMonth?: number;
  paymentMethod?: string;
  /** 약정·갱신 만료일 */
  contractEndsAt?: ISODate;
  memo?: string;
  manageUrl?: string;
  /** false면 일시정지 — 합계·알림에서 제외 */
  active: boolean;
}

/** 리워드가 보이는 탭: 여행(항공·호텔) / 생활(쇼핑·카드) */
export type RewardGroup = "travel" | "life";
export type RewardKind = "airline" | "hotel" | "card" | "shopping";

/**
 * 포인트 · 마일리지 · 멤버십 등급 통합 모델.
 * group=travel → 여행 탭 "티어 · 마일리지", group=life → 자산 탭 "포인트 · 멤버십".
 */
export interface RewardProgram {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  group: RewardGroup;
  kind: RewardKind;
  name: string;
  tier?: string;
  balance: number;
  /** "P" | "마일" | "원" 등 */
  unit: string;
  /** 등급 유지/승급 실적 */
  progressLabel?: string;
  progressCurrent?: number;
  progressTarget?: number;
  progressUnit?: string;
  /** 등급 만료(또는 실적 산정 마감)일 */
  tierExpiresAt?: ISODate;
  /** 가장 가까운 소멸 예정량 */
  expiringAmount?: number;
  expiresAt?: ISODate;
  url?: string;
  /** 회원번호 · 회원 이름 (패스 · 카드 이미지 연동으로 채워진다) */
  memberNumber?: string;
  memberName?: string;
  /** 체크인용 바코드 원문 — 있으면 카드를 눌렀을 때 QR로 보여준다 */
  qrPayload?: string;
  /** 애플 월렛 바코드 형식 (PKBarcodeFormatQR 등). 없으면 QR */
  qrFormat?: string;
  /** 애플 월렛 패스 연결 키 `passTypeIdentifier/serialNumber` — 자동 갱신 대상. 토큰은 서버 DB에만 둔다 */
  walletKey?: string;
  /** 마지막 연동 · 자동 갱신 시각 (ISO) */
  lastSyncedAt?: string;
  syncSource?: "pkpass" | "image";
}

export type WishPriority = "high" | "mid" | "low";

export interface WishItem {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  name: string;
  price: number;
  priority: WishPriority;
  /** 구매 예정일 — 현금흐름 집중 경고에 사용 */
  targetDate?: ISODate;
  memo?: string;
  link?: string;
  purchased: boolean;
  purchasedAt?: ISODate;
}

/* ───────────── 카드 · 혜택 (놓치면 손해 보는 혜택) ───────────── */

/** 진행중 / 조건달성 / 해지대기 / 해지완료 */
export type CardPromoStatus = "active" | "achieved" | "cancel-wait" | "cancelled";

/** 신용카드 신규 발급 · 실적 이벤트와 해지 시점 관리 */
export interface CardPromo {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  cardName: string;
  /** 이벤트 내용 (예: "3개월 30만원 이용 시 15만원 캐시백") */
  event: string;
  /** 목표 실적 금액 */
  targetAmount: number;
  /** 현재 누적 사용액 — AI 자동 수집 지출이 매칭되면 자동 합산 */
  currentAmount: number;
  /** 실적 마감일 */
  deadline: ISODate;
  /** 혜택 지급 예정일 */
  rewardDate?: ISODate;
  /** 해지 권장일 (유지 조건 종료일) */
  cancelAfter?: ISODate;
  status: CardPromoStatus;
  /** 승인 문자 매칭용 별칭 (예: "현대", "현대카드") */
  aliases?: string[];
  memo?: string;
}

/** 기프티콘 · 쿠폰 */
export interface Gifticon {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  brand: string;
  item: string;
  amount?: number;
  expiresAt: ISODate;
  /** 보낸 사람 등 */
  memo?: string;
  used: boolean;
  usedAt?: ISODate;
}

export type RaffleResult = "pending" | "won" | "lost";

/** 리뷰 · 응모 이벤트 */
export interface RaffleEvent {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  title: string;
  enteredAt: ISODate;
  /** 당첨자 발표일 */
  announceAt: ISODate;
  link?: string;
  memo?: string;
  result: RaffleResult;
}

/* ───────────────────────── 여행 ───────────────────────── */

export interface ChecklistItem {
  id: ID;
  text: string;
  done: boolean;
}

export interface TripFlight {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (좌석 · 객실 타입 등). 화면에는 항목을 눌렀을 때만 */
  extras?: Extras;
  airline: string;
  flightNo: string;
  date: ISODate;
  from: string;
  to: string;
  departTime?: string;
  /** "09:15" 또는 "01:00 +1" */
  arriveTime?: string;
  /** 예약번호(PNR) */
  pnr?: string;
}

export interface TripStay {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (좌석 · 객실 타입 등). 화면에는 항목을 눌렀을 때만 */
  extras?: Extras;
  name: string;
  checkIn: ISODate;
  checkOut: ISODate;
  confirmations: string[];
  freeCancelUntil?: ISODate;
  paid: boolean;
  note?: string;
}

export interface TripCar {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (좌석 · 객실 타입 등). 화면에는 항목을 눌렀을 때만 */
  extras?: Extras;
  company: string;
  place?: string;
  pickupDate: ISODate;
  pickupTime?: string;
  returnDate: ISODate;
  returnTime?: string;
  reservationNo?: string;
  note?: string;
}

export interface TripPlan {
  id: ID;
  date: ISODate;
  time?: string;
  title: string;
  note?: string;
}

export interface Trip {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  title: string;
  destination: string;
  startDate: ISODate;
  endDate: ISODate;
  companions?: string;
  budget?: number;
  totalCost?: number;
  memo?: string;
  flights: TripFlight[];
  stays: TripStay[];
  cars: TripCar[];
  plans: TripPlan[];
  checklist: ChecklistItem[];
}

/* ───────────────────────── 가족 · 육아 ───────────────────────── */

/** todo: 날짜가 있는 할 일 (예: "포인트 연장하기") — 완료할 때까지 지나도 남아 있다 */
export type FamilyEventCategory = "todo" | "birthday" | "anniversary" | "occasion" | "gathering" | "hospital";

/** 가족 일정 · 경조사 */
export interface FamilyEvent {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  title: string;
  category: FamilyEventCategory;
  date: ISODate;
  /** 기간 일정의 마지막 날 (예: 산후조리원 2주 → 퇴소일). 없으면 하루 일정 */
  endDate?: ISODate;
  time?: string;
  location?: string;
  memo?: string;
  /** 선물 · 경조사 메모 (예: "금반지 반 돈") */
  giftMemo?: string;
  /** 축의금·선물 예산 */
  amount?: number;
  /** 매년 반복 (생일 · 기념일) — 다음 발생일을 자동 계산 */
  repeatYearly: boolean;
  isBig: boolean;
  checklist: ChecklistItem[];
  /** 같은 대상의 주기 항목 (예: 치과 예약 ↔ 치과 스케일링 주기) — 제안 병합에 사용 */
  careId?: ID;
  /** 했음 (할 일 체크 · AI 비서에게 "했어"라고 말하면) */
  done?: boolean;
  doneAt?: ISODate;
}

/** 아이 생애주기 트래커 기준 정보 */
export interface ChildProfile {
  /** 이름 또는 태명 */
  name: string;
  /** 출산 예정일 */
  dueDate: ISODate;
  /** 출생일 — 입력하면 출생 이후 일정의 기준일이 예정일 → 출생일로 바뀐다 */
  birthDate?: ISODate;
}

/** 마일스톤(템플릿 key 단위)의 사용자 상태 */
export interface MilestoneState {
  done?: boolean;
  doneAt?: ISODate;
  /** 실제 예약일 (없으면 권장일 사용) */
  date?: ISODate;
  time?: string;
  memo?: string;
}

/** 아이 성장 기록 */
export interface ChildGrowthRecord {
  id: ID;
  date: ISODate;
  heightCm?: number;
  weightKg?: number;
  note?: string;
}

/* ───────────────────────── 성장 · 취미 ───────────────────────── */

export type HabitArea = "study" | "fitness";

/** 꾸준함 트래커 (학습 · 운동) — 주간 목표 횟수 + 원터치 체크인 */
export interface Habit {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  title: string;
  area: HabitArea;
  /** 주당 목표 횟수 (1~7) */
  weeklyTarget: number;
  checkIns: ISODate[];
  /** 체크인한 날짜별 메모 */
  notes?: Record<ISODate, string>;
}

export type HobbyKind = "freediving" | "piano" | "reading" | "other";

/** 취미의 진행 단위: 피아노 곡 / 책 / 자격·트레이닝 목표 */
export interface HobbyProject {
  id: ID;
  title: string;
  /** 저자 · 작곡가 등 */
  subtitle?: string;
  status: "active" | "done";
  /** 진행량 (쪽 · % · 회차) */
  current?: number;
  total?: number;
  startedAt?: ISODate;
  doneAt?: ISODate;
}

/** 취미 활동 로그 (value: 최대 수심 m / 연습 분 / 읽은 쪽) */
export interface HobbyLog {
  id: ID;
  date: ISODate;
  value?: number;
  note?: string;
}

/** 예약된 취미 일정 (통합 타임라인 · 일정 충돌 감지 대상) */
export interface HobbySession {
  id: ID;
  date: ISODate;
  time?: string;
  title: string;
  place?: string;
}

export interface Hobby {
  id: ID;
  /** 정해진 칸이 없는 세부 정보 (라벨 → 값). 화면에는 [자세히]에서만 */
  extras?: Extras;
  name: string;
  kind: HobbyKind;
  projects: HobbyProject[];
  logs: HobbyLog[];
  sessions: HobbySession[];
}

/* ───────────────────────── AI 제안함 ───────────────────────── */

export type SuggestionSource =
  | "conflict"
  | "cashflow"
  | "context"
  | "care"
  | "family"
  | "baby"
  | "trip"
  | "reward"
  | "subscription"
  | "renewal"
  | "budget"
  | "hobby"
  | "benefit";
export type SuggestionSeverity = "high" | "mid" | "low";

export interface SuggestionAction {
  copyText?: string;
  url?: string;
  phone?: string;
  /** 앱 내부 이동 경로 */
  href?: string;
}

export interface Suggestion {
  /** 발생(occurrence) 단위 고유 키 — 완료/미루기 상태의 기준 */
  key: string;
  source: SuggestionSource;
  refId: ID;
  severity: SuggestionSeverity;
  title: string;
  body: string;
  actionLabel: string;
  action: SuggestionAction;
  /** [완료 처리] 동작: 주기 리셋 / 육아 마일스톤 완료 / 기프티콘 사용 완료 / 단순 숨김 */
  completable: "care" | "milestone" | "gifticon" | "dismiss";
}

export interface InboxState {
  /** key → 완료 처리한 날짜 */
  dismissed: Record<string, ISODate>;
  /** key → 이 날짜까지 숨김 */
  snoozedUntil: Record<string, ISODate>;
}

/* ───────────────────────── 메일 연동 (Gmail → /api/mail/ingest) ───────────────────────── */

/** 메일 반영 되돌리기 정보: 최상위 목록의 항목 하나 (before가 null이면 새로 만든 항목) */
export interface MailUndo {
  key: string;
  id: ID;
  before: unknown | null;
}

/** 메일 한 통을 처리한 기록 */
export interface MailLogEntry {
  /** Gmail 메시지 id (중복 처리 방지) */
  id: string;
  /** 처리한 시각 (ISO) */
  at: string;
  /** 메일을 받은 시각 (ISO) */
  receivedAt?: string;
  from: string;
  subject: string;
  /** 한 줄 요약 (예: "힐튼 도쿄 예약 확정") */
  summary: string;
  /** applied: 자동 반영 · review: 확인 필요 · skipped: 반영할 내용 없음 · undone: 되돌림 · done: 확인 완료 */
  status: "applied" | "review" | "skipped" | "undone" | "done";
  /** 반영한 내용 (예: "숙소 추가 · 힐튼 도쿄 (2027-01-10)") */
  lines: string[];
  /** 자동으로 넣지 못해 확인이 필요한 액션 (IngestAction) */
  pending?: unknown[];
  undo?: MailUndo[];
}

/** AI 연결 상태: Gemini 정상 / 키 없음(규칙 기반) / Gemini 호출 실패(규칙 기반 폴백) */
export type AiStatus = "gemini" | "no-key" | "gemini-error";

export interface BriefingResponse {
  source: "gemini" | "rule";
  aiStatus: AiStatus;
  generatedAt: string;
  /** Gemini가 다듬은 헤드라인 (규칙 기반이면 빈 문자열 — 클라이언트가 직접 계산) */
  headline: string;
  /** key별로 다듬은 문구. 제안 카드 자체는 항상 클라이언트가 계산한다 */
  rewrites: BriefingRewrite[];
}

export interface BriefingRewrite {
  key: string;
  title: string;
  body: string;
}

/* ───────────────────────── 루트 문서 ───────────────────────── */

export interface Profile {
  name: string;
  monthlyBudget: number;
}

export interface AppMeta {
  /** 샘플 데이터로 시작했는지 — 홈 상단 안내 배너 */
  sample: boolean;
  sampleBannerHidden?: boolean;
  createdAt: ISODate;
}

export interface AppData {
  schemaVersion: number;
  meta: AppMeta;
  profile: Profile;
  /* 주기 · 관리 */
  careItems: CareItem[];
  healthMetrics: HealthMetric[];
  routines: Routine[];
  /* 자산 · 소비 */
  expenses: Expense[];
  assets: Asset[];
  fixedCosts: FixedCost[];
  rewards: RewardProgram[];
  wishlist: WishItem[];
  cardPromos: CardPromo[];
  gifticons: Gifticon[];
  raffles: RaffleEvent[];
  /* 여행 */
  trips: Trip[];
  /* 가족 · 육아 */
  child: ChildProfile | null;
  milestones: Record<string, MilestoneState>;
  childGrowth: ChildGrowthRecord[];
  familyEvents: FamilyEvent[];
  /* 성장 · 취미 */
  habits: Habit[];
  hobbies: Hobby[];
  /* 제안함 */
  inbox: InboxState;
  /* 메일 연동 기록 (최근 40건) */
  mailLog?: MailLogEntry[];
  /* 멤버십 패스 갱신 주기 (모든 멤버십 공통) */
  walletSync?: WalletSyncSetting;
}

/** 멤버십 패스 갱신 주기 — 매일 06:00(KST) 자동 갱신이 이 값을 보고 공간 전체를 한꺼번에 갱신할지 정한다 */
export type WalletSyncInterval = "daily" | "3d" | "weekly" | "manual";

export interface WalletSyncSetting {
  interval: WalletSyncInterval;
  /** 마지막으로 모든 멤버십을 한꺼번에 갱신한 시각 (자동 · [지금 갱신] 모두, ISO) */
  lastRunAt?: string;
}
