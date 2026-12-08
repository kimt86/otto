// 목록 카드의 본문 미리보기(U37a — 모모 nanalog/use-doc-blocks.ts 자리). 모모는 화면 가까이 온 카드만 구글 문서를 받아 블록으로 뒀다(동시에 넷, 창이 닫힐 때까지 기억).
// OTTO 는 본문 마크다운이 목록 응답에 같이 오므로 받을 것이 없다 — 같은 마크다운은 한 번만 블록으로 푼다(카드가 많아도 다시 풀지 않게).
// 모양(useDocBlocks → [ref, blocks])은 모모 그대로 둬서 옮기는 앱 화면(메모·일기 — U37b)이 그대로 쓴다. ref 는 지금은 쓰지 않는다.
import { useMemo, useRef } from "react";
import { fromMarkdown, type Block } from "./doc-blocks.ts";

const cache = new Map<string, Block[]>();
const MAX = 500;

/** 마크다운 → 블록(같은 글은 한 번만 푼다) */
export function docBlocks(md: string): Block[] {
  const hit = cache.get(md);
  if (hit) return hit;
  const blocks = fromMarkdown(md);
  if (cache.size >= MAX) cache.delete(cache.keys().next().value!);
  cache.set(md, blocks);
  return blocks;
}

/** 고친 본문을 잊는다(다음에 다시 푼다) */
export const forgetDoc = (md: string) => void cache.delete(md);

/** 카드의 본문 블록 — 본문이 없으면 [] */
export function useDocBlocks<E extends Element = HTMLElement>(md: string | null | undefined) {
  const ref = useRef<E>(null);
  const blocks = useMemo(() => (md ? docBlocks(md) : []), [md]);
  return [ref, blocks] as const;
}
