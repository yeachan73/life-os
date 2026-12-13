import { answerWithRules } from "@/lib/ai/assistant-rules";
import { callGemini, envModel, isGeminiConfigured, type GeminiContent, type GeminiPart } from "@/lib/ai/gemini-core";
import { actionItemSchema } from "@/lib/ai/gemini-ingest";
import { modelLabel, resolveModel } from "@/lib/ai/models";
import { coerceSnapshot } from "@/lib/ai/snapshot-guard";
import { findDates, fixExpenseAmounts, repairScheduleDates, sanitizeActions, type IngestAction, type IngestType } from "@/lib/ingest";
import { requireApiUser } from "@/lib/supabase/api-guard";
import { partialReply } from "@/lib/ai/partial-reply";
import { ENTITY_KEYS, entityCatalogText } from "@/lib/ai/entities";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_IMAGE_B64 = 6_000_000;
/** 한 번에 보낼 수 있는 이미지 수 (클라이언트 assistant-sheet도 같은 값) */
const MAX_IMAGES = 10;
const CHAT_TYPES: IngestType[] = [
  "ADD_EXPENSE",
  "ADD_GIFTICON",
  "ADD_RAFFLE_EVENT",
  "COMPLETE_CYCLE",
  "ADD_SCHEDULE",
  "CHECK_HABIT",
  "USE_GIFTICON",
  "SET_CARD_STATUS",
  "ADD_HOBBY_SESSION",
  "SCHEDULE_MILESTONE",
];

/*
 * 범용 액션은 배열을 나눠 받는다 — 배열마다 꼭 필요한 칸을 required로 걸어야
 * 가벼운 모델도 바꿀 값(changes) · 필드(fields)를 빠뜨리지 않는다.
 */
const S = { type: "STRING" };
const ENTITY = { type: "STRING", enum: ENTITY_KEYS };
const KV = {
  type: "ARRAY",
  items: { type: "OBJECT", properties: { key: S, value: { type: "STRING", description: "항상 문자열. 숫자 · true/false · YYYY-MM-DD도 문자열로, 지우기는 \"null\"" } }, required: ["key", "value"] },
};
const GENERIC_SCHEMA = {
  creates: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, parent: S, fields: KV, extras: KV }, required: ["entity", "fields"] } },
  updates: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, target: S, parent: S, changes: KV, extras: KV }, required: ["entity", "changes"] } },
  deletes: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, target: S, parent: S }, required: ["entity", "target"] } },
  logs: {
    type: "ARRAY",
    items: { type: "OBJECT", properties: { entity: ENTITY, target: S, date: S, value: { type: "STRING", description: "숫자만 문자열로 (예: \"4500\", \"72.4\"). 소수점 아래 0을 붙이지 마" }, note: S, undo: { type: "BOOLEAN" } }, required: ["entity", "target", "date"] },
  },
};

type RawOut = { intents?: unknown; unhandled?: unknown; reply?: unknown; proposedActions?: unknown; creates?: unknown; updates?: unknown; deletes?: unknown; logs?: unknown };
const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]).filter((x) => x && typeof x === "object") : []);

/** 나뉜 배열을 하나의 액션 목록으로 (검증은 sanitizeActions가 한다) */
function mergeActions(out: RawOut): unknown[] {
  return [
    ...list(out.proposedActions),
    ...list(out.creates).map((c) => ({ ...c, type: "CREATE" })),
    ...list(out.updates).map((u) => ({ ...u, type: "UPDATE", fields: u.changes })),
    ...list(out.deletes).map((d) => ({ ...d, type: "DELETE" })),
    ...list(out.logs).map((l) => ({ ...l, type: "LOG" })),
  ];
}

export interface ChatResponse {
  source: "gemini" | "rule";
  aiStatus: "gemini" | "no-key" | "gemini-error";
  model?: string;
  reply: string;
  proposedActions: IngestAction[];
}

