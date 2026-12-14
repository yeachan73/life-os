import JSZip from "jszip";
import { findBrand, type WalletCard } from "@/lib/wallet/card";

/** 자동 갱신에 필요한 애플 월렛 연결 정보 (서버 DB에만 저장) */
export interface WalletLink {
  webServiceURL: string;
  authenticationToken: string;
  passTypeIdentifier: string;
  serialNumber: string;
}

export interface ParsedPass {
  card: WalletCard;
  link?: WalletLink;
  organizationName?: string;
  description?: string;
  /** 패스 종류: storeCard(멤버십) · boardingPass(탑승권) · eventTicket · coupon · generic */
  style?: (typeof STYLES)[number];
}

interface PassField {
  key?: unknown;
  label?: unknown;
  value?: unknown;
}

const STYLES = ["storeCard", "generic", "coupon", "eventTicket", "boardingPass"] as const;
const SECTIONS = ["headerFields", "primaryFields", "secondaryFields", "auxiliaryFields", "backFields"] as const;

/** pass.strings — `"key" = "value";` 목록. UTF-16(BOM)인 패스도 있다 */
function parseStrings(buf: Uint8Array): Record<string, string> {
  const text =
    buf[0] === 0xff && buf[1] === 0xfe
      ? new TextDecoder("utf-16le").decode(buf)
      : buf[0] === 0xfe && buf[1] === 0xff
        ? new TextDecoder("utf-16be").decode(buf)
        : new TextDecoder().decode(buf);
  const out: Record<string, string> = {};
  const re = /"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/g;
  for (const m of text.matchAll(re)) out[m[1]] = m[2].replace(/\\n/g, "\n").replace(/\\"/g, '"');
  return out;
}

/** 애플 JSON은 대체로 엄격하지만, 끝에 쉼표가 남은 패스가 가끔 있다 */
function parseJson(text: string): Record<string, unknown> {
  const clean = text.replace(/^﻿/, "");
  try {
    return JSON.parse(clean);
  } catch {
    return JSON.parse(clean.replace(/,\s*([}\]])/g, "$1"));
  }
}

/** "318,036" · "318.036" · "318 036 pts" → 318036 (포인트 · 마일은 정수) */
const toPoints = (v: string): number | undefined => {
  const digits = v.replace(/[^\d]/g, "");
  if (!digits || digits.length > 12) return undefined;
  return Number(digits);
};

