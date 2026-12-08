import { createElement, Fragment, type ReactNode } from "react";

/**
 * 괄호 묶음이 줄 끝에서 갈라지지 않게 한다.
 * 한글은 `word-break: keep-all`이라 띄어쓰기에서만 줄이 바뀌는데, 괄호 **안**의 띄어쓰기에서 끊기면
 * `7일 전(중요` / `일정은 14일 전)부터`처럼 괄호를 연 채 줄이 바뀐다.
 *
 * 방법: 괄호와 거기 붙은 어절(`전(중요 일정은 14일 전)부터`)을 inline-block 한 덩어리로 감싼다.
 * - 줄에 남은 자리가 모자라면 덩어리째 다음 줄로 간다.
 * - 덩어리가 한 줄보다 길면(좁은 칸) 그 안의 띄어쓰기에서만 줄을 바꾼다 — 글자 중간에서 끊지 않는다.
 *   (띄어쓰기를 줄바꿈 없는 공백으로 바꾸는 방식은 긴 괄호가 좁은 칸에서 `아기침|대`처럼 글자 중간에서 끊겨서 쓰지 않는다)
 * 순수 함수라 서버 · 클라이언트 렌더가 같다(하이드레이션 불일치 없음).
 */
const GROUP = /\S*[(（][^()（）\n]* [^()（）\n]*[)）]\S*/g;
/** 줄 바꿈 · 말줄임 · 취소선을 부모와 같게 */
const CHUNK_CLASS = "inline-block max-w-full [text-decoration:inherit]";

export function keepParens(text: string | null | undefined): ReactNode {
  if (!text || (!text.includes("(") && !text.includes("（"))) return text;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(GROUP)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(createElement("span", { className: CHUNK_CLASS }, m[0]));
    last = at + m[0].length;
  }
  if (!parts.length) return text;
  if (last < text.length) parts.push(text.slice(last));
  return createElement(Fragment, null, ...parts);
}

/** ReactNode용: 문자열 자식만 바꾸고 요소는 그대로 둔다 */
export function keepParensNode(node: ReactNode): ReactNode {
  if (typeof node === "string") return keepParens(node);
  if (!Array.isArray(node)) return node;
  return createElement(Fragment, null, ...node.map((part) => (typeof part === "string" ? keepParens(part) : part)));
}

/**
 * 문자열만 받는 곳(placeholder 등)용: 짧은 괄호(16자 이하) 안 띄어쓰기를 줄바꿈 없는 공백으로.
 * 긴 괄호는 좁은 칸에서 글자 중간에 끊길 수 있어 그대로 둔다.
 */
export function keepParensText(text: string): string {
  if (!text.includes("(") && !text.includes("（")) return text;
  return text.replace(/[(（][^()（）\n]{1,200}[)）]/g, (g) => (g.length > 16 ? g : g.replace(/ /g, " ")));
}
