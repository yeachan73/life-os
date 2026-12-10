/**
 * 데이터 저장소: localStorage + 한국어 시드 데이터 + 스키마 마이그레이션.
 *
 * - 시드 날짜는 "오늘" 기준 상대값으로 생성되므로 언제 처음 열어도 초과/임박/여유, 일정 충돌이 섞여 보인다.
 *   (출산 예정일 2027-05-15만 고정값)
 * - 시드는 사람이 읽기 쉬운 id로 작성한 뒤 `reassignIds()`에서 전부 UUID로 바꾼다.
 * - 저장 단위는 `AppData` 문서 1개 → Supabase 모드에서는 `life_os_state.data jsonb` 1행(household_key='default')에 그대로 저장한다.
 *   `getRepository()`가 환경변수에 따라 구현체를 고르므로 UI · Store는 바뀌지 않는다.
 */
import type {
  AppData,
  CardPromo,
  CareItem,
  ChecklistItem,
  Expense,
  ExpenseCategory,
  FamilyEvent,
  FamilyEventCategory,
  FixedCost,
  Gifticon,
  Habit,
  HealthMetric,
  Hobby,
  ISODate,
  MilestoneState,
  RaffleEvent,
  RewardProgram,
  Routine,
  Trip,
  WishItem,
} from "@/types";
import { LoadError, type LifeRepository } from "@/lib/repository";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseRepository } from "@/lib/supabase/repository";
import { addDays, fromISO, todayISO } from "@/lib/date";
import { buildMilestones } from "@/lib/family";
import { isUUID, uid } from "@/lib/utils";
import { parseWalletSync } from "@/lib/wallet/schedule";

/** v2: 구독 → 고정비 / v3: 여행 분리 / v4: 6탭 재편 · UUID · 리워드 통합 · fixedCosts / v5: 카드·혜택 */
export const SCHEMA_VERSION = 5;
const STORAGE_KEY = "life-os:data:v1";

/* ───────────────────────── Seed ───────────────────────── */

function naverMap(query: string) {
  return `https://map.naver.com/p/search/${encodeURIComponent(query)}`;
}

function history(last: ISODate, interval: number, count = 4, jitter: number[] = [0, 3, -2, 4]): ISODate[] {
  const out: ISODate[] = [last];
  let cursor = last;
  for (let i = 1; i < count; i++) {
    cursor = addDays(cursor, -(interval + (jitter[i] ?? 0)));
    out.push(cursor);
  }
  return out;
}

function care(
  id: string,
  name: string,
  category: CareItem["category"],
  intervalDays: number,
  daysAgo: number,
  today: ISODate,
  action: CareItem["action"] = {},
  memo?: string,
): CareItem {
  const last = addDays(today, -daysAgo);
  return { id, name, category, intervalDays, lastDoneAt: last, history: history(last, intervalDays), action, memo };
}

function seedCare(t: ISODate): CareItem[] {
  return [
    care("care_hair", "머리 커트", "personal", 30, 32, t, {
      placeName: "연남 단골 미용실",
      bookingUrl: naverMap("연남동 미용실"),
      preferredTime: "토요일 오후 2시 이후",
      bookingMessage: "안녕하세요! {date} {time}쯤 커트 예약 가능할까요? 지난번처럼 기장은 다듬는 정도로 부탁드려요.",
    }, "앞머리만 살짝, 옆은 귀 덮게"),
    care("care_nail", "젤네일 교체", "personal", 21, 19, t, {
      placeName: "합정 네일살롱",
      bookingUrl: naverMap("합정 네일"),
      preferredTime: "평일 저녁 7시",
      bookingMessage: "안녕하세요, {date} {time}에 젤네일 제거 후 원컬러 예약 가능할까요?",
    }),
    care("care_brow", "눈썹 정리", "personal", 28, 11, t),
    care("care_clean", "집 대청소", "home", 14, 16, t, { preferredTime: "일요일 오전" }, "화장실 줄눈, 베란다 창틀까지"),
    care("care_fridge", "냉장고 정리", "home", 7, 6, t, {}, "유통기한 지난 소스류 체크"),
    care("care_bedding", "침구 세탁", "home", 14, 9, t),
    care("care_grocery", "식재료 장보기", "home", 10, 8, t, {
      placeName: "컬리",
      bookingUrl: "https://www.kurly.com",
      preferredTime: "목요일 밤 11시 전 주문",
      bookingMessage: "장보기 목록: 계란 30구, 우유 2개, 두부, 대파, 닭가슴살, 그릭요거트·견과류(임산부 간식)",
    }),
    care("care_oil", "엔진오일 교체", "vehicle", 180, 152, t, {
      placeName: "동네 카센터",
      bookingUrl: naverMap("엔진오일 교체"),
      preferredTime: "토요일 오전 10시",
      bookingMessage: "안녕하세요, {date} {time}에 엔진오일 교체 예약하고 싶어요. 차종은 아반떼 CN7입니다.",
    }, "주행 8,000km마다"),
    care("care_aircon", "에어컨 필터 청소", "vehicle", 90, 97, t, {}, "거실 스탠드 + 안방 벽걸이"),
    care("care_water", "정수기 필터 교체", "vehicle", 120, 41, t),
    care("care_dental", "치과 스케일링", "health", 180, 176, t, {
      placeName: "바른이치과",
      bookingUrl: naverMap("치과 스케일링"),
      preferredTime: "평일 오전 10시",
      bookingMessage: "안녕하세요, {date} {time}에 스케일링 예약 가능할까요? 건강보험 적용으로 부탁드립니다.",
    }, "연 1회 건강보험 적용"),
    care("care_checkup", "국가건강검진", "health", 365, 301, t, {
      bookingUrl: "https://www.nhis.or.kr",
      preferredTime: "평일 오전 8시 (공복)",
    }),
    care("care_eye", "안과 정기검진", "health", 365, 122, t),
  ];
}

/** 변동 지출만 — 통신비·보험료처럼 고정비에 등록된 항목은 넣지 않는다 (이중 집계 방지) */
const EXPENSE_SEED: [number, string, number, ExpenseCategory][] = [
  [0, "점심 김치찌개", 9500, "food"],
  [0, "스타벅스 디카페인 라떼", 5300, "cafe"],
  [1, "컬리 장보기", 68400, "food"],
  [1, "지하철·버스", 4200, "transport"],
  [2, "임산부 영양제 (엽산·철분)", 39800, "health"],
  [2, "저녁 배달 (치킨)", 26000, "food"],
  [3, "CGV 영화", 30000, "culture"],
  [4, "주유", 72000, "transport"],
  [4, "다이소 생활용품", 12300, "living"],
  [5, "약국 (감기약)", 8700, "health"],
  [6, "회사 동료 점심", 14000, "food"],
  [7, "배냇저고리 · 손싸개 세트", 54900, "family"],
  [8, "올리브영", 32600, "shopping"],
  [9, "관리비", 186000, "living"],
  [10, "주말 외식 (고깃집)", 87000, "food"],
  [11, "카페 디저트", 11800, "cafe"],
  [12, "무신사 니트", 59000, "shopping"],
  [13, "택시", 13600, "transport"],
  [14, "산부인과 진료비", 26200, "health"],
  [15, "이마트 장보기", 94300, "food"],
  [16, "태교 클래스 (요가)", 40000, "family"],
  [17, "점심 샐러드", 11500, "food"],
  [18, "전기·가스", 78400, "living"],
  [19, "교보문고 책 2권", 33000, "culture"],
  [20, "편의점", 7400, "food"],
  [21, "주유", 68000, "transport"],
  [22, "조카 생일 선물", 42000, "family"],
  [23, "치과 소독", 15000, "health"],
  [24, "카페", 4800, "cafe"],
  [25, "주말 브런치", 38000, "food"],
  [26, "세탁소", 18000, "living"],
  [27, "쿠팡 생필품", 47200, "living"],
  [28, "점심", 9000, "food"],
  [29, "지하철", 2900, "transport"],
  [31, "이마트 장보기", 102400, "food"],
  [33, "가족 외식", 92000, "food"],
  [35, "겨울 이불", 129000, "shopping"],
  [38, "주유", 70000, "transport"],
  [40, "관리비", 179000, "living"],
];

