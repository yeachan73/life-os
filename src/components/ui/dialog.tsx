"use client"

import * as React from "react"
import { cn } from "@/lib/utils"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "@/components/ui/button"
import { XIcon } from "lucide-react"
import { useKeyboardInset } from "@/lib/use-keyboard-inset"
import { keepParensNode } from "@/lib/text"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/40 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  onOpenAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  // 모바일 키보드가 올라오면 가운데 정렬 대신 위쪽에 붙이고 보이는 높이만큼만 써서 입력칸이 가려지지 않게
  const inset = useKeyboardInset()
  const style = inset
    ? { ...props.style, top: "max(var(--safe-top), 12px)", translate: "-50% 0", maxHeight: `calc(100dvh - ${inset}px - 24px)` }
    : props.style
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          // 바깥: 화면 안전 영역에 맞춘 틀(스크롤 없음) / 안쪽: 스크롤 영역. 닫기 버튼은 바깥에 있어 스크롤해도 제자리
          "dialog-safe fixed left-1/2 z-50 flex w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-popover text-[14px] text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-md data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className
        )}
        {...props}
        style={style}
        onOpenAutoFocus={(e) => {
          onOpenAutoFocus?.(e)
          // 터치 기기: 열자마자 첫 입력칸에 포커스하면 키보드가 화면을 덮는다 → 창 자체에 포커스
          if (e.defaultPrevented || !window.matchMedia("(pointer: coarse)").matches) return
          e.preventDefault()
          ;(e.currentTarget as HTMLElement | null)?.focus?.()
        }}
      >
        {/* grid-cols-1 = minmax(0,1fr): 긴 이메일 · 입력칸 · 버튼 줄이 열 너비를 키워 오른쪽이 잘리는 일을 막는다.
            제목 줄은 스크롤해도 위에 붙어 있다 */}
        <div
          data-slot="dialog-body"
          className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-x-hidden overflow-y-auto overscroll-contain p-5 [&>[data-slot=dialog-header]]:sticky [&>[data-slot=dialog-header]]:-top-5 [&>[data-slot=dialog-header]]:z-10 [&>[data-slot=dialog-header]]:-mx-5 [&>[data-slot=dialog-header]]:-mt-5 [&>[data-slot=dialog-header]]:bg-popover [&>[data-slot=dialog-header]]:px-5 [&>[data-slot=dialog-header]]:pt-5 [&>[data-slot=dialog-header]]:pr-14 [&>[data-slot=dialog-header]]:pb-2"
        >
          {children}
        </div>
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button
              variant="ghost"
              className="absolute top-1.5 right-1.5 z-20 text-ink-3"
              size="icon-sm"
            >
              <XIcon
              />
              <span className="sr-only">닫기</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">닫기</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "font-heading text-[16px] leading-snug font-bold text-ink",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-[13px] text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    >
      {keepParensNode(children)}
    </DialogPrimitive.Description>
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
