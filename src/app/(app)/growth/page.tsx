import type { Metadata } from "next";
import { GrowthView } from "@/components/growth/growth-view";

export const metadata: Metadata = { title: "건강·성장" };

export default function Page() {
  return <GrowthView />;
}
