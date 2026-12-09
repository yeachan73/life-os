"use client";

import { useState } from "react";
import { Check, Mail, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardTitle } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DraftList, draftIssue, toDraft, useApplyDrafts, type Draft } from "@/components/action-drafts";
import { formatSyncedAt } from "@/components/wallet/wallet-import";
import { linkBatchParents } from "@/lib/ai/generic-actions";
import { addDays } from "@/lib/date";
import { sanitizeActions } from "@/lib/ingest";
import { useLife } from "@/lib/store";
import type { MailLogEntry } from "@/types";

/** 홈에 보이는 기간 */
const SHOW_DAYS = 7;

/** "Hilton <reservations@hilton.com>" → "Hilton" */
const sender = (from: string) => from.replace(/<[^>]*>/g, "").replace(/"/g, "").trim() || from;

/**
 * 홈 › 메일에서 가져온 소식 — Gmail 연동(/api/mail/ingest)이 반영한 내용.
 * 자동 반영된 건 [확인] · [되돌리기], 대상을 못 찾은 건 [확인하고 넣기]로 직접 고친다.
 */
export function MailFeed() {
  const { data, today, setMailStatus, undoMailEntry } = useLife();
  const [review, setReview] = useState<MailLogEntry | null>(null);
  const since = addDays(today, -SHOW_DAYS);
  const items = (data.mailLog ?? []).filter((m) => (m.status === "applied" || m.status === "review") && m.at.slice(0, 10) >= since);
  if (!items.length) return null;

  const undo = (m: MailLogEntry) => {
    if (!undoMailEntry(m.id)) return;
    toast("메일로 넣은 내용을 되돌렸어요", { description: m.summary });
  };

  return (
    <Card>
      <CardTitle
        icon={Mail}
        title="메일에서 가져온 소식"
        meta={`${items.length}건`}
        action={
          items.length > 1 ? (
            <Button variant="ghost" size="sm" className="text-ink-3" onClick={() => items.filter((m) => m.status === "applied").forEach((m) => setMailStatus(m.id, "done"))}>
              모두 확인
            </Button>
          ) : null
        }
      />
      <ul className="divide-y divide-line">
        {items.map((m) => (
          <li key={m.id} className="py-3 first:pt-0 last:pb-0">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[14px] font-semibold break-keep text-ink">{m.summary}</p>
                <p className="mt-0.5 truncate text-[12px] text-ink-3 tabular-nums">
                  {sender(m.from)} · {formatSyncedAt(m.at)}
                </p>
              </div>
              {m.status === "review" ? <span className="shrink-0 rounded-md bg-warn-soft px-2 py-0.5 text-[12px] font-medium text-warn">확인 필요</span> : null}
            </div>
            {m.lines.length ? (
              <ul className="mt-1.5 space-y-0.5 text-[13px] text-ink-2">
                {m.lines.slice(0, 4).map((line, i) => (
                  <li key={i} className="flex gap-1.5">
                    <Check strokeWidth={1.75} className="mt-0.5 size-3.5 shrink-0 text-good" />
                    <span className="min-w-0 break-keep">{line}</span>
                  </li>
                ))}
                {m.lines.length > 4 ? <li className="pl-5 text-ink-3 tabular-nums">외 {m.lines.length - 4}건</li> : null}
              </ul>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              {m.status === "review" ? (
                <Button size="sm" onClick={() => setReview(m)}>
                  확인하고 넣기
                </Button>
              ) : null}
              <Button size="sm" variant="outline" onClick={() => setMailStatus(m.id, "done")}>
                {m.status === "review" ? "넘기기" : "확인"}
              </Button>
              {m.undo?.length ? (
                <Button size="sm" variant="ghost" className="text-ink-3" onClick={() => undo(m)}>
                  <Undo2 strokeWidth={1.75} />
                  되돌리기
                </Button>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {review ? <ReviewDialog entry={review} onClose={() => setReview(null)} /> : null}
    </Card>
  );
}

/** 자동으로 못 넣은 액션을 AI 비서와 같은 카드로 고쳐서 넣는다 */
function ReviewDialog({ entry, onClose }: { entry: MailLogEntry; onClose: () => void }) {
  const { data, today, setMailStatus } = useLife();
  const apply = useApplyDrafts();
  const [drafts, setDrafts] = useState<Draft[]>(() => linkBatchParents(sanitizeActions(entry.pending ?? [], today).map((a) => toDraft(a, data, today))));
  const included = drafts.filter((d) => d.include);
  const canApply = included.length > 0 && included.every((d) => !draftIssue(d, data, today));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="break-keep">{entry.summary}</DialogTitle>
          <DialogDescription>넣을 곳을 찾지 못한 내용이에요. 대상을 고르거나 고친 뒤 넣어주세요.</DialogDescription>
        </DialogHeader>
        {drafts.length ? <DraftList drafts={drafts} onChange={setDrafts} /> : <p className="text-[13px] text-ink-3">넣을 내용이 없어요.</p>}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={onClose}>
            닫기
          </Button>
          <Button
            disabled={!canApply}
            onClick={() => {
              apply(included);
              setMailStatus(entry.id, "done");
              onClose();
            }}
          >
            <Check strokeWidth={1.75} />
            <span className="tabular-nums">넣기 ({included.length}건)</span>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
