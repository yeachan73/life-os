"use client";

import { useEffect } from "react";

/**
 * 숫자 중간 줄바꿈 막기 (앱 전체).
 *
 * iOS Safari는 `word-break: keep-all`에서 "6,000엔"을 "6," / "000엔"처럼 쉼표 뒤에서 끊기도 한다
 * (데스크톱 WebKit · Chrome에선 재현되지 않는 엔진 차이). CSS로는 숫자 묶음만 골라 막을 방법이 없어서,
 * 화면의 글자 마디에서 숫자 사이 쉼표 · 점 뒤에 '단어 이음표'(U+2060 WORD JOINER, 폭 0 · 줄바꿈 금지)를 넣는다.
 * - 화면 표시만 바뀐다: 데이터 · 복사 버튼 · AI에 보내는 글은 원래 문자열 그대로.
 * - 하이드레이션이 끝난 뒤(useEffect) 붙고, 이후 새로 그려진 글자도 MutationObserver로 따라간다.
 * - 입력칸 · 코드 블록은 건드리지 않는다. 한 번 넣으면 패턴이 더는 맞지 않아 반복 변경이 없다.
 */
const WJ = "⁠";
const NEEDS = /\d[,.]\d/;
const FIX = /(\d)([,.])(?=\d)/g;
const SKIP = "textarea, input, script, style, code, pre, [contenteditable]";

function fixText(node: Text) {
  const v = node.nodeValue;
  if (!v || !NEEDS.test(v)) return;
  const parent = node.parentElement;
  if (!parent || parent.closest(SKIP)) return;
  node.nodeValue = v.replace(FIX, `$1$2${WJ}`);
}

function fixTree(root: Node) {
  if (root.nodeType === Node.TEXT_NODE) return fixText(root as Text);
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = walker.nextNode())) fixText(n as Text);
}

export function NumberWrapGuard() {
  useEffect(() => {
    fixTree(document.body);
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === "characterData") fixText(r.target as Text);
        else r.addedNodes.forEach(fixTree);
      }
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
