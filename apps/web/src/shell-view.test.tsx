// 터미널 화면의 폰 몫(shell-view · term-keys): 「글 고르기」 판과 열쇠 줄.
import { readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShellPick } from "./shell-view.tsx";
import { TermKeys } from "./term-keys.tsx";

const noop = () => {};
const css = readFileSync(path.join(import.meta.dirname, "shell-view.css"), "utf8");

describe("글 고르기 판", () => {
  it("줄마다 고를 수 있는 글, 복사·모두 복사·닫기", () => {
    const h = renderToStaticMarkup(<ShellPick pick={{ lines: ["ls", "a b"], at: 1 }} font={12} onClose={noop} onCopied={noop} />);
    expect(h.match(/shv__pickline/g)).toHaveLength(2);
    for (const w of [">복사<", ">모두 복사<", ">닫기<"]) expect(h).toContain(w);
  });
});

describe("열쇠 줄 — 낱말·괘선 꼴", () => {
  const h = renderToStaticMarkup(<TermKeys onKey={noop} onFocus={noop} ctrl={false} onCtrl={noop} />);
  it("키 이름만, 자판은 낱말 「자판」, Enter 는 「실행」", () => {
    expect(h).toContain(">자판<");
    expect(h).toContain(">실행<");
    expect(h).not.toContain("⌨");
    expect(h).not.toContain("⏎");
    expect(h).not.toContain("term__key");
  });
  it("Ctrl 은 눌림 상태를 알린다", () => {
    expect(h).toMatch(/aria-pressed="false"[^>]*>Ctrl</);
    expect(renderToStaticMarkup(<TermKeys onKey={noop} onFocus={noop} ctrl onCtrl={noop} />)).toMatch(/aria-pressed="true"[^>]*>Ctrl</);
  });
});

describe("shell-view.css — 새 디자인 규칙", () => {
  it("옛 앱에서 옮겨 온 규칙이 없다", () => {
    expect(css).not.toContain("옛 앱에서 옮겨 온 규칙");
    for (const old of [".topbar", ".btn", ".dock ", ".dock-tab", ".sd__", ".term__", ".conversation"]) expect(css).not.toContain(old);
  });
  it("hex 색 0, 400·700 밖 굵기 0, 글꼴 이름 직접 쓰기 0", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/font-weight:(?!\s*(?:400|700|inherit)\b)/);
    expect(css).not.toMatch(/font-family:\s*["']?[A-Z]/);
  });
});