function seedExpenses(t: ISODate): Expense[] {
  return EXPENSE_SEED.map(([ago, title, amount, category], i) => ({ id: `exp_${i}`, title, amount, category, date: addDays(t, -ago) }));
}

function seedFixedCosts(t: ISODate): FixedCost[] {
  const dayOf = (offset: number) => fromISO(addDays(t, offset)).getDate();
  const yearlyAt = (offset: number) => {
    const d = fromISO(addDays(t, offset));
    return { billingMonth: d.getMonth() + 1, billingDay: d.getDate() };
  };
  return [
    {
      id: "fc_ins_health", name: "실손의료보험", category: "insurance", cycle: "monthly", amount: 38_200, billingDay: dayOf(11),
      paymentMethod: "국민은행 자동이체", contractEndsAt: addDays(t, 196),
      memo: "4세대 실손 · 급여 80% / 비급여 70% 보장, 통원 자기부담 1만원", manageUrl: "https://www.samsungfire.com", active: true,
    },
    {
      id: "fc_ins_fetal", name: "태아 · 어린이보험", category: "insurance", cycle: "monthly", amount: 48_600, billingDay: dayOf(25),
      paymentMethod: "국민은행 자동이체", memo: "22주 전 가입 완료 · 출생 후 자녀 정보로 등재 필요", active: true,
    },
    {
      id: "fc_ins_car", name: "자동차보험", category: "insurance", cycle: "yearly", amount: 784_000, ...yearlyAt(18),
      paymentMethod: "현대카드 M", contractEndsAt: addDays(t, 18),
      memo: "다이렉트 · 부부한정 · 마일리지 특약(연 1만km 이하) · 대물 10억", manageUrl: "https://direct.hi.co.kr", active: true,
    },
    {
      id: "fc_tel_mobile", name: "휴대폰 요금제", category: "telecom", cycle: "monthly", amount: 52_250, billingDay: dayOf(7),
      paymentMethod: "신한카드 Deep Dream", contractEndsAt: addDays(t, 87),
      memo: "5G 데이터 무제한 · 선택약정 25% 할인 적용가", manageUrl: "https://www.tworld.co.kr", active: true,
    },
    {
      id: "fc_tel_home", name: "집 인터넷 + IPTV", category: "telecom", cycle: "monthly", amount: 38_500, billingDay: dayOf(14),
      paymentMethod: "신한카드 Deep Dream", contractEndsAt: addDays(t, 24),
      memo: "기가 인터넷 500M + IPTV 베이직 · 3년 약정 · 휴대폰 결합할인 적용", manageUrl: "https://www.kt.com", active: true,
    },
    {
      id: "fc_youtube", name: "유튜브 프리미엄", category: "ott", cycle: "monthly", amount: 14_900, billingDay: dayOf(9),
      paymentMethod: "현대카드 M", memo: "광고 제거 · 유튜브 뮤직 포함", manageUrl: "https://www.youtube.com/paid_memberships", active: true,
    },
    {
      id: "fc_netflix", name: "넷플릭스 스탠다드", category: "ott", cycle: "monthly", amount: 13_500, billingDay: dayOf(2),
      paymentMethod: "현대카드 M", memo: "동시접속 2명 · 가족과 공유", manageUrl: "https://www.netflix.com/account", active: true,
    },
    {
      id: "fc_icloud", name: "iCloud+ 200GB", category: "ott", cycle: "monthly", amount: 4_400, billingDay: dayOf(12),
      paymentMethod: "토스뱅크 체크카드", memo: "사진 백업 · 가족 공유", manageUrl: "https://www.icloud.com", active: true,
    },
    {
      id: "fc_coupang", name: "쿠팡 와우", category: "membership", cycle: "monthly", amount: 7_890, billingDay: dayOf(16),
      paymentMethod: "토스뱅크 체크카드", memo: "로켓배송 무료 · 쿠팡이츠 무료배달 · 쿠팡플레이", manageUrl: "https://www.coupang.com", active: true,
    },
    {
      id: "fc_naver", name: "네이버플러스 멤버십", category: "membership", cycle: "yearly", amount: 47_400, ...yearlyAt(52),
      paymentMethod: "네이버페이 포인트 · 현대카드 M", memo: "스마트스토어 최대 5% 적립 · 넷플릭스 광고형 포함", manageUrl: "https://nid.naver.com/membership/my", active: true,
    },
    {
      id: "fc_baemin", name: "배민클럽", category: "membership", cycle: "monthly", amount: 3_990, billingDay: dayOf(20),
      paymentMethod: "토스뱅크 체크카드", memo: "알뜰배달 무료 · 한집배달 할인", manageUrl: "https://www.baemin.com", active: false,
    },
  ];
}

function seedRewards(t: ISODate): RewardProgram[] {
  // 힐튼 등급은 실적 연도 다음 해 3월 31일까지 유지
  const year = Number(t.slice(0, 4)) + (Number(t.slice(5, 7)) > 3 ? 1 : 0);
  return [
    {
      id: "rw_hilton", group: "travel", kind: "hotel", name: "힐튼 아너스", tier: "다이아몬드", balance: 292_000, unit: "P",
      progressLabel: "다이아몬드 유지", progressCurrent: 46, progressTarget: 60, progressUnit: "박",
      tierExpiresAt: `${year}-03-31`, url: "https://www.hilton.com/ko/hilton-honors/",
    },
    {
      id: "rw_asiana", group: "travel", kind: "airline", name: "아시아나클럽", tier: "골드", balance: 200_400, unit: "마일",
      progressLabel: "골드 유지", progressCurrent: 27_400, progressTarget: 40_000, progressUnit: "마일",
      tierExpiresAt: addDays(t, 212), expiringAmount: 8_500, expiresAt: addDays(t, 31), url: "https://flyasiana.com",
    },
    {
      id: "rw_skypass", group: "travel", kind: "airline", name: "대한항공 스카이패스", tier: "모닝캄", balance: 32_480, unit: "마일",
      progressLabel: "프리미엄 승급", progressCurrent: 58_300, progressTarget: 500_000, progressUnit: "마일",
      expiringAmount: 4_000, expiresAt: addDays(t, 58), url: "https://www.koreanair.com",
    },
    { id: "rw_amex", group: "travel", kind: "card", name: "아멕스 멤버십 리워즈", balance: 86_400, unit: "P", url: "https://www.americanexpress.com/ko-kr/" },
    { id: "rw_cjone", group: "life", kind: "shopping", name: "CJ ONE", balance: 18_420, unit: "P", expiringAmount: 6_300, expiresAt: addDays(t, 9), url: "https://www.cjone.com" },
    { id: "rw_happy", group: "life", kind: "shopping", name: "해피포인트", balance: 3_200, unit: "P", expiringAmount: 3_200, expiresAt: addDays(t, 5), url: "https://www.happypointcard.com" },
    { id: "rw_npay", group: "life", kind: "shopping", name: "네이버페이 포인트", balance: 12_050, unit: "원", expiringAmount: 2_100, expiresAt: addDays(t, 21), url: "https://pay.naver.com" },
    { id: "rw_shinhan", group: "life", kind: "card", name: "마이신한포인트", balance: 23_400, unit: "P", expiringAmount: 1_800, expiresAt: addDays(t, 74) },
  ];
}

