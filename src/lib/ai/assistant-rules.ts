/**
 * 로컬 규칙 기반 AI 비서 (GEMINI_API_KEY가 없거나 호출이 실패했을 때).
 * 스냅샷(실제 · 샘플 데이터 요약)을 실시간으로 조회해 한국어 답변과 실행 제안을 만든다.
 */
import type { ISODate } from "@/types";
import type { Snapshot } from "@/lib/ai/snapshot";
import { findDates, parseWithRules, type IngestAction } from "@/lib/ingest";
import { addDays, formatMD, formatShort, fromISO } from "@/lib/date";
import { formatWon, formatWonCompact } from "@/lib/utils";

export const SUGGESTED_QUESTIONS = [
  "이번 주말 쓸 기프티콘이랑 실적 채울 카드 알려줘",
  "겹치거나 빠듯한 일정 있어?",
  "이번 달 목돈 지출이랑 카드 해지할 거 정리해 줘",
  "요즘 밀린 주기 관리랑 안 한 취미 뭐야?",
];

export interface AssistantReply {
  reply: string;
  actions: IngestAction[];
}

const norm = (s: string) => s.replace(/[\s·()]/g, "").toLowerCase();
const dday = (days: number) => (days === 0 ? "오늘" : days > 0 ? `D-${days}` : `${-days}일 지남`);

/** 이번 주말(토 · 일). 오늘이 주말이면 오늘 포함 */
export function weekendOf(today: ISODate): { sat: ISODate; sun: ISODate } {
  const dow = fromISO(today).getDay();
  const sat = dow === 0 ? addDays(today, -1) : addDays(today, 6 - dow);
  return { sat, sun: addDays(sat, 1) };
}

/* ───────────────────────── 조회 (Read) ───────────────────────── */

function gifticonSection(s: Snapshot, focusWeekend: boolean): string[] {
  const { sat, sun } = weekendOf(s.today);
  if (!s.gifticons.length) return ["쓸 수 있는 기프티콘이 없어요."];
  const beforeWeekend = s.gifticons.filter((g) => g.expiresAt < sat);
  const weekendPick = s.gifticons.filter((g) => g.expiresAt >= sat && g.days <= 21);
  const lines: string[] = [];
  if (focusWeekend) {
    if (beforeWeekend.length) {
      lines.push(`먼저, 주말 전에 만료되는 게 ${beforeWeekend.length}장 있어요. 평일에 쓰세요.`);
      for (const g of beforeWeekend) lines.push(`- ${g.brand} ${g.item} · ${formatMD(g.expiresAt)}까지 (${dday(g.days)})`);
    }
    if (weekendPick.length) {
      lines.push(`이번 주말(${formatShort(sat)}~${formatShort(sun)})에 쓰기 좋은 기프티콘이에요.`);
      for (const g of weekendPick.slice(0, 4)) lines.push(`- ${g.brand} ${g.item}${g.amount ? ` (${formatWon(g.amount)})` : ""} · ${formatMD(g.expiresAt)}까지, ${dday(g.days)}`);
    } else {
      const next = s.gifticons.find((g) => g.expiresAt >= sat);
      lines.push(`주말(${formatShort(sat)}~${formatShort(sun)})에 꼭 써야 할 건 없어요.${next ? ` 다음 만료는 ${next.brand} ${next.item}(${formatMD(next.expiresAt)})예요.` : ""}`);
    }
  } else {
    const total = s.gifticons.reduce((acc, g) => acc + (g.amount ?? 0), 0);
    lines.push(`쓸 수 있는 기프티콘은 ${s.gifticons.length}장${total ? `, 약 ${formatWonCompact(total)}` : ""}이에요. 만료가 가까운 순서예요.`);
    for (const g of s.gifticons.slice(0, 5)) lines.push(`- ${g.brand} ${g.item} · ${formatMD(g.expiresAt)}까지 (${dday(g.days)})`);
  }
  return lines;
}

