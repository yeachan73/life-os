import "server-only";
import type { IngestContext, IngestType } from "@/lib/ingest";
import { callGeminiJSON, type GeminiPart } from "@/lib/ai/gemini-core";
import { ENTITY_KEYS } from "@/lib/ai/entities";

const SYSTEM_PROMPT = `너는 개인 비서 앱 "Life OS"의 자동 수집기야. 사용자가 던져 넣은 텍스트(카드 승인 문자, 일상 문장)나 이미지(기프티콘, 이벤트 화면, 영수증)를 읽고 앱에 저장할 액션 목록으로 바꿔.

액션 type (해당하는 것만, 여러 개 가능):
- ADD_EXPENSE: 실제로 돈을 쓴 기록. title=가맹점 또는 품목(짧게), amount=원 단위 정수, category=food|cafe|transport|shopping|living|health|culture|family|etc, date, cardName=결제 카드명(승인 문자에 있을 때만, 예: "현대카드"), memo=기억해둘 세부 내용(있을 때만).
- ADD_GIFTICON: 기프티콘·쿠폰·상품권. brand, item(상품명), amount(표시된 금액이 있을 때만), expiresAt=유효기간 마지막 날, memo(보낸 사람 등).
- ADD_RAFFLE_EVENT: 체험단·리뷰·응모 이벤트. title, enteredAt(참여일, 모르면 오늘), announceAt(당첨자 발표일), link(URL이 보이면).
- COMPLETE_CYCLE: 반복 관리 항목을 했다는 말(예: "머리 잘랐어"). careName은 반드시 아래 '주기 항목' 목록 중 가장 가까운 이름을 그대로 써. memo=가게 · 사람 · 스타일 등 세부 내용(있을 때만, 예: "OO헤어 · 김원장 · 펌").
- ADD_SCHEDULE: 앞으로의 약속·병원·경조사. title, date, time(HH:mm, 있을 때만), scheduleCategory=todo(내가 해야 할 일 · "~하기")|birthday|anniversary|occasion|gathering|hospital, location, endDate(며칠 · 몇 주 이어지는 일정의 마지막 날 — 예: 조리원 2주 = 시작일+13일).

규칙:
- 날짜는 모두 YYYY-MM-DD. 연도가 없으면 오늘 기준으로 가장 자연스러운 연도를 써.
- 보이지 않는 금액·날짜·이름을 지어내지 마. 확실하지 않은 필드는 비워.
- 카드 승인 '취소' 문자는 액션을 만들지 마.
- "머리 잘랐어 3만원"처럼 관리 + 지출이 함께면 COMPLETE_CYCLE과 ADD_EXPENSE 두 개를 만들어.
- 영수증은 합계 금액 하나로 ADD_EXPENSE 한 건.
- 문장 속 세부 정보(가게 · 사람 · 스타일 · 제품 · 이유)는 버리지 말고 memo에 " · "로 짧게 남겨. 금액 · 날짜는 memo에 반복하지 마.
- 해당하는 것이 없으면 빈 배열과 함께 note에 이유를 한 문장으로 적어.`;

/** Gemini responseSchema — 액션 1건 (타입별 필드를 평평하게 펼친 형태, sanitizeActions가 다시 검증) */
export function actionItemSchema(types: IngestType[]) {
  const s = { type: "STRING" };
  return {
    type: "OBJECT",
    properties: {
      type: { type: "STRING", enum: types },
      title: s,
      // NUMBER 타입이면 Flash-Lite가 4500.000000…처럼 0을 끝없이 쓰는 일이 잦다 → 문자열로 받고 서버에서 숫자로
      amount: { type: "STRING", description: "원 단위 정수를 문자열로 (예: \"4500\")" },
      category: s,
      date: s,
      endDate: s,
      cardName: s,
      brand: s,
      item: s,
      expiresAt: s,
      memo: s,
      enteredAt: s,
      announceAt: s,
      link: s,
      careName: s,
      time: s,
      scheduleCategory: s,
      location: s,
      habitTitle: s,
      hobbyName: s,
      milestoneKey: s,
      status: s,
      // 범용 액션 (CREATE · UPDATE · DELETE · LOG)
      entity: { type: "STRING", enum: ENTITY_KEYS },
      target: s,
      parent: s,
      fields: {
        type: "ARRAY",
        description: "CREATE · UPDATE의 필드 목록. key는 데이터 종류의 필드키, value는 문자열(숫자 · true/false · YYYY-MM-DD도 문자열로, 지우려면 \"null\")",
        items: { type: "OBJECT", properties: { key: { type: "STRING" }, value: { type: "STRING" } }, required: ["key", "value"] },
      },
      field: { type: "STRING", description: "UPDATE에서 바꿀 필드가 하나일 때 그 필드키" },
      newValue: { type: "STRING", description: "field의 새 값 (문자열)" },
      value: { type: "STRING", description: "숫자만 문자열로 (예: \"4500\", \"72.4\"). 소수점 아래 0을 붙이지 마" },
      note: s,
      undo: { type: "BOOLEAN" },
      extras: {
        type: "ARRAY",
        description: "정해진 칸이 없는 세부 정보 (라벨 → 값). 라벨은 짧게, 스냅샷 extraLabels에 같은 의미가 있으면 그대로",
        items: { type: "OBJECT", properties: { key: { type: "STRING" }, value: { type: "STRING" } }, required: ["key", "value"] },
      },
    },
    required: ["type"],
  };
}

export const INGEST_TYPES: IngestType[] = ["ADD_EXPENSE", "ADD_GIFTICON", "ADD_RAFFLE_EVENT", "COMPLETE_CYCLE", "ADD_SCHEDULE"];

export async function ingestWithGemini(
  input: { text?: string; image?: { mimeType: string; data: string }; today: string; context: IngestContext },
  model: string,
): Promise<{ actions: unknown; note?: string }> {
  const contextText = [
    `오늘: ${input.today}`,
    `주기 항목: ${input.context.careNames.join(", ") || "(없음)"}`,
    `진행 중인 카드 이벤트의 카드명: ${input.context.cardNames.join(", ") || "(없음)"}`,
    input.text ? `\n입력 텍스트:\n${input.text}` : "\n입력 텍스트 없음 — 이미지를 읽어줘.",
  ].join("\n");

  const parts: GeminiPart[] = [{ text: contextText }];
  if (input.image) parts.push({ inlineData: input.image });

  const parsed = await callGeminiJSON<{ actions?: unknown; note?: string }>({
    model,
    system: SYSTEM_PROMPT,
    contents: [{ role: "user", parts }],
    temperature: 0.1,
    schema: {
      type: "OBJECT",
      properties: { note: { type: "STRING" }, actions: { type: "ARRAY", items: actionItemSchema(INGEST_TYPES) } },
      required: ["actions"],
    },
  });
  return { actions: parsed.actions, note: typeof parsed.note === "string" ? parsed.note : undefined };
}
