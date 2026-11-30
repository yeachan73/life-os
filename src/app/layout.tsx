import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Life OS", template: "%s · Life OS" },
  description: "주기 관리, 소비, 일정, 건강을 한 곳에서 챙기는 개인 라이프 OS 대시보드",
  applicationName: "Life OS",
  // manifest는 app/manifest.ts, 애플 터치 아이콘은 app/apple-icon.png(180×180)를 Next가 자동 연결한다
  appleWebApp: { capable: true, title: "Life OS", statusBarStyle: "default" },
  formatDetection: { telephone: false, email: false, address: false },
  // iOS 16.3 이하는 매니페스트 대신 이 태그를 보고 주소창 없이 연다
  other: { "apple-mobile-web-app-capable": "yes" },
  // 가족 전용 비공개 앱 — 검색엔진 색인 금지
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F7F8FA" },
    { media: "(prefers-color-scheme: dark)", color: "#0F1013" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          crossOrigin="anonymous"
          href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css"
        />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