function cardSection(s: Snapshot): string[] {
  const active = s.cards.filter((c) => c.status === "active" && c.daysLeft >= 0).sort((a, b) => a.deadline.localeCompare(b.deadline));
  if (!active.length) return ["실적을 채워야 하는 카드 이벤트는 없어요."];
  const lines: string[] = [];
  const short = active.filter((c) => c.shortfall > 0);
  if (!short.length) {
    lines.push("진행 중인 카드 이벤트는 모두 실적을 채웠어요. 상태를 '조건달성'으로 바꿔두세요.");
    return lines;
  }
  const top = short[0];
  const perDay = top.daysLeft > 0 ? Math.ceil(top.shortfall / (top.daysLeft + 1) / 1000) * 1000 : top.shortfall;
  lines.push(
    `${top.name} 실적이 ${formatWon(top.shortfall)} 남았고 마감이 ${formatMD(top.deadline)}(${dday(top.daysLeft)})예요. 장보기 · 주유 · 생활비는 이 카드로 몰아주세요${top.daysLeft > 0 ? `. 하루 ${formatWon(perDay)}꼴이면 채워요.` : "."}`,
  );
  for (const c of short.slice(1, 3)) lines.push(`- ${c.name}: ${formatWon(c.shortfall)} 남음 · 마감 ${formatShort(c.deadline)} (${dday(c.daysLeft)})`);
  return lines;
}

function cancelSection(s: Snapshot): string[] {
  const due = s.cards
    .filter((c) => (c.status === "achieved" || c.status === "cancel-wait") && c.cancelAfter && (!c.rewardDate || c.rewardDate <= s.today))
    .sort((a, b) => (a.cancelAfter ?? "").localeCompare(b.cancelAfter ?? ""));
  const waiting = s.cards.filter((c) => (c.status === "achieved" || c.status === "cancel-wait") && c.rewardDate && c.rewardDate > s.today);
  const lines: string[] = [];
  if (!due.length && !waiting.length) return ["해지할 카드는 없어요."];
  for (const c of due) {
    const d = c.cancelDays ?? 0;
    lines.push(`- ${c.name}: 혜택 지급이 끝났어요. ${d <= 0 ? "지금 해지해도 돼요" : `${formatMD(c.cancelAfter!)}(${dday(d)}) 이후 해지하면 돼요`}. 자동이체 · 간편결제 등록부터 옮겨두세요.`);
  }
  for (const c of waiting) lines.push(`- ${c.name}: 혜택 지급일(${formatShort(c.rewardDate!)})까지는 유지하세요.`);
  return lines;
}

function moneySection(s: Snapshot): string[] {
  const lines: string[] = [];
  const b = s.budget;
  const pace = b.monthProgress > 0 ? b.ratio / b.monthProgress : 0;
  lines.push(
    b.daysLeft <= 1
      ? `이번 달 변동지출은 ${formatWon(b.spent)}으로 예산의 ${Math.round(b.ratio * 100)}%예요. ${b.spent > b.monthlyBudget ? `예산을 ${formatWon(b.spent - b.monthlyBudget)} 넘겼어요` : `${formatWon(b.monthlyBudget - b.spent)} 남기고 마무리해요`}.`
      : `이번 달 변동지출은 ${formatWon(b.spent)}으로 예산의 ${Math.round(b.ratio * 100)}%예요. 지금 속도면 월말에 ${formatWon(b.projected)}${b.projected > b.monthlyBudget ? `이 돼 예산을 ${formatWon(b.projected - b.monthlyBudget)} 넘겨요` : `쯤으로 예산 안이에요`}.`,
  );
  if (pace > 1.1 && b.topCategories[0]) lines.push(`가장 많이 쓴 건 ${b.topCategories.map((c) => `${c.label} ${formatWonCompact(c.amount)}`).join(", ")}이에요.`);
  const [thisMonth, next] = s.cashflow;
  if (thisMonth?.items.length) {
    lines.push(`이번 달 예정된 목돈은 ${formatWon(thisMonth.total)}이에요.`);
    for (const i of thisMonth.items) lines.push(`- ${formatShort(i.date)} ${i.title} ${formatWon(i.amount)}`);
  } else lines.push("이번 달 남은 목돈 지출(연간 결제 · 여행 · 큰 구매)은 없어요.");
  if (next?.heavy) lines.push(`다음 달(${Number(next.month.slice(5))}월)에는 ${formatWon(next.total)}이 몰려 있어요: ${next.items.map((i) => i.title).join(", ")}.`);
  const renew = s.fixed.renewals.filter((r) => r.days <= 31);
  if (renew.length) lines.push(`한 달 안에 갱신 · 약정 만료: ${renew.map((r) => `${r.name}(${formatShort(r.date)})`).join(", ")}.`);
  return lines;
}

