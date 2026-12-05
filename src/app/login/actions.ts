"use server";

import { headers } from "next/headers";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { isEmailAllowed } from "@/lib/supabase/allowlist";
import { createSupabaseServer } from "@/lib/supabase/server";

export type LoginResult = { ok: true; message?: string; signedIn?: boolean } | { ok: false; error: "not_allowed" | "invalid" | "not_configured" | "failed"; message: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** "use server" 파일은 async 함수만 내보낼 수 있어 클라이언트 쪽 값(login-form)과 따로 둔다 */
const MIN_PASSWORD = 8;

function clean(email: unknown): string {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

const NOT_ALLOWED: LoginResult = { ok: false, error: "not_allowed", message: "이 앱에 등록된 계정이 아니에요." };

/** 이메일 + 비밀번호 로그인. 화이트리스트 밖이면 세션을 바로 지운다 */
export async function signInWithPassword(emailRaw: string, password: string): Promise<LoginResult> {
  if (!isSupabaseConfigured()) return { ok: false, error: "not_configured", message: "Supabase가 설정되지 않았어요." };
  const email = clean(emailRaw);
  if (!EMAIL.test(email) || !password) return { ok: false, error: "invalid", message: "이메일과 비밀번호를 확인해주세요." };
  const supabase = await createSupabaseServer();
  if (!(await isEmailAllowed(supabase, email))) return NOT_ALLOWED;
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) return { ok: false, error: "invalid", message: "이메일 또는 비밀번호가 맞지 않아요." };
  if (!(await isEmailAllowed(supabase, data.user.email))) {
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
    weak_password: "비밀번호가 너무 약해요. 더 길게, 영문 · 숫자를 섞어 만들어주세요.",
    user_already_exists: "이미 가입된 이메일이에요. 로그인하거나 메일 링크를 쓰세요.",
    email_exists: "이미 가입된 이메일이에요. 로그인하거나 메일 링크를 쓰세요.",
  };
  const base = (code && hint[code]) || "메일을 보내지 못했어요.";
  return `${base} (${code ?? "error"}: ${raw})`;
}

async function siteOrigin(): Promise<string> {
  const h = await headers();
  const origin = process.env.NEXT_PUBLIC_SITE_URL || h.get("origin") || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  return origin.replace(/\/$/, "");
}

/**
 * 이메일 + 비밀번호 회원가입 — 화이트리스트에 있는 주소만 가입할 수 있다.
 * Supabase에서 메일 확인이 켜져 있으면 확인 메일을 보내고, 꺼져 있으면 바로 로그인된다.
 */
export async function signUpWithPassword(emailRaw: string, password: string): Promise<LoginResult> {
  if (!isSupabaseConfigured()) return { ok: false, error: "not_configured", message: "Supabase가 설정되지 않았어요." };
  const email = clean(emailRaw);
  if (!EMAIL.test(email)) return { ok: false, error: "invalid", message: "이메일 주소를 확인해주세요." };
  if (typeof password !== "string" || password.length < MIN_PASSWORD) {
    return { ok: false, error: "invalid", message: `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해주세요.` };
  }
  const supabase = await createSupabaseServer();
  if (!(await isEmailAllowed(supabase, email))) return NOT_ALLOWED;
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${await siteOrigin()}/auth/callback?next=/` },
  });
  if (error) {
    console.warn("[signup] failed:", error.code, error.status, error.message);
    return { ok: false, error: "failed", message: otpErrorMessage(error.code, error.message).replace("메일을 보내지 못했어요.", "가입하지 못했어요.") };
  }
  // 이미 가입된 주소면 Supabase는 오류 대신 identities가 빈 사용자를 돌려준다 (가입 여부 노출 방지)
  if (data.user && (data.user.identities?.length ?? 0) === 0) {
    return {
      ok: false,
      error: "failed",
      message: "이미 가입된 이메일이에요. 비밀번호를 정한 적이 없다면 메일 링크로 로그인한 뒤 설정 › 계정에서 비밀번호를 만드세요.",
    };
  }
  if (data.session) return { ok: true, signedIn: true };
  return { ok: true, message: `${email}로 가입 확인 메일을 보냈어요. 메일의 링크를 누르면 가입이 끝나고 로그인돼요.` };
}

/** 매직 링크 발송 — 화이트리스트에 있는 주소로만 보낸다 (아무 주소로나 메일이 나가지 않도록) */
export async function sendMagicLink(emailRaw: string, next: string): Promise<LoginResult> {
  if (!isSupabaseConfigured()) return { ok: false, error: "not_configured", message: "Supabase가 설정되지 않았어요." };
  const email = clean(emailRaw);
  if (!EMAIL.test(email)) return { ok: false, error: "invalid", message: "이메일 주소를 확인해주세요." };
  const supabase = await createSupabaseServer();
  if (!(await isEmailAllowed(supabase, email))) return NOT_ALLOWED;

  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/";
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${await siteOrigin()}/auth/callback?next=${encodeURIComponent(safeNext)}` },
  });
  if (error) {
    console.warn("[login] magic link failed:", error.code, error.status, error.message);
    return { ok: false, error: "failed", message: otpErrorMessage(error.code, error.message) };
  }
  return { ok: true, message: `${email}로 로그인 링크를 보냈어요. 같은 브라우저에서 메일의 링크를 눌러주세요.` };
}
