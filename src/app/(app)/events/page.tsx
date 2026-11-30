import { redirect } from "next/navigation";

/** v1.x의 '일정·관계' 탭은 '가족·육아'로 개편됐다 — 북마크 호환용 */
export default function Page() {
  redirect("/family");
}
