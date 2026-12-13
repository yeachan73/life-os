import "server-only";
import type { AppData, ISODate } from "@/types";
import { callGeminiJSON, type GeminiPart } from "@/lib/ai/gemini-core";
import { entityCatalogText, entitySpec } from "@/lib/ai/entities";
import { buildEntityIndex, type GenericAction } from "@/lib/ai/generic-actions";
import { sanitizeActions } from "@/lib/ingest";
import { MAIL_ENTITIES } from "@/lib/mail/apply";

export interface MailInput {
  id: string;
  from: string;
  subject: string;
  /** 받은 시각 (ISO) */
  date?: string;
  body: string;
  /** AI가 함께 읽을 첨부 (PDF · 사진, base64) */
  files?: MailFile[];
}

export interface MailFile {
  name: string;
  mimeType: string;
  data: string;
}

export interface MailExtract {
  /** 앱에 넣을 내용이 있는 메일인지 */
  relevant: boolean;
  /** 한 줄 요약 */
  summary: string;
  actions: GenericAction[];
}

const CATALOG = entityCatalogText()
  .split("\n")
  .filter((line) => MAIL_ENTITIES.some((e) => line.startsWith(`- ${e} `)))
  .join("\n");

const SYSTEM = `너는 개인 대시보드 "구슬"의 메일 비서야. 사용자의 Gmail로 온 메일 한 통을 읽고, 앱에 반영할 내용이 있으면 액션으로 바꿔.

반영할 메일 (예약 · 일정 · 멤버십):
- 호텔 · 숙소 예약 확정/변경 → trips.stays (name=호텔 이름, checkIn, checkOut, confirmations=[예약 · 확인번호], freeCancelUntil=무료 취소 마감일, paid=선결제 완료면 "true")
- 항공권 · 탑승 안내 → 구간마다 trips.flights 하나씩 (airline, flightNo, date, from, to, departTime, arriveTime("HH:mm" 또는 "01:00 +1"), pnr). 왕복이면 2개.
- 렌터카 → trips.cars, 투어 · 공연 · 식당 예약 같은 여행지 일정 → trips.plans
- 여행 관련 항목은 creates에 parent로 여행 이름을 적어. index.trips에 날짜가 맞는 여행이 있으면 그 이름을 그대로, 없으면 "도시 여행"(예: "도쿄 여행")으로 지어서 creates에 trips도 함께 만들어 (title, destination, startDate, endDate).
- 병원 · 미용실 · 상담 · 모임 · 행사 · 공연(여행 아님) 같은 약속, 캘린더 초대 → familyEvents (title, category=birthday|anniversary|occasion|gathering|hospital, date, time, location)
- 호텔 · 항공 멤버십의 포인트 · 등급 · 마일 안내 → index.rewards에 있는 프로그램이면 updates rewards (tier, balance, expiringAmount, expiresAt, tierExpiresAt), 없으면 creates rewards (name, kind=airline|hotel|card|shopping, group=travel|life, tier, balance, unit)
- 구독 요금 변경 · 해지 확인 → updates fixedCosts (index에 있을 때만)
- 기프티콘 · 모바일 상품권 선물 → creates gifticons (brand, item, amount, expiresAt)
- 체험단 · 응모 참여 확인 → creates raffles (title, enteredAt, announceAt, link)
- 이미 있는 예약의 변경 메일이면 updates로 바뀐 칸만, 취소 메일이면 deletes (target은 index 문자열 그대로).

반영하지 않을 메일 → relevant=false, 모든 배열 비움:
- 광고 · 뉴스레터 · 할인 안내 · 추천 상품 · 설문 · 보안 알림 · 인증번호 · 영수증만 있는 결제 알림 · 개인 대화.
- 날짜가 지난 일만 담은 메일 (이미 끝난 숙박의 후기 요청 등).

규칙:
- 메일에 실제로 적힌 값만. 보이지 않는 날짜 · 시간 · 번호를 지어내지 마. 날짜는 YYYY-MM-DD, 시각은 24시간 HH:mm (현지 시각 그대로).
- 연도가 없으면 메일 받은 날 이후로 가장 가까운 날짜.
- 예약자 이름 · 전화번호 · 카드번호 · 주소 같은 개인 정보는 넣지 마. 예약 · 확인번호는 confirmations · pnr · reservationNo 칸에만.
- 첨부파일(PDF · 사진)도 메일의 일부야. e-티켓 · 여정표 · 바우처 · 예약 확인서처럼 본문엔 "첨부 확인"만 있고 내용이 첨부에만 있으면 첨부에서 읽어. 본문과 첨부가 다르면 더 자세한 쪽을 따르고, 광고 전단 · 약관 · 영수증 첨부는 무시해.
- 칸이 없는 유용한 정보(객실 타입, 조식 포함, 터미널, 좌석 등)는 extras에 짧은 라벨로 (예: {key:"객실", value:"킹 디럭스"}).
- summary는 앱 알림에 보일 한 줄 (예: "힐튼 도쿄 1/10~1/13 예약 확정", "대한항공 KE703 인천→나리타 1/10"). relevant=false여도 메일이 무엇인지 짧게.
- value는 항상 문자열 ("true", "120000", "2027-01-10").`;

