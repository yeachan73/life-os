/**
 * 만능 투입구 (AI 자동 수집) — 서버/클라이언트 공용.
 *
 * - 입력(텍스트 · 이미지)을 구조화된 액션 배열로 바꾼다. Gemini가 있으면 Gemini가, 없으면 아래 규칙 기반 파서가 한다.
 * - 어떤 출처의 결과든 `sanitizeActions`를 거쳐 형식이 검증된 액션만 미리보기로 간다.
 * - 실제 저장은 사용자가 미리보기에서 고치고 [바로 반영하기]를 눌렀을 때만 일어난다 (오인식 안전장치).
 */
import type { CardPromoStatus, ExpenseCategory, FamilyEventCategory, ISODate } from "@/types";
import { parseExtras } from "@/lib/extras";
import { addDays, fromISO, nextWeekday } from "@/lib/date";
import { coerceFields, coerceValue, entitySpec, type EntityKey } from "@/lib/ai/entities";

/** 칸 이름 비교: 괄호 설명 · 공백 무시 ("자주 가는 곳" = "자주가는곳") */
const sameLabel = (a: string, b: string) => {
  const n = (t: string) => t.split("(")[0].replace(/\s/g, "");
  return n(a) === n(b);
};

export type IngestAction =
  | { type: "ADD_EXPENSE"; title: string; amount: number; category: ExpenseCategory; date: ISODate; cardName?: string; memo?: string; extras?: Record<string, string | null> }
  | { type: "ADD_GIFTICON"; brand: string; item: string; amount?: number; expiresAt: ISODate; memo?: string; extras?: Record<string, string | null> }
  | { type: "ADD_RAFFLE_EVENT"; title: string; enteredAt: ISODate; announceAt: ISODate; link?: string; memo?: string }
  | { type: "COMPLETE_CYCLE"; careName: string; date: ISODate; memo?: string }
  | { type: "ADD_SCHEDULE"; title: string; date: ISODate; endDate?: ISODate; time?: string; category: FamilyEventCategory; location?: string; extras?: Record<string, string | null> }
  /* 아래는 AI 비서 · 심층 큐레이션의 '기존 항목 갱신' 액션 — 이름으로 오고, 클라이언트가 실제 항목에 연결한다 */
  | { type: "CHECK_HABIT"; habitTitle: string; date: ISODate; memo?: string }
  | { type: "USE_GIFTICON"; brand: string; item?: string }
  | { type: "SET_CARD_STATUS"; cardName: string; status: CardPromoStatus }
  | { type: "SCHEDULE_MILESTONE"; milestoneKey: string; title: string; date: ISODate; time?: string }
  | { type: "ADD_HOBBY_SESSION"; hobbyName: string; title: string; date: ISODate; time?: string }
  /*
   * 범용 액션 — 앱의 모든 데이터 종류(lib/ai/entities.ts)를 추가 · 수정 · 삭제 · 기록한다.
   * target · parent는 이름(목록의 한 줄 설명)으로 오고, 클라이언트가 실제 항목에 연결한다.
   */
  | { type: "CREATE"; entity: EntityKey; parent?: string; fields: Record<string, unknown> }
  | { type: "UPDATE"; entity: EntityKey; target?: string; parent?: string; fields: Record<string, unknown> }
  | { type: "DELETE"; entity: EntityKey; target: string; parent?: string }
  | { type: "LOG"; entity: EntityKey; target: string; date: ISODate; value?: number; note?: string; undo?: boolean };

export type IngestType = IngestAction["type"];

export const INGEST_TYPE_LABEL: Record<IngestType, string> = {
  ADD_EXPENSE: "지출",
  ADD_GIFTICON: "기프티콘",
  ADD_RAFFLE_EVENT: "리뷰 · 응모",
  COMPLETE_CYCLE: "주기 완료",
  ADD_SCHEDULE: "일정",
  CHECK_HABIT: "꾸준함 체크인",
  USE_GIFTICON: "기프티콘 사용 완료",
  SET_CARD_STATUS: "카드 상태 변경",
  SCHEDULE_MILESTONE: "육아 일정 예약",
  ADD_HOBBY_SESSION: "취미 일정",
  CREATE: "추가",
  UPDATE: "수정",
  DELETE: "삭제",
  LOG: "기록",
};

/** 액션 한 건의 제목 (범용 액션은 "지출 추가"처럼 종류를 붙인다) */
export function actionLabel(a: IngestAction): string {
  if (a.type === "CREATE" || a.type === "UPDATE" || a.type === "DELETE" || a.type === "LOG") {
    const spec = entitySpec(a.entity);
    if (a.type === "LOG") return `${spec?.label ?? a.entity} ${a.undo ? "기록 취소" : (spec?.log?.label ?? "기록")}`;
    return `${spec?.label ?? a.entity} ${INGEST_TYPE_LABEL[a.type]}`;
  }
  return INGEST_TYPE_LABEL[a.type];
}

/** 서버에 함께 보내는 최소 맥락 (이름만 — 금액 · 메모 등은 보내지 않는다) */
export interface IngestContext {
  careNames: string[];
  cardNames: string[];
}

export interface IngestRequest {
  text?: string;
  image?: { mimeType: string; data: string };
  today: ISODate;
  context: IngestContext;
}

