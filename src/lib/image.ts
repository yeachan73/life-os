"use client";

/** 크기를 줄여 가며 시도할 단계: 긴 변 px · JPEG 품질 */
const STEPS: [number, number][] = [
  [1600, 0.85],
  [1280, 0.78],
  [1024, 0.72],
  [800, 0.65],
  [640, 0.6],
];

/**
 * 이미지를 JPEG로 줄여 base64로 (업로드 용량 · 토큰 절약).
 * - maxSide · quality: 첫 단계 (기본 1600px · 0.85)
 * - maxB64: base64 길이 상한. 넘으면 더 작게 다시 만든다 (여러 장을 한 요청에 담을 때)
 */
export async function downscaleImage(
  file: File,
  { maxSide = 1600, quality = 0.85, maxB64 }: { maxSide?: number; quality?: number; maxB64?: number } = {},
): Promise<{ mimeType: string; data: string; preview: string }> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("이미지를 열 수 없어요"));
      el.src = url;
    });
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("이미지를 처리할 수 없어요");
    const encode = (side: number, q: number) => {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", q);
    };
    const steps: [number, number][] = [[maxSide, quality], ...STEPS.filter(([side]) => side < maxSide)];
    let preview = "";
    for (const [side, q] of steps) {
      preview = encode(side, q);
      if (!maxB64 || preview.length - preview.indexOf(",") - 1 <= maxB64) break;
    }
    return { mimeType: "image/jpeg", data: preview.split(",")[1], preview };
  } finally {
    URL.revokeObjectURL(url);
  }
}
