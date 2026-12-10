"use client";

import { useRef, useState } from "react";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { downscaleImage } from "@/lib/image";
import { useLife } from "@/lib/store";
import { uid } from "@/lib/utils";
import { applyWalletCard, type WalletImportResponse } from "@/lib/wallet/card";
import { intervalInfo } from "@/lib/wallet/schedule";

/** 서버 본문 한도(4.5MB) 안쪽으로 — 큰 사진은 줄여서 보낸다 (QR이 읽힐 만큼은 남긴다) */
const MAX_UPLOAD = 3_800_000;

async function prepare(file: File): Promise<Blob> {
  const isPass = /\.pkpass$/i.test(file.name) || file.type === "application/vnd.apple.pkpass";
  if (isPass || file.size <= MAX_UPLOAD) return file;
  const { data } = await downscaleImage(file, { maxSide: 2000, quality: 0.9, maxB64: Math.floor((MAX_UPLOAD * 4) / 3) });
  return new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/jpeg" });
}

/** "오늘 06:00" · "12/8 06:00" */
export function formatSyncedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return d.toDateString() === now.toDateString() ? `오늘 ${hm}` : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/**
 * [+ 패스 · 카드 이미지 연동] — 애플 월렛 .pkpass, QR이 있는 멤버십 카드 사진, 앱 스크린샷.
 * 서버(/api/wallet/import)가 읽은 결과를 기존 멤버십에 합치거나(같은 브랜드 · 회원번호) 새로 추가한다.
 */
export function WalletImportButton({ lastSyncedAt }: { lastSyncedAt?: string }) {
  const { data, upsert } = useLife();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(file: File) {
    setBusy(true);
    try {
      const form = new FormData();
      form.append("file", await prepare(file), file.name);
      const res = await fetch("/api/wallet/import", { method: "POST", body: form });
      const json = (await res.json().catch(() => ({}))) as Partial<WalletImportResponse> & { error?: string };
      if (!res.ok || !json.card) {
        toast.error(json.error ?? "연동하지 못했어요. 잠시 뒤 다시 시도해주세요.");
        return;
      }
      // 서버에 자동 갱신 정보가 저장되지 않았으면(로컬 모드 등) 월렛 키를 남기지 않는다 → 타일에 '자동 갱신'이 뜨지 않게
      const card = json.autoSync ? json.card : { ...json.card, walletKey: undefined };
      const { reward, created } = applyWalletCard(data.rewards, card, { now: new Date().toISOString(), newId: uid });
      upsert("rewards", reward);
      const extra = [
        created ? "새 멤버십으로 추가" : null,
        json.autoSync ? `${intervalInfo(data.walletSync?.interval ?? "daily").tile} (모든 멤버십 공통)` : null,
        reward.qrPayload ? "카드를 누르면 QR" : null,
      ].filter(Boolean);
      toast.success(`${json.summary} 연동 완료!`, { description: [extra.join(" · "), json.note].filter(Boolean).join("\n") || undefined });
    } catch {
      toast.error("연동하지 못했어요. 네트워크를 확인해주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <input
        ref={input}
        type="file"
        className="hidden"
        // accept를 두지 않는다: iOS Safari는 accept에 .pkpass가 있어도 파일 앱에서 .pkpass를 회색(선택 불가)으로 막는다.
        // 종류는 아래와 서버(파일 앞부분 바이트)에서 확인한다.
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          if (!/\.(pkpass|png|jpe?g|webp|heic|heif)$/i.test(f.name) && !f.type.startsWith("image/") && f.type !== "application/vnd.apple.pkpass") {
            toast.error("애플 월렛 .pkpass 파일이나 카드 이미지(PNG · JPG · WEBP · HEIC)를 골라주세요.");
            return;
          }
          void upload(f);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-dashed border-line px-4 py-2.5 text-left transition-transform hover:border-ink-3/40 active:scale-[0.98] disabled:opacity-60"
      >
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-ink-2">
          {busy ? <Loader2 strokeWidth={1.75} className="size-4 animate-spin" /> : <Plus strokeWidth={1.75} className="size-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-ink">{busy ? "읽는 중…" : "패스 · 카드 이미지 연동"}</span>
          <span className="block text-[12px] text-ink-3">애플 월렛 .pkpass · QR 카드 사진 · 앱 스크린샷</span>
        </span>
        {lastSyncedAt ? (
          <span className="shrink-0 text-right text-[12px] leading-tight text-ink-3 tabular-nums">
            마지막 동기화
            <br />
            {formatSyncedAt(lastSyncedAt)}
          </span>
        ) : null}
      </button>
    </div>
  );
}
