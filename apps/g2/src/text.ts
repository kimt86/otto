// 글라스 칸 글 나누기 — 가운데 칸(screen.ts BOXES.mid)의 지금 대화 요점(core g2/recap.ts)과 긴 글 줄 나누기.
// 옛 힌트 카드(hint.ts)는 2026-12-17 힌트를 모두 없애며 뺐다 — 여기엔 요점 칸이 쓰는 것만 남았다.
import { getTextWidth } from "@evenrealities/pretext";

type Measure = (s: string) => number;

/**
 * 글을 칸 폭에 맞춰 max 줄까지 나눈다(띄어쓰기에서 끊기를 좋아함). 넘치면 마지막 줄 끝을 "…"로.
 * measure: 글라스 글꼴 폭(pretext).
 */
export function wrapText(text: string, width: number, max: number, measure: Measure = getTextWidth): string[] {
  const out: string[] = [];
  let rest = text.replace(/\s+/g, " ").trim();
  while (rest && out.length < max) {
    if (measure(rest) <= width) {
      out.push(rest);
      break;
    }
    if (out.length === max - 1) {
      let m = rest.length - 1;
      while (m > 0 && measure(`${rest.slice(0, m).trimEnd()}…`) > width) m--;
      out.push(`${rest.slice(0, m).trimEnd()}…`);
      break;
    }
    let n = 1;
    while (n < rest.length && measure(rest.slice(0, n + 1)) <= width) n++;
    // 띄어쓰기가 줄 뒤쪽에 있으면 거기서 끊는다(낱말이 두 줄로 갈리지 않게)
    const sp = rest.lastIndexOf(" ", n);
    const cut = sp > n * 0.6 ? sp : n;
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return out;
}

/**
 * 지금 대화 요점 칸 글 줄들(core g2/recap.ts): 요점 하나에 한 줄(넘치면 끝 「…」, lines 개까지), 줄마다 앞에 indent(OTTO 아이콘 자리).
 * 첫 줄 앞에 OTTO 아이콘 하나(main 그림 칸), 둘째 줄부터는 들여쓰기만(2026-11-03 사용자 「꽃은 항상 1개만」).
 */
export function recapBlock(points: readonly string[], width: number, lines: number, measure: Measure = getTextWidth, indent = ""): string[] {
  return points.slice(0, Math.max(1, lines)).map((p) => `${indent}${wrapText(p, width - measure(indent), 1, measure)[0] ?? ""}`);
}
