"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Mail, MailCheck, ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sendMagicLink, signInWithPassword, signUpWithPassword } from "@/app/login/actions";

const MIN_PASSWORD = 8;

function Brand() {
  return (
    <div className="mb-8 flex flex-col items-center gap-3 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-ink text-background">
        <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
          <path d="M5 12a7 7 0 1 0 7-7" />
          <path d="M12 9v3l2 2" />
        </svg>
      </div>
      <div>
        <h1 className="text-[22px] font-bold tracking-tight text-ink">Life OS</h1>
        <p className="mt-1 text-sm text-ink-3">우리 집 라이프 대시보드</p>
      </div>
    </div>
  );
}

export function LoginSkeleton() {
  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <Skeleton className="mx-auto mb-6 size-12 rounded-2xl" />
      <Skeleton className="mb-3 h-11 w-full" />
      <Skeleton className="mb-3 h-11 w-full" />
      <Skeleton className="h-11 w-full" />
    </div>
  );
}

/** 화이트리스트 밖 계정 — 이미 로그아웃된 상태로 안내만 보여준다 */
function NotAllowed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-6 text-center">
      <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-bad-soft text-bad">
        <ShieldX strokeWidth={1.75} className="size-6" />
      </div>
      <h2 className="text-lg font-bold text-ink">접근 권한이 없는 계정이에요</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-3">
        이 대시보드는 등록된 가족 계정만 쓸 수 있어요. 안전을 위해 방금 로그인한 계정은 로그아웃했어요.
      </p>
      <Button className="mt-6 w-full" variant="outline" onClick={onRetry}>
        다른 계정으로 로그인
      </Button>
    </div>
  );
}

