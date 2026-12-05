import { answerWithRules } from "@/lib/ai/assistant-rules";
import { callGemini, envModel, isGeminiConfigured, type GeminiContent, type GeminiPart } from "@/lib/ai/gemini-core";
import { actionItemSchema } from "@/lib/ai/gemini-ingest";
import { modelLabel, resolveModel } from "@/lib/ai/models";
import { coerceSnapshot } from "@/lib/ai/snapshot-guard";
import { findDates, sanitizeActions, type IngestAction, type IngestType } from "@/lib/ingest";
import { requireApiUser } from "@/lib/supabase/api-guard";
import { ENTITY_KEYS, entityCatalogText } from "@/lib/ai/entities";

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
const MAX_IMAGE_B64 = 6_000_000;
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
  creates: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, parent: S, fields: KV }, required: ["entity", "fields"] } },
  updates: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, target: S, parent: S, changes: KV }, required: ["entity", "changes"] } },
  deletes: { type: "ARRAY", items: { type: "OBJECT", properties: { entity: ENTITY, target: S, parent: S }, required: ["entity", "target"] } },
  logs: {
    type: "ARRAY",
    items: { type: "OBJECT", properties: { entity: ENTITY, target: S, date: S, value: { type: "NUMBER" }, note: S, undo: { type: "BOOLEAN" } }, required: ["entity", "target", "date"] },
  },
};

type RawOut = { reply?: unknown; proposedActions?: unknown; creates?: unknown; updates?: unknown; deletes?: unknown; logs?: unknown };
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
- 액션을 만들었으면 reply는 무엇을 반영하는지 1~3줄로 짧게 요약 (예: "점심 김밥 4,500원 지출과 비타민D 복용을 기록할게요.").
- 금액 · 날짜 · D-day는 스냅샷 숫자를 그대로 인용. 답변 속 날짜는 "12월 4일 (금)"처럼, YYYY-MM-DD는 액션에만. 스냅샷에 없는 사실을 지어내지 마.
- 여러 영역을 엮어서 답하면 좋아(예: 기프티콘 만료 + 주말 일정, 카드 실적 + 예정 지출). 모르는 건 모른다고 해.

액션 규칙 (가장 중요):
- 먼저 intents에 반영할 일을 하나씩 적어 (예: ["김밥 4,500원 지출", "오메가3 복용", "체중 71.8 기록"]). 그 다음 intents 하나하나마다 액션을 만들고, reply는 맨 마지막에 실제로 만든 액션만 요약해.
- 사용자가 한 일 · 산 것 · 먹은 것 · 갈 곳 · 받은 것 · 바꿀 것 · 지울 것 · 만들 것을 말하면 반영할 액션을 빠짐없이 만들어. 한 문장에 여러 가지가 있으면 각각 만들어 (모두 합쳐 최대 20개).
- 순수한 질문에는 모든 배열을 비워. "루틴 만들어줘", "추천해서 넣어줘"처럼 만들어 달라는 요청이면 구체적인 creates를 제안해.
- 영수증 · 승인 문자 · 기프티콘 · 예약 확인 화면 · 건강검진 결과지 사진을 받으면 보이는 내용 그대로 액션으로 바꿔. 보이지 않는 값은 지어내지 마.
- 말 속의 세부 정보(가게 · 장소 · 사람 · 스타일 · 시술 · 제품 · 브랜드 · 느낌 · 이유)는 버리지 말고 그 기록의 메모에 짧게 남겨. 지출 · 주기 완료 · 습관 체크는 memo, logs는 note. 사실만 " · "로 이어 짧게 (예: "강남 OO헤어 · 김원장 · 펌"). 금액 · 날짜처럼 다른 칸에 들어가는 값은 반복하지 말고, 세부 정보가 없으면 비워. 지출 메모는 ADD_EXPENSE의 memo에 넣어 — 같은 지출을 creates로 또 만들지 마.
- logs · COMPLETE_CYCLE · CHECK_HABIT의 대상은 index에 실제로 있는 항목만. 말한 영양제 · 루틴 · 습관 · 관리 항목이 index에 없으면 비슷한 다른 항목에 기록하지 말고 creates로 새 항목을 만들어 (예: 없는 "비타민D"를 "오메가3"에 체크하지 마).
- 아래 전용 타입에 딱 맞으면 proposedActions에, 그 밖의 모든 일은 범용 배열(creates · updates · deletes · logs)에 넣어.

