import "server-only";

/**
 * 이메일 화이트리스트 — `ALLOWED_EMAILS="me@example.com,spouse@example.com"` (서버 전용 환경변수).
 * 비어 있으면 아무도 통과하지 못한다 (fail-closed).
 */
export function allowedEmails(): string[] {
  return (process.env.ALLOWED_EMAILS ?? "")
    .split(/[,\s;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e.includes("@"));
}

export function isEmailAllowed(email: string | null | undefined): boolean {
  if (!email) return false;
  return allowedEmails().includes(email.trim().toLowerCase());
}
