import type { Metadata } from "next";
import { GrowthView } from "@/components/growth/growth-view";

export const metadata: Metadata = { title: "성장·취미" };

export default function Page() {
  return <GrowthView />;
}