function seedWishlist(t: ISODate): WishItem[] {
  return [
    { id: "w_stroller", name: "유모차 (디럭스 · 휴대용 겸용)", price: 1_290_000, priority: "high", targetDate: addDays(t, 64), purchased: false, memo: "베이비페어 할인 때 구매" },
    { id: "w_carseat", name: "신생아 카시트 (바구니형)", price: 590_000, priority: "high", targetDate: addDays(t, 130), purchased: false, memo: "ISOFIX · 유모차 호환 확인" },
    { id: "w_pillow", name: "임산부 바디필로우", price: 69_000, priority: "high", purchased: false },
    { id: "w_robot", name: "로봇청소기 (물걸레 겸용)", price: 1_190_000, priority: "mid", purchased: false, memo: "블랙프라이데이 가격 확인" },
    { id: "w_chair", name: "캠핑 의자 2개", price: 98_000, priority: "low", purchased: false },
    { id: "w_pods", name: "무선 이어폰", price: 359_000, priority: "high", purchased: true, purchasedAt: addDays(t, -14) },
  ];
}

/* ───────── 여행 (Trip Agent 폴더의 실제 여행 패턴 기반 · 예약번호는 모두 가상 값) ───────── */

function seedTrips(t: ISODate): Trip[] {
  const c = (id: string, text: string, done = false): ChecklistItem => ({ id, text, done });
  const d = (n: number) => addDays(t, n);
  const past = (
    id: string, title: string, destination: string, startDate: ISODate, endDate: ISODate,
    totalCost: number | undefined, memo: string, companions?: string,
  ): Trip => ({ id, title, destination, startDate, endDate, totalCost, memo, companions, flights: [], stays: [], cars: [], plans: [], checklist: [] });

  return [
    {
      id: "trip_gangneung", title: "강릉 태교 1박", destination: "강원 강릉 · 안목해변",
      startDate: d(6), endDate: d(7), companions: "배우자", budget: 350_000, memo: "오션뷰 호텔 · 초당 순두부",
      flights: [], cars: [],
      stays: [{ id: "s1", name: "강릉 씨마크 호텔", checkIn: d(6), checkOut: d(7), confirmations: ["SM-20391845"], freeCancelUntil: d(4), paid: true, note: "오션뷰 · 조식 포함" }],
      plans: [
        { id: "p1", date: d(6), time: "10:00", title: "서울 출발 (KTX 강릉선)" },
        { id: "p2", date: d(7), time: "17:00", title: "강릉역 → 서울 복귀" },
      ],
      checklist: [c("c1", "KTX 왕복 예매", true), c("c2", "산모수첩 · 상비약"), c("c3", "따뜻한 외투")],
    },
    {
      id: "trip_hokuriku", title: "호쿠리쿠 · 다카야마 설경 여행", destination: "일본 고마쓰 · 다카야마 · 시라카와고 · 도야마",
      startDate: d(28), endDate: d(32), companions: "배우자 (태교여행)", budget: 2_500_000,
      memo: "설경 온천 + 육아용품 쇼핑 · 렌터카 일주",
      flights: [
        { id: "f1", airline: "대한항공", flightNo: "KE2189", date: d(28), from: "ICN T2", to: "KMQ 고마쓰", departTime: "07:25", arriveTime: "09:15", pnr: "7KQ2MD" },
        { id: "f2", airline: "대한항공", flightNo: "KE2190", date: d(32), from: "KMQ 고마쓰", to: "ICN T2", departTime: "10:25", arriveTime: "12:25", pnr: "7KQ2MD" },
      ],
      stays: [
        { id: "s1", name: "힐튼 다카야마 리조트", checkIn: d(28), checkOut: d(30), confirmations: ["3184920517", "3184920763"], freeCancelUntil: d(27), paid: false, note: "1박씩 2건 · 체크인 시 연박 링크 요청" },
        { id: "s2", name: "오쿠히다 온천 료칸", checkIn: d(30), checkOut: d(31), confirmations: ["RT-48213907"], paid: true, note: "석식 18:00 · 전세탕 예약" },
        { id: "s3", name: "도야마역 비즈니스 호텔", checkIn: d(31), checkOut: d(32), confirmations: ["HT58302941"], freeCancelUntil: d(29), paid: false },
      ],
      cars: [
        { id: "r1", company: "J-Net 렌터카", place: "고마쓰 공항점 (무료 송영)", pickupDate: d(28), pickupTime: "09:30", returnDate: d(32), returnTime: "09:30", reservationNo: "R7XK2PQM", note: "경차 · 스노 타이어 · 면책 풀커버 · 현장결제 약 2.5만 엔" },
      ],
      plans: [
        { id: "p1", date: d(28), time: "09:30", title: "렌터카 픽업 → 다카야마 이동" },
        { id: "p2", date: d(29), title: "시라카와고 갓쇼즈쿠리 당일치기" },
        { id: "p3", date: d(30), time: "10:00", title: "신호타카 로프웨이 → 료칸 체크인" },
        { id: "p4", date: d(31), title: "아마하라시 해안 · 도야마 육아용품 쇼핑" },
        { id: "p5", date: d(32), time: "08:30", title: "렌터카 반납 (출국 2시간 전)" },
      ],
      checklist: [
        c("c1", "여권 · 국제운전면허증", true), c("c2", "엔화 · 트래블카드 충전"), c("c3", "일본 eSIM 구매"),
        c("c4", "임산부 상비약 · 산모수첩"), c("c5", "힐튼 연박 링크 요청 메일", true), c("c6", "임신 주수 확인서 (항공사 제출용)"),
      ],
    },
    {
      id: "trip_guam", title: "괌 휴양 여행", destination: "미국령 괌 (투몬)",
      startDate: d(68), endDate: d(73), companions: "배우자 (태교여행)", budget: 1_680_000,
      memo: "힐튼 다이아 라운지 · 새벽 왕복편",
      flights: [
        { id: "f1", airline: "에어서울", flightNo: "RS913", date: d(68), from: "ICN T2", to: "GUM 괌", departTime: "19:25", arriveTime: "01:00 +1", pnr: "Q4MZT8" },
        { id: "f2", airline: "에어서울", flightNo: "RS914", date: d(73), from: "GUM 괌", to: "ICN T2", departTime: "02:00", arriveTime: "05:50", pnr: "Q4MZT8" },
      ],
      stays: [
        {
          id: "s1", name: "힐튼 괌 리조트 & 스파", checkIn: d(68), checkOut: d(73),
          confirmations: ["3207714452", "3207714518", "3207714603", "3207714691", "3207714750"],
          freeCancelUntil: d(67), paid: false, note: "1박 단위 5건 · 레이트 체크인(새벽 2시) 노트 요청",
        },
      ],
      cars: [],
      plans: [
        { id: "p1", date: d(69), time: "02:30", title: "호텔 새벽 체크인" },
        { id: "p2", date: d(70), title: "투몬 비치 · 라운지 해피아워" },
        { id: "p3", date: d(72), time: "23:00", title: "체크아웃 → 공항 이동" },
        { id: "p4", date: d(73), time: "05:50", title: "인천 도착 → 10시 출근" },
      ],
      checklist: [
        c("c1", "임산부 탑승 소견서 발급"), c("c2", "레이트 체크인 안내 메일", true), c("c3", "인천공항 주차 예약"),
        c("c4", "ESTA 또는 괌 전자입국신고"), c("c5", "선크림 · 래쉬가드"),
      ],
    },
    past("trip_lbb", "LBB 유럽 35일", "에스토니아 · 폴란드 · 오스트리아 · 크로아티아 등", "2026-09-12", "2026-10-15", undefined, "발틱·동유럽 → 알프스 효도 → 발칸 로드트립 3단계", "동료 · 부모님 · 친구"),
    past("trip_kansai_2607", "간사이 여름", "일본 오사카 · 교토", "2026-07-23", "2026-07-26", 1_200_000, "오사카·교토 짧은 여름 여행"),
    past("trip_maldives", "몰디브 휴양", "몰디브 마푸시 · 디구라", "2026-04-10", "2026-04-19", 4_340_000, "로컬섬 + 리조트 섞어서 경비 절감"),
    past("trip_uswest", "미서부 로드트립", "미국 샌프란시스코 · 라스베이거스 · LA", "2026-02-13", "2026-02-22", 3_850_000, "캐년 일주 · 힐튼 체인 숙박 · 국립공원 패스 재판매", "배우자"),
    past("trip_sokcho", "속초 겨울 바다", "강원 속초 · 강릉", "2026-01-30", "2026-02-01", 444_600, "동해 겨울 바다 드라이브"),
    past("trip_lapland", "라플란드 겨울", "핀란드 이발로 · 로바니에미", "2025-12-24", "2026-01-02", 5_200_000, "오로라 & 산타마을 연말 여행"),
    past("trip_okinawa", "오키나와", "일본 나하 · 북부 본섬", "2025-10-29", "2025-11-04", 1_250_000, "렌터카 북부 일주 · 고릴라 춉 스노클링", "친구"),
    past("trip_bangkok", "방콕", "태국 방콕 리버사이드", "2025-09-25", "2025-09-29", 1_380_000, "리버사이드 호캉스 · 왓아룬"),
    past("trip_kansai_2508", "간사이 늦여름", "일본 오사카 우메다 · 난바", "2025-08-29", "2025-08-31", 780_000, "주말 2박 오사카"),
    past("trip_hokkaido_2507", "홋카이도 여름", "일본 삿포로 · 비에이 · 후라노", "2025-07-11", "2025-07-14", 890_000, "라벤더 시즌 비에이 드라이브"),
    past("trip_bohol", "보홀", "필리핀 팡라오 · 발리카삭", "2025-06-20", "2025-06-24", 1_220_000, "발리카삭 거북이 스노클링"),
    past("trip_shizuoka", "시즈오카 · 야마나시", "일본 후지산 · 가와구치코 · 슈젠지", "2025-04-30", "2025-05-07", 1_650_000, "후지산 뷰 · 슈젠지 료칸"),
    past("trip_kansai_2504", "간사이 벚꽃", "일본 오사카", "2025-04-05", "2025-04-07", 980_000, "오사카성 벚꽃 주말"),
    past("trip_hokkaido_2502", "홋카이도 겨울", "일본 삿포로 · 오비히로 · 아칸호", "2025-02-27", "2025-03-06", 2_300_000, "도동 설경 일주"),
  ];
}

