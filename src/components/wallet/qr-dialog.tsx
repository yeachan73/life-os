"use client";

import { useEffect, useState } from "react";
import { Loader2, Pencil, RefreshCw } from "lucide-react";
import QRCode from "qrcode";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatSyncedAt } from "@/components/wallet/wallet-import";
import { useWalletRefresh } from "@/components/wallet/wallet-sync";
import { useLife } from "@/lib/store";
import type { RewardProgram } from "@/types";

/** 월렛 바코드 형식 중 QR로 그려도 되는 것 (형식이 없으면 QR로 본다) */
const isQr = (format?: string) => !format || /qr/i.test(format);

function QrImage({ payload }: { payload: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    // 체크인 스캐너가 쉽게 읽도록: 오류 정정 M · 여백(quiet zone) 4칸 · 순흑/순백
    QRCode.toString(payload, { type: "svg", errorCorrectionLevel: "M", margin: 4, color: { dark: "#000000", light: "#ffffff" } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(""));
    return () => {
      alive = false;
    };
  }, [payload]);
  if (svg === null) return <div className="aspect-square w-full animate-pulse rounded-xl bg-surface-2" />;
  if (!svg) return <p className="py-10 text-center text-[13px] text-ink-3">QR을 그리지 못했어요.</p>;
  return <div role="img" aria-label="체크인 QR 코드" className="aspect-square w-full [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** 멤버십 카드를 누르면 — 체크인 데스크에 보여줄 QR */
export function MembershipQrDialog({ reward: picked, onClose, onEdit }: { reward: RewardProgram | null; onClose: () => void; onEdit: (r: RewardProgram) => void }) {
  const { data } = useLife();
  const { busy, refresh } = useWalletRefresh();
  // 창이 열린 채 갱신되면 새 값을 보여주도록 스토어의 최신 항목을 쓴다
  const reward = picked ? (data.rewards.find((r) => r.id === picked.id) ?? picked) : null;
  return (
    <Dialog open={!!reward} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{reward?.name}</DialogTitle>
          <DialogDescription>
            {[reward?.tier, reward?.memberName].filter(Boolean).join(" · ") || "멤버십 QR"}
          </DialogDescription>
        </DialogHeader>
        {reward?.qrPayload ? (
          <div className="space-y-3">
            {isQr(reward.qrFormat) ? (
              // 다크 모드에서도 스캐너가 읽도록 항상 흰 바탕
              <div className="mx-auto w-full max-w-[18rem] rounded-2xl bg-white p-2 shadow-soft-sm">
                <QrImage payload={reward.qrPayload} />
              </div>
            ) : (
              <p className="rounded-xl bg-surface-2 p-3 text-[13px] text-ink-2">
                이 패스의 바코드는 QR이 아니에요 ({reward.qrFormat?.replace("PKBarcodeFormat", "")}). 체크인 때는 애플 월렛에서 보여주세요.
              </p>
            )}
            {reward.memberNumber ? (
              <p className="text-center text-[15px] font-semibold tracking-wider text-ink tabular-nums">{reward.memberNumber}</p>
            ) : null}
            <p className="text-center text-[12px] text-ink-3">화면 밝기를 올리면 더 잘 읽혀요</p>
            {reward.walletKey ? (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => void refresh(reward.walletKey)}
                className="mx-auto flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-3 text-[13px] text-ink-3 tabular-nums transition-transform hover:text-ink-2 active:scale-[0.98] disabled:opacity-60"
              >
                {busy ? <Loader2 strokeWidth={1.75} className="size-3.5 animate-spin" /> : <RefreshCw strokeWidth={1.75} className="size-3.5" />}
                {busy ? "갱신 중…" : `${reward.lastSyncedAt ? `마지막 동기화 ${formatSyncedAt(reward.lastSyncedAt)} · ` : ""}지금 갱신`}
              </button>
            ) : reward.lastSyncedAt ? (
              <p className="flex items-center justify-center gap-1 text-[12px] text-ink-3 tabular-nums">
                <RefreshCw strokeWidth={1.75} className="size-3" />
                마지막 동기화 {formatSyncedAt(reward.lastSyncedAt)}
              </p>
            ) : null}
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => reward && onEdit(reward)}>
            <Pencil strokeWidth={1.75} />
            정보 수정
          </Button>
          <Button type="button" onClick={onClose}>
            닫기
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