/** .pkpass(ZIP) → 멤버십 카드 + 자동 갱신 연결 정보 */
export async function parsePkpass(data: ArrayBuffer | Uint8Array): Promise<ParsedPass> {
  const zip = await JSZip.loadAsync(data);
  const passFile = zip.file("pass.json");
  if (!passFile) throw new Error("pass.json이 없는 파일이에요");
  const pass = parseJson(await passFile.async("string"));

  // 라벨 · 값의 지역화 키를 실제 문구로 (한국어 → 영어 → 아무거나)
  const lproj = ["ko.lproj", "en.lproj"].map((d) => zip.file(`${d}/pass.strings`)).find(Boolean) ?? zip.file(/\.lproj\/pass\.strings$/)[0];
  const strings = lproj ? parseStrings(await lproj.async("uint8array")) : {};
  const tr = (v: unknown) => (typeof v === "string" ? (strings[v] ?? v) : typeof v === "number" ? String(v) : "");

  const styleName = STYLES.find((s) => pass[s] && typeof pass[s] === "object");
  const style = styleName ? (pass[styleName] as Record<string, unknown>) : undefined;
  const fields: { key: string; label: string; value: string; back: boolean }[] = [];
  for (const sec of SECTIONS) {
    const list = style?.[sec];
    if (!Array.isArray(list)) continue;
    for (const f of list as PassField[]) {
      const value = tr(f.value).trim();
      if (value) fields.push({ key: String(f.key ?? ""), label: tr(f.label).trim(), value, back: sec === "backFields" });
    }
  }
  const pick = (re: RegExp, test: (v: string) => boolean = () => true) =>
    fields.find((f) => !f.back && (re.test(f.key) || re.test(f.label)) && test(f.value))?.value ??
    fields.find((f) => f.back && (re.test(f.key) || re.test(f.label)) && test(f.value) && f.value.length < 40)?.value;

  const numberRe = /(number|member\s*#|member\s*id|membership\s*no|account|card\s*no|회원\s*번호|카드\s*번호)/i;
  const memberNumber = pick(numberRe, (v) => /\d{4,}/.test(v))?.replace(/\s+/g, " ");
  const tier = pick(/(tier|status|level|등급)/i, (v) => v.length <= 30);
  const pointsRaw = pick(/(point|balance|miles|mileage|포인트|마일)/i, (v) => toPoints(v) !== undefined);
  const memberName = fields.find((f) => !f.back && !numberRe.test(f.key) && !numberRe.test(f.label) && /(name|member$|이름|성명|회원)/i.test(`${f.key} ${f.label}`))?.value;

  const barcodes = Array.isArray(pass.barcodes) ? (pass.barcodes as Record<string, unknown>[]) : [];
  const barcode = barcodes[0] ?? (pass.barcode as Record<string, unknown> | undefined);
  const qrPayload = typeof barcode?.message === "string" && barcode.message ? barcode.message : undefined;
  const qrFormat = typeof barcode?.format === "string" ? barcode.format : undefined;

  const org = typeof pass.organizationName === "string" ? pass.organizationName : undefined;
  const description = typeof pass.description === "string" ? pass.description : undefined;
  const passTypeIdentifier = typeof pass.passTypeIdentifier === "string" ? pass.passTypeIdentifier : "";
  const serialNumber = typeof pass.serialNumber === "string" ? pass.serialNumber : "";
  const brand = findBrand(org, description, passTypeIdentifier);

  const card: WalletCard = {
    brand: brand?.name ?? (org || description || "멤버십").slice(0, 40),
    kind: brand?.kind ?? "hotel",
    unit: brand?.unit ?? (pointsRaw && /mile|마일/i.test(pointsRaw) ? "마일" : "P"),
    url: brand?.url,
    tier,
    points: pointsRaw ? toPoints(pointsRaw) : undefined,
    memberNumber,
    memberName,
    qrPayload,
    qrFormat,
    walletKey: passTypeIdentifier && serialNumber ? `${passTypeIdentifier}/${serialNumber}` : undefined,
    source: "pkpass",
  };
  const link =
    typeof pass.webServiceURL === "string" && /^https:\/\//.test(pass.webServiceURL) && typeof pass.authenticationToken === "string" && card.walletKey
      ? { webServiceURL: pass.webServiceURL.replace(/\/+$/, ""), authenticationToken: pass.authenticationToken, passTypeIdentifier, serialNumber }
      : undefined;
  return { card, link, organizationName: org, description, style: styleName };
}

/** 파일 앞부분으로 종류 판별 */
export function sniff(buf: Uint8Array): "pkpass" | "png" | "jpeg" | "webp" | "heic" | undefined {
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return "pkpass";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  const ascii = (a: number, b: number) => String.fromCharCode(...buf.slice(a, b));
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "webp";
  if (ascii(4, 8) === "ftyp" && /^(heic|heix|hevc|mif1|msf1|heis)$/.test(ascii(8, 12))) return "heic";
  return undefined;
}

/**
 * 메일 첨부 하나 → 패스 목록. .pkpass는 한 장, .pkpasses(여러 장 묶음 ZIP)는 안의 .pkpass를 모두 읽는다.
 * 읽지 못한 장은 건너뛴다.
 */
export async function parsePassFiles(data: Uint8Array, maxPasses = 10): Promise<ParsedPass[]> {
  const zip = await JSZip.loadAsync(data);
  if (zip.file("pass.json")) return [await parsePkpass(data)];
  const inner = zip.file(/\.pkpass$/i).slice(0, maxPasses);
  const out: ParsedPass[] = [];
  for (const f of inner) {
    try {
      out.push(await parsePkpass(await f.async("uint8array")));
    } catch (error) {
      console.warn("[wallet] bundled pass parse failed:", error);
    }
  }
  return out;
}