/* ───────── 가족 · 육아 ───────── */

/** 출산 예정일 (요구사항 고정값) */
export const SEED_DUE_DATE = "2027-05-15";

function seedFamilyEvents(t: ISODate): FamilyEvent[] {
  const c = (id: string, text: string, done = false): ChecklistItem => ({ id, text, done });
  const base = { repeatYearly: false, isBig: false, checklist: [] as ChecklistItem[] };
  // 반복 일정은 "처음 그날"을 저장한다 (몇 주년인지 계산)
  const yearsAgo = (offset: number, years: number) => {
    const d = addDays(t, offset);
    return `${Number(d.slice(0, 4)) - years}${d.slice(4)}`;
  };
  return [
    {
      ...base, id: "fe_flu", title: "독감 예방접종 (임신 중 권장)", category: "hospital", date: addDays(t, 1), time: "09:30",
      location: "튼튼내과", checklist: [c("c1", "산모수첩 챙기기"), c("c2", "아침 체온 체크")],
    },
    {
      ...base, id: "fe_dental", title: "치과 정기검진 · 스케일링", category: "hospital", date: addDays(t, 3), time: "10:30",
      location: "바른이치과", memo: "임신 중기라 스케일링 가능 여부 확인", careId: "care_dental",
      checklist: [c("c1", "실손보험 청구 서류 요청")],
    },
    {
      ...base, id: "fe_dol", title: "조카 돌잔치", category: "occasion", date: addDays(t, 8), time: "12:00",
      location: "판교 더블트리 연회장", giftMemo: "금반지 반 돈 또는 현금", amount: 100_000,
      checklist: [c("c1", "돌반지 주문"), c("c2", "축하 카드 쓰기")],
    },
    {
      ...base, id: "fe_mom", title: "엄마 생신", category: "birthday", date: yearsAgo(18, 62), repeatYearly: true, isBig: true,
      giftMemo: "안마기 or 여행상품권 (형제들과 n분의 1)", amount: 200_000,
      checklist: [c("c1", "케이크 예약"), c("c2", "선물 고르기", true), c("c3", "가족 식당 예약")],
    },
    {
      ...base, id: "fe_wedding", title: "지현이 결혼식", category: "occasion", date: addDays(t, 26), time: "12:30",
      location: "강남 웨딩홀", amount: 100_000, checklist: [c("c1", "축의금 준비"), c("c2", "정장 드라이클리닝")],
    },
    {
      ...base, id: "fe_anniv", title: "결혼기념일", category: "anniversary", date: yearsAgo(41, 7), repeatYearly: true, isBig: true,
      giftMemo: "임신 축하 겸 커플 반지 각인", checklist: [c("c1", "레스토랑 예약"), c("c2", "편지 쓰기")],
    },
    {
      ...base, id: "fe_dad", title: "아빠 생신", category: "birthday", date: yearsAgo(97, 65), repeatYearly: true,
      giftMemo: "등산화 (270mm)",
    },
    {
      ...base, id: "fe_grandma", title: "할머니 댁 방문", category: "gathering", date: addDays(t, -6), location: "대전",
      checklist: [c("c1", "과일 선물세트", true)],
    },
  ];
}

