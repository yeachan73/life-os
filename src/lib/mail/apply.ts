/**
 * 메일에서 뽑은 액션을 문서(AppData)에 바로 반영한다 — 서버(/api/mail/ingest)에서 쓰는 순수 로직.
 *
 * - AI 비서와 같은 범용 액션(CREATE · UPDATE · DELETE)과 실행기(applyGeneric)를 쓴다.
 * - 여행 하위 항목(항공편 · 숙소 · 렌터카 · 일정)은 이름보다 '날짜'로 여행을 찾는다:
 *   기간이 겹치는 여행이 있으면 거기에, 없으면 새 여행을 만들어 넣고, 여행 기간을 하위 항목에 맞게 늘린다.
 * - 같은 예약 메일이 두 번 와도(확정 → 리마인더 · 변경) 같은 숙소 · 편명 · 일정이면 새로 만들지 않고 고친다.
 * - 대상을 못 찾는 수정 · 삭제는 반영하지 않고 pending으로 돌려준다 → 앱에서 사용자가 확인.
 * - 되돌리기: 바뀐 최상위 항목의 원본을 undo로 돌려준다.
 */
import type { AppData, ID, ISODate, MailUndo } from "@/types";
import { applyGeneric, genericIssue, matchOption, NONE, resolveGeneric, type GenericAction, type GenericStore } from "@/lib/ai/generic-actions";
import { entitySpec, type EntityKey } from "@/lib/ai/entities";
import { addDays } from "@/lib/date";

/** 메일로 다룰 수 있는 데이터 종류 */
export const MAIL_ENTITIES: EntityKey[] = [
  "trips",
  "trips.flights",
  "trips.stays",
  "trips.cars",
  "trips.plans",
  "familyEvents",
  "rewards",
  "fixedCosts",
  "gifticons",
  "raffles",
  "hobbies.sessions",
];
/** 지우기는 취소 메일로만: 여행 하위 항목 · 일정 */
const DELETABLE: EntityKey[] = ["trips.flights", "trips.stays", "trips.cars", "trips.plans", "familyEvents"];

type Item = Record<string, unknown> & { id?: ID };
type TripChild = "trips.flights" | "trips.stays" | "trips.cars" | "trips.plans";
const TRIP_CHILDREN: TripChild[] = ["trips.flights", "trips.stays", "trips.cars", "trips.plans"];
/** 같은 예약으로 합칠 때 바꾸지 않는 이름 칸 */
const NAME_KEYS = ["name", "title", "company", "airline"];
const isTripChild = (e: EntityKey): e is TripChild => (TRIP_CHILDREN as EntityKey[]).includes(e);

