"use client";

import { useEffect, useState } from "react";
import { KeyRound, LogOut, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { useLife } from "@/lib/store";

const MIN_PASSWORD = 8;

/** Supabase updateUser 오류를 안내 문구로 */
function passwordErrorMessage(code: string | undefined, raw: string): string {
  const hint: Record<string, string> = {
    same_password: "지금 쓰는 비밀번호와 같아요. 다른 비밀번호로 정해주세요.",
    weak_password: "비밀번호가 너무 약해요. 더 길게, 영문 · 숫자를 섞어 만들어주세요.",
    reauthentication_needed: "보안을 위해 다시 로그인한 직후에만 바꿀 수 있어요. 로그아웃 후 다시 로그인해 시도해주세요.",
    session_not_found: "로그인이 만료됐어요. 다시 로그인해주세요.",
  };
  return (code && hint[code]) || `비밀번호를 저장하지 못했어요. (${code ?? "error"}: ${raw})`;
}

/** 비밀번호 만들기 · 바꾸기 — 메일 링크로만 가입한 계정도 여기서 비밀번호를 정하면 비밀번호 로그인이 된다 */
function PasswordForm() {
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setOpen(false);
    setPw("");
    setPw2("");
    setError(null);
  };

  if (!open) {
    return (
      <Button variant="outline" className="h-11 w-full justify-start" onClick={() => setOpen(true)}>
        <KeyRound strokeWidth={1.75} />
        비밀번호 만들기 · 바꾸기
      </Button>
    );
  }

  return (
    <form
      className="space-y-3 rounded-xl border border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (pw.length < MIN_PASSWORD) return setError(`비밀번호는 ${MIN_PASSWORD}자 이상으로 정해주세요.`);
        if (pw !== pw2) return setError("비밀번호 확인이 일치하지 않아요.");
        const sb = getSupabaseBrowser();
        if (!sb) return setError("Supabase가 설정되지 않았어요.");
        setSaving(true);
        const { error: err } = await sb.auth.updateUser({ password: pw });
        setSaving(false);
        if (err) return setError(passwordErrorMessage(err.code, err.message));
        toast.success("비밀번호를 저장했어요. 다음부터 비밀번호로 로그인할 수 있어요.");
        reset();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor="new-password">새 비밀번호</Label>
        <Input id="new-password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} required value={pw} onChange={(e) => setPw(e.target.value)} placeholder={`${MIN_PASSWORD}자 이상`} className="h-11" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="new-password2">비밀번호 확인</Label>
        <Input id="new-password2" type="password" autoComplete="new-password" required value={pw2} onChange={(e) => setPw2(e.target.value)} className="h-11" />
      </div>
      {error && (
        <p role="alert" className="rounded-xl bg-bad-soft px-3 py-2.5 text-[13px] text-bad">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className="h-11" onClick={reset} disabled={saving}>
          취소
        </Button>
        <Button type="submit" className="h-11" disabled={saving}>
          {saving ? "저장 중..." : "저장"}
        </Button>
      </div>
    </form>
  );
}

/** 클라우드 모드에서만: 로그인 계정 표시 + 비밀번호 설정 + 로그아웃 (대기 중인 저장을 먼저 보낸 뒤 세션 종료) */
export function AccountSection() {
  const { storageMode, flushSaves } = useLife();
  const [email, setEmail] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const sb = getSupabaseBrowser();
    if (!sb) return;
    let alive = true;
    void sb.auth.getUser().then(({ data }) => {
      if (alive) setEmail(data.user?.email ?? null);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (storageMode !== "cloud") return null;

  return (
    <section className="space-y-2">
      <h3 className="text-[13px] font-semibold text-ink-2">계정</h3>
      <form
        action="/auth/signout"
        method="post"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setLeaving(true);
          await flushSaves();
          // 계정마다 데이터가 다르므로 이 기기에 남은 AI 분석 캐시를 지운다 (다음에 로그인한 사람에게 보이지 않게)
          try {
            window.localStorage.removeItem("life-os:curate:v1");
          } catch {
            // 저장소 접근이 막힌 브라우저 — 무시
          }
          form.submit();
        }}
        className="flex items-center gap-3 rounded-xl border border-line p-3"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-3">
          <UserRound strokeWidth={1.75} className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-semibold text-ink">{email ?? "로그인됨"}</span>
          <span className="block text-[12px] text-ink-3">클라우드에 저장돼요</span>
        </span>
        <Button type="submit" variant="outline" size="sm" disabled={leaving}>
          <LogOut strokeWidth={1.75} />
          {leaving ? "저장 중..." : "로그아웃"}
        </Button>
      </form>
      <PasswordForm />
    </section>
  );
}
