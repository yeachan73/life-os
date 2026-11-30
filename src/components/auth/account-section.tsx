"use client";

import { useEffect, useState } from "react";
import { LogOut, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { useLife } from "@/lib/store";

/** 클라우드 모드에서만: 로그인 계정 표시 + 로그아웃 (대기 중인 저장을 먼저 보낸 뒤 세션 종료) */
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
      <h3 className="text-sm font-semibold text-ink-2">계정</h3>
      <form
        action="/auth/signout"
        method="post"
        onSubmit={async (e) => {
          e.preventDefault();
          const form = e.currentTarget;
          setLeaving(true);
          await flushSaves();
          form.submit();
        }}
        className="flex items-center gap-3 rounded-xl border border-line p-3"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-3">
          <UserRound strokeWidth={1.75} className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold text-ink">{email ?? "로그인됨"}</span>
          <span className="block text-[12px] text-ink-3">가족 공유 저장소에 연결돼 있어요</span>
        </span>
        <Button type="submit" variant="outline" size="sm" disabled={leaving}>
          <LogOut strokeWidth={1.75} />
          {leaving ? "저장 중..." : "로그아웃"}
        </Button>
      </form>
    </section>
  );
}
