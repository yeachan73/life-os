import type { Metadata } from "next";
import { FinanceView } from "@/components/finance/finance-view";

export const metadata: Metadata = { title: "자산·소비" };

export default function Page() {
  return <FinanceView />;
}