export function LoginForm() {
  const params = useSearchParams();
  const router = useRouter();
  const next = params.get("next") ?? "/";
  const [mode, setMode] = useState<"password" | "signup">(params.get("mode") === "signup" ? "signup" : "password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [sentTo, setSentTo] = useState<{ email: string; kind: "magic" | "signup" } | null>(null);
  const [error, setError] = useState<string | null>(params.get("error") === "link" ? "로그인 링크가 만료됐거나 이미 사용됐어요. 다시 받아주세요." : null);
  const [denied, setDenied] = useState(params.get("error") === "not_allowed");
  const [pending, start] = useTransition();

  if (!isSupabaseConfigured()) {
    return (
      <>
        <Brand />
        <div className="rounded-2xl border border-line bg-surface p-6 text-center">
          <h2 className="text-base font-bold text-ink">로컬 모드로 실행 중이에요</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-3">
            Supabase 환경변수가 없어서 로그인 없이 이 기기에만 저장해요. 배포하려면 <code className="tabular-nums">NEXT_PUBLIC_SUPABASE_URL</code> ·{" "}
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>를 설정하세요.
          </p>
          <Button asChild className="mt-6 w-full">
            <Link href="/">대시보드로 이동</Link>
          </Button>
        </div>
      </>
    );
  }

  if (denied) {
    return (
      <>
        <Brand />
        <NotAllowed
          onRetry={() => {
            setDenied(false);
            router.replace("/login");
          }}
        />
      </>
    );
  }

  const switchView = (to: "password" | "signup") => {
    setMode(to);
    setError(null);
    setPassword("");
    setPassword2("");
  };

  /** 메일 링크는 보조 동선: 비밀번호 칸은 비워도 되고 이메일만 확인한다 */
  const requestMagicLink = () => {
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("메일 링크를 받으려면 이메일을 먼저 입력해주세요.");
    run("magic");
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === "signup") {
      if (password.length < MIN_PASSWORD) return setError(`비밀번호는 ${MIN_PASSWORD}자 이상으로 정해주세요.`);
      if (password !== password2) return setError("비밀번호 확인이 일치하지 않아요.");
    }
    run(mode);
  };

  const run = (mode: "password" | "magic" | "signup") => {
    start(async () => {
      const res =
        mode === "password"
          ? await signInWithPassword(email, password)
          : mode === "signup"
            ? await signUpWithPassword(email, password)
            : await sendMagicLink(email, next);
      if (!res.ok) {
        if (res.error === "not_allowed") setDenied(true);
        else setError(res.message);
        return;
      }
      if (mode === "magic" || (mode === "signup" && !res.signedIn)) {
        setSentTo({ email: email.trim(), kind: mode });
        toast.success(mode === "magic" ? "로그인 링크를 보냈어요" : "가입 확인 메일을 보냈어요");
        return;
      }
      toast.success(mode === "signup" ? "가입하고 로그인했어요" : "로그인했어요");
      router.replace(next.startsWith("/") && !next.startsWith("//") ? next : "/");
      router.refresh();
    });
  };

  if (sentTo) {
    return (
      <>
        <Brand />
        <div className="rounded-2xl border border-line bg-surface p-6 text-center">
          <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-good-soft text-good">
            <MailCheck strokeWidth={1.75} className="size-6" />
          </div>
          <h2 className="text-lg font-bold text-ink">메일함을 확인해주세요</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-3">
            <span className="font-medium text-ink">{sentTo.email}</span>
            {sentTo.kind === "magic"
              ? "로 로그인 링크를 보냈어요. 이 브라우저에서 링크를 눌러야 로그인돼요."
              : "로 가입 확인 메일을 보냈어요. 메일의 링크를 누르면 가입이 끝나고 바로 로그인돼요."}
          </p>
          <Button
            className="mt-6 w-full"
            variant="outline"
            onClick={() => {
              if (sentTo.kind === "signup") switchView("password");
              setSentTo(null);
            }}
          >
            {sentTo.kind === "magic" ? "다시 보내기" : "로그인 화면으로"}
          </Button>
        </div>
      </>
    );
  }

  const isSignup = mode === "signup";

  return (
    <>
      <Brand />
      <form onSubmit={submit} className="rounded-2xl border border-line bg-surface p-6">
        <h2 className="mb-5 text-lg font-bold text-ink">{isSignup ? "회원가입" : "로그인"}</h2>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">이메일</Label>
            <Input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className="h-11" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">비밀번호</Label>
            <Input
              id="password"
              type="password"
              autoComplete={isSignup ? "new-password" : "current-password"}
              required
              minLength={isSignup ? MIN_PASSWORD : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isSignup ? `${MIN_PASSWORD}자 이상` : undefined}
              className="h-11"
            />
          </div>
          {isSignup && (
            <div className="space-y-1.5">
              <Label htmlFor="password2">비밀번호 확인</Label>
              <Input id="password2" type="password" autoComplete="new-password" required value={password2} onChange={(e) => setPassword2(e.target.value)} className="h-11" />
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-3 py-2.5 text-sm text-bad">
            {error}
          </p>
        )}

        <Button type="submit" className="mt-5 h-11 w-full" disabled={pending}>
          {pending ? "확인 중..." : isSignup ? "가입하기" : "로그인"}
        </Button>

        {!isSignup && (
          <>
            <div className="my-5 flex items-center gap-3 text-xs text-ink-3">
              <span className="h-px flex-1 bg-line" />
              또는
              <span className="h-px flex-1 bg-line" />
            </div>
            <Button type="button" variant="outline" className="h-11 w-full" disabled={pending} onClick={requestMagicLink}>
              <Mail strokeWidth={1.75} />
              메일 링크로 로그인
            </Button>
          </>
        )}

        <p className="mt-5 flex items-center justify-center gap-1 text-sm text-ink-3">
          {isSignup ? "이미 계정이 있으신가요?" : "계정이 없으신가요?"}
          <button
            type="button"
            onClick={() => switchView(isSignup ? "password" : "signup")}
            className="inline-flex h-11 items-center px-1 font-semibold text-ink underline-offset-4 transition-transform hover:underline active:scale-[0.98]"
          >
            {isSignup ? "로그인" : "회원가입"}
          </button>
        </p>
      </form>
      <p className="mt-4 text-center text-xs leading-relaxed text-ink-3">초대받은 이메일만 가입할 수 있어요. 데이터는 계정마다 따로 저장돼요.</p>
    </>
  );
}