function scheduleSection(s: Snapshot): string[] {
  const lines: string[] = [];
  if (!s.conflicts.length) lines.push("앞으로 두 달 반 안에 겹치는 일정은 없어요.");
  else {
    lines.push(`조정이 필요한 일정이 ${s.conflicts.length}건 있어요.`);
    for (const c of s.conflicts.slice(0, 4)) {
      const what = `${formatShort(c.b.date)}${c.b.time ? ` ${c.b.time}` : ""} ${c.b.title}`;
      if (c.kind === "overlap") lines.push(`- ${what} — '${c.a.title}'(${formatShort(c.a.date)}~${formatShort(c.a.endDate ?? c.a.date)}) 기간과 겹쳐요. 옮길 수 있는 쪽을 조정해보세요.`);
      else if (c.kind === "tight") lines.push(`- ${what} — '${c.a.title}' 바로 앞뒤 날이라 빠듯해요.`);
      else if (c.kind === "trip-overlap") lines.push(`- 여행 '${c.a.title}'과 '${c.b.title}' 기간이 겹쳐요.`);
      else lines.push(`- ${formatShort(c.b.date)} '${c.a.title}'과 '${c.b.title}' 시작 시각이 90분 안이에요.`);
    }
  }
  const byDay = new Map<ISODate, number>();
  for (const a of s.agenda) byDay.set(a.date, (byDay.get(a.date) ?? 0) + 1);
  const busy = [...byDay.entries()].filter(([, n]) => n >= 2).sort((a, b) => a[0].localeCompare(b[0]));
  if (busy.length) lines.push(`2주 안에 일정이 2개 이상인 날: ${busy.map(([d, n]) => `${formatShort(d)}(${n}개)`).join(", ")}.`);
  return lines;
}

function careSection(s: Snapshot): string[] {
  const overdue = s.care.filter((c) => c.status === "overdue");
  const soon = s.care.filter((c) => c.status === "soon");
  if (!overdue.length && !soon.length) return ["밀린 주기 관리는 없어요."];
  const lines: string[] = [];
  if (overdue.length) {
    lines.push(`권장 주기를 넘긴 관리가 ${overdue.length}개예요.`);
    for (const c of overdue.slice(0, 5)) lines.push(`- ${c.name}: ${c.elapsed}일째 (권장 ${c.interval}일, ${-c.remaining}일 초과)`);
  }
  if (soon.length) lines.push(`곧 할 때: ${soon.slice(0, 4).map((c) => `${c.name}(${c.remaining}일 남음)`).join(", ")}.`);
  return lines;
}

function growthSection(s: Snapshot): string[] {
  const lines: string[] = [];
  const idle = s.growth.idle;
  if (idle.length) {
    lines.push(`2주 넘게 손 놓은 활동이 ${idle.length}개 있어요.`);
    for (const i of idle.slice(0, 4)) lines.push(`- ${i.name}: ${i.idleDays}일째 기록 없음`);
  } else lines.push("2주 넘게 멈춘 운동 · 취미는 없어요.");
  const weak = s.growth.habits.filter((h) => h.rate4w < 0.6);
  if (weak.length) lines.push(`최근 4주 달성률이 낮은 습관: ${weak.map((h) => `${h.title} ${Math.round(h.rate4w * 100)}%`).join(", ")}.`);
  const todo = s.growth.habits.filter((h) => !h.checkedToday && h.thisWeek < h.weeklyTarget);
  if (todo.length) lines.push(`이번 주 목표까지 남은 것: ${todo.map((h) => `${h.title} ${h.weeklyTarget - h.thisWeek}회`).join(", ")}.`);
  return lines;
}