export interface IngestResponse {
  source: "gemini" | "rule";
  aiStatus: "gemini" | "no-key" | "gemini-error";
  actions: IngestAction[];
  /** 사용자에게 보여줄 안내 (예: 이미지 인식에는 키가 필요) */
  note?: string;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = ["food", "cafe", "transport", "shopping", "living", "health", "culture", "family", "etc"];
const CARD_STATUSES: CardPromoStatus[] = ["active", "achieved", "cancel-wait", "cancelled"];
const HHMM = /^\d{2}:\d{2}$/;
const FAMILY_CATEGORIES: FamilyEventCategory[] = ["todo", "birthday", "anniversary", "occasion", "gathering", "hospital"];
const isDate = (v: unknown): v is ISODate => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(fromISO(v).getTime());
const str = (v: unknown, max = 80) => (typeof v === "string" ? v.trim().slice(0, max) : "");
/** 측정값처럼 소수 · 음수도 되는 숫자 (문자열 "72.4"도) */
const toFloat = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(/[^\d.-]/g, "")) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
};

/**
 * 모델이 흔히 어기는 형식을 흡수한다: 필드를 fields 대신 title · date · time · amount 같은 평평한 칸에 넣은 경우.
 * 같은 이름의 필드가 있으면 그대로, 없으면 종류의 대표 필드(첫 필수 글자 · 날짜 · 시각 · 금액)로 옮긴다.
 */
function flatFallback(spec: NonNullable<ReturnType<typeof entitySpec>>, o: Record<string, unknown>, creating: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const skip = new Set(["type", "entity", "target", "parent", "fields", "fieldsJson", "undo"]);
  for (const [k, v] of Object.entries(o)) {
    if (skip.has(k) || v === undefined || v === "" || v === 0) continue;
    if (spec.fields.some((f) => f.key === k)) out[k] = v;
  }
  // 수정할 때는 같은 이름의 필드만 (title에 대상 이름을 다시 적는 경우가 많아 대표 필드로 옮기지 않는다)
  if (!creating) return out;
  const first = (pred: (f: (typeof spec.fields)[number]) => boolean) => spec.fields.find((f) => pred(f) && !(f.key in out));
  const alias = (src: unknown, pred: (f: (typeof spec.fields)[number]) => boolean) => {
    if (src === undefined || src === "" || src === 0) return;
    const f = first(pred);
    if (f) out[f.key] = src;
  };
  if (!spec.fields.some((f) => f.key === "title")) alias(o.title, (f) => f.type === "text" && !!f.required);
  if (!spec.fields.some((f) => f.key === "name")) alias(o.name, (f) => f.type === "text" && !!f.required);
  if (!spec.fields.some((f) => f.key === "date")) alias(o.date, (f) => f.type === "date" && !!f.required);
  if (!spec.fields.some((f) => f.key === "time")) alias(o.time, (f) => f.type === "time");
  if (!spec.fields.some((f) => f.key === "amount")) alias(o.amount ?? o.value, (f) => f.type === "money");
  return out;
}

/** LLM · 외부 입력을 검증된 액션으로 — 형식이 틀린 항목은 버리고, dropped를 주면 버린 항목의 이름을 모아준다 */
export function sanitizeActions(raw: unknown, today: ISODate, fallbackDate?: ISODate, dropped?: string[]): IngestAction[] {
  if (!Array.isArray(raw)) return [];
  const out: IngestAction[] = [];
  for (const r of raw.slice(0, 20)) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const before = out.length;
    sanitizeOne(o, out, today, fallbackDate);
    if (out.length === before && dropped) dropped.push(droppedLabel(o));
  }
  return mergeDuplicateSchedules(mergeDuplicateExpenses(out));
}

/** 버려진 액션을 사용자에게 말할 때 쓰는 이름 (예: "산후조리원(일정)") */
function droppedLabel(o: Record<string, unknown>): string {
  const fields = Array.isArray(o.fields) ? (o.fields as { key?: unknown; value?: unknown }[]) : [];
  const fromFields = fields.find((f) => f?.key === "title" || f?.key === "name")?.value;
  const name = [o.title, o.name, fromFields, o.target, o.careName, o.habitTitle, o.hobbyName, o.brand].map((v) => str(v, 60).split(" · ")[0].slice(0, 24)).find(Boolean);
  const spec = typeof o.entity === "string" ? entitySpec(o.entity) : undefined;
  const kind = spec ? `${spec.label} ${INGEST_TYPE_LABEL[o.type as IngestType] ?? ""}`.trim() : (INGEST_TYPE_LABEL[o.type as IngestType] ?? "기록");
  return name ? `${name}(${kind})` : kind;
}

