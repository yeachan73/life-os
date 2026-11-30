/**
 * 아이 생애주기 트래커 — 기준일(출산 예정일 → 출생일)만으로 4단계 마일스톤을 자동 계산한다.
 *
 * 일정 근거 (2026년 기준 국내 표준 일정을 단순화):
 * - 산전: 보건복지부 · 대한산부인과학회 권장 주수 (기형아 검사, 정밀초음파, 임당검사, Tdap 등)
 * - 출생 직후: 출생신고(1개월 이내), 행복출산 원스톱(부모급여·아동수당·첫만남이용권), 보험 등재
 * - 영유아기: 질병관리청 국가예방접종 일정표 · 건강보험공단 영유아 건강검진 시기
 * 사용자 상태(완료 · 실제 예약일 · 메모)는 `AppData.milestones[key]`에 key 단위로 저장한다.
 */
import type { ChildProfile, ISODate, MilestoneState } from "@/types";
import { addDays, addMonths, diffDays } from "@/lib/date";

export type MilestoneStage = "prenatal" | "newborn" | "infant" | "celebration";
export type MilestoneKind = "checkup" | "test" | "vaccine" | "admin" | "prep" | "celebration";

export const STAGE_META: Record<MilestoneStage, { label: string; short: string; range: string }> = {
  prenatal: { label: "출산 전", short: "출산 전", range: "임신 ~ 40주" },
  newborn: { label: "출생 직후", short: "출생 직후", range: "D+0 ~ 30" },
  infant: { label: "영유아기", short: "영유아기", range: "1 ~ 36개월" },
  celebration: { label: "성장 · 기념일", short: "기념일", range: "50일 · 100일 · 돌" },
};

export const STAGE_ORDER: MilestoneStage[] = ["prenatal", "newborn", "infant", "celebration"];

export const KIND_LABEL: Record<MilestoneKind, string> = {
  checkup: "정기검진",
  test: "검사",
  vaccine: "예방접종",
  admin: "행정·신청",
  prep: "준비",
  celebration: "기념일",
};

interface Template {
  key: string;
  stage: MilestoneStage;
  kind: MilestoneKind;
  title: string;
  detail?: string;
  /** 산전: 임신 주수 (시작 ~ 끝) */
  week?: number;
  untilWeek?: number;
  /** 출생 후: 일수 */
  day?: number;
  untilDay?: number;
  /** 출생 후: 개월 수 */
  month?: number;
  untilMonth?: number;
}

const PRENATAL_CHECKUP_WEEKS = [16, 20, 24, 28, 30, 32, 34, 36, 37, 38, 39];