function tripSection(s: Snapshot): string[] {
  if (!s.trips.length) return ["예정된 여행이 없어요."];
  return s.trips.slice(0, 3).map((t) => `- ${t.title}(${t.destination}): ${formatShort(t.startDate)}~${formatShort(t.endDate)}, ${dday(t.days)}${t.budget ? `, 예산 ${formatWonCompact(t.budget)}` : ""}`);
}

function familySection(s: Snapshot): string[] {
  const lines: string[] = [];
  const c = s.family.child;
  if (c) lines.push(`${c.ageLabel} (${c.stage}).`);
  const next = s.family.milestones.filter((m) => m.status !== "done").slice(0, 4);
  for (const m of next) lines.push(`- ${formatShort(m.date)} ${m.title}${m.scheduled ? " · 예약됨" : " · 아직 예약 전"}`);
  const ev = s.family.events.slice(0, 3);
  for (const e of ev) lines.push(`- ${formatShort(e.date)} ${e.title}(${e.category})${e.pendingChecklist ? ` · 준비 ${e.pendingChecklist}개 남음` : ""}`);
  return lines.length ? lines : ["가족 · 육아 일정이 없어요."];
}

function raffleSection(s: Snapshot): string[] {
  if (!s.raffles.length) return ["발표를 기다리는 응모가 없어요."];
  return s.raffles.map((r) => `- ${r.title}: ${formatMD(r.announceAt)} 발표 (${dday(r.days)})`);
}

const TOPICS: { re: RegExp; build: (s: Snapshot, q: string) => string[] }[] = [
  { re: /기프티콘|쿠폰|교환권|주말/, build: (s, q) => gifticonSection(s, /주말/.test(q)) },
  { re: /카드|실적|캐시백/, build: (s, q) => (/해지/.test(q) && !/실적/.test(q) ? [] : cardSection(s)) },
  { re: /목돈|지출|예산|돈|현금|소비|고정비|갱신/, build: moneySection },
  { re: /해지/, build: cancelSection },
  { re: /겹치|충돌|빠듯|일정|스케줄|바쁜/, build: scheduleSection },
  { re: /주기|밀린|관리|미용|청소|교체/, build: careSection },
  { re: /취미|성장|운동|습관|공부|꾸준/, build: growthSection },
  { re: /여행|출발|비행/, build: tripSection },
  { re: /가족|아기|육아|출산|임신|검진|접종|돌잔치/, build: familySection },
  { re: /응모|당첨|발표|체험단/, build: raffleSection },
];

function overview(s: Snapshot): string[] {
  const lines = ["지금 데이터 기준으로 눈에 띄는 것만 추렸어요."];
  if (s.conflicts.length) lines.push(`- 일정 충돌 ${s.conflicts.length}건: 가장 급한 건 ${formatShort(s.conflicts[0].b.date)} '${s.conflicts[0].b.title}'이에요.`);
  const short = s.cards.find((c) => c.status === "active" && c.shortfall > 0 && c.daysLeft >= 0 && c.daysLeft <= 14);
  if (short) lines.push(`- ${short.name} 실적 ${formatWon(short.shortfall)} 부족 · ${dday(short.daysLeft)}`);
  const g = s.gifticons[0];
  if (g && g.days <= 7) lines.push(`- ${g.brand} ${g.item} 기프티콘 ${dday(g.days)}`);
  const overdue = s.care.filter((c) => c.status === "overdue").length;
  if (overdue) lines.push(`- 권장 주기를 넘긴 관리 ${overdue}개`);
  if (s.growth.idle.length) lines.push(`- 2주 넘게 멈춘 활동: ${s.growth.idle.map((i) => i.name).join(", ")}`);
  if (lines.length === 1) lines.push("- 급하게 챙길 일은 없어요.");
  lines.push("기프티콘 · 카드 실적 · 해지 · 일정 충돌 · 목돈 · 주기 · 취미에 대해 물어보거나, 승인 문자나 '일본어 공부 체크해 줘'처럼 시키면 바로 반영할 수 있게 준비해드려요.");
  return lines;
}

