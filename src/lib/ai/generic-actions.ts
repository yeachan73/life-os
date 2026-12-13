/**
 * 범용 액션(CREATE · UPDATE · DELETE · LOG) 실행기 — 클라이언트 전용 순수 로직.
 *
 * - AI는 대상을 이름(목록의 한 줄 설명)으로 지정한다 → `resolve*`가 실제 id에 연결 (사용자가 카드에서 바꿀 수 있음)
 * - `genericIssue`: 반영할 수 없는 이유
 * - `applyGeneric`: 실제 반영 + 되돌리기 함수
 * - `buildEntityIndex`: AI에 보낼 '지금 있는 항목' 목록 (이름 · 날짜 위주, 메모 · 예약번호 · 금액 내역 제외)
 */
import type { AppData, ChildProfile, ID, ISODate, MilestoneState, Profile } from "@/types";
import { applyFields, ENTITIES, entitySpec, missingRequired, type EntityKey, type EntitySpec, type TopKey } from "@/lib/ai/entities";
import { buildMilestones } from "@/lib/family";
import { setDateNote, type DateNotes } from "@/lib/notes";
import { uid } from "@/lib/utils";
import type { IngestAction } from "@/lib/ingest";

export const NONE = "none";
/** 같은 배치에서 새로 추가되는 부모를 가리키는 parentId 접두사: "batch:<draftKey>" */
export const BATCH = "batch:";

type Item = Record<string, unknown> & { id?: ID };
export type GenericAction = Extract<IngestAction, { type: "CREATE" | "UPDATE" | "DELETE" | "LOG" }>;

export function isGeneric(a: IngestAction): a is GenericAction {
  return a.type === "CREATE" || a.type === "UPDATE" || a.type === "DELETE" || a.type === "LOG";
}

/* ───────── 항목 목록 ───────── */

export interface Option {
  id: string;
  label: string;
}

function topList(data: AppData, key: TopKey): Item[] {
  const v = (data as unknown as Record<string, unknown>)[key];
  return Array.isArray(v) ? (v as Item[]) : [];
}

/** 부모 항목 선택지 (하위 컬렉션일 때) */
export function parentOptions(spec: EntitySpec, data: AppData): Option[] {
  if (!spec.parent) return [];
  const pspec = entitySpec(spec.parent.key)!;
  return topList(data, spec.parent.key).map((p) => ({ id: String(p.id), label: pspec.describe(p) }));
}

/** 대상 항목 선택지 */
export function targetOptions(spec: EntitySpec, data: AppData, parentId: string, today: ISODate): Option[] {
  if (spec.key === "milestones") {
    if (!data.child) return [];
    return buildMilestones(data.child, data.milestones, today).map((m) => ({ id: m.key, label: m.title }));
  }
  if (spec.singleton) return [];
  if (spec.parent) {
    const parent = topList(data, spec.parent.key).find((p) => p.id === parentId);
    const list = parent && Array.isArray(parent[spec.parent.field]) ? (parent[spec.parent.field] as Item[]) : [];
    return list.map((c) => ({ id: String(c.id), label: spec.describe(c) }));
  }
  const list = topList(data, spec.key as TopKey);
  const sorted =
    spec.key === "expenses"
      ? [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)))
      : spec.key === "familyEvents"
        ? // 안 한 일정 · 할 일 먼저, 그다음 최근 날짜순 — AI 목록 개수 제한에 밀려 "했어"의 대상을 못 찾는 일이 없게
          [...list].sort((a, b) => Number(!!a.done) - Number(!!b.done) || String(b.date).localeCompare(String(a.date)))
        : list;
  return sorted.map((c) => ({ id: String(c.id), label: spec.describe(c) }));
}

const norm = (s: string) => s.replace(/[\s·()\-_,.]/g, "").toLowerCase();

const core = (s: string) =>
  norm(s.replace(/(\s*\((\d{4}-\d{2}-\d{2}|완료)\))+\s*$/g, "")).replace(/(하기|해야함?)$/, "");

