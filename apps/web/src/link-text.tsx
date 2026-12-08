// 글 속 주소(http·https)를 누를 수 있는 링크로(2026-11-26 사용자 「질문 카드의 링크도 클릭 가능하게」).
// 질문 카드·승인 카드의 글은 마크다운이 아니라 글 그대로라 주소가 눌리지 않았다. 줄바꿈·빈칸은 그대로 둔다(겉 칸의 white-space 가 맡는다).
// 주소 끝의 문장 부호(.,;:!?'"」』)와 짝 없는 닫는 괄호는 링크에 넣지 않는다 — 「(https://a.com/x)를」 은 `)` 앞까지(markdown-links.ts 와 같은 생각).
import type { ReactNode } from "react";
import { unmatchedClose } from "./markdown-links.ts";

export interface TextPiece {
  text: string;
  /** 주소면 그 주소 */
  href?: string;
}

const URL_RE = /https?:\/\/[^\s<>"'`]+/g;
const TAIL_RE = /[.,;:!?'"。、」』》〉\]}]+$/;

/** 글을 글 조각·주소 조각으로 나눈다(순수) */
export function splitLinks(text: string): TextPiece[] {
  const out: TextPiece[] = [];
  let at = 0;
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0];
    const close = unmatchedClose(url);
    if (close >= 0) url = url.slice(0, close);
    // 주소 바로 뒤에 붙은 한글 조사(「https://a.com/x를」)는 주소가 아니다 — 한글이 시작되는 곳에서 끊는다
    const ko = url.search(/[가-힣ㄱ-ㅎㅏ-ㅣ]/);
    if (ko >= 0) url = url.slice(0, ko);
    url = url.replace(TAIL_RE, "");
    if (!/^https?:\/\/[^/]/.test(url)) continue;
    const start = m.index!;
    if (start > at) out.push({ text: text.slice(at, start) });
    out.push({ text: url, href: url });
    at = start + url.length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}

/** 글 그대로 그리되 주소만 새 창 링크로. 고르는 칸(label) 안에서 눌러도 그 보기가 골라지지 않게 누름을 위로 올리지 않는다 */
export function LinkText({ text }: { text: string }): ReactNode {
  const pieces = splitLinks(text);
  if (!pieces.some((p) => p.href)) return text;
  return pieces.map((p, i) =>
    p.href ? (
      <a key={i} className="linktext" href={p.href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
        {p.text}
      </a>
    ) : (
      p.text
    ),
  );
}