function seedMilestones(t: ISODate): Record<string, MilestoneState> {
  const states: Record<string, MilestoneState> = {
    "pre-joriwon": { done: true, doneAt: addDays(t, -20), memo: "○○ 산후조리원 2주 · 계약금 입금 완료" },
    "pre-fetal-ins": { done: true, doneAt: addDays(t, -35), memo: "태아 · 어린이보험 가입 (고정비에 등록)" },
    // 정기검진을 여행 기간 안으로 잡아둔 상태 → 교차 인지 엔진이 충돌을 잡아낸다
    "pre-visit-20": { date: addDays(t, 29), time: "10:30", memo: "미래여성병원 3층 산과" },
  };
  // 오늘 이전에 끝난 일정은 완료로 둔다
  for (const m of buildMilestones({ name: "", dueDate: SEED_DUE_DATE }, {}, t)) {
    if (states[m.key]) continue;
    if ((m.deadline ?? m.date) < t) states[m.key] = { done: true, doneAt: m.deadline ?? m.date };
  }
  return states;
}

/* ───────── 성장 · 취미 ───────── */

function datesFrom(t: ISODate, agos: number[]): ISODate[] {
  return agos.map((a) => addDays(t, -a)).sort().reverse();
}

function seedHabits(t: ISODate): Habit[] {
  return [
    { id: "hb_jp", title: "일본어 공부 30분", area: "study", weeklyTarget: 4, checkIns: datesFrom(t, [0, 1, 3, 5, 7, 8, 9, 11, 14, 15, 17, 19, 22, 24]) },
    { id: "hb_en", title: "영어 회화 20분", area: "study", weeklyTarget: 3, checkIns: datesFrom(t, [1, 2, 6, 8, 10, 13, 16, 20, 23, 26]) },
    { id: "hb_ai", title: "AI 공부 (강의 · 실습)", area: "study", weeklyTarget: 2, checkIns: datesFrom(t, [2, 9, 12, 18, 25]) },
    { id: "hb_gym", title: "운동 (러닝 · 헬스)", area: "fitness", weeklyTarget: 3, checkIns: datesFrom(t, [1, 3, 6, 8, 10, 13, 15, 17, 20, 22, 24, 27]) },
  ];
}

function seedHobbies(t: ISODate): Hobby[] {
  const d = (n: number) => addDays(t, n);
  return [
    {
      id: "hob_dive", name: "프리다이빙", kind: "freediving",
      projects: [
        { id: "pj1", title: "AIDA 3 자격 과정", subtitle: "이론 · 풀 · 해양 4회차", status: "active", current: 2, total: 4, startedAt: d(-40) },
        { id: "pj2", title: "AIDA 2 자격 취득", status: "done", doneAt: d(-120) },
      ],
      logs: [
        { id: "l1", date: d(-9), value: 29, note: "K-26 · 컨디션 난조, 이퀄 실패 1회" },
        { id: "l2", date: d(-12), value: 32, note: "K-26 · FIM 32m PB" },
        { id: "l3", date: d(-19), value: 30, note: "CWT 30m" },
        { id: "l4", date: d(-26), value: 28 },
        { id: "l5", date: d(-33), value: 27 },
        { id: "l6", date: d(-40), value: 24, note: "AIDA 3 첫 수업" },
      ],
      sessions: [
        { id: "ss1", date: d(6), time: "19:00", title: "프리다이빙 풀 트레이닝", place: "가평 K-26" },
        { id: "ss2", date: d(20), time: "20:00", title: "AIDA 3 해양 실습 브리핑", place: "잠실 다이빙풀" },
      ],
    },
    {
      id: "hob_piano", name: "피아노", kind: "piano",
      projects: [
        { id: "pj1", title: "녹턴 Op.9 No.2", subtitle: "쇼팽", status: "active", current: 70, total: 100, startedAt: d(-60) },
        { id: "pj2", title: "Merry Christmas Mr. Lawrence", subtitle: "사카모토 류이치", status: "active", current: 40, total: 100, startedAt: d(-30) },
        { id: "pj3", title: "River Flows in You", subtitle: "이루마", status: "done", doneAt: d(-95) },
        { id: "pj4", title: "캐논 변주곡", subtitle: "파헬벨", status: "done", doneAt: d(-200) },
        { id: "pj5", title: "엘리제를 위하여", subtitle: "베토벤", status: "done", doneAt: d(-320) },
      ],
      logs: [
        { id: "l1", date: d(-16), value: 40, note: "녹턴 중간부 트릴 연습" },
        { id: "l2", date: d(-18), value: 30 },
        { id: "l3", date: d(-21), value: 50, note: "Mr. Lawrence 1페이지 완료" },
        { id: "l4", date: d(-25), value: 35 },
        { id: "l5", date: d(-28), value: 45 },
      ],
      sessions: [],
    },
    {
      id: "hob_read", name: "독서", kind: "reading",
      projects: [
        { id: "pj1", title: "불편한 편의점 2", subtitle: "김호연", status: "active", current: 142, total: 320, startedAt: d(-12) },
        { id: "pj2", title: "프랑스 아이처럼", subtitle: "파멜라 드러커맨", status: "active", current: 60, total: 380, startedAt: d(-5) },
        { id: "pj3", title: "아주 작은 습관의 힘", subtitle: "제임스 클리어", status: "done", doneAt: d(-20) },
        { id: "pj4", title: "도둑맞은 집중력", subtitle: "요한 하리", status: "done", doneAt: d(-48) },
        { id: "pj5", title: "트렌드 코리아 2027", subtitle: "김난도 외", status: "done", doneAt: d(-75) },
        { id: "pj6", title: "물고기는 존재하지 않는다", subtitle: "룰루 밀러", status: "done", doneAt: d(-130) },
      ],
      logs: [
        { id: "l1", date: d(-1), value: 34 },
        { id: "l2", date: d(-2), value: 28, note: "출퇴근 지하철" },
        { id: "l3", date: d(-4), value: 40 },
        { id: "l4", date: d(-6), value: 22 },
        { id: "l5", date: d(-9), value: 31 },
      ],
      sessions: [],
    },
  ];
}

function seedHealth(t: ISODate): HealthMetric[] {
  const yearAgo = (y: number) => addDays(t, -(y * 365 + 40));
  const weights = [72.6, 72.3, 72.4, 71.9, 71.7, 71.8, 71.4, 71.2, 71.0, 70.8];
  return [
    { id: "hm_weight", label: "체중", unit: "kg", records: weights.map((v, i) => ({ date: addDays(t, -(weights.length - 1 - i) * 7), value: v })), lowerIsBetter: true },
    { id: "hm_glucose", label: "공복혈당", unit: "mg/dL", refMin: 70, refMax: 99, records: [{ date: yearAgo(2), value: 92 }, { date: yearAgo(1), value: 97 }, { date: yearAgo(0), value: 102 }], lowerIsBetter: true },
    { id: "hm_chol", label: "총콜레스테롤", unit: "mg/dL", refMax: 200, lowerIsBetter: true, records: [{ date: yearAgo(2), value: 188 }, { date: yearAgo(1), value: 205 }, { date: yearAgo(0), value: 196 }] },
    { id: "hm_bp", label: "수축기 혈압", unit: "mmHg", refMax: 120, lowerIsBetter: true, records: [{ date: yearAgo(2), value: 118 }, { date: yearAgo(1), value: 124 }, { date: yearAgo(0), value: 121 }] },
  ];
}