function sanitizeOne(o: Record<string, unknown>, out: IngestAction[], today: ISODate, fallbackDate?: ISODate): void {
  {
    switch (o.type) {
      case "ADD_EXPENSE": {
        const amount = num(o.amount) ?? num(o.value);
        const title = str(o.title) || str(o.merchant);
        if (!amount || !title) break;
        out.push({
          type: "ADD_EXPENSE",
          extras: parseExtras(o.extras),
          title,
          amount,
          category: EXPENSE_CATEGORIES.includes(o.category as ExpenseCategory) ? (o.category as ExpenseCategory) : guessCategory(title),
          date: isDate(o.date) && o.date <= addDays(today, 1) ? o.date : (fallbackDate ?? today),
          cardName: str(o.cardName, 40) || undefined,
          memo: str(o.memo ?? o.note, 200) || undefined,
        });
        break;
      }
      case "ADD_GIFTICON": {
        const brand = str(o.brand, 30);
        const item = str(o.item) || str(o.title);
        if (!brand && !item) break;
        out.push({
          type: "ADD_GIFTICON",
          extras: parseExtras(o.extras),
          brand: brand || "기프티콘",
          item: item || "모바일 교환권",
          amount: num(o.amount),
          expiresAt: isDate(o.expiresAt) ? o.expiresAt : addDays(today, 30),
          memo: str(o.memo) || undefined,
        });
        break;
      }
      case "ADD_RAFFLE_EVENT": {
        const title = str(o.title);
        if (!title) break;
        const link = str(o.link, 300);
        out.push({
          type: "ADD_RAFFLE_EVENT",
          title,
          enteredAt: isDate(o.enteredAt) ? o.enteredAt : today,
          announceAt: isDate(o.announceAt) ? o.announceAt : addDays(today, 7),
          link: /^https?:\/\/\S+$/i.test(link) ? link : undefined,
          memo: str(o.memo) || undefined,
        });
        break;
      }
      case "COMPLETE_CYCLE": {
        const careName = str(o.careName) || str(o.title);
        if (!careName) break;
        out.push({ type: "COMPLETE_CYCLE", careName, date: isDate(o.date) && o.date <= today ? o.date : (fallbackDate ?? today), memo: str(o.memo ?? o.note, 200) || undefined });
        break;
      }
      case "CHECK_HABIT": {
        const habitTitle = str(o.habitTitle) || str(o.title);
        if (!habitTitle) break;
        out.push({ type: "CHECK_HABIT", habitTitle, date: isDate(o.date) && o.date <= today ? o.date : (fallbackDate ?? today), memo: str(o.memo ?? o.note, 200) || undefined });
        break;
      }
      case "USE_GIFTICON": {
        const brand = str(o.brand, 30) || str(o.title, 30);
        if (!brand) break;
        out.push({ type: "USE_GIFTICON", brand, item: str(o.item) || undefined });
        break;
      }
      case "SET_CARD_STATUS": {
        const cardName = str(o.cardName, 40) || str(o.title, 40);
        if (!cardName || !CARD_STATUSES.includes(o.status as CardPromoStatus)) break;
        out.push({ type: "SET_CARD_STATUS", cardName, status: o.status as CardPromoStatus });
        break;
      }
      case "SCHEDULE_MILESTONE": {
        const milestoneKey = str(o.milestoneKey, 40);
        if (!milestoneKey || !isDate(o.date)) break;
        const time = str(o.time, 5);
        out.push({ type: "SCHEDULE_MILESTONE", milestoneKey, title: str(o.title) || milestoneKey, date: o.date, time: HHMM.test(time) ? time : undefined });
        break;
      }
      case "ADD_HOBBY_SESSION": {
        const hobbyName = str(o.hobbyName, 40);
        if (!hobbyName || !isDate(o.date) || o.date < today) break;
        const time = str(o.time, 5);
        out.push({ type: "ADD_HOBBY_SESSION", hobbyName, title: str(o.title) || hobbyName, date: o.date, time: HHMM.test(time) ? time : undefined });
        break;
      }
      case "CREATE":
      case "UPDATE":
      case "DELETE":
      case "LOG": {
        const spec = entitySpec(str(o.entity, 40));
        if (!spec) break;
        const target = str(o.target, 120);
        const parent = str(o.parent, 120) || undefined;
        if (spec.parent && !parent && o.type !== "UPDATE" && o.type !== "DELETE") break;
        if (o.type === "LOG") {
          if (!spec.log || !target) break;
          const value = toFloat(o.value);
          if (spec.log.value && value === undefined && o.undo !== true) break;
          out.push({ type: "LOG", entity: spec.key, target, date: isDate(o.date) && o.date <= addDays(today, 1) ? o.date : (fallbackDate ?? today), value, note: str(o.note ?? o.memo, 200) || undefined, undo: o.undo === true || undefined });
          break;
        }
        if (o.type === "DELETE") {
          if (spec.singleton || !target) break;
          out.push({ type: "DELETE", entity: spec.key, target, parent });
          break;
        }
        let rawFields: unknown = o.fields;
        // Gemini는 [{key, value}] 목록으로 보낸다 → 객체로 ("null"은 지우기)
        if (Array.isArray(o.fields)) {
          rawFields = Object.fromEntries(
            (o.fields as { key?: unknown; value?: unknown }[])
              .filter((f) => f && typeof f.key === "string")
              .map((f) => [f.key as string, f.value === "null" ? null : f.value]),
          );
        } else if (typeof o.fieldsJson === "string") {
          try {
            rawFields = JSON.parse(o.fieldsJson);
          } catch {
            rawFields = undefined;
          }
        }
        const given = { ...(rawFields && typeof rawFields === "object" ? (rawFields as Record<string, unknown>) : {}) };
        // 한 필드만 바꿀 때의 간단한 형식: field + newValue
        if (typeof o.field === "string" && o.newValue !== undefined && !(o.field in given)) given[o.field] = o.newValue === "null" ? null : o.newValue;
        const fields = coerceFields(spec, { ...flatFallback(spec, o, o.type === "CREATE"), ...given });
        const extras = parseExtras(o.extras ?? given.extras);
        // 추가 정보 라벨이 실제 칸 이름과 같으면(예: "자주 가는 곳") 그 칸으로 옮긴다
        if (extras)
          for (const [label, value] of Object.entries(extras)) {
            const f = spec.fields.find((x) => sameLabel(x.label, label));
            if (!f || value === null) continue;
            const c = coerceValue(f, value);
            if (c !== undefined && !(f.key in fields)) fields[f.key] = c;
            delete extras[label];
          }
        if (extras && Object.keys(extras).length && !spec.singleton) fields.extras = extras;
        if (!Object.keys(fields).length) break;
        if (o.type === "CREATE") {
          if (spec.singleton && spec.key !== "child") break;
          if (spec.key === "milestones") break;
          out.push({ type: "CREATE", entity: spec.key, parent, fields });
        } else {
          if (!spec.singleton && !target) break;
          out.push({ type: "UPDATE", entity: spec.key, target: target || undefined, parent, fields });
        }
        break;
      }
      case "ADD_SCHEDULE": {
        const title = str(o.title);
        if (!title || !isDate(o.date)) break;
        const time = str(o.time, 5);
        const cat = o.category ?? o.scheduleCategory;
        out.push({
          type: "ADD_SCHEDULE",
          extras: parseExtras(o.extras),
          title,
          date: o.date,
          endDate: isDate(o.endDate) && o.endDate > o.date ? o.endDate : undefined,
          time: /^\d{2}:\d{2}$/.test(time) ? time : undefined,
          category: FAMILY_CATEGORIES.includes(cat as FamilyEventCategory) ? (cat as FamilyEventCategory) : guessScheduleCategory(title),
          location: str(o.location, 40) || undefined,
        });
        break;
      }
    }
  }
}

