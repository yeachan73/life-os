"use client";

import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/sonner";
import { NumberWrapGuard } from "@/components/number-wrap-guard";

/** 앱 전역(로그인 화면 포함) 공용 Provider — 데이터 스토어는 (app) 레이아웃에서만 띄운다 */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {children}
      <NumberWrapGuard />
      <Toaster
        position="top-center"
        offset={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
        mobileOffset={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
        duration={2600}
      />
    </ThemeProvider>
  );
}
