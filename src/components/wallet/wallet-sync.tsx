"use client";

import { useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatSyncedAt } from "@/components/wallet/wallet-import";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { WalletRefreshResponse } from "@/lib/wallet/card";
import { DEFAULT_WALLET_SYNC, intervalInfo, nextSyncAt, SYNC_INTERVALS } from "@/lib/wallet/schedule";
import type { RewardProgram } from "@/types";

/**
 * [지금 갱신] — 애플 월렛 패스를 각 회사 서버에서 바로 다시 받아 등급 · 포인트를 고친다.
 * walletKey를 주면 그 멤버십 하나, 없으면 모든 멤버십을 한꺼번에(같은 시각으로).
 */
export function useWalletRefresh() {
  const { data, storageMode, applyWalletRefresh } = useLife();
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh(walletKey?: string) {
    if (busy) return;
    if (storageMode !== "cloud") {
      toast.error("자동 갱신은 클라우드(로그인) 모드에서만 돼요.");
      return;
    }
    setBusy(walletKey ?? "all");
    try {
      const res = await fetch("/api/wallet/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(walletKey ? { walletKey } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<WalletRefreshResponse> & { error?: string };
      if (!res.ok || !json.results || !json.now) {
        toast.error(json.error ?? "갱신하지 못했어요. 잠시 뒤 다시 시도해주세요.");
        return;
      }
      const results = json.results.filter((r) => data.rewards.some((x) => x.walletKey === r.walletKey));
      if (results.length === 0) {
        toast.message("자동 갱신할 패스가 없어요", { description: "애플 월렛 .pkpass로 연동한 멤버십만 갱신할 수 있어요. 카드 이미지는 다시 올려주세요." });
        return;
      }
      applyWalletRefresh({ now: json.now, results }, !walletKey);
      const name = (key: string) => data.rewards.find((x) => x.walletKey === key)?.name ?? "멤버십";
      const changed = results.filter((r) => r.status === "updated").length;
      const failed = results.filter((r) => r.status === "error");
      const title = walletKey ? `${name(walletKey)} 갱신` : `멤버십 ${results.length}개 갱신`;
      const parts = [changed ? `새 정보 반영 ${changed}` : null, results.length - changed - failed.length ? `변동 없음 ${results.length - changed - failed.length}` : null];
      if (failed.length === results.length) {
        toast.error(`${title} 실패`, { description: "패스 서버가 응답하지 않았어요. 잠시 뒤 다시 시도해주세요." });
      } else if (failed.length) {
        toast.warning(`${title} — 일부 실패`, { description: [parts.filter(Boolean).join(" · "), `실패: ${failed.map((f) => name(f.walletKey)).join(", ")}`].join("\n") });
      } else {
        toast.success(`${title} 완료`, { description: parts.filter(Boolean).join(" · ") });
      }
    } catch {
      toast.error("갱신하지 못했어요. 네트워크를 확인해주세요.");
    } finally {
      setBusy(null);
    }
  }

  return { busy, refresh };
}

/** "12/11 06:00" · "내일 06:00" */
function formatNext(d: Date): string {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === new Date().toDateString()) return `오늘 ${hm}`;
  if (d.toDateString() === tomorrow.toDateString()) return `내일 ${hm}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/** 타일 아래 한 줄: "매일 갱신 · 오늘 06:00" / "이미지 연동 · 12/8 20:17" */
export function syncLabel(rp: RewardProgram, interval = DEFAULT_WALLET_SYNC.interval): string | null {
  if (!rp.lastSyncedAt) return null;
  const when = formatSyncedAt(rp.lastSyncedAt);
  if (rp.walletKey) return `${intervalInfo(interval).tile} · ${when}`;
  return `${rp.syncSource === "image" ? "이미지 연동" : "연동"} · ${when}`;
}

/**
 * 멤버십 갱신 — 모든 멤버십 공통 주기(매일 · 3일 · 매주 · 수동) + [지금 갱신].
 * 패스로 연동한(자동 갱신되는) 멤버십이 있을 때만 보인다.
 */
export function WalletSyncPanel({ list }: { list: RewardProgram[] }) {
  const { data, setWalletSyncInterval } = useLife();
  const { busy, refresh } = useWalletRefresh();
  const setting = data.walletSync ?? DEFAULT_WALLET_SYNC;
  const linked = list.filter((r) => r.walletKey);
  if (linked.length === 0) return null;

  const imageOnly = list.filter((r) => !r.walletKey && r.syncSource === "image").length;
  // 공간 전체 마지막 갱신 — 예전 데이터(lastRunAt 없음)는 패스 멤버십 중 가장 오래된 동기화 시각
  const last = setting.lastRunAt ?? linked.map((r) => r.lastSyncedAt).filter((x): x is string => !!x).sort()[0];
  const next = nextSyncAt(setting, new Date());

  return (
    <div className="mt-3 rounded-xl bg-surface-2 p-3">
      <div className="flex items-center gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-ink-2 shadow-soft-sm">
          <RefreshCw strokeWidth={1.75} className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">
            멤버십 갱신 <span className="font-medium text-ink-3 tabular-nums">{linked.length}개</span>
          </span>
          <span className="block text-[12px] leading-snug text-ink-3 tabular-nums">{last ? `마지막 ${formatSyncedAt(last)}` : "아직 갱신 전"}</span>
          <span className="block text-[12px] leading-snug text-ink-3 tabular-nums">{next ? `다음 ${formatNext(next)}` : "자동 갱신 꺼짐 · 수동"}</span>
        </span>
        <Button type="button" variant="outline" className="min-h-11 shrink-0" disabled={!!busy} onClick={() => void refresh()}>
          {busy === "all" ? <Loader2 strokeWidth={1.75} className="animate-spin" /> : <RefreshCw strokeWidth={1.75} />}
          {busy === "all" ? "갱신 중" : "지금 갱신"}
        </Button>
      </div>
      <div role="radiogroup" aria-label="모든 멤버십 갱신 주기" className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-surface p-1 shadow-soft-sm">
        {SYNC_INTERVALS.map((o) => {
          const active = o.value === setting.interval;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => {
                if (active) return;
                setWalletSyncInterval(o.value);
                const n = nextSyncAt({ ...setting, interval: o.value }, new Date());
                toast.success(`갱신 주기: ${o.tile.replace(" 갱신", "")}`, {
                  description: n ? `모든 멤버십을 함께 갱신해요 · 다음 ${formatNext(n)}` : "자동 갱신을 멈췄어요. [지금 갱신]으로 원할 때 갱신하세요.",
                });
              }}
              className={cn(
                "h-11 rounded-lg text-[14px] font-medium transition-[transform,background-color,color] active:scale-[0.98]",
                active ? "bg-gradient-brand text-white shadow-brand" : "text-ink-2 hover:bg-surface-2",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-[12px] text-ink-3">
        모든 멤버십이 같은 주기로 06:00에 함께 갱신돼요.
        {imageOnly ? ` 이미지로 연동한 ${imageOnly}개는 카드 이미지를 다시 올리면 갱신돼요.` : ""}
      </p>
    </div>
  );
}