/**
 * 모델이 같은 지출을 전용(ADD_EXPENSE)과 범용(CREATE expenses)으로 두 번 만드는 경우가 있다
 * (메모를 넣으려고 범용을 하나 더 쓰는 식). 금액 · 날짜가 같으면 하나로 합치고 메모는 살린다.
 */
/** 같은 일정을 ADD_SCHEDULE과 CREATE familyEvents로 두 번 만든 경우 → 범용 쪽(필드가 더 많음)만 남기고 빠진 기간 · 장소를 채운다 */
function mergeDuplicateSchedules(list: IngestAction[]): IngestAction[] {
  const norm = (t: unknown) => String(t ?? "").replace(/\s/g, "");
  const drop = new Set<IngestAction>();
  for (const a of list) {
    if (a.type !== "ADD_SCHEDULE") continue;
    const twin = list.find(
      (x) => x.type === "CREATE" && x.entity === "familyEvents" && !!norm(x.fields.title) && (norm(x.fields.title).includes(norm(a.title)) || norm(a.title).includes(norm(x.fields.title))),
    ) as Extract<IngestAction, { type: "CREATE" }> | undefined;
    if (!twin) continue;
    if (!twin.fields.endDate && a.endDate) twin.fields.endDate = a.endDate;
    if (!twin.fields.location && a.location) twin.fields.location = a.location;
    if (a.extras) twin.fields.extras = { ...a.extras, ...((twin.fields.extras as Record<string, string | null>) ?? {}) };
    drop.add(a);
  }
  // 같은 기프티콘을 전용(ADD_GIFTICON) · 범용(CREATE gifticons)으로 두 번 낸 경우: 전용 하나만 남긴다
  for (const c of list) {
    if (c.type !== "CREATE" || c.entity !== "gifticons") continue;
    const twin = list.find((x) => x.type === "ADD_GIFTICON" && !drop.has(x) && norm(x.item) === norm(c.fields.item) && norm(x.brand) === norm(c.fields.brand)) as
      | Extract<IngestAction, { type: "ADD_GIFTICON" }>
      | undefined;
    if (!twin) continue;
    // 둘 중 이른 유효기간을 쓴다 (빠뜨려서 기본값 오늘+30일이 들어간 쪽보다 정확하다)
    if (typeof c.fields.expiresAt === "string" && twin.expiresAt > c.fields.expiresAt) twin.expiresAt = c.fields.expiresAt;
    drop.add(c);
  }
  return drop.size ? list.filter((x) => !drop.has(x)) : list;
}

function mergeDuplicateExpenses(list: IngestAction[]): IngestAction[] {
  const drop = new Set<IngestAction>();
  for (const c of list) {
    if (c.type !== "CREATE" || c.entity !== "expenses") continue;
    const amount = Number(c.fields.amount);
    const twin = list.find((x) => x.type === "ADD_EXPENSE" && x.amount === amount && x.date === (c.fields.date ?? x.date)) as
      | Extract<IngestAction, { type: "ADD_EXPENSE" }>
      | undefined;
    if (!twin) continue;
    const memo = typeof c.fields.memo === "string" ? c.fields.memo : "";
    if (memo.length > (twin.memo?.length ?? 0)) twin.memo = memo.slice(0, 200);
    drop.add(c);
  }
  return drop.size ? list.filter((x) => !drop.has(x)) : list;
}

/* ───────────────────────── 규칙 기반 폴백 파서 ───────────────────────── */

const CARD_RE = /(KB\s?국민|국민|현대|삼성|신한|롯데|하나|우리|BC|비씨|NH\s?농협|농협|씨티|카카오뱅크|카카오페이|토스|IBK|기업)\s?(카드|체크)?/;

const BRANDS = [
  "스타벅스", "투썸플레이스", "투썸", "이디야", "메가커피", "메가MGC커피", "빽다방", "컴포즈커피", "폴바셋", "할리스", "배스킨라빈스", "베스킨라빈스", "던킨",
  "파리바게뜨", "뚜레쥬르", "설빙", "교촌치킨", "교촌", "BBQ", "bhc", "굽네치킨", "굽네", "맥도날드", "버거킹", "롯데리아", "맘스터치", "KFC", "도미노피자", "피자헛",
  "CU", "GS25", "세븐일레븐", "이마트24", "올리브영", "다이소", "배달의민족", "배민", "요기요", "쿠팡이츠", "컬리", "신세계", "롯데백화점", "현대백화점", "CGV", "메가박스", "롯데시네마",
];

