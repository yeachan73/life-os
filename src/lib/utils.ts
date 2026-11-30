import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUUID(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * 완전한 UUID v4. (Supabase uuid 컬럼과 그대로 호환)
 * `crypto.randomUUID`는 보안 컨텍스트(HTTPS·localhost)에서만 있으므로, LAN의 http 접속에서는 getRandomValues로 만든다.
 */
export function uid(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const won = new Intl.NumberFormat("ko-KR");

/** 12,400원 */
export function formatWon(value: number): string {
  return `${won.format(Math.round(value))}원`;
}

/** 1,240만원 / 3.2억원 형태의 축약 표기 */
export function formatWonCompact(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 100_000_000) {
    const eok = abs / 100_000_000;
    return `${sign}${eok >= 10 ? eok.toFixed(1) : eok.toFixed(2)}억원`.replace(/\.?0+억/, "억");
  }
  if (abs >= 10_000) {
    return `${sign}${won.format(Math.round(abs / 10_000))}만원`;
  }
  return `${sign}${won.format(abs)}원`;
}

export function formatNumber(value: number): string {
  return won.format(value);
}

export function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}