const norm = (s: unknown) => String(s ?? "").replace(/[\s·()\-_,.'"]/g, "").toLowerCase();
const loose = (a: unknown, b: unknown) => {
  const x = norm(a);
  const y = norm(b);
  return x.length >= 2 && y.length >= 2 && (x === y || x.includes(y) || y.includes(x));
};
const isDate = (v: unknown): v is ISODate => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** 하위 항목이 차지하는 날짜 범위 */
function childRange(entity: TripChild, f: Item): { start: ISODate; end: ISODate } | null {
  const pick = (a: unknown, b?: unknown) => {
    if (!isDate(a)) return null;
    return { start: a, end: isDate(b) && b >= a ? b : a };
  };
  switch (entity) {
    case "trips.flights":
      return pick(f.date);
    case "trips.stays":
      return pick(f.checkIn, f.checkOut);
    case "trips.cars":
      return pick(f.pickupDate, f.returnDate);
    case "trips.plans":
      return pick(f.date);
  }
}

/** 같은 예약인지 (새로 만들지 않고 고칠 대상) */
function sameChild(entity: TripChild, a: Item, b: Item): boolean {
  switch (entity) {
    case "trips.flights":
      return a.date === b.date && (loose(a.flightNo, b.flightNo) || (!a.flightNo && loose(a.airline, b.airline) && a.from === b.from));
    case "trips.stays":
      return (a.checkIn === b.checkIn && loose(a.name, b.name)) || (!!a.confirmations && sharesConfirmation(a.confirmations, b.confirmations));
    case "trips.cars":
      return a.pickupDate === b.pickupDate && (loose(a.company, b.company) || (!!a.reservationNo && a.reservationNo === b.reservationNo));
    case "trips.plans":
      return a.date === b.date && loose(a.title, b.title);
  }
}

function sharesConfirmation(a: unknown, b: unknown): boolean {
  const x = Array.isArray(a) ? a.map(norm).filter((s) => s.length >= 4) : [];
  const y = Array.isArray(b) ? b.map(norm) : [];
  return x.some((c) => y.includes(c));
}

/** 날짜 범위가 겹치는지 (하루 여유) */
const overlaps = (a: { start: ISODate; end: ISODate }, b: { start: ISODate; end: ISODate }) =>
  a.start <= addDays(b.end, 1) && a.end >= addDays(b.start, -1);

export interface MailApplyResult {
  data: AppData;
  lines: string[];
  /** 자동으로 넣지 못한 액션 (앱에서 확인) */
  pending: GenericAction[];
  undo: MailUndo[];
}

/** 문서를 바로 고치는 스토어 (applyGeneric용) */
function docStore(get: () => AppData, set: (d: AppData) => void): GenericStore {
  const list = (key: string) => ((get() as unknown as Record<string, unknown>)[key] as Item[] | undefined) ?? [];
  const put = (key: string, next: Item[]) => set({ ...get(), [key]: next } as AppData);
  const store = {
    upsert: (key: string, item: Item) => {
      const cur = list(key);
      put(key, cur.some((x) => x.id === item.id) ? cur.map((x) => (x.id === item.id ? item : x)) : [item, ...cur]);
    },
    remove: (key: string, id: ID) => {
      const found = list(key).find((x) => x.id === id);
      put(key, list(key).filter((x) => x.id !== id));
      return found;
    },
    restore: (key: string, item: Item, index = 0) => {
      const cur = list(key).filter((x) => x.id !== item.id);
      cur.splice(Math.min(index, cur.length), 0, item);
      put(key, cur);
    },
    patch: (key: string, id: ID, fn: (item: Item) => Item) => put(key, list(key).map((x) => (x.id === id ? fn(x) : x))),
    // 메일로는 바꾸지 않는 설정
    setChild: () => {},
    setProfile: () => {},
    setMilestone: () => undefined,
  };
  return store as unknown as GenericStore;
}

const tripRange = (t: Item) => ({ start: String(t.startDate ?? ""), end: String(t.endDate ?? t.startDate ?? "") });

export function applyMailActions(input: AppData, actions: GenericAction[], today: ISODate): MailApplyResult {
  let doc: AppData = { ...input };
  const get = () => doc;
  const store = docStore(get, (d) => (doc = d));
  const lines: string[] = [];
  const pending: GenericAction[] = [];
  const trips = () => (doc.trips ?? []) as unknown as Item[];

  const usable = actions.filter((a) => MAIL_ENTITIES.includes(a.entity) && a.type !== "LOG" && (a.type !== "DELETE" || DELETABLE.includes(a.entity)));

  /** 하나 반영 (실패하면 pending) */
  const run = (a: GenericAction, parentId: string, refId: string) => {
    if (genericIssue(a, parentId, refId, doc, today)) {
      pending.push(a);
      return null;
    }
    const r = applyGeneric(a, parentId, refId, doc, today, store);
    if (!r) {
      pending.push(a);
      return null;
    }
    lines.push(r.line);
    return r;
  };

  /* 1) 새 여행: 기간이 겹치는 여행이 이미 있으면 그 여행을 쓴다 */
  const tripAlias = new Map<string, ID>(); // 메일이 붙인 여행 이름 → 실제 여행 id
  for (const a of usable) {
    if (a.type !== "CREATE" || a.entity !== "trips") continue;
    const f = a.fields as Item;
    const range = isDate(f.startDate) ? { start: f.startDate, end: isDate(f.endDate) && f.endDate >= f.startDate ? f.endDate : f.startDate } : null;
    const existing = range ? trips().find((t) => overlaps(tripRange(t), range)) : undefined;
    if (existing?.id) {
      tripAlias.set(norm(f.title), existing.id);
      continue;
    }
    const r = run(a, NONE, NONE);
    if (r?.createdId) tripAlias.set(norm(f.title), r.createdId);
  }

  /* 2) 여행 하위 항목 추가: 날짜로 여행을 찾고, 없으면 모아서 새 여행을 만든다 */
  const orphans: { a: Extract<GenericAction, { type: "CREATE" }>; range: { start: ISODate; end: ISODate } }[] = [];
  const touchedTrips = new Set<ID>();
  const addChild = (a: Extract<GenericAction, { type: "CREATE" }>, tripId: ID) => {
    const entity = a.entity as TripChild;
    const spec = entitySpec(entity)!;
    const trip = trips().find((t) => t.id === tripId);
    const siblings = (trip?.[spec.parent!.field] as Item[] | undefined) ?? [];
    const same = siblings.find((c) => sameChild(entity, a.fields as Item, c));
    if (same?.id) {
      // 같은 예약 → 바뀐 칸만 고친다 (확인번호는 합친다)
      const fields = { ...(a.fields as Item) };
      if (Array.isArray(fields.confirmations) && Array.isArray(same.confirmations)) fields.confirmations = [...new Set([...(same.confirmations as string[]), ...(fields.confirmations as string[])])];
      // 이름은 처음 것을 둔다 (메일마다 영문 · 한글 표기가 달라서)
      const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !NAME_KEYS.includes(k) && JSON.stringify(same[k]) !== JSON.stringify(v)));
      if (Object.keys(changed).length) run({ type: "UPDATE", entity, target: spec.describe(same), fields: changed }, tripId, same.id);
    } else run(a, tripId, NONE);
    touchedTrips.add(tripId);
  };

  for (const a of usable) {
    if (a.type !== "CREATE" || !isTripChild(a.entity)) continue;
    const range = childRange(a.entity, a.fields as Item);
    if (!range) {
      pending.push(a);
      continue;
    }
    const near = trips().filter((t) => overlaps(tripRange(t), range));
    let tripId: ID | undefined;
    if (near.length === 1) tripId = near[0].id;
    else if (near.length > 1) {
      const named = a.parent ? (tripAlias.get(norm(a.parent)) ?? matchOption(near.map((t) => ({ id: String(t.id), label: String(t.title) })), a.parent)) : NONE;
      tripId = named !== NONE && near.some((t) => t.id === named) ? named : near[0].id;
    } else if (a.parent && tripAlias.has(norm(a.parent))) {
      tripId = tripAlias.get(norm(a.parent));
    }
    if (tripId) addChild(a, tripId);
    else orphans.push({ a, range });
  }

  // 남은 항목: 사흘 이내로 이어지는 것끼리 한 여행으로
  orphans.sort((x, y) => x.range.start.localeCompare(y.range.start));
  const groups: (typeof orphans)[] = [];
  for (const o of orphans) {
    const g = groups.at(-1);
    const end = g ? g.reduce((m, x) => (x.range.end > m ? x.range.end : m), g[0].range.end) : "";
    if (g && o.range.start <= addDays(end, 3)) g.push(o);
    else groups.push([o]);
  }
  for (const g of groups) {
    const start = g.reduce((m, x) => (x.range.start < m ? x.range.start : m), g[0].range.start);
    const end = g.reduce((m, x) => (x.range.end > m ? x.range.end : m), g[0].range.end);
    const r = run({ type: "CREATE", entity: "trips", fields: { title: tripTitle(g.map((x) => x.a)), destination: tripDestination(g.map((x) => x.a)), startDate: start, endDate: end } }, NONE, NONE);
    if (!r?.createdId) {
      pending.push(...g.map((x) => x.a));
      continue;
    }
    for (const o of g) addChild(o.a, r.createdId);
  }

  // 여행 기간을 하위 항목에 맞게 늘린다
  for (const id of touchedTrips) {
    const t = trips().find((x) => x.id === id);
    if (!t) continue;
    let { start, end } = tripRange(t);
    for (const e of TRIP_CHILDREN) {
      for (const c of (t[entitySpec(e)!.parent!.field] as Item[] | undefined) ?? []) {
        const r = childRange(e, c);
        if (!r) continue;
        if (r.start < start) start = r.start;
        if (r.end > end) end = r.end;
      }
    }
    if (start !== t.startDate || end !== t.endDate) store.patch("trips" as never, id, ((x: Item) => ({ ...x, startDate: start, endDate: end })) as never);
  }

  /* 3) 나머지: 일정 · 멤버십 · 구독 · 기프티콘 · 응모, 그리고 수정 · 삭제 */
  for (const a of usable) {
    if (a.type === "CREATE" && (a.entity === "trips" || isTripChild(a.entity))) continue;
    if (a.type === "CREATE" && a.entity === "familyEvents") {
      const f = a.fields as Item;
      const same = (doc.familyEvents as unknown as Item[]).find((e) => e.date === f.date && loose(e.title, f.title));
      if (same?.id) {
        const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => !NAME_KEYS.includes(k) && JSON.stringify(same[k]) !== JSON.stringify(v)));
        if (Object.keys(changed).length) run({ type: "UPDATE", entity: "familyEvents", target: String(same.title), fields: changed }, NONE, same.id);
        continue;
      }
    }
    const { parentId, refId } = a.type === "CREATE" && !entitySpec(a.entity)?.parent ? { parentId: NONE, refId: NONE } : resolveGeneric(a, doc, today);
    if ((a.type === "UPDATE" || a.type === "DELETE") && refId === NONE) {
      pending.push(a);
      continue;
    }
    run(a, parentId, refId);
  }

  return { data: doc, lines, pending, undo: diffUndo(input, doc) };
}

