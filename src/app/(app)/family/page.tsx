import type { Metadata } from "next";
import { FamilyView } from "@/components/family/family-view";

export const metadata: Metadata = { title: "가족·육아" };

export default function Page() {
  return <FamilyView />;
}
