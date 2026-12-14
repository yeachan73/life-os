"use client";

import { Copy, ExternalLink, Mail } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatSyncedAt } from "@/components/wallet/wallet-import";
import { copyToClipboard } from "@/lib/actions";
import { gmailAppsScript } from "@/lib/mail/apps-script";
import { useLife } from "@/lib/store";

const STEPS = [
  "아래 [스크립트 복사]를 누르고, script.google.com에서 새 프로젝트를 만들어 붙여넣고 저장해요.",
  "왼쪽 톱니(프로젝트 설정) › 스크립트 속성에 GUSEUL_SECRET = 연동 키(단축어와 같은 WALLET_IMPORT_SECRET 값)를 넣어요.",
  "위쪽 함수 목록에서 setup을 고르고 [실행] → 구글 권한을 허용해요. 이후 15분마다 알아서 돌아요.",
  "예전에 메일로 받은 멤버십 패스도 넣으려면 함수 importPasses를 한 번 [실행]해요.",
];

/** 설정 › Gmail 연동: Apps Script 안내 + 최근 처리 시각 */
export function MailSection() {
  const { data, storageMode } = useLife();
  if (storageMode !== "cloud") return null;
  const last = data.mailLog?.[0];

  const copy = async () => {
    const ok = await copyToClipboard(gmailAppsScript(window.location.origin));
    if (ok) toast.success("스크립트를 복사했어요", { description: "script.google.com 새 프로젝트에 붙여넣으세요." });
    else toast.error("복사하지 못했어요");
  };

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-2">
        <Mail strokeWidth={1.75} className="size-4" />
        Gmail 연동
      </h3>
      <p className="text-[13px] leading-relaxed text-ink-3">
        호텔 · 항공 예약은 여행에, 병원 · 모임 예약과 캘린더 초대는 일정에, 멤버십 포인트 안내는 멤버십에 자동으로 넣어요. 본문뿐 아니라 PDF · 사진 첨부(e-티켓 · 바우처 · 여정표)도 읽고, 애플 월렛 멤버십 패스(.pkpass)가 첨부되면 멤버십에 등록해요. 광고 · 소셜 메일은 보내지 않고, 반영한 내용은 홈에서 확인하고 되돌릴 수 있어요.
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-[13px] leading-relaxed text-ink-2">
        {STEPS.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={copy}>
          <Copy strokeWidth={1.75} />
          스크립트 복사
        </Button>
        <Button variant="outline" asChild>
          <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">
            <ExternalLink strokeWidth={1.75} />
            Apps Script 열기
          </a>
        </Button>
      </div>
      <p className="text-[12px] text-ink-3 tabular-nums">{last ? `마지막으로 받은 메일 ${formatSyncedAt(last.at)} · ${last.summary}` : "아직 받은 메일이 없어요."}</p>
    </section>
  );
}
