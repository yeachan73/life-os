"use server";

import { headers } from "next/headers";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isEmailAllowed } from "@/lib/supabase/allowlist";
import { createSupabaseServer } from "@/lib/supabase/server";

export type LoginResult = { ok: true; message?: string } | { ok: false; error: "not_allowed" | "invalid" | "not_configured" | "failed"; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function clean(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

const NOT_ALLOWED: LoginResult = { ok: false, error: "not_allowed", message: "이 앱에 등록된 계정이 아니에요." };

/** 이메일 + 비밀번호 로그인. 화이트리스트 밖이면 세션을 바로 지운다 */
export async function signInWithPassword(emailRaw: string, password: string): Promise<LoginResult> {
  if (!isSupabaseConfigured()) return { ok: false, error: "not_configured", message: "Supabase가 설정되지 않았어요." };
  const email = clean(emailRaw);
  if (!EMAIL.test(email) || !password) return { ok: false, error: "invalid", message: "이메일과 비밀번호를 확인해주세요." };
  if (!isEmailAllowed(email)) return NOT_ALLOWED;

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { ok: false, error: "invalid", message: "이메일 또는 비밀번호가 맞지 않아요." };
  if (!isEmailAllowed(data.user.email)) {
    await supabase.auth.signOut();
    return NOT_ALLOWED;
  }
  return { ok: true };
}

/** Supabase Auth 오류 코드를 원인과 해결 방법이 담긴 안내로 바꾼다 (원문도 함께 표시) */
function otpErrorMessage(code: string | undefined, raw: string): string {
  const hint: Record<string, string> = {
    over_email_send_rate_limit: "Supabase 기본 메일 발송 한도(시간당 몇 통)를 넘었어요. 1시간 뒤 다시 시도하거나 비밀번호 로그인을 쓰세요.",
    over_request_rate_limit: "요청이 너무 잦아요. 1분쯤 뒤 다시 시도해주세요.",
    email_address_not_authorized: "Supabase 기본 메일 서버는 프로젝트 팀원 주소로만 보내요. 커스텀 SMTP를 설정하거나 비밀번호 로그인을 쓰세요.",
    signup_disabled: "Supabase에서 신규 가입이 꺼져 있어요. Authentication > Users에서 계정을 먼저 만들어주세요.",
    otp_disabled: "Supabase에서 이메일 로그인(OTP)이 꺼져 있어요. Authentication > Providers > Email을 켜주세요.",
    email_provider_disabled: "Supabase에서 Email 로그인이 꺼져 있어요. Authentication > Providers > Email을 켜주세요.",
    email_address_invalid: "Supabase가 이 이메일 주소를 받지 않았어요. 주소를 확인해주세요.",
  };
  const base = (code && hint[code]) || "메일을 보내지 못했어요.";
  return `${base} (${code ?? "error"}: ${raw})`;
}

/** 매직 링크 발송 — 화이트리스트에 있는 주소로만 보낸다 (아무 주소로나 메일이 나가지 않도록) */
export async function sendMagicLink(emailRaw: string, next: string): Promise<LoginResult> {
  if (!isSupabaseConfigured()) return { ok: false, error: "not_configured", message: "Supabase가 설정되지 않았어요." };
  const email = clean(emailRaw);
  if (!EMAIL.test(email)) return { ok: false, error: "invalid", message: "이메일 주소를 확인해주세요." };
  if (!isEmailAllowed(email)) return NOT_ALLOWED;

  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL || h.get("origin") || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const supabase = await createSupabaseServer();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin.replace(/\/$/, "")}/auth/callback?next=${encodeURIComponent(safeNext)}` },
  });
  if (error) {
    console.warn("[login] magic link failed:", error.code, error.status, error.message);
    return { ok: false, error: "failed", message: otpErrorMessage(error.code, error.message) };
  }
  return { ok: true, message: `${email}로 로그인 링크를 보냈어요. 같은 브라우저에서 메일의 링크를 눌러주세요.` };
}