/** 새 여행 이름: 숙소 도시 · 도착지 */
function tripTitle(list: Extract<GenericAction, { type: "CREATE" }>[]): string {
  const dest = tripDestination(list);
  if (dest) return `${dest} 여행`;
  const stay = list.find((a) => a.entity === "trips.stays");
  return stay ? `${String((stay.fields as Item).name)} 여행` : "새 여행";
}

function tripDestination(list: Extract<GenericAction, { type: "CREATE" }>[]): string {
  const named = list.find((a) => a.parent && !/^\s*$/.test(a.parent));
  if (named?.parent) return named.parent.replace(/\s*여행\s*$/, "").slice(0, 30);
  const flight = list.find((a) => a.entity === "trips.flights" && (a.fields as Item).to);
  return flight ? String((flight.fields as Item).to).slice(0, 30) : "";
}

/** 바뀐 최상위 항목의 원본 (되돌리기용) */
export function diffUndo(before: AppData, after: AppData): MailUndo[] {
  const out: MailUndo[] = [];
  const keys = new Set(MAIL_ENTITIES.map((e) => e.split(".")[0]));
  for (const key of keys) {
    const a = ((before as unknown as Record<string, unknown>)[key] as Item[] | undefined) ?? [];
    const b = ((after as unknown as Record<string, unknown>)[key] as Item[] | undefined) ?? [];
    if (a === b) continue;
    const old = new Map(a.map((x) => [x.id, x]));
    const now = new Map(b.map((x) => [x.id, x]));
    for (const [id, item] of now) {
      if (!id) continue;
      const prev = old.get(id);
      if (!prev) out.push({ key, id, before: null });
      else if (prev !== item && JSON.stringify(prev) !== JSON.stringify(item)) out.push({ key, id, before: prev });
    }
    for (const [id, item] of old) if (id && !now.has(id)) out.push({ key, id, before: item });
  }
  return out;
}

/** 되돌리기: 만든 항목은 지우고, 바뀐 · 지운 항목은 원본으로 */
export function undoMail(data: AppData, undo: MailUndo[]): AppData {
  let doc = { ...data } as unknown as Record<string, unknown>;
  for (const u of undo) {
    const list = (doc[u.key] as Item[] | undefined) ?? [];
    if (u.before === null) doc = { ...doc, [u.key]: list.filter((x) => x.id !== u.id) };
    else if (list.some((x) => x.id === u.id)) doc = { ...doc, [u.key]: list.map((x) => (x.id === u.id ? (u.before as Item) : x)) };
    else doc = { ...doc, [u.key]: [u.before as Item, ...list] };
  }
  return doc as unknown as AppData;
}
