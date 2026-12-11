import type { MetadataRoute } from "next";

/**
 * PWA 매니페스트 → `/manifest.webmanifest` (Next가 <link rel="manifest">를 자동 삽입).
 * 홈 화면에 추가하면 주소창 없이(standalone) 열린다. proxy.ts matcher가 .webmanifest · 아이콘을 인증 없이 통과시킨다.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Life OS — 개인 라이프 대시보드",
    short_name: "Life OS",
    description: "주기 관리, 소비, 일정, 건강을 한 곳에서 챙기는 개인 라이프 OS",
    lang: "ko",
    dir: "ltr",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["standalone", "minimal-ui"],
    orientation: "portrait",
    background_color: "#F7F8FA",
    theme_color: "#F7F8FA",
    categories: ["lifestyle", "productivity", "finance"],
    prefer_related_applications: false,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    // 안드로이드: 다른 앱의 "공유" 목록에 Life OS가 뜬다 → 사진 · 글이 AI 비서로 바로 간다 (public/sw.js가 받음)
    share_target: {
      action: "/share-target",
      method: "POST",
      enctype: "multipart/form-data",
      params: { title: "title", text: "text", url: "url", files: [{ name: "image", accept: ["image/*"] }] },
    },
    shortcuts: [
      { name: "자산 · 소비", short_name: "소비", url: "/finance", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "가족 · 육아", short_name: "가족", url: "/family", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "여행 · 멤버십 QR", short_name: "여행", url: "/travel", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "AI 비서에게 말하기", short_name: "AI 비서", url: "/?assistant=1", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