function seedRoutines(t: ISODate): Routine[] {
  return [
    { id: "rt_multi", name: "종합비타민", kind: "supplement", timing: "morning", dose: "1정", log: datesFrom(t, [1, 2, 3, 4, 5, 6, 8, 9]) },
    { id: "rt_probio", name: "유산균", kind: "supplement", timing: "morning", dose: "1포", log: datesFrom(t, [0, 1, 2, 3, 5, 6]) },
    { id: "rt_omega", name: "오메가3", kind: "supplement", timing: "lunch", dose: "2캡슐", log: datesFrom(t, [1, 2, 4, 5]) },
    { id: "rt_water", name: "물 2L 마시기", kind: "routine", timing: "lunch", log: datesFrom(t, [1, 3, 4]) },
    { id: "rt_mag", name: "마그네슘", kind: "supplement", timing: "night", dose: "1정", log: datesFrom(t, [1, 2, 3, 6]) },
    { id: "rt_stretch", name: "스트레칭 10분", kind: "routine", timing: "night", log: datesFrom(t, [1, 2, 5]) },
  ];
}

/* 카드 · 혜택 — 카드명 · 이벤트 조건은 예시 데이터다 */
function seedCardPromos(t: ISODate): CardPromo[] {
  return [
    {
      id: "cp_hyundai",
      cardName: "현대카드 M",
      event: "신규 발급 후 3개월간 30만원 이상 이용 시 15만원 캐시백",
      targetAmount: 300_000,
      currentAmount: 214_000,
      deadline: addDays(t, 5),
      rewardDate: addDays(t, 40),
      cancelAfter: addDays(t, 190),
      status: "active",
      aliases: ["현대", "현대카드"],
      memo: "교통·통신 자동이체는 실적 제외",
    },
    {
      id: "cp_samsung",
      cardName: "삼성카드 taptap O",
      event: "첫 달 20만원 이용 시 연회비 전액 + 5만원 캐시백",
      targetAmount: 200_000,
      currentAmount: 236_500,
      deadline: addDays(t, -32),
      rewardDate: addDays(t, -9),
      cancelAfter: addDays(t, 2),
      status: "achieved",
      aliases: ["삼성", "삼성카드"],
      memo: "발급 후 6개월 유지 조건 — 이후 해지해도 환수 없음",
    },
    {
      id: "cp_shinhan",
      cardName: "신한카드 Deep Dream",
      event: "온라인 발급 10만원 이용 시 7만원 캐시백",
      targetAmount: 100_000,
      currentAmount: 128_000,
      deadline: addDays(t, -150),
      rewardDate: addDays(t, -120),
      cancelAfter: addDays(t, -6),
      status: "cancelled",
      aliases: ["신한", "신한카드"],
    },
  ];
}

function seedGifticons(t: ISODate): Gifticon[] {
  return [
    { id: "gc_sbux", brand: "스타벅스", item: "카페 아메리카노 T 2잔", amount: 9_400, expiresAt: addDays(t, 4), memo: "언니가 보냄", used: false },
    { id: "gc_br", brand: "배스킨라빈스", item: "파인트 아이스크림", amount: 9_800, expiresAt: addDays(t, 38), memo: "회사 송년회 경품", used: false },
    { id: "gc_kyochon", brand: "교촌치킨", item: "허니콤보 + 콜라 1.25L", amount: 25_000, expiresAt: addDays(t, 71), memo: "생일 선물 (친구 민지)", used: false },
    { id: "gc_cu", brand: "CU", item: "모바일 상품권 5천원", amount: 5_000, expiresAt: addDays(t, 20), used: true, usedAt: addDays(t, -3) },
  ];
}

function seedRaffles(t: ISODate): RaffleEvent[] {
  return [
    { id: "rf_blog", title: "블로그 체험단 · 연남동 브런치 카페", enteredAt: addDays(t, -9), announceAt: addDays(t, 1), memo: "선정 시 2인 브런치 + 음료 제공", result: "pending" },
    { id: "rf_oy", title: "올리브영 튼살크림 포토 리뷰 이벤트", enteredAt: addDays(t, -4), announceAt: addDays(t, 9), memo: "포토 리뷰 작성 완료", result: "pending" },
    { id: "rf_kakao", title: "카카오페이 연말 출석 응모", enteredAt: addDays(t, -25), announceAt: addDays(t, -11), memo: "1만 포인트 당첨 — 지급 완료", result: "won" },
  ];
}

function rawSeed(today: ISODate): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { sample: true, createdAt: today },
    profile: { name: "나", monthlyBudget: 2_000_000 },
    careItems: seedCare(today),
    healthMetrics: seedHealth(today),
    routines: seedRoutines(today),
    expenses: seedExpenses(today),
    assets: [
      { id: "as_toss", name: "생활비 통장", institution: "토스뱅크", type: "cash", amount: 3_240_000 },
      { id: "as_kakao", name: "26주 적금", institution: "카카오뱅크", type: "savings", amount: 12_000_000 },
      { id: "as_isa", name: "중개형 ISA", institution: "미래에셋증권", type: "investment", amount: 18_450_000 },
      { id: "as_pension", name: "연금저축펀드", institution: "삼성증권", type: "pension", amount: 9_800_000 },
      { id: "as_jeonse", name: "전세보증금", institution: "마포 아파트", type: "realestate", amount: 240_000_000 },
      { id: "as_loan", name: "전세자금대출", institution: "국민은행", type: "loan", amount: 120_000_000 },
    ],
    fixedCosts: seedFixedCosts(today),
    rewards: seedRewards(today),
    wishlist: seedWishlist(today),
    cardPromos: seedCardPromos(today),
    gifticons: seedGifticons(today),
    raffles: seedRaffles(today),
    trips: seedTrips(today),
    child: { name: "콩이", dueDate: SEED_DUE_DATE },
    milestones: seedMilestones(today),
    childGrowth: [],
    familyEvents: seedFamilyEvents(today),
    habits: seedHabits(today),
    hobbies: seedHobbies(today),
    inbox: { dismissed: {}, snoozedUntil: {} },
  };
}

/* ───────────────────────── UUID 재할당 ───────────────────────── */

/** 객체 트리 안의 모든 `id`를 UUID로 바꾼다 (이미 UUID면 유지) */
function freshIds<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => freshIds(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = k === "id" && typeof v === "string" ? (isUUID(v) ? v : uid()) : freshIds(v);
    }
    return out as T;
  }
  return value;
}

/**
 * 모든 엔티티 id를 UUID로 통일하고, 엔티티 간 참조(가족 일정 → 주기 항목)를 함께 옮긴다.
 * 중첩 항목(항공편 · 체크리스트 등)의 "f1" 같은 지역 id도 전부 고유 UUID가 된다.
 */
export function reassignIds(data: AppData): AppData {
  const careMap = new Map<string, string>();
  const careItems = data.careItems.map((c) => {
    const id = isUUID(c.id) ? c.id : uid();
    careMap.set(c.id, id);
    return freshIds({ ...c, id });
  });
  return {
    ...data,
    careItems,
    healthMetrics: freshIds(data.healthMetrics),
    routines: freshIds(data.routines),
    expenses: freshIds(data.expenses),
    assets: freshIds(data.assets),
    fixedCosts: freshIds(data.fixedCosts),
    rewards: freshIds(data.rewards),
    wishlist: freshIds(data.wishlist),
    cardPromos: freshIds(data.cardPromos),
    gifticons: freshIds(data.gifticons),
    raffles: freshIds(data.raffles),
    trips: freshIds(data.trips),
    childGrowth: freshIds(data.childGrowth),
    familyEvents: data.familyEvents.map((e) =>
      freshIds({ ...e, careId: e.careId ? (careMap.get(e.careId) ?? (isUUID(e.careId) ? e.careId : undefined)) : undefined }),
    ),
    habits: freshIds(data.habits),
    hobbies: freshIds(data.hobbies),
  };
}

