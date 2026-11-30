import type { Metadata } from "next";
import { TravelView } from "@/components/travel/travel-view";

export const metadata: Metadata = { title: "여행" };

export default function TravelPage() {
  return <TravelView />;
}
