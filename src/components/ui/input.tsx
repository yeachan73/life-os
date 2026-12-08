import * as React from "react"
import { cn } from "@/lib/utils"

/** 날짜 · 시간 칸: 375px 화면의 2열(칸 폭 ≈145px)에서도 값이 달력 · 시계 아이콘에 잘리지 않게 좌우 여백을 줄인다 */
const PICKER_TYPES = new Set(["date", "time", "datetime-local", "month", "week"])

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "box-border h-11 w-full max-w-full min-w-0 rounded-xl border border-input bg-transparent px-3 py-1 text-[15px] tabular-nums transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:text-[13px] file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:bg-input/30 dark:disabled:bg-input/80 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
        type && PICKER_TYPES.has(type) && "px-2.5 [&::-webkit-calendar-picker-indicator]:ms-0.5 [&::-webkit-calendar-picker-indicator]:p-0",
        className
      )}
      {...props}
    />
  )
}

export { Input }