export function createSeedData(today: ISODate): AppData {
  return reassignIds(rawSeed(today));
}

/** 빈 상태로 시작 — 샘플 없이 예산 기본값만 둔다 */
export function createEmptyData(today: ISODate): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { sample: false, createdAt: today },
    profile: { name: "나", monthlyBudget: 2_000_000 },
    careItems: [],
    healthMetrics: [],
    routines: [],
    expenses: [],
    assets: [],
    fixedCosts: [],
    rewards: [],
    wishlist: [],
    cardPromos: [],
    gifticons: [],
    raffles: [],
    trips: [],
    child: null,
    milestones: {},
    childGrowth: [],
    familyEvents: [],
    habits: [],
    hobbies: [],
    inbox: { dismissed: {}, snoozedUntil: {} },
  };
}

/* ───────────────────────── Migration · 검증 ───────────────────────── */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const isDate = (v: unknown): v is ISODate => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** v4 문서의 누락 필드를 채운다 (부분 백업 · 구버전 필드 대비) */
function normalize(v: Obj): AppData {
  const empty = createEmptyData(todayISO());
  const meta = isObj(v.meta) ? (v.meta as unknown as AppData["meta"]) : { sample: false, createdAt: todayISO() };
  const profile = isObj(v.profile) ? (v.profile as unknown as AppData["profile"]) : empty.profile;
  const inbox = isObj(v.inbox) ? (v.inbox as unknown as AppData["inbox"]) : empty.inbox;
  return {
    schemaVersion: SCHEMA_VERSION,
    meta: { sample: !!meta.sample, sampleBannerHidden: meta.sampleBannerHidden, createdAt: isDate(meta.createdAt) ? meta.createdAt : todayISO() },
    profile: { name: typeof profile.name === "string" ? profile.name : "나", monthlyBudget: Number(profile.monthlyBudget) || 0 },
    careItems: arr(v.careItems),
    healthMetrics: arr(v.healthMetrics),
    routines: arr(v.routines),
    expenses: arr(v.expenses),
    assets: arr(v.assets),
    fixedCosts: arr(v.fixedCosts),
    rewards: arr(v.rewards),
    wishlist: arr(v.wishlist),
    cardPromos: arr(v.cardPromos),
    gifticons: arr(v.gifticons),
    raffles: arr(v.raffles),
    trips: arr(v.trips),
    child: isObj(v.child) && isDate(v.child.dueDate) ? (v.child as unknown as AppData["child"]) : null,
    milestones: isObj(v.milestones) ? (v.milestones as AppData["milestones"]) : {},
    childGrowth: arr(v.childGrowth),
    familyEvents: arr(v.familyEvents),
    habits: arr(v.habits),
    hobbies: arr(v.hobbies),
    inbox: { dismissed: isObj(inbox.dismissed) ? inbox.dismissed : {}, snoozedUntil: isObj(inbox.snoozedUntil) ? inbox.snoozedUntil : {} },
    ...(Array.isArray(v.mailLog) ? { mailLog: v.mailLog as AppData["mailLog"] } : {}),
    ...(isObj(v.walletSync) ? { walletSync: parseWalletSync(v.walletSync) } : {}),
  };
}

/** v1 구독 모델 (kind + monthlyAmount) → 고정비 */
function legacyFixedCost(item: Obj): FixedCost {
  if (item.category && item.cycle && typeof item.amount === "number") return item as unknown as FixedCost;
  return {
    id: String(item.id),
    name: String(item.name ?? "구독"),
    category: item.kind === "membership" ? "membership" : "ott",
    cycle: "monthly",
    amount: Number(item.monthlyAmount ?? 0),
    billingDay: Number(item.billingDay ?? 1),
    manageUrl: typeof item.manageUrl === "string" ? item.manageUrl : undefined,
    active: item.active !== false,
  };
}

function familyCategory(e: Obj): FamilyEventCategory {
  const title = String(e.title ?? "");
  if (e.category === "hospital") return "hospital";
  if (e.category === "family") return "gathering";
  if (/생일|생신/.test(title)) return "birthday";
  if (/기념일/.test(title)) return "anniversary";
  return "occasion";
}

/**
 * v1~v3 → v4.
 * - subscriptions → fixedCosts, points + loyalty → rewards(생활/여행), events → familyEvents(여행 카테고리는 trips로)
 * - goals: 학습·운동 → habits, 독서·취미 → hobbies(체크인 = 로그)
 * - 고정비에 통신 항목이 있으면 변동 지출의 "통신비" 기록을 지운다 (이중 집계 제거)
 * - 이전 버전은 항상 샘플로 시작했으므로 새로 생긴 영역(아이 · 취미 · 습관)이 비어 있으면 샘플로 채운다
 * - 모든 id를 UUID로 바꾸므로 제안함 숨김 상태는 초기화한다
 */