/** 이름 → 선택지 id. 완전 일치 → 앞부분 일치 → 포함 관계 순 */
export function matchOption(options: Option[], name: string | undefined, redact?: (s: string) => string): string {
  if (!name) return NONE;
  const n = norm(name);
  if (n.length < 1) return NONE;
  const labels = options.map((o) => ({ id: o.id, keys: [norm(o.label), redact ? norm(redact(o.label)) : ""].filter(Boolean) }));
  const hit =
    labels.find((o) => o.keys.includes(n)) ??
    labels.find((o) => o.keys.some((k) => k.startsWith(n) || n.startsWith(k))) ??
    labels.find((o) => o.keys.some((k) => n.length >= 2 && k.length >= 2 && (k.includes(n) || n.includes(k))));
  if (hit) return hit.id;
  // 끝의 "(날짜)" · "(완료)" · "하기"를 떼고 다시 (AI가 "구매" → "구매하기"처럼 살짝 바꿔 쓴 경우)
  const c = core(name);
  if (c.length < 2) return NONE;
  const loose = options.filter((o) => {
    const k = core(o.label);
    return k.length >= 2 && (k === c || k.includes(c) || c.includes(k));
  });
  return loose.length === 1 ? loose[0].id : NONE;
}

/** 하위 항목인데 부모 이름이 없을 때: 모든 부모에서 대상을 찾는다 */
function findAcrossParents(spec: EntitySpec, data: AppData, target: string, today: ISODate, redact?: (s: string) => string): { parentId: string; refId: string } {
  for (const p of parentOptions(spec, data)) {
    const refId = matchOption(targetOptions(spec, data, p.id, today), target, redact);
    if (refId !== NONE) return { parentId: p.id, refId };
  }
  return { parentId: NONE, refId: NONE };
}

/** 액션의 이름 지정 → { parentId, refId } */
export function resolveGeneric(a: GenericAction, data: AppData, today: ISODate, redact?: (s: string) => string): { parentId: string; refId: string } {
  const spec = entitySpec(a.entity);
  if (!spec) return { parentId: NONE, refId: NONE };
  const target = a.type === "CREATE" ? undefined : a.target;
  let parentId = NONE;
  if (spec.parent) {
    parentId = matchOption(parentOptions(spec, data), "parent" in a ? a.parent : undefined, redact);
    if (parentId === NONE && target) return findAcrossParents(spec, data, target, today, redact);
    // 부모가 하나뿐이면 그걸로
    if (parentId === NONE) {
      const ps = parentOptions(spec, data);
      if (ps.length === 1) parentId = ps[0].id;
    }
  }
  const refId = target ? matchOption(targetOptions(spec, data, parentId, today), target, redact) : NONE;
  return { parentId, refId };
}

function findTarget(spec: EntitySpec, data: AppData, parentId: string, refId: string): Item | undefined {
  if (spec.parent) {
    const parent = topList(data, spec.parent.key).find((p) => p.id === parentId);
    const list = parent && Array.isArray(parent[spec.parent.field]) ? (parent[spec.parent.field] as Item[]) : [];
    return list.find((c) => c.id === refId);
  }
  return topList(data, spec.key as TopKey).find((c) => c.id === refId);
}

/* ───────── 검증 ───────── */