const TEMPLATES: Template[] = [
  /* 1) 출산 전 */
  { key: "pre-nt", stage: "prenatal", kind: "test", title: "1차 기형아 검사 (NT 목투명대)", week: 11, untilWeek: 13 },
  { key: "pre-quad", stage: "prenatal", kind: "test", title: "2차 기형아 검사 (쿼드 검사)", week: 15, untilWeek: 20 },
  { key: "pre-anomaly", stage: "prenatal", kind: "test", title: "정밀 초음파", detail: "태아 장기·구조 정밀 확인", week: 20, untilWeek: 24 },
  { key: "pre-gdm", stage: "prenatal", kind: "test", title: "임신성 당뇨 검사 (임당)", detail: "검사 전 8시간 금식 여부 병원 확인", week: 24, untilWeek: 28 },
  { key: "pre-anemia", stage: "prenatal", kind: "test", title: "빈혈 · 혈액 검사", week: 28, untilWeek: 30 },
  { key: "pre-tdap", stage: "prenatal", kind: "vaccine", title: "백일해(Tdap) 예방접종", detail: "임신 27~36주 권장 · 가족도 함께", week: 27, untilWeek: 36 },
  { key: "pre-gbs", stage: "prenatal", kind: "test", title: "막달 검사 (GBS · 심전도 · 흉부)", week: 35, untilWeek: 37 },
  { key: "pre-fetal-ins", stage: "prenatal", kind: "admin", title: "태아보험 가입 확인", detail: "22주 이전 가입해야 선천이상 담보 가능", week: 16, untilWeek: 22 },
  { key: "pre-joriwon", stage: "prenatal", kind: "prep", title: "산후조리원 예약 확정", detail: "인기 조리원은 임신 초기에 마감", week: 14, untilWeek: 20 },
  { key: "pre-helper", stage: "prenatal", kind: "admin", title: "산모신생아 건강관리(산후도우미) 신청", detail: "출산 예정일 40일 전부터 보건소·복지로 신청", week: 34, untilWeek: 38 },
  { key: "pre-leave", stage: "prenatal", kind: "admin", title: "출산휴가 · 육아휴직 신청", week: 30, untilWeek: 32 },
  { key: "pre-gear", stage: "prenatal", kind: "prep", title: "출산·육아용품 준비 (카시트 · 유모차 · 아기침대)", week: 28, untilWeek: 34 },
  { key: "pre-bag", stage: "prenatal", kind: "prep", title: "출산가방 싸기", detail: "산모수첩 · 신분증 · 수유 패드 · 속싸개", week: 34, untilWeek: 36 },
  ...PRENATAL_CHECKUP_WEEKS.map<Template>((w) => ({
    key: `pre-visit-${w}`,
    stage: "prenatal",
    kind: "checkup",
    title: `산전 정기검진 (${w}주)`,
    week: w,
  })),

  /* 2) 출생 직후 (D+0 ~ 30) */
  { key: "nb-hepb1", stage: "newborn", kind: "vaccine", title: "B형간염 1차 접종", detail: "출생 직후 병원에서", day: 0 },
  { key: "nb-screen", stage: "newborn", kind: "test", title: "선천성 대사이상 · 청각 선별검사", day: 2, untilDay: 7 },
  { key: "nb-birth-report", stage: "newborn", kind: "admin", title: "출생신고", detail: "출생 후 1개월 이내 · 주민센터 또는 정부24", day: 0, untilDay: 30 },
  { key: "nb-onestop", stage: "newborn", kind: "admin", title: "부모급여 · 아동수당 · 첫만남이용권 신청", detail: "행복출산 원스톱 서비스로 출생신고와 함께 · 60일 내 신청해야 소급", day: 0, untilDay: 60 },
  { key: "nb-insurance", stage: "newborn", kind: "admin", title: "어린이보험 출생 등재", detail: "태아보험 → 자녀 정보 등록 · 출생증명서 제출", day: 1, untilDay: 30 },
  { key: "nb-nhis", stage: "newborn", kind: "admin", title: "건강보험 피부양자 등록 확인", day: 7, untilDay: 30 },
  { key: "nb-bcg", stage: "newborn", kind: "vaccine", title: "BCG(결핵) 접종", detail: "생후 4주 이내", day: 0, untilDay: 28 },
  { key: "nb-check1", stage: "newborn", kind: "checkup", title: "영유아 건강검진 1차", detail: "생후 14~35일", day: 14, untilDay: 35 },

  /* 3) 영유아기 (1 ~ 36개월) — 국가 필수 예방접종 + 영유아 건강검진 */
  { key: "inf-v1", stage: "infant", kind: "vaccine", title: "1개월 접종", detail: "B형간염 2차", month: 1 },
  { key: "inf-v2", stage: "infant", kind: "vaccine", title: "2개월 접종", detail: "DTaP · 폴리오 · Hib · 폐렴구균 · 로타 1차", month: 2 },
  { key: "inf-v4", stage: "infant", kind: "vaccine", title: "4개월 접종", detail: "DTaP · 폴리오 · Hib · 폐렴구균 · 로타 2차", month: 4 },
  { key: "inf-check2", stage: "infant", kind: "checkup", title: "영유아 건강검진 2차", month: 4, untilMonth: 6 },
  { key: "inf-v6", stage: "infant", kind: "vaccine", title: "6개월 접종", detail: "DTaP · Hib · 폐렴구균 3차 · B형간염 3차 · 독감 1차", month: 6 },
  { key: "inf-check3", stage: "infant", kind: "checkup", title: "영유아 건강검진 3차", month: 9, untilMonth: 12 },
  { key: "inf-v12", stage: "infant", kind: "vaccine", title: "12개월 접종", detail: "MMR · 수두 · 일본뇌염 · A형간염 1차 · Hib · 폐렴구균 4차", month: 12, untilMonth: 15 },
  { key: "inf-v15", stage: "infant", kind: "vaccine", title: "15~18개월 접종", detail: "DTaP 4차", month: 15, untilMonth: 18 },
  { key: "inf-check4", stage: "infant", kind: "checkup", title: "영유아 건강검진 4차 · 구강검진", month: 18, untilMonth: 24 },
  { key: "inf-v18", stage: "infant", kind: "vaccine", title: "A형간염 2차", month: 18, untilMonth: 24 },
  { key: "inf-v24", stage: "infant", kind: "vaccine", title: "일본뇌염 추가 접종", month: 24, untilMonth: 30 },
  { key: "inf-check5", stage: "infant", kind: "checkup", title: "영유아 건강검진 5차", month: 30, untilMonth: 36 },

  /* 4) 성장 · 기념일 (출생일을 1일째로 센다) */
  { key: "cel-50", stage: "celebration", kind: "celebration", title: "50일", detail: "50일 사진 · 가족 식사", day: 49 },
  { key: "cel-100", stage: "celebration", kind: "celebration", title: "100일 (백일)", detail: "백일상 · 백설기 나눔", day: 99 },
  { key: "cel-1y", stage: "celebration", kind: "celebration", title: "첫 돌", detail: "돌잔치 장소는 3~4개월 전 예약", month: 12 },
];

