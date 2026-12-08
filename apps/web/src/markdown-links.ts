// 마크다운 플러그인 묶음 — 웹의 모든 Markdown 이 같이 쓴다(GFM + 괄호 속 자동 링크 자르기).
// GFM 자동 링크는 빈칸까지 이어져서 `(https://a.com/x)를` 처럼 `)` 뒤에 한글이 붙으면 링크가 `)를` 까지 먹는다
// (remark-gfm 4.0.1 — 끝 구두점 `)` 는 링크 맨 끝일 때만 떼어 낸다). 사용자 10-30 「괄호 안에 있는 링크는 괄호) 전에서 끊어줘」.
// 자동 링크(주소 글 그대로)만 짝 없는 첫 `)` 앞에서 자르고 나머지는 글로 둔다. `[글](주소)`·`<주소>` 꼴은 그대로,
// 주소 안의 짝 맞는 괄호(위키 주소 등)는 살린다.
import remarkGfm from "remark-gfm";

type MdNode = { type: string; value?: string; url?: string; children?: MdNode[]; position?: { start: { offset?: number } } };

/** 짝 없는 첫 `)` 의 자리(없으면 -1) */
export function unmatchedClose(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")") {
      if (depth === 0) return i;
      depth--;
    }
  }
  return -1;
}

/** 원문에서 주소 글 그대로 쓴 자동 링크인가(`[`·`<` 로 시작하지 않고 글 하나가 주소의 끝과 같다) */
function literalText(link: MdNode, src: string): string | null {
  const only = link.children?.length === 1 ? link.children[0]! : null;
  if (!only || only.type !== "text" || !only.value || !link.url?.endsWith(only.value)) return null;
  const at = link.position?.start.offset;
  if (at === undefined || src[at] === "[" || src[at] === "<") return null;
  return only.value;
}

function trim(node: MdNode, src: string): void {
  const kids = node.children;
  if (!kids) return;
  for (let i = 0; i < kids.length; i++) {
    const k = kids[i]!;
    if (k.type === "link") {
      const text = literalText(k, src);
      const cut = text === null ? -1 : unmatchedClose(text);
      if (text !== null && cut > 0) {
        const rest = text.slice(cut);
        k.url = k.url!.slice(0, k.url!.length - rest.length);
        k.children = [{ type: "text", value: text.slice(0, cut) }];
        kids.splice(i + 1, 0, { type: "text", value: rest });
        i++;
      }
      continue;
    }
    trim(k, src);
  }
}

/** remark 플러그인: 자동 링크를 짝 없는 `)` 앞에서 자른다(remark-gfm 뒤에) */
export function remarkParenAutolink() {
  return (tree: MdNode, file: { value?: unknown }) => trim(tree, String(file.value ?? ""));
}

/** 웹 Markdown 의 remarkPlugins */
export const MD_PLUGINS = [remarkGfm, remarkParenAutolink];