export function genericIssue(a: GenericAction, parentId: string, refId: string, data: AppData, today: ISODate): string | null {
  const spec = entitySpec(a.entity);
  if (!spec) return "알 수 없는 데이터 종류예요";
  if (spec.parent && parentId.startsWith(BATCH)) {
    return a.type === "CREATE" ? null : "새로 추가하는 항목 안의 내용은 추가만 할 수 있어요";
  }
  if (spec.parent && !topList(data, spec.parent.key).some((p) => p.id === parentId)) {
    return `어느 ${entitySpec(spec.parent.key)!.label}인지 골라주세요`;
  }
  if (a.type === "CREATE") {
    if (spec.key === "child") {
      const merged = { ...(data.child ?? {}), ...a.fields } as Item;
      const miss = missingRequired(spec, merged);
      return miss.length ? `${miss.join(" · ")}을(를) 입력해주세요` : null;
    }
    const miss = missingRequired(spec, applyFields({ ...(spec.defaults?.(today) ?? {}) }, a.fields));
    return miss.length ? `${miss.join(" · ")}을(를) 입력해주세요` : null;
  }
  if (spec.singleton) {
    if (spec.key === "child" && !data.child && a.type === "UPDATE") {
      const miss = missingRequired(spec, a.fields as Item);
      return miss.length ? "아이 정보가 아직 없어요. 이름과 예정일을 입력해주세요" : null;
    }
    return a.type === "UPDATE" && !Object.keys(a.fields).length ? "바꿀 내용이 없어요" : null;
  }
  if (spec.key === "milestones") {
    if (!data.child) return "아이 정보가 없어요";
    if (!buildMilestones(data.child, data.milestones, today).some((m) => m.key === refId)) return "체크포인트를 골라주세요";
    if (a.type === "LOG") {
      const done = !!data.milestones[refId]?.done;
      if (a.undo && !done) return "아직 완료 처리되지 않았어요";
      if (!a.undo && done) return "이미 완료돼 있어요";
    }
    return null;
  }
  const item = findTarget(spec, data, parentId, refId);
  if (!item) return `대상 ${spec.label}을(를) 골라주세요`;
  if (a.type === "UPDATE" && !Object.keys(a.fields).length) return "바꿀 내용이 없어요";
  if (a.type === "UPDATE") {
    const blank = spec.fields.filter((f) => f.required && f.key in a.fields && (a.fields[f.key] === null || a.fields[f.key] === ""));
    if (blank.length) return `${blank.map((f) => f.label).join(" · ")}은(는) 비울 수 없어요`;
  }
  if (a.type === "LOG" && spec.key === "familyEvents") {
    if (!a.date) return "날짜를 입력해주세요";
    if (a.undo && !item.done) return "아직 완료 처리되지 않았어요";
    if (!a.undo && item.done) return "이미 완료돼 있어요";
    return null;
  }
  if (a.type === "LOG") {
    if (!a.date) return "날짜를 입력해주세요";
    const has = logHas(spec.key, item, a.date);
    if (a.undo && !has) return "그 날짜에 기록이 없어요";
    if (!a.undo && has && (spec.key === "habits" || spec.key === "routines")) return "이 날짜는 이미 체크돼 있어요";
    if (!a.undo && spec.log?.value && (a.value === undefined || !Number.isFinite(a.value))) return `${spec.log.value}을(를) 입력해주세요`;
  }
  return null;
}

function logHas(key: EntityKey, item: Item, date: ISODate): boolean {
  switch (key) {
    case "habits":
      return ((item.checkIns as ISODate[]) ?? []).includes(date);
    case "routines":
      return ((item.log as ISODate[]) ?? []).includes(date);
    case "careItems":
      return ((item.history as ISODate[]) ?? []).includes(date) || item.lastDoneAt === date;
    case "healthMetrics":
      return ((item.records as { date: ISODate }[]) ?? []).some((r) => r.date === date);
    case "hobbies":
      return ((item.logs as { date: ISODate }[]) ?? []).some((r) => r.date === date);
    default:
      return false;
  }
}

/* ───────── 반영 ───────── */

/** 반영에 필요한 스토어 기능 (타입은 느슨하게 — 목록표가 키를 보장한다) */
export interface GenericStore {
  upsert: (key: never, item: never) => void;
  remove: (key: never, id: ID) => unknown;
  restore: (key: never, item: never, index?: number) => void;
  patch: (key: never, id: ID, fn: never) => void;
  setChild: (child: ChildProfile | null) => void;
  setProfile: (patch: Partial<Profile>) => void;
  setMilestone: (key: string, patch: Partial<MilestoneState> | null) => MilestoneState | undefined;
}

type LooseStore = {
  upsert: (key: string, item: Item) => void;
  remove: (key: string, id: ID) => unknown;
  restore: (key: string, item: Item, index?: number) => void;
  patch: (key: string, id: ID, fn: (item: Item) => Item) => void;
  setChild: GenericStore["setChild"];
  setProfile: GenericStore["setProfile"];
  setMilestone: GenericStore["setMilestone"];
};

