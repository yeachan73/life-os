"use client";

import { useEffect, useState } from "react";

export const MOBILE_QUERY = "(max-width: 767px)";

/**
 * 모바일 키보드가 화면을 가리는 높이. iOS Safari · Android Chrome 모두 레이아웃 뷰포트는
 * 그대로 두고 보이는 영역(visualViewport)만 줄이므로, 아래에 붙은 시트를 그만큼 올려야
 * 입력창이 키보드 뒤로 숨지 않는다.
 */
export function useKeyboardInset() {
  const [inset, setInset] = useState(0)
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null
    if (!vv) return
    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop
      setInset(covered > 80 && window.matchMedia(MOBILE_QUERY).matches ? Math.round(covered) : 0)
    }
    update()
    vv.addEventListener("resize", update)
    vv.addEventListener("scroll", update)
    return () => {
      vv.removeEventListener("resize", update)
      vv.removeEventListener("scroll", update)
      setInset(0)
    }
  }, [])
  return inset
}