/* ───────────────────────── 실행 (Write) ───────────────────────── */

const QUESTION_RE = /\?|알려|뭐야|뭐 있|뭐있|있어\?|있나|있니|정리|어때|얼마|언제|어떻게|추천|보여|몇/;
const DONE_RE = /체크|완료|했어|했음|했다|끝|함$|하고 왔|다녀왔/;

function commandActions(q: string, s: Snapshot): IngestAction[] {
  const n = norm(q);
  const date = findDates(q, s.today, true).find((d) => d.date <= s.today)?.date ?? s.today;
  const out: IngestAction[] = [];

  // 기프티콘 사용 완료
  if (/기프티콘|쿠폰|교환권/.test(q) && /사용|썼|쓴|먹었|교환했/.test(q)) {
    const g = s.gifticons.find((x) => n.includes(norm(x.brand)) || norm(x.item).split(/\d/)[0].length >= 2 && n.includes(norm(x.item).split(/\d/)[0]));
    if (g) return [{ type: "USE_GIFTICON", brand: g.brand, item: g.item }];
  }
  // 카드 해지 완료
  if (/해지/.test(q) && /했|완료|끝/.test(q)) {
    const c = s.cards.find((x) => n.includes(norm(x.name)) || n.includes(norm(x.name.split(/\s+/)[0])));
    if (c) return [{ type: "SET_CARD_STATUS", cardName: c.name, status: "cancelled" }];
  }
  // 꾸준함 체크인 — 습관 이름의 핵심어(첫 단어 · 괄호 앞)로 찾는다
  if (DONE_RE.test(q)) {
    for (const h of s.growth.habits) {
      const keys = [h.title, h.title.replace(/\s*\(.*\)/, ""), h.title.replace(/\s*\d+분.*$/, ""), h.title.split(/\s+/)[0]].map(norm).filter((k) => k.length >= 2);
      if (keys.some((k) => n.includes(k))) out.push({ type: "CHECK_HABIT", habitTitle: h.title, date });
    }
    if (out.length) return out;
    // 할 일 완료 — 제목에서 "하기"를 뗀 앞 두 단어가 모두 말에 있으면
    for (const t of s.family.todos ?? []) {
      const words = t.title.replace(/(하기|해야\s*함?)\s*$/, "").split(/\s+/).map(norm).filter((w) => w.length >= 2).slice(0, 2);
      if (words.length && words.every((w) => n.includes(w))) out.push({ type: "LOG", entity: "familyEvents", target: t.title, date });
    }
    if (out.length) return out;
  }
  return parseWithRules(q, s.today, { careNames: s.care.map((c) => c.name), cardNames: s.cards.filter((c) => c.status === "active").map((c) => c.name) });
}

export function answerWithRules(message: string, s: Snapshot): AssistantReply {
  const q = message.trim();
  const isQuestion = QUESTION_RE.test(q);
  const actions = isQuestion && !/해\s*줘|해줘|해 주세요/.test(q) ? [] : commandActions(q, s);
  if (actions.length) {
    const already = actions.filter((a) => a.type === "CHECK_HABIT" && s.growth.habits.find((h) => h.title === a.habitTitle)?.checkedToday && a.date === s.today);
    return {
      reply:
        already.length === actions.length
          ? "오늘은 이미 체크돼 있어요. 다른 날짜로 기록하려면 아래 카드에서 날짜를 바꿔주세요."
          : `이렇게 반영할까요? 틀린 부분은 카드에서 고친 뒤 [반영하기]를 눌러주세요.`,
      actions,
    };
  }

  const sections: string[][] = [];
  TOPICS.forEach((t) => {
    if (t.re.test(q)) {
      const lines = t.build(s, q);
      if (lines.length) sections.push(lines);
    }
  });
  if (!sections.length) return { reply: overview(s).join("\n"), actions: [] };
  return { reply: sections.map((l) => l.join("\n")).join("\n\n"), actions: [] };
}

/* ───────────────────────── 심층 큐레이션 (Rule) ───────────────────────── */

export interface CuratePriority {
  title: string;
  detail: string;
}

