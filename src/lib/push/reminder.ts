/**
 * 저녁 알림 — 서버(크론 · 알림 버튼)와 클라이언트가 함께 쓰는 순수 함수.
 * 저장된 문서(jsonb)를 그대로 읽고 고친다: 서버에서 스키마 변환(hydrate)을 하지 않아 문서 모양을 건드리지 않는다.
 */

export interface RawRoutine {
  id: string;
  name: string;
  log?: string[];
}

/** 한국 시간 기준 오늘 (서버는 UTC로 돈다) */
export function todayKST(now = Date.now()): string {
  return new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
}

const isRoutine = (v: unknown): v is RawRoutine =>
  !!v && typeof v === "object" && typeof (v as RawRoutine).id === "string" && typeof (v as RawRoutine).name === "string";

/** 오늘 아직 체크하지 않은 영양제 · 루틴 */
export function pendingRoutines(doc: unknown, date: string): RawRoutine[] {
  const list = doc && typeof doc === "object" ? (doc as { routines?: unknown }).routines : undefined;
  if (!Array.isArray(list)) return [];
  return list.filter(isRoutine).filter((r) => !(Array.isArray(r.log) && r.log.includes(date)));
}

export interface ReminderPayload {
  title: string;
  body: string;
  tag: string;
  url: string;
  /** 알림의 [다 했어요] 버튼이 보낼 내용 */
  act: { kind: "routines"; date: string; ids: string[] };
}

export function buildReminder(doc: unknown, date: string): ReminderPayload | null {
  const pending = pendingRoutines(doc, date);
  if (!pending.length) return null;
  const names = pending.slice(0, 3).map((r) => r.name);
  const more = pending.length - names.length;
  return {
    title: `오늘 아직 안 한 루틴 ${pending.length}개`,
    body: `${names.join(", ")}${more > 0 ? ` 외 ${more}개` : ""}. 다 했으면 [다 했어요]를 눌러주세요.`,
    tag: `routines-${date}`,
    url: "/care",
    act: { kind: "routines", date, ids: pending.slice(0, 30).map((r) => r.id) },
  };
}

/** 문서의 루틴들에 날짜 체크를 더한다. 바뀐 개수와 새 문서를 돌려준다 (원본은 그대로) */
export function markRoutinesDone(doc: unknown, date: string, ids: string[]): { doc: unknown; count: number } {
  if (!doc || typeof doc !== "object") return { doc, count: 0 };
  const list = (doc as { routines?: unknown }).routines;
  if (!Array.isArray(list)) return { doc, count: 0 };
  const want = new Set(ids);
  let count = 0;
  const routines = list.map((r) => {
    if (!isRoutine(r) || !want.has(r.id)) return r;
    const log = Array.isArray(r.log) ? r.log : [];
    if (log.includes(date)) return r;
    count++;
    return { ...r, log: [...log, date].sort() };
  });
  return { doc: { ...(doc as object), routines }, count };
}