const CATEGORY_RULES: [RegExp, ExpenseCategory][] = [
  [/커피|카페|스타벅스|투썸|이디야|메가|빽다방|라떼|아메리카노|베이커리|빵|디저트|케이크/, "cafe"],
  [/택시|버스|지하철|주유|기름|톨게이트|하이패스|KTX|SRT|카카오T|주차/, "transport"],
  [/병원|약국|의원|치과|한의원|산부인과|검진|약/, "health"],
  [/영화|CGV|메가박스|공연|전시|책|교보|yes24|넷플릭스/, "culture"],
  [/기저귀|분유|아기|육아|유아|베이비|산후/, "family"],
  [/쿠팡|무신사|29cm|지그재그|올리브영|다이소|백화점|아울렛|11번가|G마켓|옥션|SSG/i, "shopping"],
  [/식당|점심|저녁|아침|배달|배민|요기요|마트|장보기|장봤|편의점|CU|GS25|세븐일레븐|이마트|홈플러스|롯데마트|치킨|피자|김밥|국밥|찌개/i, "food"],
  [/머리|커트|미용|헤어|네일|눈썹|세탁|청소|생활|관리비/, "living"],
];

export function guessCategory(text: string): ExpenseCategory {
  for (const [re, c] of CATEGORY_RULES) if (re.test(text)) return c;
  return "etc";
}

function guessScheduleCategory(text: string): FamilyEventCategory {
  // "~하기" · "~해야 해"로 끝나면 약속이 아니라 할 일
  if (/(하기|해야\s*(해|함|돼|된다)?|챙기기|보내기|사기|알아보기)\s*$/.test(text.trim())) return "todo";
  if (/생일|생신/.test(text)) return "birthday";
  if (/기념일|결혼기념/.test(text)) return "anniversary";
  if (/결혼식|돌잔치|장례|부고|조문|웨딩|칠순|환갑/.test(text)) return "occasion";
  if (/병원|진료|검진|치과|산부인과|소아과|예방접종|접종|초음파|조리원|입원|수술/.test(text)) return "hospital";
  return "gathering";
}

/** "48,000원" · "3만원" · "3만 5천원" · "12000원" → 숫자 */
export function parseAmount(text: string): number | undefined {
  const man = /(\d+(?:\.\d+)?)\s*만\s*(?:(\d+)\s*천)?\s*원?/.exec(text);
  if (man) return Math.round(Number(man[1]) * 10_000 + (man[2] ? Number(man[2]) * 1000 : 0));
  const cheon = /(\d+)\s*천\s*원/.exec(text);
  if (cheon) return Number(cheon[1]) * 1000;
  const won = /(\d{1,3}(?:,\d{3})+|\d{3,})\s*원/.exec(text);
  if (won) return Number(won[1].replace(/,/g, ""));
  return undefined;
}

const DOW_KO: Record<string, number> = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** 연도가 없으면 오늘 기준으로 가장 가까운 미래(또는 과거) 연도를 붙인다 */
function withYear(m: number, d: number, today: ISODate, preferPast: boolean): ISODate | undefined {
  if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
  const y = Number(today.slice(0, 4));
  const cand = `${y}-${pad(m)}-${pad(d)}`;
  if (preferPast) return cand > addDays(today, 1) ? `${y - 1}-${pad(m)}-${pad(d)}` : cand;
  return cand < addDays(today, -60) ? `${y + 1}-${pad(m)}-${pad(d)}` : cand;
}

/** 문장 안의 모든 날짜를 위치와 함께 찾는다 */
export function findDates(text: string, today: ISODate, preferPast = false): { date: ISODate; index: number }[] {
  const out: { date: ISODate; index: number }[] = [];
  const push = (date: ISODate | undefined, index: number) => {
    if (date && !out.some((x) => x.index === index)) out.push({ date, index });
  };
  for (const m of text.matchAll(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/g)) push(`${m[1]}-${pad(Number(m[2]))}-${pad(Number(m[3]))}`, m.index ?? 0);
  const taken = (i: number) => out.some((x) => Math.abs(x.index - i) < 6);
  for (const m of text.matchAll(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)) if (!taken(m.index ?? 0)) push(withYear(Number(m[1]), Number(m[2]), today, preferPast), m.index ?? 0);
  for (const m of text.matchAll(/(?<![\d,])(\d{1,2})[/.](\d{1,2})(?![\d,]|\s*원)/g)) if (!taken(m.index ?? 0)) push(withYear(Number(m[1]), Number(m[2]), today, preferPast), m.index ?? 0);
  const rel: [RegExp, number][] = [
    [/오늘|방금|아까/, 0],
    [/내일/, 1],
    [/모레/, 2],
    [/어제/, -1],
    [/그저께|그제/, -2],
  ];
  for (const [re, d] of rel) {
    const m = re.exec(text);
    if (m && !taken(m.index)) push(addDays(today, d), m.index);
  }
  const w = /(다음\s*주|담주|이번\s*주)?\s*([월화수목금토일])요일/.exec(text);
  if (w) {
    const dow = DOW_KO[w[2]];
    let date = nextWeekday(today, dow);
    if (w[1] && /다음|담/.test(w[1]) && diffWeek(today, date) === 0) date = addDays(date, 7);
    push(date, w.index);
  }
  return out.sort((a, b) => a.index - b.index);
}

function diffWeek(today: ISODate, date: ISODate): number {
  const t = fromISO(today);
  const monday = addDays(today, -((t.getDay() + 6) % 7));
  return Math.floor((fromISO(date).getTime() - fromISO(monday).getTime()) / (7 * 86_400_000));
}

/** "오후 3시 반" · "15:30" · "저녁 7시" → "HH:mm" */
export function findTime(text: string): string | undefined {
  const hm = /(\d{1,2}):(\d{2})/.exec(text);
  if (hm && Number(hm[1]) < 24) return `${pad(Number(hm[1]))}:${hm[2]}`;
  const k = /(오전|오후|아침|점심|저녁|밤|새벽)?\s*(\d{1,2})\s*시\s*(반|(\d{1,2})\s*분)?/.exec(text);
  if (!k) return undefined;
  let h = Number(k[2]);
  const pm = k[1] === "오후" || k[1] === "저녁" || k[1] === "밤" || (k[1] === "점심" && h < 5);
  if (pm && h < 12) h += 12;
  if (!k[1] && h >= 1 && h <= 7) h += 12; // "3시 약속"은 보통 오후
  const min = k[3] === "반" ? 30 : k[4] ? Number(k[4]) : 0;
  return h < 24 ? `${pad(h)}:${pad(min)}` : undefined;
}