export type MilestoneStatus = "done" | "now" | "upcoming" | "overdue";

export interface Milestone {
  key: string;
  stage: MilestoneStage;
  kind: MilestoneKind;
  title: string;
  detail?: string;
  /** 권장 시작일 */
  date: ISODate;
  /** 권장 기간의 마지막 날 */
  deadline?: ISODate;
  /** 실제 일정 (예약일 > 권장일) */
  effectiveDate: ISODate;
  scheduled: boolean;
  time?: string;
  memo?: string;
  done: boolean;
  doneAt?: ISODate;
  status: MilestoneStatus;
  /** "16주" · "D+30" · "2개월" */
  whenLabel: string;
}

/** 임신 주수 시작일 (40주 = 예정일) */
export function weekStart(dueDate: ISODate, week: number): ISODate {
  return addDays(dueDate, -(40 - week) * 7);
}

/** 오늘 기준 임신 주수 · 일수 (예정일 이후면 null) */
export function pregnancyWeek(dueDate: ISODate, today: ISODate): { week: number; day: number } | null {
  const daysToDue = diffDays(today, dueDate);
  if (daysToDue < 0) return null;
  const elapsed = 280 - daysToDue;
  if (elapsed < 0) return { week: 0, day: 0 };
  return { week: Math.floor(elapsed / 7), day: elapsed % 7 };
}

/** 출생 이후 일정의 기준일 */
export function childBase(child: ChildProfile): ISODate {
  return child.birthDate ?? child.dueDate;
}

function statusOf(t: { done: boolean; effectiveDate: ISODate; deadline?: ISODate; scheduled: boolean }, today: ISODate): MilestoneStatus {
  if (t.done) return "done";
  if (t.scheduled) return t.effectiveDate < today ? "overdue" : t.effectiveDate === today ? "now" : "upcoming";
  if (t.deadline) return today > t.deadline ? "overdue" : today >= t.effectiveDate ? "now" : "upcoming";
  return t.effectiveDate < today ? "overdue" : t.effectiveDate === today ? "now" : "upcoming";
}

