import "server-only";
import { timingSafeEqual } from "node:crypto";

/**
 * 세션 없이 부르는 연동(iOS 단축어 · Gmail Apps Script)의 비밀값 확인: Authorization: Bearer WALLET_IMPORT_SECRET
 * 헤더가 없으면 null, 틀리면 "bad", 맞으면 비밀값.
 */
export function bearerSecret(request: Request): string | null | "bad" {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const given = Buffer.from(header.slice(7).trim());
  const secret = process.env.WALLET_IMPORT_SECRET ?? "";
  const want = Buffer.from(secret);
  return secret.length >= 24 && given.length === want.length && timingSafeEqual(given, want) ? secret : "bad";
}