const sortDesc = (list: ISODate[]) => [...new Set(list)].sort((x, y) => y.localeCompare(x));

/** 기록(LOG) 반영 결과 항목 */
function logged(key: EntityKey, item: Item, a: Extract<GenericAction, { type: "LOG" }>): Item {
  const d = a.date;
  switch (key) {
    case "habits": {
      const list = (item.checkIns as ISODate[]) ?? [];
      return {
        ...item,
        checkIns: a.undo ? list.filter((x) => x !== d) : [...new Set([...list, d])].sort(),
        notes: setDateNote(item.notes as DateNotes | undefined, d, a.note, a.undo),
      };
    }
    case "routines": {
      const list = (item.log as ISODate[]) ?? [];
      return { ...item, log: a.undo ? list.filter((x) => x !== d) : sortDesc([d, ...list]), notes: setDateNote(item.notes as DateNotes | undefined, d, a.note, a.undo) };
    }
    case "careItems": {
      const hist = (item.history as ISODate[]) ?? [];
      if (a.undo) {
        const next = hist.filter((x) => x !== d);
        return {
          ...item,
          history: next,
          lastDoneAt: item.lastDoneAt === d ? (next[0] ?? item.lastDoneAt) : item.lastDoneAt,
          notes: setDateNote(item.notes as DateNotes | undefined, d, undefined, true),
        };
      }
      return {
        ...item,
        lastDoneAt: d > String(item.lastDoneAt ?? "") ? d : item.lastDoneAt,
        history: sortDesc([d, ...hist]).slice(0, 24),
        notes: setDateNote(item.notes as DateNotes | undefined, d, a.note),
      };
    }
    case "healthMetrics": {
      const recs = ((item.records as { date: ISODate; value: number }[]) ?? []).filter((r) => r.date !== d);
      return { ...item, records: a.undo ? recs : [...recs, { date: d, value: a.value ?? 0, ...(a.note?.trim() ? { note: a.note.trim() } : {}) }].sort((x, y) => x.date.localeCompare(y.date)) };
    }
    case "hobbies": {
      const logs = (item.logs as { id: ID; date: ISODate }[]) ?? [];
      if (a.undo) {
        const idx = logs.findIndex((l) => l.date === d);
        return { ...item, logs: idx < 0 ? logs : logs.filter((_, i) => i !== idx) };
      }
      return { ...item, logs: [{ id: uid(), date: d, value: a.value, note: a.note }, ...logs] };
    }
    case "familyEvents": {
      if (a.undo) {
        const rest = { ...item };
        delete rest.doneAt;
        return { ...rest, done: false };
      }
      return { ...item, done: true, doneAt: d };
    }
    default:
      return item;
  }
}

