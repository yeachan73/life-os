"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { XIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { MOBILE_QUERY as MOBILE, useKeyboardInset } from "@/lib/use-keyboard-inset"

/** 상세 드로어: 모바일은 아래에서 올라오는 시트, PC(md+)는 오른쪽 패널 */
function Sheet(props: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="sheet" {...props} />
}

/**
 * 손잡이 · 머리(data-sheet-drag)를 아래로 끌어 닫기 (모바일).
 * 버튼 · 입력칸 · 가로 스크롤 목록 위에서 시작한 터치는 무시한다.
 */
function useSwipeToClose(close: () => void) {
  const drag = React.useRef<{ y: number; t: number; id: number; el: HTMLElement; dy: number } | null>(null)

  const settle = (el: HTMLElement) => {
    el.style.transition = "transform 180ms ease-out"
    el.style.transform = ""
  }

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "mouse" || !window.matchMedia(MOBILE).matches) return
    const t = e.target as HTMLElement
    if (!t.closest("[data-sheet-drag]") || t.closest("button, a, input, textarea, select, [data-no-drag]")) return
    drag.current = { y: e.clientY, t: e.timeStamp, id: e.pointerId, el: e.currentTarget, dy: 0 }
  }
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    d.dy = Math.max(0, e.clientY - d.y)
    d.el.style.transition = "none"
    d.el.style.transform = d.dy ? `translateY(${d.dy}px)` : ""
  }
  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    const fast = d.dy > 40 && d.dy / Math.max(1, e.timeStamp - d.t) > 0.5
    if (d.dy > 110 || fast) {
      close()
      // 닫히는 애니메이션이 끝나면 위치 초기화
      window.setTimeout(() => settle(d.el), 250)
    } else settle(d.el)
  }
  const onPointerCancel = () => {
    const d = drag.current
    drag.current = null
    if (d) settle(d.el)
  }
  return { onPointerDown, onPointerMove, onPointerUp, onPointerCancel }
}

function SheetContent({
  className,
  children,
  onOpenAutoFocus,
  style,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content>) {
  // 열릴 때 첫 버튼에 포커스 링이 생기지 않도록 패널 자체에 포커스 (키보드 탐색은 그대로 가능)
  const ref = React.useRef<HTMLDivElement>(null)
  const closeRef = React.useRef<HTMLButtonElement>(null)
  const inset = useKeyboardInset()
  const swipe = useSwipeToClose(() => closeRef.current?.click())
  const handleOpenAutoFocus = (e: Event) => {
    onOpenAutoFocus?.(e)
    if (e.defaultPrevented) return
    e.preventDefault()
    ref.current?.focus()
  }
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/40 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
      <DialogPrimitive.Content
        data-slot="sheet-content"
        ref={ref}
        tabIndex={-1}
        onOpenAutoFocus={handleOpenAutoFocus}
        style={inset ? { ...style, bottom: inset, maxHeight: `calc(100dvh - ${inset}px - 8px)` } : style}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 flex max-h-[min(92dvh,calc(100dvh-var(--safe-top)-8px))] min-w-0 flex-col overscroll-contain rounded-t-2xl bg-popover text-[14px] text-popover-foreground ring-1 ring-foreground/10 outline-none duration-200",
          "data-open:animate-in data-open:slide-in-from-bottom data-closed:animate-out data-closed:slide-out-to-bottom",
          "md:inset-y-0 md:right-0 md:left-auto md:max-h-none md:w-[480px] md:rounded-none md:rounded-l-2xl md:data-open:slide-in-from-right md:data-closed:slide-out-to-right",
          className
        )}
        {...swipe}
        {...props}
      >
        {/* 손잡이: 아래로 끌면 닫힘 (터치 영역을 넉넉히) */}
        <div data-sheet-drag aria-hidden className="flex h-5 shrink-0 touch-none items-start justify-center pt-2 md:hidden">
          <span className="h-1 w-10 rounded-full bg-line" />
        </div>
        {children}
        <DialogPrimitive.Close asChild>
          <Button ref={closeRef} variant="ghost" size="icon" className="absolute top-2 right-2 text-ink-3 md:top-3 md:right-3">
            <XIcon />
            <span className="sr-only">닫기</span>
          </Button>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

const SheetTitle = DialogPrimitive.Title
const SheetDescription = DialogPrimitive.Description

export { Sheet, SheetContent, SheetTitle, SheetDescription }
