import type {
  AssetType,
  CareCategory,
  ExpenseCategory,
  FamilyEventCategory,
  FixedCostCategory,
  HabitArea,
  HobbyKind,
  RewardGroup,
  RewardKind,
  RoutineTiming,
  WishPriority,
} from "@/types";

export const CARE_CATEGORY_LABEL: Record<CareCategory, string> = {
  personal: "개인관리",
  home: "집·식재료",
  vehicle: "차량·가전",
  health: "본인 건강",
};

export const EXPENSE_CATEGORY_LABEL: Record<ExpenseCategory, string> = {
  food: "식비",
  cafe: "카페·간식",
  transport: "교통",
  shopping: "쇼핑",
  living: "생활",
  health: "의료·건강",
  culture: "문화·여가",
  family: "육아·가족",
  etc: "기타",
};

export const ASSET_TYPE_LABEL: Record<AssetType, string> = {
  cash: "입출금",
  savings: "예적금",
  investment: "투자",
  pension: "연금",
  realestate: "부동산·보증금",
  loan: "대출",
};

export const FIXED_CATEGORY_LABEL: Record<FixedCostCategory, string> = {
  insurance: "보험",
  telecom: "통신·인터넷",
  ott: "OTT·디지털",
  membership: "쇼핑·배달 멤버십",
};

export const FIXED_CATEGORY_ORDER: FixedCostCategory[] = ["insurance", "telecom", "ott", "membership"];

export const REWARD_GROUP_LABEL: Record<RewardGroup, string> = {
  travel: "여행 (항공·호텔)",
  life: "생활 (쇼핑·카드)",
};

export const REWARD_KIND_LABEL: Record<RewardKind, string> = {
  airline: "항공 마일리지",
  hotel: "호텔 멤버십",
  card: "카드 포인트",
  shopping: "쇼핑 포인트",
};

/** 그룹별로 고를 수 있는 종류 */
export const REWARD_KINDS_BY_GROUP: Record<RewardGroup, RewardKind[]> = {
  travel: ["hotel", "airline", "card"],
  life: ["shopping", "card"],
};

export const FAMILY_CATEGORY_LABEL: Record<FamilyEventCategory, string> = {
  todo: "할 일",
  birthday: "생일",
  anniversary: "기념일",
  occasion: "경조사",
  gathering: "가족 모임",
  hospital: "병원·검진",
};

export const FAMILY_CATEGORY_ORDER: FamilyEventCategory[] = ["todo", "birthday", "anniversary", "occasion", "gathering", "hospital"];

export const PRIORITY_LABEL: Record<WishPriority, string> = {
  high: "꼭 필요",
  mid: "있으면 좋음",
  low: "언젠가",
};

export const HABIT_AREA_LABEL: Record<HabitArea, string> = {
  study: "학습",
  fitness: "운동",
};

/** 취미 종류별 용어 — 같은 카드 구조로 서로 다른 취미를 표현한다 */
export const HOBBY_KIND_META: Record<
  HobbyKind,
  {
    label: string;
    /** 진행 단위 */
    projectNoun: string;
    activeLabel: string;
    doneLabel: string;
    /** 로그 값의 의미 */
    logValueLabel: string;
    logUnit: string;
    /** 진행량 단위 (쪽 / % / 회차) */
    progressUnit: string;
    /** 로그 값의 최댓값을 개인 기록(PB)으로 보여줄지 */
    showPB: boolean;
  }
> = {
  freediving: {
    label: "프리다이빙",
    projectNoun: "트레이닝 목표",
    activeLabel: "진행 중",
    doneLabel: "달성",
    logValueLabel: "최대 수심",
    logUnit: "m",
    progressUnit: "회차",
    showPB: true,
  },
  piano: {
    label: "피아노",
    projectNoun: "곡",
    activeLabel: "연습 중",
    doneLabel: "완곡",
    logValueLabel: "연습 시간",
    logUnit: "분",
    progressUnit: "%",
    showPB: false,
  },
  reading: {
    label: "독서",
    projectNoun: "책",
    activeLabel: "읽는 중",
    doneLabel: "완독",
    logValueLabel: "읽은 분량",
    logUnit: "쪽",
    progressUnit: "쪽",
    showPB: false,
  },
  other: {
    label: "기타 취미",
    projectNoun: "프로젝트",
    activeLabel: "진행 중",
    doneLabel: "완료",
    logValueLabel: "기록 값",
    logUnit: "",
    progressUnit: "%",
    showPB: false,
  },
};

export const ROUTINE_TIMING_LABEL: Record<RoutineTiming, string> = {
  morning: "아침",
  lunch: "점심",
  evening: "저녁",
  night: "취침 전",
};

export const ROUTINE_TIMING_ORDER: RoutineTiming[] = ["morning", "lunch", "evening", "night"];