/** 주기 항목 이름별 동의어 — "머리 잘랐어" → "머리 커트" */
const CARE_SYNONYMS: [RegExp, RegExp][] = [
  [/머리|헤어|커트|컷|미용/, /머리|헤어|미용실|커트|컷|펌|염색/],
  [/네일/, /네일|손톱|젤/],
  [/눈썹/, /눈썹|왁싱/],
  [/대청소|청소/, /대청소|청소/],
  [/장보기|식재료/, /장보기|장봤|장 봤|마트/],
  [/엔진오일|오일/, /엔진오일|오일 교체|오일 갈/],
  [/세차/, /세차/],
  [/치과|스케일링/, /치과|스케일링/],
  [/필터/, /필터/],
  [/침구|이불/, /침구|이불|빨래/],
  [/냉장고/, /냉장고/],
];

const DONE_RE = /했|잘랐|자름|받았|받고|다녀왔|다녀옴|봤|끝|완료|갈았|교체|바꿨|정리했|청소했|하고 옴|하고옴/;

export function matchCareName(text: string, careNames: string[]): string | undefined {
  for (const name of careNames) {
    for (const [nameRe, textRe] of CARE_SYNONYMS) {
      if (nameRe.test(name) && textRe.test(text)) {
        // "필터"처럼 여러 항목에 걸치는 단어는 이름의 다른 단어도 맞아야 한다
        const extra = name.split(/\s+/).filter((w) => w.length >= 2 && !nameRe.test(w));
        if (nameRe.source === "필터" && extra.length && !extra.some((w) => text.includes(w.slice(0, 2)))) continue;
        return name;
      }
    }
    if (name.split(/\s+/).some((w) => w.length >= 2 && text.includes(w))) return name;
  }
  return undefined;
}

