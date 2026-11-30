import type { Metadata } from "next";
import { CareView } from "@/components/care/care-view";

export const metadata: Metadata = { title: "주기·관리" };

export default function Page() {
  return <CareView />;
}
