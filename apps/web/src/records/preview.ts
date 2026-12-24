// 카드 본문 미리보기(일기·메모) — 본문 블록 앞쪽의 글 문단에서 몇 줄. 빈 줄은 건너뛰고 글머리는 •, 긴 줄은 자른다(모모 lib memo/memo.ts previewLines).
import type { Block } from "./doc-blocks.ts";

export function previewLines(blocks: Block[], max = 6, width = 120): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.kind !== "text") continue;
    for (const line of b.text.split("\n")) {
      // 첨부 줄은 주소 없이 이름만
      const t = line.trim().replace(/^\[([^\]]+)\]\(\/api\/[^)\s]+\)$/, "$1");
      if (!t) continue;
      const s = t.length > width ? `${t.slice(0, width - 1)}…` : t;
      out.push(b.bullet ? `• ${s}` : s);
      if (out.length >= max) return out;
    }
  }
  return out;
}
