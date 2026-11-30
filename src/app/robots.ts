import type { MetadataRoute } from "next";

/** 가족 전용 비공개 앱 — 모든 크롤러 차단 */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
