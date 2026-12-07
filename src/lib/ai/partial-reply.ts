const ESC: Record<string, string> = { n: "\n", t: " ", r: "", b: "", f: "", '"': '"', "\\": "\\", "/": "/" };

/**
 * 쓰는 중인 JSON 조각에서 "reply" 문자열을 지금까지 나온 만큼 꺼낸다 (아직 없으면 undefined).
 * 끝이 덜 온 이스케이프(\ · \u00)는 다음 조각을 기다린다.
 */
export function partialReply(raw: string): string | undefined {
  const m = /(?<!\\)"reply"\s*:\s*"/.exec(raw);
  if (!m) return undefined;
  let out = "";
  for (let i = m.index + m[0].length; i < raw.length; ) {
    const c = raw[i];
    if (c === '"') break;
    if (c !== "\\") {
      out += c;
      i += 1;
      continue;
    }
    const n = raw[i + 1];
    if (n === undefined) break;
    if (n === "u") {
      const hex = raw.slice(i + 2, i + 6);
      if (hex.length < 4) break;
      out += String.fromCharCode(parseInt(hex, 16));
      i += 6;
      continue;
    }
    out += ESC[n] ?? n;
    i += 2;
  }
  return out.trimStart();
}