export interface CurateResult {
  summary: string;
  priorities: CuratePriority[];
  actions: IngestAction[];
}

function curateFamily(s: Partial<Snapshot> & { today: ISODate }): CurateResult {
  const f = s.family;
  const today = s.today;
  const in30 = addDays(today, 30);
  const ms = (f?.milestones ?? []).filter((m) => m.date <= in30 || (m.deadline && m.deadline <= in30));
  const unscheduled = ms.filter((m) => !m.scheduled && (m.kind === "checkup" || m.kind === "test" || m.kind === "vaccine"));
  const overdue = ms.filter((m) => m.status === "overdue");
  const prep = ms.filter((m) => !m.scheduled && (m.kind === "admin" || m.kind === "prep"));
  const events = (f?.events ?? []).filter((e) => e.days <= 30);
  const pendingEv = events.filter((e) => e.pendingChecklist > 0);
  const conflicts = s.conflicts ?? [];

  const priorities: CuratePriority[] = [];
  if (overdue.length) priorities.push({ title: `지난 일정 ${overdue.length}건 정리`, detail: `${overdue.map((m) => m.title).join(", ")} — 했으면 완료 처리, 아직이면 새 날짜로 예약하세요.` });
  for (const m of unscheduled.slice(0, 2)) priorities.push({ title: `${m.title} 예약`, detail: `권장 시작 ${formatMD(m.date)}${m.deadline ? ` ~ ${formatMD(m.deadline)}` : ""}. 병원 예약은 2주 전에 잡아두면 원하는 시간대를 고를 수 있어요.` });
  if (conflicts.length) priorities.push({ title: "여행 · 일정과 겹치는 검진 조정", detail: conflicts.slice(0, 2).map((c) => `${formatShort(c.b.date)} ${c.b.title} ↔ ${c.a.title}`).join(" / ") });
  for (const e of pendingEv.slice(0, 2)) priorities.push({ title: `${e.title} 준비`, detail: `${formatMD(e.date)}(${dday(e.days)}) · 체크리스트 ${e.pendingChecklist}개 남음` });
  for (const m of prep.slice(0, 2)) priorities.push({ title: m.title, detail: `${formatMD(m.date)}${m.deadline ? ` ~ ${formatMD(m.deadline)}` : ""} 사이에 처리하면 돼요.` });
  if (!priorities.length) priorities.push({ title: "30일 안에 급한 일정 없음", detail: "다음 검진 · 기념일이 가까워지면 다시 알려드릴게요." });

  const child = f?.child;
  const head = child
    ? child.pregnancyWeek !== undefined
      ? `지금 임신 ${child.pregnancyWeek}주, 출산까지 ${child.daysToDue}일 남았어요.`
      : `${child.ageLabel}예요.`
    : "아이 정보가 없어 가족 일정만 살폈어요.";
  const summary = `${head} 앞으로 30일 동안 챙길 육아 일정은 ${ms.length}건이고, 그중 ${unscheduled.length}건은 아직 예약 날짜가 없어요.${events.length ? ` 가족 행사는 ${events.length}건 있어요.` : ""}`;

  const actions: IngestAction[] = unscheduled.slice(0, 3).map((m) => ({
    type: "SCHEDULE_MILESTONE",
    milestoneKey: m.key,
    title: m.title,
    date: m.date < today ? addDays(today, 3) : m.date,
    time: "10:00",
  }));
  return { summary, priorities: priorities.slice(0, 3), actions };
}