/** 반영 — 성공하면 { line(요약), undo } */
export function applyGeneric(
  a: GenericAction,
  parentId: string,
  refId: string,
  data: AppData,
  today: ISODate,
  store: GenericStore,
  /** parentId가 같은 배치에서 방금 추가한 부모 (data에는 아직 없음) */
  freshParent = false,
): { line: string; undo: () => void; createdId?: ID } | null {
  const st = store as unknown as LooseStore;
  const spec = entitySpec(a.entity);
  if (!spec) return null;
  if (freshParent) {
    if (!spec.parent || a.type !== "CREATE") return null;
    const item = applyFields({ id: uid(), ...(spec.defaults?.(today) ?? {}) }, a.fields);
    const { key: pkey, field } = spec.parent;
    st.patch(pkey, parentId, (p) => ({ ...p, [field]: [...((p[field] as Item[]) ?? []), item] }));
    return {
      line: `${spec.label} 추가 · ${spec.describe(item)}`,
      undo: () => st.patch(pkey, parentId, (p) => ({ ...p, [field]: ((p[field] as Item[]) ?? []).filter((c) => c.id !== item.id) })),
      createdId: item.id as ID,
    };
  }
  if (genericIssue(a, parentId, refId, data, today)) return null;

  /* 하나뿐인 설정 */
  if (spec.key === "profile") {
    if (a.type !== "UPDATE") return null;
    const before = { ...data.profile };
    st.setProfile(applyFields({ ...data.profile } as unknown as Item, a.fields) as unknown as Profile);
    return { line: "내 정보 수정", undo: () => st.setProfile(before) };
  }
  if (spec.key === "child") {
    if (a.type !== "UPDATE" && a.type !== "CREATE") return null;
    const before = data.child;
    st.setChild(applyFields({ ...(data.child ?? {}) } as Item, a.fields) as unknown as ChildProfile);
    return { line: "아이 정보 저장", undo: () => st.setChild(before) };
  }
  if (spec.key === "milestones") {
    const title = targetOptions(spec, data, NONE, today).find((o) => o.id === refId)?.label ?? "체크포인트";
    let patch: Partial<MilestoneState>;
    if (a.type === "LOG") patch = a.undo ? { done: false, doneAt: undefined } : { done: true, doneAt: a.date };
    else if (a.type === "UPDATE") patch = applyFields({}, a.fields) as Partial<MilestoneState>;
    else return null;
    const before = st.setMilestone(refId, patch);
    return {
      line: `${title} ${a.type === "LOG" ? (a.undo ? "완료 취소" : "완료") : "수정"}`,
      undo: () => {
        st.setMilestone(refId, null);
        if (before) st.setMilestone(refId, before);
      },
    };
  }

  /* 하위 컬렉션: 부모 항목을 통째로 바꾸고, 되돌리기는 부모 원본으로 */
  if (spec.parent) {
    const pkey = spec.parent.key;
    const field = spec.parent.field;
    const parent = topList(data, pkey).find((p) => p.id === parentId);
    if (!parent) return null;
    const list = (parent[field] as Item[]) ?? [];
    let change: (cur: Item[]) => Item[];
    let line: string;
    if (a.type === "CREATE") {
      const item = applyFields({ id: uid(), ...(spec.defaults?.(today) ?? {}) }, a.fields);
      change = (cur) => [...cur, item];
      line = `${spec.label} 추가 · ${spec.describe(item)}`;
    } else if (a.type === "UPDATE") {
      change = (cur) => cur.map((c) => (c.id === refId ? applyFields(c, a.fields) : c));
      line = `${spec.label} 수정 · ${spec.describe(list.find((c) => c.id === refId) ?? {})}`;
    } else if (a.type === "DELETE") {
      change = (cur) => cur.filter((c) => c.id !== refId);
      line = `${spec.label} 삭제 · ${spec.describe(list.find((c) => c.id === refId) ?? {})}`;
    } else return null;
    // 같은 배치의 다른 액션이 먼저 바꾼 내용 위에 적용되도록 함수형 patch를 쓴다
    st.patch(pkey, parentId, (p) => ({ ...p, [field]: change((p[field] as Item[]) ?? []) }));
    return { line, undo: () => st.upsert(pkey, parent) };
  }

  /* 최상위 컬렉션 */
  const key = spec.key as TopKey;
  if (a.type === "CREATE") {
    const item = applyFields({ id: uid(), ...(spec.defaults?.(today) ?? {}) }, a.fields);
    st.upsert(key, item);
    return { line: `${spec.label} 추가 · ${spec.describe(item)}`, undo: () => st.remove(key, item.id as ID), createdId: item.id as ID };
  }
  const list = topList(data, key);
  const index = list.findIndex((c) => c.id === refId);
  const before = list[index];
  if (!before) return null;
  if (a.type === "UPDATE") {
    st.patch(key, refId, (x) => applyFields(x, a.fields));
    return { line: `${spec.label} 수정 · ${spec.describe(before)}`, undo: () => st.upsert(key, before) };
  }
  if (a.type === "DELETE") {
    st.remove(key, refId);
    return { line: `${spec.label} 삭제 · ${spec.describe(before)}`, undo: () => st.restore(key, before, index) };
  }
  // LOG
  st.patch(key, refId, (x) => logged(spec.key, x, a));
  return { line: `${spec.describe(spec.key === "familyEvents" ? { ...before, done: false } : before)} ${a.undo ? (spec.key === "familyEvents" ? "완료 취소" : "기록 취소") : (spec.log?.label ?? "기록")}`, undo: () => st.upsert(key, before) };
}