function migrateLegacy(v: Obj): AppData {
  const today = todayISO();
  const seed = rawSeed(today);
  const fixedCosts = arr<Obj>(v.fixedCosts ?? v.subscriptions).map(legacyFixedCost);
  const hasTelecom = fixedCosts.some((f) => f.category === "telecom" && f.active);

  const legacyEvents = arr<Obj>(v.events);
  const travelEvents = legacyEvents.filter((e) => e.category === "travel");
  const convertedTrips: Trip[] = travelEvents.map((e) => ({
    id: String(e.id),
    title: String(e.title),
    destination: String(e.location ?? e.title),
    startDate: String(e.date),
    endDate: String(e.date),
    memo: typeof e.memo === "string" ? e.memo : undefined,
    flights: [],
    stays: [],
    cars: [],
    plans: [],
    checklist: arr<ChecklistItem>(e.checklist),
  }));
  const trips = [...convertedTrips, ...arr<Trip>(v.trips)];

  const familyEvents: FamilyEvent[] = legacyEvents
    .filter((e) => e.category !== "travel")
    .map((e) => {
      const category = familyCategory(e);
      return {
        id: String(e.id),
        title: String(e.title),
        category,
        date: String(e.date),
        time: typeof e.time === "string" ? e.time : undefined,
        location: typeof e.location === "string" ? e.location : undefined,
        memo: typeof e.memo === "string" ? e.memo : undefined,
        repeatYearly: category === "birthday" || category === "anniversary",
        isBig: !!e.isBig,
        checklist: arr<ChecklistItem>(e.checklist),
      };
    });

  const rewards: RewardProgram[] = [
    ...arr<Obj>(v.points).map((p) => ({
      id: String(p.id),
      group: "life" as const,
      kind: p.unit === "마일" ? ("airline" as const) : ("shopping" as const),
      name: String(p.name),
      balance: Number(p.balance ?? 0),
      unit: String(p.unit ?? "P"),
      expiringAmount: Number(p.expiringAmount ?? 0) || undefined,
      expiresAt: isDate(p.expiresAt) ? p.expiresAt : undefined,
      url: typeof p.useUrl === "string" ? p.useUrl : undefined,
    })),
    ...arr<Obj>(v.loyalty).map((l) => ({
      ...(l as unknown as RewardProgram),
      group: "travel" as const,
      expiresAt: isDate(l.pointsExpireAt) ? l.pointsExpireAt : undefined,
    })),
  ];
  for (const r of rewards) delete (r as unknown as Obj).pointsExpireAt;

  const goals = arr<Obj>(v.goals);
  const habits: Habit[] = goals
    .filter((g) => g.area === "study" || g.area === "fitness")
    .map((g) => ({
      id: String(g.id),
      title: String(g.title),
      area: g.area === "fitness" ? "fitness" : "study",
      weeklyTarget: g.period === "monthly" ? Math.max(1, Math.round(Number(g.target ?? 4) / 4)) : Math.min(7, Math.max(1, Number(g.target ?? 3))),
      checkIns: arr<ISODate>(g.checkIns),
    }));
  const hobbies: Hobby[] = goals
    .filter((g) => g.area === "reading" || g.area === "hobby")
    .map((g) => ({
      id: String(g.id),
      name: String(g.title),
      kind: g.area === "reading" ? "reading" : "other",
      projects: [],
      logs: arr<ISODate>(g.checkIns).map((date, i) => ({ id: `log${i}`, date })),
      sessions: [],
    }));

  const data: AppData = {
    schemaVersion: SCHEMA_VERSION,
    meta: { sample: true, createdAt: today },
    profile: isObj(v.profile) ? (v.profile as unknown as AppData["profile"]) : seed.profile,
    careItems: arr(v.careItems),
    healthMetrics: arr(v.healthMetrics),
    routines: arr(v.routines),
    expenses: arr<Expense>(v.expenses).filter((e) => !(hasTelecom && e.title.trim() === "통신비")),
    assets: arr(v.assets),
    fixedCosts,
    rewards,
    wishlist: arr(v.wishlist),
    cardPromos: seed.cardPromos,
    gifticons: seed.gifticons,
    raffles: seed.raffles,
    trips,
    child: seed.child,
    milestones: seed.milestones,
    childGrowth: [],
    familyEvents,
    habits: [...habits, ...seed.habits.filter((s) => !habits.some((h) => h.title === s.title))],
    hobbies: [...hobbies, ...seed.hobbies.filter((s) => !hobbies.some((h) => h.kind === s.kind))],
    inbox: { dismissed: {}, snoozedUntil: {} },
  };
  return reassignIds(data);
}

/**
 * 저장소 · 백업 파일에서 읽은 값을 현재 스키마의 AppData로 만든다. 알아볼 수 없으면 null.
 */
export function parseAppData(raw: unknown): AppData | null {
  if (!isObj(raw) || !Array.isArray(raw.careItems) || !Array.isArray(raw.expenses) || !isObj(raw.profile)) return null;
  const version = typeof raw.schemaVersion === "number" ? raw.schemaVersion : 1;
  if (version > SCHEMA_VERSION) return null;
  if (version < 4) return migrateLegacy(raw);
  const data = normalize(raw);
  // v4 → v5: 카드·혜택 영역 추가 — 샘플로 쓰던 문서는 새 영역도 샘플로 채운다
  if (version === 4 && data.meta.sample) {
    const seed = rawSeed(todayISO());
    if (!data.cardPromos.length) data.cardPromos = seed.cardPromos;
    if (!data.gifticons.length) data.gifticons = seed.gifticons;
    if (!data.raffles.length) data.raffles = seed.raffles;
  }
  return reassignIds(data);
}

/* ───────────────────────── 기본값 병합 (DB 문서 안전 로드) ───────────────────────── */

/**
 * 저장된 값(raw)을 기본값(defaults) 위에 깊게 병합한다.
 * - 객체: 키 합집합. 저장된 쪽에만 있는 키(더 새 버전 클라이언트가 쓴 필드)도 지우지 않고 보존한다.
 * - 배열: 저장된 쪽이 배열이면 그대로(사용자 데이터), 아니면 기본값.
 * - 원시값: 타입이 기본값과 같으면 저장된 값, 다르면(깨진 값) 기본값. 기본값이 null/undefined면 저장된 값.
 */
export function mergeWithDefaults<T>(defaults: T, raw: unknown): T {
  if (raw === undefined) return defaults;
  if (Array.isArray(defaults)) return (Array.isArray(raw) ? raw : defaults) as T;
  if (isObj(defaults)) {
    if (!isObj(raw)) return defaults;
    const out: Obj = { ...raw };
    for (const [k, v] of Object.entries(defaults)) out[k] = mergeWithDefaults(v, raw[k]);
    return out as T;
  }
  if (defaults === null || defaults === undefined) return raw as T;
  return (typeof raw === typeof defaults ? raw : defaults) as T;
}

/**
 * DB · localStorage에서 읽은 문서를 현재 스키마로 안전하게 올린다.
 * 1) 빈 문서 기본값과 깊게 병합(새 필드 추가 대비) → 2) 기존 마이그레이션 · 정규화(parseAppData).
 * 구버전(v1~v3) 문서는 병합 없이 바로 마이그레이션한다 (schemaVersion이 기본값으로 덮이지 않도록).
 * 더 새로운 스키마면 LoadError — 구버전 앱이 최신 데이터를 덮어쓰지 못하게 한다.
 */
export function hydrateAppData(raw: unknown): AppData {
  if (!isObj(raw) || Object.keys(raw).length === 0) throw new LoadError("corrupt", "저장된 문서를 알아볼 수 없어요.");
  const version = typeof raw.schemaVersion === "number" ? raw.schemaVersion : 1;
  if (version > SCHEMA_VERSION) throw new LoadError("newer-schema", "더 새로운 버전의 앱이 저장한 데이터예요. 페이지를 새로고침해 최신 버전으로 열어주세요.");
  const source = version >= 4 ? mergeWithDefaults(createEmptyData(todayISO()) as unknown as Obj, raw) : raw;
  const parsed = parseAppData(source);
  if (!parsed) throw new LoadError("corrupt", "저장된 문서 형식이 올바르지 않아요.");
  return parsed;
}

/* ───────────────────────── localStorage Repository ───────────────────────── */

/** 로컬 모드 데이터 (클라우드 모드에서 '이 기기 데이터 가져오기'용으로도 읽는다) */
export function readLocalData(): AppData | null {
  if (typeof window === "undefined") return null;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  try {
    return parseAppData(JSON.parse(raw));
  } catch {
    return null;
  }
}

export const localStorageRepository: LifeRepository = {
  kind: "local",
  async load() {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    try {
      return parseAppData(JSON.parse(raw));
    } catch {
      return null;
    }
  },
  async save(data) {
    if (typeof window === "undefined") return;
    // 용량 초과(QuotaExceededError) 등은 그대로 던져 스토어가 토스트로 알린다
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  },
  async clear() {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(STORAGE_KEY);
  },
};

/**
 * 구현체 교체 지점.
 * Supabase 환경변수가 있으면 `household_state` 공간별 jsonb 저장소(로그인 · 허용 목록 필수),
 * 없으면 기존 localStorage 로컬 모드.
 */
export function getRepository(): LifeRepository {
  if (!isSupabaseConfigured()) return localStorageRepository;
  return createSupabaseRepository(() => {
    const client = getSupabaseBrowser();
    if (!client) throw new LoadError("network", "Supabase 설정을 읽지 못했어요.");
    return client;
  });
}
