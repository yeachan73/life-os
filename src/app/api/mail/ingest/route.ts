import { envModel, isGeminiConfigured } from "@/lib/ai/gemini-core";
import { resolveModel } from "@/lib/ai/models";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { applyMailActions } from "@/lib/mail/apply";
import { extractMail, type MailExtract, type MailFile } from "@/lib/mail/extract";
import { bearerSecret } from "@/lib/wallet/auth";
import { applyWalletCard, summarizeCard, type WalletCard } from "@/lib/wallet/card";
import { anonClient, DocError, editDoc, saveWalletLink } from "@/lib/wallet/db";
import { parsePkpass, sniff, type WalletLink } from "@/lib/wallet/pkpass";
import { uid } from "@/lib/utils";
import type { AppData, MailLogEntry } from "@/types";

export const maxDuration = 120;

const MAX_BYTES = 4_400_000;
const MAX_LOG = 40;
/** 되돌리기 정보는 2주만 둔다 (문서 크기) */
const UNDO_DAYS = 14;

/** 한국 시간 기준 오늘 */
const kstToday = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** AI가 읽을 수 있는 첨부인지 — 이름 · 형식 표시는 믿지 않고 파일 앞부분으로 판단 */
function fileKind(bytes: Uint8Array): string | undefined {
  if (Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-")) return "application/pdf";
  const t = sniff(bytes);
  return t === "png" || t === "jpeg" || t === "webp" || t === "heic" ? `image/${t}` : undefined;
}

export interface MailIngestResponse {
  status: "applied" | "review" | "skipped" | "duplicate";
  summary: string;
  lines: string[];
}

/**
 * POST /api/mail/ingest — Gmail 메일 한 통을 받아 앱에 반영한다 (Google Apps Script가 부른다).
 * 인증: Authorization: Bearer WALLET_IMPORT_SECRET (단축어와 같은 값, 같은 공간 wallet_import_household에 저장)
 * body: { id, from, subject, date?, body, attachments?: [{ name, mimeType, data(base64) }] }
 *
 * 1) Gemini가 예약 · 일정 · 멤버십 메일을 범용 액션으로 바꾼다 (광고 · 인증번호 등은 skipped)
 * 2) 서버가 바로 문서에 반영 (lib/mail/apply — 여행은 날짜로 찾아 넣고, 같은 예약은 고친다)
 * 3) mailLog에 기록 — 앱 홈의 '메일에서 가져온 소식'에서 확인 · 되돌리기
 * body.attachments: PDF · 사진(e-티켓 · 바우처 · 여정표)은 Gemini가 본문과 함께 읽는다.
 * 첨부한 애플 월렛 멤버십 패스(.pkpass)는 멤버십 등급 · 포인트에 반영하고 자동 갱신에 등록한다.
 */
export async function POST(request: Request) {
  const secret = bearerSecret(request);
  if (secret === null || secret === "bad") return Response.json({ error: "연동 키가 맞지 않아요" }, { status: 401 });
  if (!isSupabaseConfigured()) return Response.json({ error: "서버에 Supabase 설정이 없어요" }, { status: 503 });
  if (!isGeminiConfigured()) return Response.json({ error: "서버에 GEMINI_API_KEY가 없어요" }, { status: 503 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return Response.json({ error: "메일이 너무 커요" }, { status: 413 });

  let b: Record<string, unknown>;
  try {
    b = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const mail = {
    id: str(b.id, 120),
    from: str(b.from, 200),
    subject: str(b.subject, 300),
    date: str(b.date, 40) || undefined,
    body: str(b.body, 60_000),
  };
  if (!mail.id || (!mail.body && !mail.subject)) return Response.json({ error: "메일 id와 본문이 필요해요" }, { status: 400 });

  // 첨부: PDF · 사진은 AI가 읽고, 멤버십 패스는 멤버십에 (탑승권 · 입장권 패스는 메일 본문으로 충분하다)
  const passes: { card: WalletCard; link?: WalletLink }[] = [];
  const files: MailFile[] = [];
  for (const att of Array.isArray(b.attachments) ? (b.attachments as Record<string, unknown>[]).slice(0, 6) : []) {
    if (typeof att?.data !== "string") continue;
    const bytes = new Uint8Array(Buffer.from(att.data, "base64"));
    const kind = fileKind(bytes);
    if (kind) {
      files.push({ name: str(att.name, 120), mimeType: kind, data: att.data });
      continue;
    }
    if (sniff(bytes) !== "pkpass") continue;
    try {
      const p = await parsePkpass(bytes);
      if (p.style === "storeCard" || p.style === "generic") passes.push({ card: p.card, link: p.link });
    } catch (error) {
      console.warn("[mail] pkpass parse failed:", error);
    }
  }

  const sb = anonClient();
  const today = kstToday();
  try {
    // 1) 지금 문서를 읽어 중복 확인 + AI에 보낼 목록
    let snapshot: AppData | null = null;
    await editDoc(sb, secret, null, (data) => {
      snapshot = data as unknown as AppData;
      return null;
    });
    const doc = snapshot as AppData | null;
    if (!doc) throw new DocError("no-doc");
    if (doc.mailLog?.some((m) => m.id === mail.id)) return Response.json({ status: "duplicate", summary: "", lines: [] } satisfies MailIngestResponse);

    let extract: MailExtract;
    try {
      extract = await extractMail({ ...mail, files }, doc, today, resolveModel(process.env.MAIL_MODEL, "fast", envModel()));
    } catch (error) {
      console.warn("[mail] gemini failed:", error);
      return Response.json({ error: "메일을 읽지 못했어요. 잠시 뒤 다시 시도해주세요." }, { status: 502 });
    }
    if (!extract.relevant && !passes.length) return Response.json({ status: "skipped", summary: extract.summary, lines: [] } satisfies MailIngestResponse);

    // 2) 반영 + 기록 (그 사이 다른 기기가 저장했으면 새 문서 위에 다시)
    const result = await editDoc(sb, secret, null, (raw) => {
      const data = raw as unknown as AppData;
      if (data.mailLog?.some((m) => m.id === mail.id)) return null;
      const r = applyMailActions(data, extract.relevant ? extract.actions : [], today);
      let next = r.data;
      const lines = [...r.lines];
      for (const p of passes) {
        const w = applyWalletCard(next.rewards, p.card, { now: new Date().toISOString(), newId: uid });
        next = { ...next, rewards: w.rewards };
        lines.push(`멤버십 ${summarizeCard(p.card)}`);
      }
      // 이미 반영된 내용뿐이면(같은 예약의 리마인더 등) 저장하지 않는다
      if (!lines.length && !r.pending.length) return null;
      // 멤버십 반영분도 되돌릴 수 있게: 원본 rewards와 비교
      const undo = [...r.undo];
      if (passes.length) {
        const before = new Map(data.rewards.map((x) => [x.id, x]));
        for (const x of next.rewards) {
          if (undo.some((u) => u.key === "rewards" && u.id === x.id)) continue;
          const prev = before.get(x.id);
          if (!prev) undo.push({ key: "rewards", id: x.id, before: null });
          else if (JSON.stringify(prev) !== JSON.stringify(x)) undo.push({ key: "rewards", id: x.id, before: prev });
        }
      }
      const now = new Date();
      const entry: MailLogEntry = {
        id: mail.id,
        at: now.toISOString(),
        receivedAt: mail.date,
        from: mail.from.slice(0, 80),
        subject: mail.subject.slice(0, 120),
        summary: extract.summary,
        status: r.pending.length ? "review" : "applied",
        lines,
        ...(r.pending.length ? { pending: r.pending } : {}),
        ...(undo.length ? { undo } : {}),
      };
      const cutoff = new Date(now.getTime() - UNDO_DAYS * 86_400_000).toISOString();
      const log = [entry, ...(data.mailLog ?? [])].slice(0, MAX_LOG).map((m) => (m.at < cutoff && m.undo ? { ...m, undo: undefined } : m));
      return { data: { ...(next as unknown as Record<string, unknown>), mailLog: log }, result: entry };
    });
    if (!result) return Response.json({ status: "duplicate", summary: "", lines: [] } satisfies MailIngestResponse);

    // 3) 멤버십 패스 자동 갱신 등록 (실패해도 반영은 끝났다)
    for (const p of passes) {
      if (!p.link) continue;
      await saveWalletLink(sb, secret, null, p.card, p.link).catch((error) => console.warn("[mail] wallet link save failed:", error));
    }
    return Response.json({ status: result.status === "review" ? "review" : "applied", summary: result.summary, lines: result.lines } satisfies MailIngestResponse);
  } catch (error) {
    console.warn("[mail] save failed:", error);
    const reason = error instanceof DocError ? error.message : "";
    if (reason === "forbidden") return Response.json({ error: "서버 연동 설정이 끝나지 않았어요 (supabase/wallet.sql · wallet_import_secret)" }, { status: 503 });
    if (reason === "no-doc") return Response.json({ error: "앱을 먼저 한 번 열어 데이터를 만들어주세요" }, { status: 409 });
    return Response.json({ error: "저장하지 못했어요. 잠시 뒤 다시 시도해주세요." }, { status: 500 });
  }
}
