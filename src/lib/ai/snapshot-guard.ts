import "server-only";
import type { Snapshot } from "@/lib/ai/snapshot";

const MAX_BYTES = 200_000;
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * 클라이언트가 보낸 스냅샷을 규칙 엔진이 안전하게 읽을 수 있는 모양으로 맞춘다.
 * (형식이 틀린 필드는 빈 값으로 — 규칙 엔진이 예외 없이 동작하도록)
 */
export function coerceSnapshot(raw: unknown): (Partial<Snapshot> & Pick<Snapshot, "today" | "weekday">) | null {
  if (!raw || typeof raw !== "object") return null;
  if (JSON.stringify(raw).length > MAX_BYTES) return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.today !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s.today)) return null;
  const budget = obj(s.budget);
  const fixed = obj(s.fixed);
  const family = obj(s.family);
  const growth = obj(s.growth);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    ...(s as Partial<Snapshot>),
    today: s.today,
    weekday: typeof s.weekday === "string" ? s.weekday : "",
    budget: {
      monthlyBudget: n(budget.monthlyBudget),
      spent: n(budget.spent),
      ratio: n(budget.ratio),
      monthProgress: n(budget.monthProgress),
      projected: n(budget.projected),
      daysLeft: n(budget.daysLeft),
      topCategories: arr(budget.topCategories) as Snapshot["budget"]["topCategories"],
    },
    fixed: { monthlyTotal: n(fixed.monthlyTotal), renewals: arr(fixed.renewals) as Snapshot["fixed"]["renewals"] },
    cashflow: arr(s.cashflow).map((m) => ({ ...obj(m), items: arr(obj(m).items) })) as Snapshot["cashflow"],
    cards: arr(s.cards) as Snapshot["cards"],
    gifticons: arr(s.gifticons) as Snapshot["gifticons"],
    raffles: arr(s.raffles) as Snapshot["raffles"],
    care: arr(s.care) as Snapshot["care"],
    conflicts: arr(s.conflicts) as Snapshot["conflicts"],
    agenda: arr(s.agenda) as Snapshot["agenda"],
    trips: arr(s.trips) as Snapshot["trips"],
    family: { child: family.child as Snapshot["family"]["child"], milestones: arr(family.milestones) as Snapshot["family"]["milestones"], events: arr(family.events) as Snapshot["family"]["events"], todos: arr(family.todos) as NonNullable<Snapshot["family"]["todos"]> },
    growth: {
      habits: arr(growth.habits).map((h) => ({ weeks: [], weekdayCounts: [0, 0, 0, 0, 0, 0, 0], ...obj(h) })) as unknown as Snapshot["growth"]["habits"],
      hobbies: arr(growth.hobbies).map((h) => ({ weekdayCounts: [0, 0, 0, 0, 0, 0, 0], ...obj(h) })) as unknown as Snapshot["growth"]["hobbies"],
      idle: arr(growth.idle) as Snapshot["growth"]["idle"],
    },
    index: Object.fromEntries(
      Object.entries(obj(s.index))
        .filter(([k, v]) => /^[a-zA-Z.]{2,40}$/.test(k) && Array.isArray(v))
        .map(([k, v]) => [k, (v as unknown[]).filter((x): x is string => typeof x === "string").map((x) => x.slice(0, 120)).slice(0, 60)]),
    ),
  };
}
