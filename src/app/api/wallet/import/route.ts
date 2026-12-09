import { timingSafeEqual } from "node:crypto";
import { envModel, isGeminiConfigured } from "@/lib/ai/gemini-core";
import { resolveModel } from "@/lib/ai/models";
import { requireApiUser } from "@/lib/supabase/api-guard";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServer } from "@/lib/supabase/server";
import { summarizeCard, type WalletCard, type WalletImportResponse } from "@/lib/wallet/card";
import { anonClient, applyToDoc, DocError, saveWalletLink } from "@/lib/wallet/db";
import { readCardImage } from "@/lib/wallet/image";
import { parsePkpass, sniff, type WalletLink } from "@/lib/wallet/pkpass";

export const maxDuration = 60;

/** Vercel 요청 본문 한도(4.5MB) 안쪽 */
const MAX_BYTES = 4_400_000;
const MIME = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp", heic: "image/heic" } as const;

/** iOS 단축어: Authorization: Bearer WALLET_IMPORT_SECRET */
function shortcutSecret(request: Request): string | null | "bad" {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const given = Buffer.from(header.slice(7).trim());
  const secret = process.env.WALLET_IMPORT_SECRET ?? "";
  const want = Buffer.from(secret);
  return secret.length >= 24 && given.length === want.length && timingSafeEqual(given, want) ? secret : "bad";
}

/** 단축어 알림 배너용 짧은 문장 */
const plain = (text: string, status = 200) =>
  new Response(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });

/** multipart(file 칸) 또는 파일 원본 그대로의 본문 */
async function readUpload(request: Request): Promise<Uint8Array | "too-big" | null> {
  const len = Number(request.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES + 200_000) return "too-big";
  let bytes: Uint8Array;
  if ((request.headers.get("content-type") ?? "").includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file") ?? [...(form?.values() ?? [])].find((v) => typeof v !== "string");
    if (!file || typeof file === "string") return null;
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    bytes = new Uint8Array(await request.arrayBuffer());
  }
  if (bytes.length > MAX_BYTES) return "too-big";
  return bytes.length ? bytes : null;
}

/**
 * POST /api/wallet/import — 멤버십 패스 · 카드 이미지 연동
 *
 * 받는 것: 애플 월렛 .pkpass(ZIP) 또는 카드 이미지(PNG · JPG · WEBP · HEIC).
 *   multipart/form-data의 file 칸, 또는 파일 원본을 본문에 그대로 (단축어 "파일" 본문).
 * 인증: Authorization: Bearer WALLET_IMPORT_SECRET (iOS 단축어) 또는 로그인 세션 (웹 화면).
 *
 * - .pkpass: pass.json에서 등급 · 포인트 · 회원번호 · 바코드를 읽고, webServiceURL · authenticationToken이 있으면
 *   wallet_passes에 저장해 매일 자동 갱신(/api/wallet/sync)한다.
 * - 이미지: Gemini Vision으로 브랜드 · 등급 · 포인트 · 회원번호를, sharp + jsQR로 QR 원문을 읽는다.
 * 응답: 단축어는 알림용 한 줄 text/plain, 웹은 JSON(WalletImportResponse — 저장은 화면에서).
 */
export async function POST(request: Request) {
  const secret = shortcutSecret(request);
  if (secret === "bad") return plain("연동 키가 맞지 않아요. 단축어의 Bearer 값을 확인해주세요.", 401);
  const shortcut = secret !== null;
  const fail = (message: string, status: number) => (shortcut ? plain(message, status) : Response.json({ error: message }, { status }));

  if (shortcut && !isSupabaseConfigured()) return fail("서버에 Supabase 설정이 없어 저장할 수 없어요.", 503);

  const upload = await readUpload(request);
  if (upload === "too-big") return fail("파일이 너무 커요 (4MB 이하).", 413);
  if (!upload) return fail("파일이 비어 있어요. .pkpass 파일이나 카드 이미지를 보내주세요.", 400);
  const type = sniff(upload);
  if (!type) return fail("지원하지 않는 파일이에요 (.pkpass · PNG · JPG · WEBP · HEIC).", 415);

  if (!shortcut) {
    const denied = await requireApiUser({ quota: type !== "pkpass" });
    if (denied) return denied;
  }

  // 1) 파일 → 카드
  let card: WalletCard;
  let link: WalletLink | undefined;
  let qrFound = false;
  if (type === "pkpass") {
    try {
      ({ card, link } = await parsePkpass(upload));
    } catch (error) {
      console.warn("[wallet] pkpass parse failed:", error);
      return fail("패스 파일을 읽지 못했어요. 애플 월렛 .pkpass 파일인지 확인해주세요.", 422);
    }
    qrFound = !!card.qrPayload;
  } else {
    if (!isGeminiConfigured()) return fail("카드 이미지 인식에는 서버의 GEMINI_API_KEY가 필요해요.", 503);
    try {
      const res = await readCardImage(Buffer.from(upload), MIME[type], resolveModel(undefined, "fast", envModel()));
      if (!res.card) return fail(res.note ?? "카드 정보를 읽지 못했어요.", 422);
      card = res.card;
      qrFound = res.qrFound;
    } catch (error) {
      console.warn("[wallet] vision failed:", error);
      return fail("이미지를 읽지 못했어요. 잠시 뒤 다시 시도해주세요.", 502);
    }
  }
  const summary = summarizeCard(card);

  // 2) 단축어: 서버가 바로 문서에 저장
  if (shortcut) {
    const sb = anonClient();
    try {
      await applyToDoc(sb, secret, null, card);
      if (link) await saveWalletLink(sb, secret, null, card, link);
    } catch (error) {
      console.warn("[wallet] shortcut save failed:", error);
      const reason = error instanceof DocError ? error.message : "";
      if (reason === "forbidden") return plain("서버 연동 설정이 끝나지 않았어요 (supabase/wallet.sql · wallet_import_secret).", 503);
      if (reason === "no-doc") return plain("앱을 먼저 한 번 열어 데이터를 만든 뒤 다시 시도해주세요.", 409);
      if (reason === "conflict") return plain("다른 기기와 동시에 저장돼 실패했어요. 잠시 뒤 다시 시도해주세요.", 409);
      return plain("저장하지 못했어요. 잠시 뒤 다시 시도해주세요.", 500);
    }
    return plain(`${summary}${qrFound && card.source === "image" ? " · QR" : ""} 연동 완료!`);
  }

  // 3) 웹: 자동 갱신 정보만 서버에 두고, 멤버십 반영은 화면에서 (편집 중인 내용과 충돌하지 않게)
  let autoSync = false;
  let note: string | undefined;
  if (link) {
    if (!isSupabaseConfigured()) note = "자동 갱신은 클라우드(로그인) 모드에서만 돼요.";
    else {
      try {
        await saveWalletLink(await createSupabaseServer(), null, null, card, link);
        autoSync = true;
      } catch (error) {
        console.warn("[wallet] link save failed:", error);
        note = "자동 갱신 정보를 저장하지 못했어요 (supabase/wallet.sql 실행 필요). 등급 · 포인트는 반영돼요.";
      }
    }
  }
  return Response.json({ card, summary, autoSync, qrFound, note } satisfies WalletImportResponse, { headers: { "Cache-Control": "no-store" } });
}