const S = { type: "STRING" };
const ENTITY = { type: "STRING", enum: MAIL_ENTITIES };
const KV = {
  type: "ARRAY",
  items: { type: "OBJECT", properties: { key: S, value: { type: "STRING", description: "항상 문자열. 지우기는 \"null\"" } }, required: ["key", "value"] },
};
const SCHEMA = {
  type: "OBJECT",
  properties: {
    relevant: { type: "BOOLEAN" },
    summary: S,
    creates: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, parent: S, fields: KV, extras: KV }, required: ["entity", "fields"] } },
    updates: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, target: S, parent: S, changes: KV, extras: KV }, required: ["entity", "target", "changes"] } },
    deletes: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, target: S, parent: S }, required: ["entity", "target"] } },
  },
  propertyOrdering: ["relevant", "summary", "creates", "updates", "deletes"],
  required: ["relevant", "summary", "creates", "updates", "deletes"],
};

type Raw = { relevant?: unknown; summary?: unknown; creates?: unknown; updates?: unknown; deletes?: unknown };
const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === "object") : []);

/** 메일 본문 정리: 추적용 긴 링크는 도메인만, 빈 줄 · 공백 압축, 길이 제한 */
export function cleanBody(text: string, max = 9_000): string {
  return text
    .replace(/https?:\/\/[^\s)>\]]{60,}/g, (u) => {
      try {
        return `[링크 ${new URL(u).hostname}]`;
      } catch {
        return "[링크]";
      }
    })
    .replace(/[ \t ]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim()
    .slice(0, max);
}

/** AI에 보낼 '지금 있는 항목' — 메일이 다루는 종류만, 여행은 기간도 */
function mailIndex(data: AppData, today: ISODate) {
  const all = buildEntityIndex(data, today);
  const index = Object.fromEntries(Object.entries(all).filter(([k]) => MAIL_ENTITIES.includes(k as never)));
  const trips = (data.trips ?? []).filter((t) => t.endDate >= today).map((t) => `${entitySpec("trips")!.describe(t as never)} → ${t.startDate}~${t.endDate}${t.destination ? ` · ${t.destination}` : ""}`);
  return { ...index, tripPeriods: trips };
}

export async function extractMail(mail: MailInput, data: AppData, today: ISODate, model: string): Promise<MailExtract> {
  const prompt = [
    `오늘: ${today}`,
    `메일 받은 시각: ${mail.date ?? "알 수 없음"}`,
    `보낸 사람: ${mail.from}`,
    `제목: ${mail.subject}`,
    "",
    "본문:",
    cleanBody(mail.body),
    ...(mail.files?.length ? ["", `첨부 ${mail.files.length}개 (이어지는 파일 순서대로): ${mail.files.map((f) => f.name || f.mimeType).join(", ")}`] : []),
  ].join("\n");
  const parts: GeminiPart[] = [{ text: prompt }, ...(mail.files ?? []).map((f) => ({ inlineData: { mimeType: f.mimeType, data: f.data } }))];
  const out = await callGeminiJSON<Raw>({
    model,
    system: `${SYSTEM}\n\n데이터 종류 (entity [이름 / 탭] (부모): 필드키(라벨: 타입), * = 추가할 때 필수):\n${CATALOG}\n\n지금 앱에 있는 항목 (target · parent는 이 문자열 그대로):\n${JSON.stringify(mailIndex(data, today))}`,
    contents: [{ role: "user", parts }],
    temperature: 0.1,
    // PDF · 사진이 있으면 읽는 데 더 걸린다
    timeoutMs: mail.files?.length ? 75_000 : 40_000,
    schema: SCHEMA,
  });
  const raw = [
    ...list(out.creates).map((c) => ({ ...c, type: "CREATE" })),
    ...list(out.updates).map((u) => ({ ...u, type: "UPDATE", fields: u.changes })),
    ...list(out.deletes).map((d) => ({ ...d, type: "DELETE" })),
  ];
  const actions = sanitizeActions(raw, today).filter((a): a is GenericAction => a.type === "CREATE" || a.type === "UPDATE" || a.type === "DELETE");
  const summary = typeof out.summary === "string" ? out.summary.trim().slice(0, 80) : "";
  return { relevant: out.relevant === true && actions.length > 0, summary: summary || mail.subject.slice(0, 80), actions };
}
