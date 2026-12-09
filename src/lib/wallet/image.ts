import "server-only";
import sharp from "sharp";
import jsQR from "jsqr";
import { callGeminiJSON } from "@/lib/ai/gemini-core";
import { findBrand, type WalletCard } from "@/lib/wallet/card";
import type { RewardKind } from "@/types";

/**
 * 이미지 속 QR 코드 원문. 크기를 바꿔 가며 몇 번 시도한다
 * (스크린샷은 크면 느리고, 사진 속 작은 QR은 작게 줄이면 뭉개진다).
 */
export async function scanQr(buf: Buffer): Promise<string | undefined> {
  const base = sharp(buf, { failOn: "none" }).rotate();
  for (const side of [1200, 1800, 800]) {
    try {
      const { data, info } = await base
        .clone()
        .resize({ width: side, height: side, fit: "inside", withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const hit = jsQR(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), info.width, info.height, { inversionAttempts: "attemptBoth" });
      if (hit?.data) return hit.data;
    } catch {
      return undefined; // sharp가 못 여는 형식(HEIC 등) — QR 없이 진행
    }
  }
  return undefined;
}

/** Gemini에 보낼 크기로 줄인 JPEG (HEIC 등 sharp가 못 열면 원본 그대로) */
async function forVision(buf: Buffer, mimeType: string): Promise<{ mimeType: string; data: string }> {
  try {
    const out = await sharp(buf, { failOn: "none" }).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    return { mimeType: "image/jpeg", data: out.toString("base64") };
  } catch {
    return { mimeType, data: buf.toString("base64") };
  }
}

const SYSTEM = `너는 호텔 · 항공 · 카드 멤버십 카드 이미지(실물 카드 사진, 앱 화면 스크린샷, 월렛 패스 캡처)를 읽는 도구야.
보이는 글자만 옮겨 적고, 보이지 않는 값은 지어내지 말고 빈 문자열로 둬.
- brand: 멤버십 프로그램 이름 (예: "Accor ALL", "Hilton Honors", "Marriott Bonvoy", "대한항공 스카이패스")
- kind: hotel | airline | card | shopping
- tier: 화면에 적힌 등급 그대로 (예: "Platinum", "Diamond", "골드")
- points: 보유 포인트 · 마일을 숫자만 (예: "318036"). 등급 실적(박 · 숙박일 · Status Points)은 넣지 마
- memberNumber: 회원번호 · 카드번호 (공백은 그대로)
- memberName: 카드에 적힌 회원 이름
- expiryDate: 카드 · 등급 유효기간 마지막 날 YYYY-MM-DD (월/년만 있으면 그 달의 마지막 날)
- isMembershipCard: 멤버십 카드 · 화면이 아니면 false`;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    isMembershipCard: { type: "BOOLEAN" },
    brand: { type: "STRING" },
    kind: { type: "STRING", enum: ["hotel", "airline", "card", "shopping"] },
    tier: { type: "STRING" },
    points: { type: "STRING" },
    memberNumber: { type: "STRING" },
    memberName: { type: "STRING" },
    expiryDate: { type: "STRING" },
  },
  // 모두 필수로 — 선택 칸은 모델이 자주 건너뛴다. 안 보이면 빈 문자열
  required: ["isMembershipCard", "brand", "kind", "tier", "points", "memberNumber", "memberName", "expiryDate"],
  propertyOrdering: ["isMembershipCard", "brand", "kind", "tier", "points", "memberNumber", "memberName", "expiryDate"],
};

interface VisionOut {
  isMembershipCard?: boolean;
  brand?: string;
  kind?: string;
  tier?: string;
  points?: string;
  memberNumber?: string;
  memberName?: string;
  expiryDate?: string;
}

const clean = (v: unknown, max = 60) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/** 카드 이미지 → 멤버십 정보 (Gemini Vision) + QR 원문 (sharp + jsQR) */
export async function readCardImage(buf: Buffer, mimeType: string, model: string): Promise<{ card?: WalletCard; qrFound: boolean; note?: string }> {
  const [qr, image] = await Promise.all([scanQr(buf), forVision(buf, mimeType)]);
  const out = await callGeminiJSON<VisionOut>({
    model,
    system: SYSTEM,
    contents: [{ role: "user", parts: [{ inlineData: image }, { text: "이 멤버십 카드의 정보를 읽어줘." }] }],
    schema: SCHEMA,
    temperature: 0.1,
    timeoutMs: 30_000,
    maxOutputTokens: 800,
  });
  const brandRaw = clean(out.brand, 40);
  if (out.isMembershipCard === false || !brandRaw) {
    return { qrFound: !!qr, note: "멤버십 카드로 보이지 않아요. 카드 앞면이나 앱의 회원 카드 화면을 올려주세요." };
  }
  const brand = findBrand(brandRaw);
  const kinds: RewardKind[] = ["hotel", "airline", "card", "shopping"];
  const kind = brand?.kind ?? (kinds.includes(out.kind as RewardKind) ? (out.kind as RewardKind) : "hotel");
  const digits = out.points?.replace(/[^\d]/g, "");
  const expiry = clean(out.expiryDate, 10);
  return {
    qrFound: !!qr,
    card: {
      brand: brand?.name ?? brandRaw,
      kind,
      unit: brand?.unit ?? (kind === "airline" ? "마일" : "P"),
      url: brand?.url,
      tier: clean(out.tier, 30),
      points: digits && digits.length <= 12 ? Number(digits) : undefined,
      memberNumber: clean(out.memberNumber, 40),
      memberName: clean(out.memberName, 40),
      expiryDate: expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry) ? expiry : undefined,
      qrPayload: qr,
      qrFormat: qr ? "PKBarcodeFormatQR" : undefined,
      source: "image",
    },
  };
}