export function buildMilestones(child: ChildProfile, states: Record<string, MilestoneState>, today: ISODate): Milestone[] {
  const base = childBase(child);
  const born = !!child.birthDate;
  return TEMPLATES.map((t) => {
    let date: ISODate;
    let deadline: ISODate | undefined;
    let whenLabel: string;
    if (t.week !== undefined) {
      date = weekStart(child.dueDate, t.week);
      deadline = t.untilWeek ? addDays(weekStart(child.dueDate, t.untilWeek), 6) : undefined;
      whenLabel = t.untilWeek ? `${t.week}~${t.untilWeek}주` : `${t.week}주`;
    } else if (t.month !== undefined) {
      date = addMonths(base, t.month);
      deadline = t.untilMonth ? addDays(addMonths(base, t.untilMonth), -1) : undefined;
      whenLabel = t.stage === "celebration" ? "1년" : t.untilMonth ? `${t.month}~${t.untilMonth}개월` : `${t.month}개월`;
    } else {
      date = addDays(base, t.day ?? 0);
      deadline = t.untilDay !== undefined ? addDays(base, t.untilDay) : undefined;
      whenLabel = t.stage === "celebration" ? `D+${t.day}` : t.untilDay !== undefined ? `D+${t.day}~${t.untilDay}` : `D+${t.day}`;
    }
    const s = states[t.key] ?? {};
    const effectiveDate = s.date ?? date;
    const done = !!s.done;
    // 출생 후에는 끝나지 않은 산전 일정을 '지난 일정'으로 정리한다
    const status: MilestoneStatus = born && t.stage === "prenatal" && !done ? "overdue" : statusOf({ done, effectiveDate, deadline, scheduled: !!s.date }, today);
    return {
      key: t.key,
      stage: t.stage,
      kind: t.kind,
      title: t.title,
      detail: t.detail,
      date,
      deadline,
      effectiveDate,
      scheduled: !!s.date,
      time: s.time,
      memo: s.memo,
      done,
      doneAt: s.doneAt,
      status,
      whenLabel,
    };
  }).sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate) || a.key.localeCompare(b.key));
}

/** 지금 머물러 있는 단계 */
export function currentStage(child: ChildProfile, today: ISODate): MilestoneStage {
  if (!child.birthDate && today < child.dueDate) return "prenatal";
  const base = childBase(child);
  const days = diffDays(base, today);
  if (days <= 30) return "newborn";
  return "infant";
}

/** 다음에 챙길 마일스톤 (완료 안 된 것 중 지금/지남/가까운 순) */
export function nextMilestones(list: Milestone[], today: ISODate, n = 3): Milestone[] {
  const rank = { overdue: 0, now: 1, upcoming: 2, done: 3 } as const;
  return list
    .filter((m) => !m.done && (m.status !== "overdue" || diffDays(m.deadline ?? m.effectiveDate, today) <= 30))
    .sort((a, b) => rank[a.status] - rank[b.status] || a.effectiveDate.localeCompare(b.effectiveDate))
    .slice(0, n);
}

/** 생후 개월 · 일 표기 */
export function ageLabel(child: ChildProfile, today: ISODate): string {
  if (!child.birthDate) {
    const pw = pregnancyWeek(child.dueDate, today);
    const d = diffDays(today, child.dueDate);
    if (!pw) return `예정일 ${-d}일 지남`;
    return `임신 ${pw.week}주 ${pw.day}일 · 출산 예정 D-${d}`;
  }
  const days = diffDays(child.birthDate, today) + 1;
  if (days < 100) return `생후 ${days}일째`;
  let months = 0;
  while (addMonths(child.birthDate, months + 1) <= today) months += 1;
  return `생후 ${months}개월 (${days}일째)`;
}