function curateFinance(s: Partial<Snapshot> & { today: ISODate }): CurateResult {
  const b = s.budget!;
  const cards = s.cards ?? [];
  const active = cards.filter((c) => c.status === "active" && c.daysLeft >= 0).sort((a, c) => a.deadline.localeCompare(c.deadline));
  const short = active.filter((c) => c.shortfall > 0);
  const cancel = cards.filter((c) => c.status === "achieved" && c.cancelAfter && (!c.rewardDate || c.rewardDate <= s.today) && (c.cancelDays ?? 99) <= 14);
  const month = s.cashflow?.[0];
  const next = s.cashflow?.[1];
  const over = b.projected - b.monthlyBudget;

  const priorities: CuratePriority[] = [];
  if (short[0]) {
    const c = short[0];
    priorities.push({ title: `이번 달 우선 결제 카드: ${c.name}`, detail: `실적 ${formatWon(c.shortfall)} 남음 · 마감 ${formatMD(c.deadline)}(${dday(c.daysLeft)}). 장보기 · 주유 · 정기결제를 이 카드로 돌리면 '${c.event}' 혜택을 받아요.` });
  }
  if (over > 0) priorities.push({ title: `월말 예산 초과 위험 ${formatWonCompact(over)}`, detail: `지금 속도면 ${formatWon(b.projected)}을 써요. ${b.topCategories[0] ? `${b.topCategories[0].label}(${formatWonCompact(b.topCategories[0].amount)})부터 줄이면 효과가 커요.` : ""} 남은 ${b.daysLeft}일은 하루 ${formatWon(Math.max(0, Math.floor((b.monthlyBudget - b.spent) / Math.max(1, b.daysLeft))))} 안에서 쓰세요.` });
  if (month?.items.length) priorities.push({ title: `이번 달 목돈 ${formatWonCompact(month.total)} 대비`, detail: month.items.map((i) => `${formatShort(i.date)} ${i.title}`).join(", ") });
  else if (next?.heavy) priorities.push({ title: `다음 달 목돈 ${formatWonCompact(next.total)} 미리 준비`, detail: next.items.map((i) => `${formatShort(i.date)} ${i.title}`).join(", ") });
  for (const c of cancel) priorities.push({ title: `${c.name} 해지 준비`, detail: `혜택 지급 끝 · 해지 권장일 ${formatMD(c.cancelAfter!)}. 결제 수단을 옮긴 뒤 '해지대기'로 바꿔두세요.` });
  const gifts = (s.gifticons ?? []).filter((g) => g.days <= 7);
  if (gifts.length) priorities.push({ title: `만료 임박 기프티콘 ${gifts.length}장`, detail: gifts.map((g) => `${g.brand} ${g.item}(${dday(g.days)})`).join(", ") });
  if (!priorities.length) priorities.push({ title: "이번 달 지출 안정적", detail: "예산 안에서 쓰고 있고 놓친 혜택도 없어요." });

  const risk = over > 0 ? "예산 초과 위험이 있어요" : month?.items.length ? "목돈 지출이 예정돼 있어요" : "지출 흐름은 안정적이에요";
  const summary = `이번 달 변동지출 ${formatWon(b.spent)}(예산의 ${Math.round(b.ratio * 100)}%), 고정비 월 ${formatWonCompact(s.fixed?.monthlyTotal ?? 0)}${month?.total ? `, 예정된 목돈 ${formatWonCompact(month.total)}` : ""}. ${risk}.${short[0] ? ` 실적 마감이 가장 가까운 ${short[0].name}을 우선 쓰세요.` : ""}`;

  const actions: IngestAction[] = cancel.map((c) => ({ type: "SET_CARD_STATUS", cardName: c.name, status: "cancel-wait" }));
  return { summary, priorities: priorities.slice(0, 3), actions };
}

const DOW_LABEL = ["일", "월", "화", "수", "목", "금", "토"];

/** 지난 8주 요일별 기록이 많은 요일 n개 — 없으면 고르게 분산 */
function preferredDays(counts: number[], n: number): number[] {
  const fallback = [1, 3, 5, 6, 2, 4, 0];
  const ranked = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => counts[b] - counts[a] || fallback.indexOf(a) - fallback.indexOf(b));
  return ranked.slice(0, Math.max(0, Math.min(7, n))).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
}