/**
 * 부모를 찾지 못한 하위 항목 추가(예: 새 여행 › 항공편)를 같은 배치의 부모 추가(새 여행)에 연결한다.
 * parentId를 "batch:<부모 draft key>"로 바꿔 둔다.
 */
export function linkBatchParents<D extends { key: string; action: IngestAction; parentId: string }>(drafts: D[]): D[] {
  return drafts.map((d) => {
    const a = d.action;
    if (a.type !== "CREATE" || d.parentId !== NONE || !a.parent) return d;
    const spec = entitySpec(a.entity);
    if (!spec?.parent) return d;
    const pspec = entitySpec(spec.parent.key)!;
    const options = drafts
      .filter((x) => x.action.type === "CREATE" && x.action.entity === spec.parent!.key)
      .map((x) => ({ id: x.key, label: pspec.describe((x.action as Extract<IngestAction, { type: "CREATE" }>).fields) }));
    const hit = matchOption(options, a.parent);
    return hit === NONE ? d : { ...d, parentId: BATCH + hit };
  });
}

/** 액션이 가리키는 대상 이름 (중복 판단용) */
function targetName(a: IngestAction): string | undefined {
  switch (a.type) {
    case "CHECK_HABIT":
      return a.habitTitle;
    case "COMPLETE_CYCLE":
      return a.careName;
    case "USE_GIFTICON":
      return a.brand;
    case "SET_CARD_STATUS":
      return a.cardName;
    case "UPDATE":
    case "DELETE":
    case "LOG":
      return a.target;
    default:
      return undefined;
  }
}

/**
 * 모델이 같은 일을 두 가지로 만든 경우(예: 영양제를 습관 체크 + 루틴 기록으로)
 * 대상을 찾지 못한 쪽을 뺀다 — 해결할 수 없는 카드가 [반영하기]를 막지 않도록.
 */
export function dropUnresolvedDuplicates<D extends { action: IngestAction; refId: string }>(drafts: D[]): D[] {
  const resolved = drafts.filter((d) => d.refId !== NONE).map((d) => norm(targetName(d.action) ?? "")).filter(Boolean);
  return drafts.filter((d) => {
    if (d.refId !== NONE || d.action.type === "CREATE") return true;
    const n = norm(targetName(d.action) ?? "");
    return !n || !resolved.some((r) => r === n || r.includes(n) || n.includes(r));
  });
}

/* ───────── AI에 보낼 '지금 있는 항목' 목록 ───────── */

/**
 * 종류별 항목의 한 줄 설명 목록. 하위 항목은 "부모 › 자식".
 * 메모 · 예약번호 · 확인번호 · 자산 금액은 describe에 넣지 않는다 (목록표 describe 참고).
 */
export function buildEntityIndex(data: AppData, today: ISODate): Partial<Record<EntityKey, string[]>> {
  const out: Partial<Record<EntityKey, string[]>> = {};
  for (const spec of ENTITIES) {
    if (spec.singleton) continue;
    const limit = spec.indexLimit ?? 30;
    let lines: string[] = [];
    if (spec.key === "milestones") {
      lines = targetOptions(spec, data, NONE, today).map((o) => `${o.label}${data.milestones[o.id]?.done ? " (완료)" : ""}`);
    } else if (spec.parent) {
      for (const p of parentOptions(spec, data)) {
        for (const c of targetOptions(spec, data, p.id, today)) lines.push(`${p.label} › ${c.label}`);
      }
    } else {
      lines = targetOptions(spec, data, NONE, today).map((o) => o.label);
    }
    if (lines.length) out[spec.key] = lines.slice(0, limit);
  }
  return out;
}