function cleanLine(s: string): string {
  return s
    .replace(/\[?web\s*발신\]?/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseCardSms(text: string, today: ISODate): IngestAction | undefined {
  if (!/승인|결제|일시불|할부/.test(text) || /취소/.test(text)) return undefined;
  const card = CARD_RE.exec(text);
  const amount = parseAmount(text);
  if (!card || !amount) return undefined;
  const cardName = `${card[1].replace(/\s/g, "")}${card[2] === "체크" ? "체크" : "카드"}`;
  const date = findDates(text, today, true)[0]?.date ?? today;
  const merchant = cleanLine(text)
    .replace(CARD_RE, " ")
    .replace(/\(\d+\)|\d{4}\*+\d*|\*{2,}\d+/g, " ")
    .replace(/(\d{1,3}(,\d{3})+|\d{3,})\s*원/g, " ")
    .replace(/\d+(\.\d+)?\s*만\s*(\d+\s*천)?\s*원?|\d+\s*천\s*원/g, " ")
    .replace(/\d{1,2}\/\d{1,2}|\d{1,2}:\d{2}|누적\s*[\d,]+원?|잔액\s*[\d,]+원?/g, " ")
    .replace(/승인|결제|일시불|\d*개월|할부|체크|사용|님|\S\*\S/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !/^(어제|오늘|방금|했어|했음|으로|에서)$/.test(w))
    .sort((a, b) => b.length - a.length)[0];
  const title = merchant ?? "카드 결제";
  return { type: "ADD_EXPENSE", title, amount, category: guessCategory(title), date, cardName };
}

function parseGifticon(text: string, today: ISODate): IngestAction | undefined {
  if (!/기프티콘|쿠폰|교환권|상품권|e쿠폰|선물하기|유효기간/.test(text)) return undefined;
  const brand = BRANDS.find((b) => text.toLowerCase().includes(b.toLowerCase()));
  const dates = findDates(text, today);
  const expIdx = text.search(/까지|유효|만료/);
  const expiresAt = (expIdx >= 0 ? (dates.filter((d) => d.index <= expIdx + 2).at(-1) ?? dates[0]) : dates.at(-1))?.date ?? addDays(today, 30);
  let item = cleanLine(text)
    .replace(brand ?? "\u0000", " ")
    .replace(/기프티콘|e쿠폰|쿠폰|교환권|모바일|받음|받았어|받았다|선물|유효기간|까지|만료|:/g, " ")
    .replace(/(20\d{2})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*일?|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\/\d{1,2}/g, " ")
    .replace(/(\d{1,3}(,\d{3})+|\d{3,})\s*원/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (item.length > 30) item = item.slice(0, 30);
  return { type: "ADD_GIFTICON", brand: brand ?? "기프티콘", item: item || "모바일 교환권", amount: parseAmount(text), expiresAt };
}

function parseRaffle(text: string, today: ISODate): IngestAction | undefined {
  if (!/체험단|응모|당첨자|당첨 발표|발표|리뷰 이벤트|이벤트 참여|서포터즈/.test(text)) return undefined;
  const dates = findDates(text, today);
  const annIdx = text.search(/발표/);
  const announce = annIdx >= 0 ? (dates.find((d) => d.index > annIdx - 12 && d.index < annIdx + 20) ?? dates.at(-1)) : dates.at(-1);
  const url = /https?:\/\/\S+/.exec(text)?.[0];
  const title = cleanLine(text.split("\n").find((l) => l.trim().length > 3) ?? text)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/(당첨자\s*)?발표.*$/, "")
    .replace(/(20\d{2})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*일?|\d{1,2}\s*월\s*\d{1,2}\s*일/g, "")
    .replace(/응모했어|응모함|신청했어|신청함|참여했어|참여함/g, "")
    .trim()
    .slice(0, 40);
  return {
    type: "ADD_RAFFLE_EVENT",
    title: title || "응모 이벤트",
    enteredAt: today,
    announceAt: announce && announce.date >= today ? announce.date : addDays(today, 7),
    link: url,
  };
}

function parseSchedule(text: string, today: ISODate): IngestAction | undefined {
  if (!/약속|예약|모임|생일|생신|결혼식|돌잔치|병원|진료|검진|접종|회식|만나|저녁|점심|기념일|장례|가족|방문|조리원|입원/.test(text)) return undefined;
  const date = findDates(text, today).find((d) => d.date >= today)?.date;
  if (!date) return undefined;
  const time = findTime(text);
  // 제목은 첫 문장에서만 (뒤 문장은 연락처 · 잔금 같은 덧붙임 정보)
  const title = cleanLine(text.split(/[.!?\n]\s|이고\s|인데\s/)[0])
    .replace(/(20\d{2})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*일?|\d{1,2}\s*월\s*\d{1,2}\s*일|\d{1,2}\/\d{1,2}/g, "")
    .replace(/(다음\s*주|담주|이번\s*주)?\s*[월화수목금토일]요일|오늘|내일|모레/g, "")
    .replace(/(오전|오후|아침|점심|저녁|밤|새벽)?\s*\d{1,2}\s*시\s*(반|\d{1,2}\s*분)?|\d{1,2}:\d{2}/g, "")
    .replace(/\d+\s*박\s*\d+\s*일|\d+\s*주(일)?\s*(기간|동안|간)?(으로)?|\d+\s*일\s*(간|동안)/g, " ")
    .replace(/부터|까지|에\s|일정|추가해줘|추가|잡혔어|있어|등록|해줘|이야|예정|예약했어|예약함|예약|했어/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
  const days = durationDays(text);
  return { type: "ADD_SCHEDULE", title: title || "새 일정", date, endDate: days ? addDays(date, days - 1) : undefined, time, category: guessScheduleCategory(text) };
}

/** 승인 문자 안에는 잘 안 나오는 구어체 — 이런 줄은 문자와 분리해서 따로 해석한다 */
const CASUAL_RE = /했어|었어|았어|잘랐|받음|받았|까지|응모|약속|방금|어제|썼어|샀어|갈았|다녀왔/;

/** 텍스트 → 액션 (Gemini 키가 없거나 실패했을 때 · 오프라인 폴백) */
export function parseWithRules(text: string, today: ISODate, ctx: IngestContext): IngestAction[] {
  const out: IngestAction[] = [];
  // 여러 건을 한 번에 붙여넣는 경우 — [Web발신] · 빈 줄 단위로 나눈다
  const chunks = text
    .split(/(?=\[web\s*발신\])|\n\s*\n/i)
    .map((c) => c.trim())
    .filter(Boolean);
  for (const chunk of chunks) {
    const lines = chunk.split("\n").map((l) => l.trim()).filter(Boolean);
    const casual = lines.filter((l) => CASUAL_RE.test(l) && !(CARD_RE.test(l) && /승인|결제/.test(l)));
    const rest = lines.filter((l) => !casual.includes(l)).join("\n");
    const sms = rest ? parseCardSms(rest, today) : undefined;
    if (sms) {
      out.push(sms);
      for (const l of casual) out.push(...parseSentence(l, today, ctx));
      continue;
    }
    // 한 줄에 하나씩 적은 메모 — 줄마다 해석이 되면 줄 단위로, 아니면 덩어리째
    const perLine = lines.length > 1 ? lines.map((l) => parseSentence(l, today, ctx)) : [];
    if (perLine.length && perLine.every((r) => r.length)) out.push(...perLine.flat());
    else out.push(...parseSentence(chunk, today, ctx));
  }
  return out.slice(0, 10);
}

function parseSentence(text: string, today: ISODate, ctx: IngestContext): IngestAction[] {
  const out: IngestAction[] = [];
  const gift = parseGifticon(text, today);
  if (gift) return [gift];
  const raffle = parseRaffle(text, today);
  if (raffle) return [raffle];

  const careName = DONE_RE.test(text) ? matchCareName(text, ctx.careNames) : undefined;
  const amount = parseAmount(text);
  if (careName) {
    const date = findDates(text, today, true).find((d) => d.date <= today)?.date ?? today;
    out.push({ type: "COMPLETE_CYCLE", careName, date });
    if (amount) out.push({ type: "ADD_EXPENSE", title: careName, amount, category: guessCategory(careName), date, cardName: CARD_RE.exec(text)?.[0] });
    return out;
  }
  const schedule = parseSchedule(text, today);
  if (schedule) return [schedule];

  if (amount) {
    const title = cleanLine(text)
      .replace(/(\d{1,3}(,\d{3})+|\d+(\.\d+)?)\s*(만\s*(\d+\s*천)?|천)?\s*원/g, "")
      .replace(/방금|오늘|어제|썼어|씀|결제했어|결제|샀어|구매|으로|로|에서/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 30);
    const date = findDates(text, today, true).find((d) => d.date <= today)?.date ?? today;
    const card = CARD_RE.exec(text)?.[0];
    out.push({ type: "ADD_EXPENSE", title: title || "지출", amount, category: guessCategory(text), date, cardName: card });
  }
  return out;
}

/** 말 속 기간 → 일수: "3박 4일" → 4, "2주(일)" → 14, "10일간 · 10일 동안" → 10. "2주 전 · 2주년 · 2주마다"는 기간이 아님 */
export function durationDays(text: string): number | undefined {
  const nights = text.match(/(\d+)\s*박\s*(\d+)\s*일/);
  const weeks = text.match(/(\d+)\s*주(?:일)?(?!년|기(?!간)|차)(?!\s*(?:전|후|뒤|마다|에\s*\d|에\s*한|연속))/);
  const days = text.match(/(\d+)\s*일\s*(?:간|동안)/);
  const n = nights ? Number(nights[2]) : weeks ? Number(weeks[1]) * 7 : days ? Number(days[1]) : undefined;
  return n && n > 1 && n <= 180 ? n : undefined;
}

/**
 * AI가 일정 액션에서 날짜 · 기간을 빠뜨렸을 때 사용자 문장으로 채운다 (sanitizeActions 전에, 날 것 그대로의 액션에).
 * 예: "1월 20일부터 산후조리원 2주" → date 1/20, endDate 2/2. 일정 액션이 하나일 때만 기간을 붙인다.
 */
export function repairScheduleDates(raw: unknown[], message: string, today: ISODate): unknown[] {
  const start = findDates(message, today).sort((a, b) => a.index - b.index)[0]?.date;
  const days = durationDays(message);
  type Raw = Record<string, unknown>;
  const isSchedule = (o: Raw) => o.type === "ADD_SCHEDULE" || (o.type === "CREATE" && o.entity === "familyEvents");
  const titleOf = (o: Raw) => String(o.title ?? (Array.isArray(o.fields) ? (o.fields as Raw[]).find((f) => f?.key === "title")?.value : "") ?? "").replace(/\s/g, "");
  const titles = raw.filter((o) => o && typeof o === "object" && isSchedule(o as Raw)).map((o) => titleOf(o as Raw));
  // 같은 일정을 두 번(전용 + 범용) 낸 경우도 하나로 친다
  const single = titles.length > 0 && titles.every((t) => t.includes(titles[0]) || titles[0].includes(t));
  const end = (date: ISODate) => (single && days ? addDays(date, days - 1) : undefined);
  return raw.map((v) => {
    const o = v as Raw;
    if (!o || typeof o !== "object") return v;
    // 기프티콘 유효기간을 빠뜨리면(→ 오늘+30일로 채워짐) 날짜 칸이나 문장 속 날짜로
    if (o.type === "ADD_GIFTICON" && !isDate(o.expiresAt)) {
      const exp = isDate(o.date) ? o.date : start;
      return exp ? { ...o, expiresAt: exp } : v;
    }
    if (o.type === "ADD_SCHEDULE" ||(o.type === "CREATE" && o.entity === "familyEvents" && !Array.isArray(o.fields))) {
      // 문장에 날짜도 기간도 없으면 지어내지 않는다 (모델이 덧붙인 빈 일정을 오늘 일정으로 만들지 않게)
      const date = isDate(o.date) ? o.date : (start ?? (days ? today : undefined));
      if (!date) return v;
      return { ...o, date, endDate: isDate(o.endDate) ? o.endDate : end(date) };
    }
    if (o.type === "CREATE" && o.entity === "familyEvents" && Array.isArray(o.fields)) {
      const fields = (o.fields as Raw[]).filter((f) => f && typeof f === "object");
      const get = (k: string) => fields.find((f) => f.key === k)?.value;
      const date = isDate(get("date")) ? (get("date") as ISODate) : (start ?? (days ? today : undefined));
      if (!date) return v;
      const next = fields.filter((f) => f.key !== "date");
      next.push({ key: "date", value: date });
      const e = isDate(get("endDate")) ? undefined : end(date);
      if (e) next.push({ key: "endDate", value: e });
      return { ...o, fields: next };
    }
    return v;
  });
}

/** 문장 속 금액 전부: "120만원" · "3만 5천원" · "9천원" · "48,000원" */
export function findAmounts(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*만\s*(?:(\d+)\s*천)?\s*원?|(\d+)\s*천\s*원|(\d{1,3}(?:,\d{3})+|\d{3,})\s*원/g)) {
    if (m[1]) out.push(Math.round(Number(m[1]) * 10_000 + (m[2] ? Number(m[2]) * 1000 : 0)));
    else if (m[3]) out.push(Number(m[3]) * 1000);
    else if (m[4]) out.push(Number(m[4].replace(/,/g, "")));
  }
  return out.filter((n) => n > 0);
}

/**
 * 모델이 금액 자릿수를 망가뜨리는 경우가 있다(예: 120만원 → 12조). 문장에 금액이 하나뿐이고
 * 지출이 하나인데 값이 다르면 문장 금액으로 바로잡는다. 그 밖엔 10억 넘는 지출만 문장 금액으로.
 */
export function fixExpenseAmounts(actions: IngestAction[], message: string): IngestAction[] {
  const amounts = [...new Set(findAmounts(message))];
  const expenses = actions.filter((a): a is Extract<IngestAction, { type: "ADD_EXPENSE" }> => a.type === "ADD_EXPENSE");
  for (const a of expenses) {
    if (amounts.includes(a.amount)) continue;
    if (amounts.length === 1 && expenses.length === 1) a.amount = amounts[0];
    else if (a.amount > 1_000_000_000 && amounts.length === 1) a.amount = amounts[0];
    else {
      // 0이 몇 개 더 붙은 값(45,000 → 45,000,000)이면 문장 속 그 금액으로
      const base = amounts.find((n) => [10, 100, 1000, 10_000, 100_000, 1_000_000].includes(a.amount / n));
      if (base) a.amount = base;
    }
  }
  return actions;
}