function curateGrowth(s: Partial<Snapshot> & { today: ISODate }): CurateResult {
  const g = s.growth ?? { habits: [], hobbies: [], idle: [] };
  const today = s.today;
  const dow = fromISO(today).getDay();
  const nextMon = addDays(today, ((8 - dow) % 7) || 7);
  const dateOf = (d: number) => addDays(nextMon, (d + 6) % 7);
  const busy = new Set((s.agenda ?? []).map((a) => a.date));
  const tripDays = new Set<ISODate>();
  for (const t of s.trips ?? []) for (let d = t.startDate; d <= t.endDate; d = addDays(d, 1)) tripDays.add(d);

  const priorities: CuratePriority[] = [];
  const habits = [...g.habits].sort((a, b) => a.rate4w - b.rate4w);
  const avg = habits.length ? habits.reduce((acc, h) => acc + h.rate4w, 0) / habits.length : 0;

  for (const h of habits.slice(0, 2)) {
    // 이번 주는 진행 중이라 지난 3주(완료된 주) 평균으로 판단한다
    const done = h.weeks.slice(0, -1);
    const avgWeek = done.reduce((a, c) => a + c, 0) / Math.max(1, done.length);
    const reduce = h.rate4w < 0.6 && Math.round(avgWeek) + 1 < h.weeklyTarget;
    const target = reduce ? Math.max(1, Math.round(avgWeek) + 1) : h.weeklyTarget;
    const days = preferredDays(h.weekdayCounts, target).filter((d) => !tripDays.has(dateOf(d)));
    const advice = reduce
      ? `목표 ${h.weeklyTarget}회는 빠듯하니 다음 주는 ${target}회부터 다시 쌓아요.`
      : h.rate4w < 0.75
        ? "목표는 그대로 두고 요일을 미리 정해두면 빠지는 주가 줄어요."
        : "지금 리듬 그대로 가면 돼요.";
    priorities.push({
      title: `${h.title} 주 ${target}회 · ${days.map((d) => DOW_LABEL[d]).join(" · ")}`,
      detail: `최근 4주 달성률 ${Math.round(h.rate4w * 100)}% (지난 3주 ${done.join("/")}회, 이번 주 ${h.weeks.at(-1) ?? 0}회). ${advice} 평소 기록이 많은 요일로 골랐어요.`,
    });
  }

  const actions: IngestAction[] = [];
  const idleHobbies = g.hobbies.filter((h) => (h.idleDays ?? 99) >= 14 && !h.nextSession).sort((a, b) => (b.idleDays ?? 99) - (a.idleDays ?? 99));
  for (const h of idleHobbies.slice(0, 2)) {
    const [d] = preferredDays(h.weekdayCounts, 1);
    let date = dateOf(d ?? 6);
    for (let i = 0; i < 7 && (busy.has(date) || tripDays.has(date)); i++) date = addDays(date, 1);
    actions.push({ type: "ADD_HOBBY_SESSION", hobbyName: h.name, title: `${h.name} 다시 시작${h.activeProject ? ` · ${h.activeProject}` : ""}`, date, time: d === 0 || d === 6 ? "10:00" : "20:00" });
    priorities.push({ title: `${h.name} ${h.idleDays ?? "오래"}일 공백 깨기`, detail: `${formatMD(date)}에 짧게라도 한 번 해보세요. 일정 추가를 누르면 통합 타임라인에 들어가요.` });
  }
  if (!priorities.length) priorities.push({ title: "기록이 아직 부족해요", detail: "습관이나 취미를 추가하고 1~2주 기록하면 맞춤 스케줄을 짜드려요." });

  const summary = `최근 4주 평균 달성률 ${Math.round(avg * 100)}%예요.${g.idle.length ? ` ${g.idle.map((i) => `${i.name} ${i.idleDays}일`).join(", ")}째 기록이 없어요.` : " 멈춘 활동은 없어요."} 다음 주(${formatShort(nextMon)}~${formatShort(addDays(nextMon, 6))})${tripDays.size && [...tripDays].some((d) => d >= nextMon && d <= addDays(nextMon, 6)) ? "는 여행 일정을 피해서" : "는"} 평소 리듬에 맞춘 현실적인 계획을 제안해요.`;
  return { summary, priorities: priorities.slice(0, 3), actions };
}

export function curateWithRules(domain: "family" | "finance" | "growth", s: Partial<Snapshot> & { today: ISODate }): CurateResult {
  if (domain === "family") return curateFamily(s);
  if (domain === "finance") return curateFinance(s);
  return curateGrowth(s);
}

