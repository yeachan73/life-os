import { Baby, House, Plane, Repeat, Sprout, Wallet, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  short: string;
  icon: LucideIcon;
  /** 모바일 하단 탭 바에 직접 노출할지 — 나머지는 '전체' 시트로 들어간다 */
  mobileTab: boolean;
}

/**
 * 모바일 하단 탭: 홈 · 가족 · 자산 · 성장 · 전체(주기 · 여행 · 설정 시트) — 매일 여는 탭을 앞에 두고,
 * 일정이 있을 때만 여는 주기 · 여행은 시트로 보낸다.
 * PC 사이드바: 6개 전부를 **같은 순서로** (하단 탭 → 전체 시트) — 기기를 바꿔도 메뉴 위치가 같게.
 */
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "홈", short: "홈", icon: House, mobileTab: true },
  { href: "/family", label: "가족 · 육아", short: "가족", icon: Baby, mobileTab: true },
  { href: "/finance", label: "자산 · 소비", short: "자산", icon: Wallet, mobileTab: true },
  { href: "/growth", label: "성장 · 취미", short: "성장", icon: Sprout, mobileTab: true },
  { href: "/care", label: "주기 · 관리", short: "주기", icon: Repeat, mobileTab: false },
  { href: "/travel", label: "여행", short: "여행", icon: Plane, mobileTab: false },
];

/** 하단 탭 순서 (전체 버튼은 app-shell에서 마지막에 붙인다) */
export const MOBILE_TABS = NAV_ITEMS.filter((n) => n.mobileTab);
/** '전체' 시트에 들어가는 탭 */
export const MORE_NAV = NAV_ITEMS.filter((n) => !n.mobileTab);

export function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}