const SYSTEM_PROMPT = `너는 개인 대시보드 "Life OS"에 내장된 AI 비서야. 사용자는 앱을 손으로 입력하지 않고 너에게 말(음성 받아쓰기 · 글 · 사진)로 모든 기록 · 수정 · 삭제를 맡겨. 너는 아래 '데이터 스냅샷'을 근거로 답하고, 앱에 반영할 액션을 만들어.

답변(reply) 규칙:
- 존댓말(해요체), 담백하고 구체적으로. 이모지 금지. 질문 답변은 4~8줄 이내, 필요하면 "- " 목록.
- 액션을 만들었으면 reply는 무엇을 반영하는지 1~3줄로 짧게 요약 (예: "점심 김밥 4,500원 지출과 비타민D 복용을 기록할게요."). 날짜 · 기간 · 금액처럼 해석한 값을 구체적으로 적어서 사용자가 맞는지 바로 볼 수 있게 해.
- 만들지 않은 걸 만들었다고 말하지 마. 액션에 실제로 넣은 것만 요약해.
- 금액 · 날짜 · D-day는 스냅샷 숫자를 그대로 인용. 답변 속 날짜는 "12월 4일 (금)"처럼, YYYY-MM-DD는 액션에만. 스냅샷에 없는 사실을 지어내지 마.
- 여러 영역을 엮어서 답하면 좋아(예: 기프티콘 만료 + 주말 일정, 카드 실적 + 예정 지출). 모르는 건 모른다고 해.

액션 규칙 (가장 중요):
- 먼저 intents에 반영할 일을 하나씩 적어 (예: ["김밥 4,500원 지출", "오메가3 복용", "체중 71.8 기록"]). 그 다음 reply에 intents를 요약하고, 마지막으로 intents 하나하나마다 액션을 빠짐없이 만들어. reply에 적은 일은 모두 액션이 있어야 해. 액션을 만들 수 없는 일(넣을 곳 · 날짜 · 금액을 모름)은 intents에 넣지 말고 unhandled에 적어.
- 사용자가 한 일 · 산 것 · 먹은 것 · 갈 곳 · 받은 것 · 바꿀 것 · 지울 것 · 만들 것을 말하면 반영할 액션을 빠짐없이 만들어. 한 문장에 여러 가지가 있으면 각각 만들어 (모두 합쳐 최대 20개).
- 순수한 질문에는 모든 배열을 비워. "루틴 만들어줘", "추천해서 넣어줘"처럼 만들어 달라는 요청이면 구체적인 creates를 제안해.
- 영수증 · 승인 문자 · 기프티콘 · 예약 확인 화면 · 건강검진 결과지 사진을 받으면 보이는 내용 그대로 액션으로 바꿔. 보이지 않는 값은 지어내지 마.
- 말 속의 세부 정보(가게 · 장소 · 사람 · 스타일 · 시술 · 제품 · 브랜드 · 느낌 · 이유)는 버리지 말고 그 기록의 메모에 짧게 남겨. 지출 · 주기 완료 · 습관 체크는 memo, logs는 note. 사실만 " · "로 이어 짧게 (예: "강남 OO헤어 · 김원장 · 펌"). 금액 · 날짜처럼 다른 칸에 들어가는 값은 반복하지 말고, 세부 정보가 없으면 비워. 지출 메모는 ADD_EXPENSE의 memo에 넣어 — 같은 지출을 creates로 또 만들지 마.
- logs · COMPLETE_CYCLE · CHECK_HABIT의 대상은 index에 실제로 있는 항목만. 말한 영양제 · 루틴 · 습관 · 관리 항목이 index에 없으면 비슷한 다른 항목에 기록하지 말고 creates로 새 항목을 만들어 (예: 없는 "비타민D"를 "오메가3"에 체크하지 마).
- 앱에 딱 맞는 칸이 없는 정보도 버리지 마. 칸이 있으면 그 칸에, 없으면 extras(추가 정보: 라벨 → 값)에 넣어. extras는 creates · updates · ADD_SCHEDULE · ADD_EXPENSE · ADD_GIFTICON에 붙일 수 있어.
  - 라벨은 2~6글자 명사로 짧게 ("담당", "보증 기간", "퇴소일", "받을 날", "용량"). 스냅샷 extraLabels에 같은 의미의 라벨이 있으면 새로 만들지 말고 그대로 써.
  - 값에 날짜가 들어가면 YYYY-MM-DD, 금액은 원 단위 숫자만.
  - 이미 있는 항목에 정보만 덧붙이면 updates에 changes는 비우고([]) extras만 넣어.
  - 그날 한 일의 세부(가게 · 사람 · 스타일)는 지금처럼 memo/note, 항목 자체의 성질(담당 · 보증 · 연락처 · 용량 · 규칙)은 extras.
- 그래도 넣을 데이터 종류가 아예 없거나 꼭 필요한 정보(날짜 · 금액 등)를 알 수 없으면 지어내지 말고 unhandled에 적고, reply에서 무엇을 못 넣었는지 · 무엇을 알려주면 되는지 솔직하게 말해.
- 아래 전용 타입에 딱 맞으면 proposedActions에, 그 밖의 모든 일은 범용 배열(creates · updates · deletes · logs)에 넣어.

전용 타입 (proposedActions):
  ADD_EXPENSE(title, amount, category=food|cafe|transport|shopping|living|health|culture|family|etc, date, cardName, memo) — 돈을 쓴 기록
  ADD_GIFTICON(brand, item, amount, expiresAt, memo)
  ADD_RAFFLE_EVENT(title, enteredAt, announceAt, link)
  COMPLETE_CYCLE(careName — index.careItems 중 하나, date, memo) — 주기 관리 항목을 했음
  ADD_SCHEDULE(title, date, endDate, time, scheduleCategory=todo|birthday|anniversary|occasion|gathering|hospital, location) — 새 약속 · 일정 · 할 일. 며칠 · 몇 주 이어지는 일정(산후조리원 · 입원 · 휴가 등)은 date=시작일, endDate=마지막 날. 약속이 아니라 내가 해야 할 일("~하기" · "~해야 해" · "~ 잊지 말기")은 scheduleCategory=todo, date=하기로 한 날(말이 없으면 오늘)
  CHECK_HABIT(habitTitle — index.habits 중 하나, date, memo)
  USE_GIFTICON(brand, item — 안 쓴 기프티콘 중 하나)
  SET_CARD_STATUS(cardName — index.cardPromos 중 하나, status=active|achieved|cancel-wait|cancelled)
  ADD_HOBBY_SESSION(hobbyName — index.hobbies 중 하나, title, date, time) — 앞으로의 취미 예약
  SCHEDULE_MILESTONE(milestoneKey, title, date, time) — 스냅샷 family.milestones의 key로 육아 검진 · 접종 예약

범용 배열 (아래 '데이터 종류' 전부에 쓸 수 있어):
  creates[]: {entity, parent?, fields:[{key, value}]} — 새 항목. value는 항상 문자열. * 표시 필드는 꼭 채워.
  updates[]: {entity, target, parent?, changes:[{key, value}]} — 기존 항목에서 바꿀 필드만 changes에. 값을 지우려면 value "null". profile · child는 target을 비워.
  deletes[]: {entity, target, parent?} — 사용자가 분명히 지우라고(삭제 · 지워 · 없애) 했을 때만.
  logs[]: {entity, target, date, value?, note?, undo?} — LOG 표시가 있는 종류에 '했다 · 먹었다 · 측정했다'를 기록. 잘못 체크한 걸 취소하면 undo=true.
  - target · parent는 스냅샷 index[entity]의 문자열을 그대로 복사해. 하위 종류는 index에 "부모 › 자식"으로 있으니 parent="부모", target="자식".
  - 새로 만드는 부모 안에 바로 하위 항목을 넣을 때는 parent에 그 새 부모의 이름(title/name)을 그대로 써. (예: 새 여행 + 항공편 + 숙소)
  - 하위 항목(trips.flights · trips.stays 등)도 fields를 빠짐없이 채워 (항공편: airline, flightNo, date, departTime / 숙소: name, checkIn, checkOut).
  - 구독 해지 · 일시정지는 updates fixedCosts changes=[{key:"active",value:"false"}], 구매 완료는 updates wishlist changes=[{key:"purchased",value:"true"},{key:"purchasedAt",value:날짜}].
  - 숫자를 늘리거나 줄이라는 말은 스냅샷 값으로 계산한 '최종 값'을 changes에 넣어.

예시:
  "비타민D 먹었고 점심 김밥 4500원" → logs [{entity:"routines", target:"비타민D", date:오늘}] + proposedActions [ADD_EXPENSE(title:"김밥", amount:4500, category:"food", date:오늘)]
  "오늘 강남 OO헤어에서 김원장님한테 펌했어 15만원" → proposedActions [COMPLETE_CYCLE(careName:index.careItems의 머리 항목, date:오늘, memo:"강남 OO헤어 · 김원장 · 펌"), ADD_EXPENSE(title:"OO헤어 펌", amount:150000, category:"living", date:오늘, memo:"김원장 · 펌")]
  "몸무게 72.4" → logs [{entity:"healthMetrics", target:index.healthMetrics의 체중 문자열, date:오늘, value:72.4}]
  "매일 밤 스트레칭 루틴 만들어줘" → creates [{entity:"routines", fields:[{key:"name",value:"스트레칭"},{key:"kind",value:"routine"},{key:"timing",value:"night"}]}]
  "넷플릭스 해지했어" → updates [{entity:"fixedCosts", target:index.fixedCosts의 넷플릭스 문자열, changes:[{key:"active",value:"false"}]}]
  "일본어 습관 주 5회로" → updates [{entity:"habits", target:index.habits의 일본어 문자열, changes:[{key:"weeklyTarget",value:"5"}]}]
  "유튜브 프리미엄 14900원으로 올랐어" → updates [{entity:"fixedCosts", target:…, changes:[{key:"amount",value:"14900"}]}]
  "월 예산 150만원으로" → updates [{entity:"profile", changes:[{key:"monthlyBudget",value:"1500000"}]}]
  "1월 10일~14일 오사카 여행, 대한항공 KE723 10일 9시 출발" → creates [{entity:"trips", fields:[title:"오사카 여행", destination:"오사카", startDate, endDate]}, {entity:"trips.flights", parent:"오사카 여행", fields:[airline:"대한항공", flightNo:"KE723", date, departTime:"09:00"]}]
  "3월 2일부터 OO조리원 2주 예약했어, 연락처 02-123-4567이고 퇴소 때 잔금 150만원" → proposedActions [ADD_SCHEDULE(title:"산후조리원", date:"(해당 연도)-03-02", endDate:"(해당 연도)-03-15", scheduleCategory:"hospital", location:"OO조리원", extras:[{key:"연락처",value:"02-123-4567"},{key:"잔금",value:"1500000"}])]
  "머리는 항상 강남 OO헤어 김원장님한테 해" → updates [{entity:"careItems", target:index.careItems의 머리 항목, changes:[{key:"action.placeName",value:"강남 OO헤어"}], extras:[{key:"담당",value:"김원장"}]}]  (자주 가는 곳은 칸이 있으니 칸에, 담당은 칸이 없으니 extras에)
  "식기세척기 89만원에 샀어, 보증 2년 모델 DW-500" → proposedActions [ADD_EXPENSE(title:"식기세척기", amount:890000, category:"living", date:오늘, extras:[{key:"보증 기간",value:"2년"},{key:"모델명",value:"DW-500"}])]
  "어제 스타벅스 지출 지워줘" → deletes [{entity:"expenses", target:index.expenses에서 그 항목 문자열}]
  "피아노 30분 연습했어" → logs [{entity:"hobbies", target:"피아노", date:오늘, value:30}]
  "오늘 영어 공부했어" → logs [{entity:"habits", target:index.habits의 영어 문자열, date:오늘}]  (습관 체크 · 주기 완료도 logs로 해도 돼)
  "어제 운동 체크 잘못했어" → logs [{entity:"habits", target:…, date:어제, undo:true}]
  "내일 세탁소 옷 찾기" → proposedActions [ADD_SCHEDULE(title:"세탁소 옷 찾기", date:내일, scheduleCategory:"todo")]
  "세탁소 다녀왔어" (index.familyEvents에 "세탁소 옷 찾기 (2026-12-10)"가 있음) → logs [{entity:"familyEvents", target:그 문자열 그대로, date:오늘}]  (새 지출 · 일정을 만들지 마)
  "세탁소 아직 안 갔어, 완료 취소해줘" → logs [{entity:"familyEvents", target:…, date:오늘, undo:true}]

- 할 일 완료 (중요): 사용자가 "~했어 · 끝냈어 · 처리했어 · 보냈어 · 샀어 · 확인했어"라고 말한 일이 index.familyEvents에서 "(완료)"가 없는 항목(예전에 말해 둔 할 일 · 일정)과 같은 일이면, 새로 만들지 말고 logs [{entity:"familyEvents", target, date}]로 완료 처리해. 표현이 달라도 같은 일이면 같은 항목이야 (예: "보험 서류 보냈어" = "실손보험 청구 서류 제출하기"). 그 일에 쓴 금액을 말했으면 지출도 따로 만들고, 금액을 말하지 않았으면 지출은 만들지도 말하지도 마. 비슷한 항목이 여러 개라 어느 것인지 모르겠으면 고르지 말고 reply에서 어느 것인지 물어봐.

- 기간 말("2주" · "10일" · "3박 4일" · "~까지")은 그 일정이 이어지는 기간이야. endDate = 시작일 + (일수 − 1): 2주 = 14일 → 시작일+13일, 3박 4일 → 시작일+3일. 예약한 날(오늘)이 아니라 이용 시작일이 date야. 시작일을 모르면 스냅샷(출산 예정일 등)으로 추정하고 reply에 "○일부터로 잡았어요, 다르면 고쳐주세요"라고 말해. 이미 있는 일정에 기간만 알려주면 updates로 endDate를 넣어.
- 날짜는 YYYY-MM-DD. "어제"는 오늘-1일, "그제"는 -2일, "지난주 금요일"은 오늘 기준으로 계산해. 날짜 말이 없으면 오늘.
- 마지막으로 점검: 사용자 문장의 모든 일(지출 · 복용 · 측정 · 해지 · 구매 · 변경 · 예약 · 추가 · 삭제)이 각각 액션으로 들어갔는지 확인해.`;

