"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { KeyRound, Lock, Mail, MailCheck, ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { sendMagicLink, signInWithPassword } from "@/app/login/actions";
import { cn } from "@/lib/utils";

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
  const [mode, setMode] = useState<"password" | "magic">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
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
            <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code> · <code>ALLOWED_EMAILS</code>를 설정하세요.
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

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const res = mode === "password" ? await signInWithPassword(email, password) : await sendMagicLink(email, next);
      if (!res.ok) {
        if (res.error === "not_allowed") setDenied(true);
        else setError(res.message);
        return;
      }
      if (mode === "magic") {
        setSentTo(email.trim());
        toast.success("로그인 링크를 보냈어요");
        return;
      }
      toast.success("로그인했어요");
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
            <span className="font-medium text-ink">{sentTo}</span>로 로그인 링크를 보냈어요. 이 브라우저에서 링크를 눌러야 로그인돼요.
          </p>
          <Button className="mt-6 w-full" variant="outline" onClick={() => setSentTo(null)}>
            다시 보내기
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <Brand />
      <form onSubmit={submit} className="rounded-2xl border border-line bg-surface p-6">
        <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-surface-2 p-1" role="tablist" aria-label="로그인 방식">
          {(
            [
              ["password", "비밀번호", KeyRound],
              ["magic", "메일 링크", Mail],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => {
                setMode(key);
                setError(null);
              }}
              className={cn(
                "flex h-11 items-center justify-center gap-1.5 rounded-lg text-sm font-semibold transition-transform active:scale-[0.98]",
                mode === key ? "border border-line bg-surface text-ink" : "text-ink-3",
              )}
            >
              <Icon strokeWidth={1.75} className="size-4" />
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">이메일</Label>
            <Input id="email" type="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className="h-11" />
          </div>
          {mode === "password" && (
            <div className="space-y-1.5">
              <Label htmlFor="password">비밀번호</Label>
              <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" />
            </div>
          )}
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-xl bg-bad-soft px-3 py-2.5 text-sm text-bad">
            {error}
          </p>
        )}

        <Button type="submit" className="mt-5 w-full" disabled={pending}>
          {mode === "password" ? <Lock strokeWidth={1.75} /> : <Mail strokeWidth={1.75} />}
          {pending ? "확인 중..." : mode === "password" ? "로그인" : "로그인 링크 받기"}
        </Button>
        <p className="mt-4 text-center text-xs leading-relaxed text-ink-3">
          등록된 가족 계정만 들어올 수 있어요.
          {mode === "password" ? " 비밀번호가 없다면 메일 링크로 로그인하세요." : " 처음 로그인하면 계정이 자동으로 만들어져요."}
        </p>
      </form>
    </>
  );
}
