"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, DoorOpen, RefreshCw, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { getSupabaseBrowser } from "@/lib/supabase/client";
import { useLife } from "@/lib/store";

interface HouseholdInfo {
  id: string;
  name: string;
  invite_code: string;
  role: "owner" | "member";
  members: { email: string; role: "owner" | "member"; is_me: boolean }[];
}

/** DB 함수가 raise 한 코드를 안내 문구로 */
function rpcMessage(message: string): string {
  if (message.includes("invalid_code")) return "초대 코드를 찾지 못했어요. 코드를 다시 확인해주세요.";
  if (message.includes("not_allowed")) return "가입이 허용되지 않은 계정이에요.";
  if (message.includes("sole_member")) return "혼자 쓰는 공간에서는 나갈 수 없어요.";
  if (message.includes("not_owner")) return "공간을 만든 사람만 할 수 있어요.";
  return `처리하지 못했어요. (${message})`;
}

/**
 * 클라우드 모드: 내 공간(household) — 멤버 · 초대 코드 · 다른 공간 합류 · 나가기.
 * 공간이 바뀌면 다른 문서를 읽어야 하므로 대기 중인 저장을 먼저 보내고 새로고침한다.
 */
export function HouseholdSection() {
  const { storageMode, flushSaves } = useLife();
  const [info, setInfo] = useState<HouseholdInfo | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [code, setCode] = useState("");
  const [confirmJoin, setConfirmJoin] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const sb = getSupabaseBrowser();
    if (!sb) return;
    const { data, error: err } = await sb.rpc("household_info");
    if (err || !data) {
      setLoadFailed(true);
      return;
    }
    setLoadFailed(false);
    setInfo(data as HouseholdInfo);
  }, []);

  useEffect(() => {
    if (storageMode !== "cloud") return;
    let alive = true;
    const sb = getSupabaseBrowser();
    if (!sb) return;
    void sb.rpc("household_info").then(({ data, error: err }) => {
      if (!alive) return;
      if (err || !data) setLoadFailed(true);
      else setInfo(data as HouseholdInfo);
    });
    return () => {
      alive = false;
    };
  }, [storageMode]);

  if (storageMode !== "cloud") return null;

  /** 공간이 바뀌는 작업: 저장을 먼저 보내고, 성공하면 새 공간의 데이터로 다시 연다 */
  const switchSpace = async (fn: string, args?: Record<string, unknown>, done?: string) => {
    const sb = getSupabaseBrowser();
    if (!sb) return;
    setError(null);
    setBusy(true);
    await flushSaves();
    const { error: err } = await sb.rpc(fn, args);
    if (err) {
      setBusy(false);
      if (err.message.includes("has_data")) {
        setConfirmJoin(true);
        return;
      }
      setError(rpcMessage(err.message));
      return;
    }
    toast.success(done ?? "공간을 바꿨어요");
    window.location.reload();
  };

  const copyCode = async () => {
    if (!info) return;
    try {
      await navigator.clipboard.writeText(info.invite_code);
      toast.success("초대 코드를 복사했어요");
    } catch {
      toast.error("복사하지 못했어요. 코드를 직접 알려주세요.");
    }
  };

  const regenerate = async () => {
    const sb = getSupabaseBrowser();
    if (!sb) return;
    setBusy(true);
    const { data, error: err } = await sb.rpc("regenerate_invite_code");
    setBusy(false);
    if (err) return setError(rpcMessage(err.message));
    setInfo(data as HouseholdInfo);
    toast.success("새 초대 코드를 만들었어요. 예전 코드는 더 이상 쓸 수 없어요.");
  };

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
        <Users strokeWidth={1.75} className="size-4" />
        함께 쓰는 사람
      </h3>

      {!info ? (
        loadFailed ? (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-line p-3 text-[13px] text-ink-3">
            공간 정보를 불러오지 못했어요.
            <Button variant="outline" size="sm" onClick={() => void load()}>
              다시 시도
            </Button>
          </div>
        ) : (
          <Skeleton className="h-28 w-full rounded-xl" />
        )
      ) : (
        <div className="space-y-3 rounded-xl border border-line p-3">
          <p className="text-[13px] leading-relaxed text-ink-3">
            데이터는 이 공간 안에서만 보여요. 배우자 · 가족에게 초대 코드를 알려주면 같은 데이터를 함께 쓸 수 있어요.
          </p>

          <ul className="divide-y divide-line">
            {info.members.map((m) => (
              <li key={m.email} className="flex min-h-11 items-center gap-2 py-2">
                <span className="min-w-0 flex-1 truncate text-[13px] text-ink">{m.email}</span>
                {m.is_me && <Badge variant="secondary">나</Badge>}
                <Badge variant="outline">{m.role === "owner" ? "만든 사람" : "멤버"}</Badge>
              </li>
            ))}
          </ul>

          <div className="space-y-1.5">
            <span className="text-[12px] font-medium text-ink-3">초대 코드</span>
            <div className="flex items-center gap-2">
              <span className="flex h-11 min-w-0 flex-1 items-center truncate rounded-xl bg-surface-2 px-3 font-mono text-[14px] font-semibold tracking-[0.2em] text-ink tabular-nums">
                {info.invite_code}
              </span>
              <Button variant="outline" className="h-11" onClick={() => void copyCode()}>
                <Copy strokeWidth={1.75} />
                복사
              </Button>
              {info.role === "owner" && (
                <Button variant="outline" className="h-11" aria-label="초대 코드 새로 만들기" disabled={busy} onClick={() => void regenerate()}>
                  <RefreshCw strokeWidth={1.75} />
                </Button>
              )}
            </div>
            <p className="text-[12px] text-ink-3">상대방 이메일도 가입 허용 목록에 있어야 합류할 수 있어요.</p>
          </div>
        </div>
      )}

      <form
        className="space-y-2 rounded-xl border border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!code.trim()) return setError("초대 코드를 입력해주세요.");
          void switchSpace("join_household", { p_code: code.trim(), p_force: confirmJoin }, "공간에 합류했어요");
        }}
      >
        <Label htmlFor="invite-code">초대 코드로 다른 공간에 합류</Label>
        <div className="flex gap-2">
          <Input
            id="invite-code"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setConfirmJoin(false);
            }}
            placeholder="예: 3F9A1C2B"
            autoComplete="off"
            maxLength={12}
            className="h-11 flex-1 font-mono tracking-widest"
          />
          <Button type="submit" className="h-11" variant={confirmJoin ? "destructive" : "default"} disabled={busy}>
            <UserPlus strokeWidth={1.75} />
            {confirmJoin ? "삭제하고 합류" : "합류"}
          </Button>
        </div>
        {confirmJoin && (
          <p role="alert" className="rounded-xl bg-warn-soft px-3 py-2.5 text-[13px] text-warn">
            지금 공간에는 나만 있고 데이터가 있어요. 합류하면 이 데이터는 삭제돼요. 필요하면 먼저 아래 &lsquo;데이터 › 백업 내보내기&rsquo;를 해두세요.
          </p>
        )}
      </form>

      {info && info.members.length > 1 && (
        <div className="space-y-2">
          {confirmLeave ? (
            <div className="space-y-2 rounded-xl border border-line p-3">
              <p className="text-[13px] text-ink-2">이 공간에서 나가면 데이터가 빈 새 공간으로 옮겨가요. 이 공간의 데이터는 남은 사람에게 그대로 남아요.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" className="h-11" disabled={busy} onClick={() => setConfirmLeave(false)}>
                  취소
                </Button>
                <Button variant="destructive" className="h-11" disabled={busy} onClick={() => void switchSpace("leave_household", undefined, "공간에서 나왔어요")}>
                  나가기
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="outline" className="h-11 w-full justify-start" onClick={() => setConfirmLeave(true)}>
              <DoorOpen strokeWidth={1.75} />이 공간에서 나가기
            </Button>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="rounded-xl bg-bad-soft px-3 py-2.5 text-[13px] text-bad">
          {error}
        </p>
      )}
    </section>
  );
}
