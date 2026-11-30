/**
 * AI 전송 전 민감 텍스트 정리 — 브리핑 · 채팅 · 큐레이션이 같은 규칙을 쓴다.
 * (클라이언트에서 한 번, 서버에서 한 번 더 적용한다)
 *
 * - 아이 이름 · 프로필 이름 같은 고유명은 일반 명칭으로 바꾼다.
 * - 전화번호 · 예약/확인번호 · 카드/계좌번호처럼 보이는 긴 숫자열은 가린다. (YYYY-MM-DD 날짜는 유지)
 */

const PHONE = /\b0\d{1,3}-?\d{3,4}-?\d{4}\b/g;
const LONG_DIGITS = /\d[\d-]{6,}\d/g;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const RESERVATION = /(예약번호|확인번호|예약 번호|확인 번호|booking|confirmation)\s*[:#]?\s*[A-Za-z0-9-]{4,}/gi;

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface RedactOptions {
  /** 문장에서 일반 명칭으로 바꿀 고유명 → 대체어 */
  names?: { value: string | undefined | null; as: string }[];
}

export function scrubText(text: string, opts: RedactOptions = {}): string {
  let out = text.replace(RESERVATION, "$1 [가림]").replace(PHONE, "[전화번호]");
  out = out.replace(LONG_DIGITS, (m) => (ISO_DATE.test(m.trim()) ? m : "[번호]"));
  for (const n of opts.names ?? []) {
    const v = n.value?.trim();
    if (v && v.length >= 2) out = out.replace(new RegExp(escapeRegExp(v), "g"), n.as);
  }
  return out;
}

/** 객체 안 모든 문자열 값에 고유명 치환만 적용한다 (숫자 · 날짜 · 키 구조는 그대로) */
export function redactNamesDeep<T>(value: T, opts: RedactOptions): T {
  const names = (opts.names ?? []).filter((n) => n.value && n.value.trim().length >= 2);
  if (!names.length) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      let s = v;
      for (const n of names) s = s.replace(new RegExp(escapeRegExp(n.value!.trim()), "g"), n.as);
      return s;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}
