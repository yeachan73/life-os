"use client";

import { DatabaseZap, LogOut, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLife } from "@/lib/store";

/**
 * 저장소를 읽지 못하면(권한 · 네트워크 · 더 새로운 스키마) 앱 대신 안내 화면을 띄운다.
 * 빈 화면에서 무심코 입력한 내용이 실제 공유 문서를 덮어쓰지 않도록 저장도 멈춰 있다.
 */
export function StorageGate({ children }: { children: React.ReactNode }) {
  const { loadError, storageMode } = useLife();
  if (!loadError) return <>{children}</>;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-5 pb-[env(safe-area-inset-bottom)]">
      <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 text-center">
        <div className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-warn-soft text-warn">
          <DatabaseZap strokeWidth={1.75} className="size-6" />
        </div>
        <h1 className="text-lg font-bold text-ink">데이터를 불러오지 못했어요</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-3">{loadError}</p>
        <p className="mt-2 text-[12px] text-ink-3">기존 데이터를 지키기 위해 저장을 멈췄어요.</p>
        <div className="mt-6 grid gap-2">
          <Button onClick={() => window.location.reload()}>
            <RefreshCw strokeWidth={1.75} />
            다시 시도
          </Button>
          {storageMode === "cloud" ? (
            <form action="/auth/signout" method="post">
              <Button type="submit" variant="outline" className="w-full">
                <LogOut strokeWidth={1.75} />
                로그아웃
              </Button>
            </form>
          ) : null}
        </div>
      </div>
    </main>
  );
}