전용 타입 (proposedActions):
  ADD_EXPENSE(title, amount, category=food|cafe|transport|shopping|living|health|culture|family|etc, date, cardName, memo) — 돈을 쓴 기록
  ADD_GIFTICON(brand, item, amount, expiresAt, memo)
  ADD_RAFFLE_EVENT(title, enteredAt, announceAt, link)
  COMPLETE_CYCLE(careName — index.careItems 중 하나, date, memo) — 주기 관리 항목을 했음
  ADD_SCHEDULE(title, date, time, scheduleCategory=birthday|anniversary|occasion|gathering|hospital, location) — 새 약속 · 일정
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
  "어제 스타벅스 지출 지워줘" → deletes [{entity:"expenses", target:index.expenses에서 그 항목 문자열}]
  "피아노 30분 연습했어" → logs [{entity:"hobbies", target:"피아노", date:오늘, value:30}]
  "오늘 영어 공부했어" → logs [{entity:"habits", target:index.habits의 영어 문자열, date:오늘}]  (습관 체크 · 주기 완료도 logs로 해도 돼)
  "어제 운동 체크 잘못했어" → logs [{entity:"habits", target:…, date:어제, undo:true}]

- 날짜는 YYYY-MM-DD. "어제"는 오늘-1일, "그제"는 -2일, "지난주 금요일"은 오늘 기준으로 계산해. 날짜 말이 없으면 오늘.
- 마지막으로 점검: 사용자 문장의 모든 일(지출 · 복용 · 측정 · 해지 · 구매 · 변경 · 예약 · 추가 · 삭제)이 각각 액션으로 들어갔는지 확인해.`;

const CATALOG = entityCatalogText();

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
 * body: { message, image?, history?: {role:"user"|"assistant", text}[], snapshot, today, model? }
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
  const img = body.image as { mimeType?: unknown; data?: unknown } | undefined;
  const image =
    img && typeof img.mimeType === "string" && IMAGE_TYPES.includes(img.mimeType) && typeof img.data === "string" && img.data.length <= MAX_IMAGE_B64
      ? { mimeType: img.mimeType, data: img.data }
      : undefined;
  if (img && !image) return Response.json({ error: "지원하지 않는 이미지예요 (JPG · PNG · WEBP, 4MB 이하)" }, { status: 400 });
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
  try {
    const contents: GeminiContent[] = history.map((h) => ({ role: h.role === "user" ? "user" : "model", parts: [{ text: h.text }] }));
    const parts: GeminiPart[] = [{ text: message || "(이미지를 보냈어요. 내용을 읽고 필요한 실행을 제안해줘.)" }];
    if (image) parts.push({ inlineData: image });
    contents.push({ role: "user", parts });
    const { data: out, model: used } = await callGemini<RawOut>({
      model,
      system: `${SYSTEM_PROMPT}\n\n데이터 종류 (entity [이름 / 탭] (부모 · LOG 가능 여부): 필드키(라벨: 타입), * = 추가할 때 필수):\n${CATALOG}\n\n오늘: ${today} (${snapshot.weekday})\n데이터 스냅샷:\n${JSON.stringify(snapshot)}`,
      contents,
      temperature: 0.4,
      timeoutMs: 30_000,
      schema: {
        type: "OBJECT",
        properties: {
          intents: { type: "ARRAY", items: { type: "STRING" }, description: "사용자 말에서 앱에 반영할 일을 하나씩 (질문만 했으면 빈 배열)" },
          proposedActions: { type: "ARRAY", items: actionItemSchema(CHAT_TYPES) },
          ...GENERIC_SCHEMA,
          reply: { type: "STRING" },
        },
        // 할 일 목록 → 액션 → 답변 순서로 쓰게 해서 빠뜨림을 줄이고, 답변이 실제 액션과 어긋나지 않게 한다
        propertyOrdering: ["intents", "proposedActions", "creates", "updates", "deletes", "logs", "reply"],
        required: ["intents", "reply"],
      },
    });
    const reply = str(out.reply, 3_000);
    if (!reply) throw new Error("empty reply");
    return Response.json({
      source: "gemini",
      aiStatus: "gemini",
      model: modelLabel(used),
      reply,
      proposedActions: sanitizeActions(mergeActions(out), today, singlePastDate(message, today)),
    } satisfies ChatResponse);
  } catch (error) {
    console.warn("[chat] Gemini failed, using rule-based fallback:", error);
    return Response.json(rule("gemini-error"));
  }
}
