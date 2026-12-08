import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { blockText, CodeBlock, copyLabel } from "./code-block.tsx";

describe("코드 블록 복사", () => {
  it("마크다운이 붙인 마지막 줄바꿈 하나만 빼고 그대로(들여쓰기·빈 줄 포함)", () => {
    expect(blockText("cd momo\n  pnpm test\n\nnode x.js\n")).toBe("cd momo\n  pnpm test\n\nnode x.js");
    expect(blockText("한 줄")).toBe("한 줄");
    expect(blockText("a\n\n")).toBe("a\n");
  });

  it("버튼 이름: 평소 '코드 복사', 복사 뒤 '복사됨', 실패 '복사 못 함'", () => {
    expect(copyLabel("idle")).toBe("코드 복사");
    expect(copyLabel("copied")).toBe("복사됨");
    expect(copyLabel("failed")).toBe("복사 못 함");
  });

  it("버튼은 글자 없이 아이콘(svg)만, aria-label·title 이 있다", () => {
    const html = renderToStaticMarkup(createElement(CodeBlock, null, createElement("code", { className: "language-sh" }, "pnpm test\n")));
    const button = /<button[^>]*>(.*?)<\/button>/s.exec(html);
    expect(button).not.toBeNull();
    const [whole, inner = ""] = button!;
    expect(whole).toContain('aria-label="코드 복사"');
    expect(whole).toContain('title="코드 복사"');
    expect(inner).toMatch(/^<svg[^>]*aria-hidden="true"/);
    expect(inner.replace(/<[^>]+>/g, "").trim()).toBe("");
    expect(html).toContain('aria-live="polite"');
  });
});
