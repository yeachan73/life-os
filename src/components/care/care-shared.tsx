"use client";

import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useLife } from "@/lib/store";
import { cn } from "@/lib/utils";
import type { CareItem } from "@/types";

export function useCompleteCare() {
  const { completeCare, upsert } = useLife();
  return (item: CareItem) => {
    const before = completeCare(item.id);
    toast.success(`${item.name} 완료`, {
      description: "오늘 날짜로 기록하고 주기를 다시 시작했어요.",
      action: before ? { label: "되돌리기", onClick: () => upsert("careItems", before) } : undefined,
    });
  };
}

export function CompleteTodayButton({
  item,
  today,
  className,
  size = "default",
}: {
  item: CareItem;
  today: string;
  className?: string;
  size?: "default" | "sm";
}) {
  const complete = useCompleteCare();
  const done = item.lastDoneAt === today;
  return (
    <Button
      variant={done ? "secondary" : "outline"}
      size={size}
      disabled={done}
      onClick={() => complete(item)}
      className={cn(done && "text-good disabled:opacity-100", className)}
    >
      <Check strokeWidth={1.75} />
      {done ? "오늘 완료함" : "오늘 완료"}
    </Button>
  );
}