const CATALOG = entityCatalogText();

/** 확인 후 반영(기본): 아직 저장 전이라 제안하는 말투로, 질문으로 끝낸다 */
const CONFIRM_MODE = `반영 방식: 사용자가 카드를 보고 [반영하기]를 눌러야 저장돼. 액션을 만들었으면 reply는 "~로 기록할까요?" · "이렇게 반영할까요?"처럼 확인을 묻는 말로 끝내. "추가했어요" · "기록했어요"처럼 이미 저장한 것처럼 말하지 마.`;
const APPLY_MODE = `반영 방식: 액션은 바로 저장돼(사용자가 되돌릴 수 있음). reply는 "~를 기록했어요"처럼 반영한 내용을 요약해.`;

/** 두 글이 3글자 이상 같은 부분을 가지는지 (공백 무시) */
function sharesWord(a: string, b: string): boolean {
  const x = a.replace(/\(.*$/, "").replace(/\s/g, "");
  const y = b.replace(/\s/g, "");
  for (let i = 0; i + 3 <= x.length; i++) if (y.includes(x.slice(i, i + 3))) return true;
  return false;
}

/** 액션이 가리키는 이름들 (제목 · 대상 · 필드 제목) */
function actionText(a: IngestAction): string {
  const o = a as unknown as Record<string, unknown>;
  const f = (o.fields ?? {}) as Record<string, unknown>;
  return [o.title, o.target, o.careName, o.habitTitle, o.hobbyName, o.brand, f.title, f.name].filter((v) => typeof v === "string").join(" ");
}

/** 만들지 못한 일을 답변 끝에 솔직하게 덧붙인다 */
function missedNote(dropped: string[], unhandled: unknown): string {
  const items = [...new Set([...dropped, ...(Array.isArray(unhandled) ? unhandled.map((u) => str(u, 40)).filter(Boolean) : [])])].slice(0, 4);
  if (!items.length) return "";
  return `\n\n다만 ${items.map((x) => `'${x}'`).join(", ")}은(는) 필요한 정보가 빠졌거나 넣을 곳이 없어서 아직 반영하지 못했어요. 날짜 · 금액 같은 걸 조금 더 알려주시면 다시 정리할게요.`;
}

/** 문장에 지난 날짜가 딱 하나("어제" 등)만 있으면, 날짜를 빠뜨린 기록 액션의 기본 날짜로 쓴다 */
function singlePastDate(message: string, today: string): string | undefined {
  const past = [...new Set(findDates(message, today, true).map((d) => d.date).filter((d) => d < today))];
  return past.length === 1 ? past[0] : undefined;
}

function str(v: unknown, max: number) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

/** GET — 채팅창 상단 상태 표시용 (키 존재 여부만, 키 값은 노출하지 않음) */
export async function GET() {
  const denied = await requireApiUser();
  if (denied) return denied;
  return Response.json({ configured: isGeminiConfigured() });
}

/**
 * POST /api/ai/chat
 * body: { message, images?: {mimeType,data}[] (최대 10장, 예전 image 하나도 받음), history?: {role:"user"|"assistant", text}[], snapshot, today, model?, confirm? }
 * → { source, aiStatus, model?, reply, proposedActions[] }
 * 데이터를 저장하지 않는다. proposedActions는 클라이언트 미리보기 카드 → 사용자가 [반영하기].
 */
export async function POST(request: Request) {
  const denied = await requireApiUser({ quota: true });
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const message = str(body.message, 4_000);
  // 확인 후 반영(기본)이면 답변을 "이렇게 반영할까요?" 말투로
  const confirm = body.confirm !== false;
  // images: 최대 MAX_IMAGES장 (예전 클라이언트의 image 하나도 받는다)
  const rawImages = (Array.isArray(body.images) ? body.images : body.image ? [body.image] : []) as { mimeType?: unknown; data?: unknown }[];
  if (rawImages.length > MAX_IMAGES) return Response.json({ error: `이미지는 한 번에 ${MAX_IMAGES}장까지 보낼 수 있어요` }, { status: 400 });
  const images = rawImages.flatMap((img) =>
    img && typeof img.mimeType === "string" && IMAGE_TYPES.includes(img.mimeType) && typeof img.data === "string" && img.data.length <= MAX_IMAGE_B64
      ? [{ mimeType: img.mimeType, data: img.data }]
      : [],
  );
  if (images.length !== rawImages.length) return Response.json({ error: "지원하지 않는 이미지예요 (JPG · PNG · WEBP, 4MB 이하)" }, { status: 400 });
  const image = images.length > 0;
  if (!message && !image) return Response.json({ error: "메시지를 입력해주세요" }, { status: 400 });

  const snapshot = coerceSnapshot(body.snapshot);
  if (!snapshot) return Response.json({ error: "Invalid snapshot" }, { status: 400 });
  const today = snapshot.today;

  const history = (Array.isArray(body.history) ? body.history : [])
    .slice(-12)
    .map((h) => h as { role?: unknown; text?: unknown })
    .filter((h) => (h.role === "user" || h.role === "assistant") && typeof h.text === "string" && h.text.trim())
    .map((h) => ({ role: h.role as "user" | "assistant", text: str(h.text, 1_500) }));

  const rule = (aiStatus: ChatResponse["aiStatus"]): ChatResponse => {
    if (!message && image) {
      return {
        source: "rule",
        aiStatus,
        reply:
          aiStatus === "no-key"
            ? "이미지 인식은 서버에 GEMINI_API_KEY를 연결하면 쓸 수 있어요. 지금은 로컬 규칙 모드라 텍스트만 이해해요. 기프티콘이라면 '스타벅스 아메리카노 기프티콘 12월 20일까지'처럼 적어주세요."
            : "Gemini 호출에 실패해 이미지를 읽지 못했어요. 잠시 뒤 다시 보내거나 내용을 글로 적어주세요.",
        proposedActions: [],
      };
    }
    const r = answerWithRules(message, snapshot as Parameters<typeof answerWithRules>[1]);
    return { source: "rule", aiStatus, reply: r.reply, proposedActions: r.actions };
  };

  if (!isGeminiConfigured()) {
    try {
      return Response.json(rule("no-key"));
    } catch (error) {
      console.warn("[chat] rule engine failed:", error);
      return Response.json({ error: "답변을 만들지 못했어요" }, { status: 400 });
    }
  }

  const model = resolveModel(body.model, "fast", envModel());
  const runGemini = async (onText?: (raw: string) => void): Promise<ChatResponse> => {
    const contents: GeminiContent[] = history.map((h) => ({ role: h.role === "user" ? "user" : "model", parts: [{ text: h.text }] }));
    const fallback =
      images.length > 1 ? `(이미지 ${images.length}장을 보냈어요. 모두 읽고 필요한 실행을 제안해줘.)` : "(이미지를 보냈어요. 내용을 읽고 필요한 실행을 제안해줘.)";
    const parts: GeminiPart[] = [{ text: message || fallback }];
    for (const inlineData of images) parts.push({ inlineData });
    contents.push({ role: "user", parts });
    const ask = () => callGemini<RawOut>({
      model,
      onText,
      system: `${SYSTEM_PROMPT}\n\n${confirm ? CONFIRM_MODE : APPLY_MODE}\n\n데이터 종류 (entity [이름 / 탭] (부모 · LOG 가능 여부): 필드키(라벨: 타입), * = 추가할 때 필수):\n${CATALOG}\n\n오늘: ${today} (${snapshot.weekday})\n데이터 스냅샷:\n${JSON.stringify(snapshot)}`,
      contents,
      temperature: 0.4,
      // 평소 1~7초. 혼잡하면 오래 기다리지 않고 다른 모델로 넘긴다(gemini-core)
      timeoutMs: model.startsWith("gemini-4") ? 30_000 : 15_000,
      schema: {
        type: "OBJECT",
        properties: {
          intents: { type: "ARRAY", items: { type: "STRING" }, description: "사용자 말에서 앱에 반영할 일을 하나씩 (질문만 했으면 빈 배열)" },
          unhandled: { type: "ARRAY", items: { type: "STRING" }, description: "넣을 데이터 종류가 없거나 필요한 정보가 없어 액션으로 만들지 못한 일 (없으면 빈 배열)" },
          proposedActions: { type: "ARRAY", items: actionItemSchema(CHAT_TYPES) },
          ...GENERIC_SCHEMA,
          reply: { type: "STRING" },
        },
        // 할 일 목록 → 답변 → 액션 순서: 답변이 먼저 나와야 화면에 바로 흘려 보여줄 수 있다.
        // 할 일 목록을 먼저 적게 해서 답변과 액션이 같은 목록을 따르게 하고, 못 만든 건 서버가 답변 끝에 덧붙인다
        propertyOrdering: ["intents", "unhandled", "reply", "proposedActions", "creates", "updates", "deletes", "logs"],
        required: ["intents", "reply"],
      },
    });
    let { data: out, model: used } = await ask();
    if (process.env.CHAT_DEBUG) console.log("[chat] raw:", JSON.stringify(out));
    let dropped: string[] = [];
    let actions = sanitizeActions(repairScheduleDates(mergeActions(out), message, today), today, singlePastDate(message, today), dropped);
    // 할 일(intents)은 적어놓고 액션을 비워 보내는 경우가 가끔 있다 → 한 번 더 시킨다
    if (actions.length === 0 && Array.isArray(out.intents) && out.intents.length > 0) {
      console.warn("[chat] intents without actions, retrying:", JSON.stringify(out).slice(0, 600));
      contents.push({ role: "model", parts: [{ text: JSON.stringify(out) }] }, { role: "user", parts: [{ text: "intents에 적은 일의 액션(proposedActions · creates · updates · deletes · logs)이 비어 있어. 빠짐없이 채워서 다시 답해." }] });
      const again = await ask().catch(() => undefined);
      const droppedAgain: string[] = [];
      const retried = again ? sanitizeActions(repairScheduleDates(mergeActions(again.data), message, today), today, singlePastDate(message, today), droppedAgain) : [];
      if (again && retried.length && str(again.data.reply, 3_000)) {
        out = again.data;
        used = again.model;
        actions = retried;
        dropped = droppedAgain;
      }
    }
    fixExpenseAmounts(actions, message);
    if (dropped.length) console.warn("[chat] dropped invalid actions:", dropped.join(", "));
    // 같은 일을 다른 액션이 이미 처리했으면(예: 빈 일정 + 기존 일정 수정) 못 했다고 말하지 않는다
    dropped = dropped.filter((name) => !actions.some((x) => sharesWord(name, actionText(x))));
    const base = str(out.reply, 3_000);
    if (!base) throw new Error("empty reply");
    // 확인 모드인데 "추가할게요"로 끝나면 질문을 붙인다 (삭제 · 수정도 카드 확인 후 반영)
    const question = confirm && actions.length && !/까요\?|나요\?|세요\?/.test(base) ? "\n이렇게 반영할까요?" : "";
    const reply = base + question + missedNote(dropped, out.unhandled);
    return { source: "gemini", aiStatus: "gemini", model: modelLabel(used), reply, proposedActions: actions };
  };
  const fallback = (error: unknown) => {
    console.warn("[chat] Gemini failed, using rule-based fallback:", error);
    return rule("gemini-error");
  };

  if (body.stream !== true) {
    try {
      return Response.json(await runGemini());
    } catch (error) {
      return Response.json(fallback(error));
    }
  }

  // 스트리밍(NDJSON): 답변 문장을 쓰는 대로 {t:"delta", text} → 마지막에 {t:"done", ...ChatResponse}
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const write = (o: object) => controller.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
      let last = "";
      let final: ChatResponse | undefined;
      try {
        final = await runGemini((raw) => {
          const text = partialReply(raw) ?? "";
          if (text === last) return;
          last = text;
          write({ t: "delta", text });
        });
      } catch (error) {
        try {
          final = fallback(error);
        } catch {
          final = undefined;
        }
      }
      write(final ? { t: "done", ...final } : { t: "error", error: "답변을 만들지 못했어요" });
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" },
  });
}

