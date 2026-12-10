// HTML 글자 편집 모드 응답(decisions O-24, 명세 6.4절 3번). 합성 자료만.
import { htmlPieces } from "@otto/shared/html-text";
import { describe, expect, it } from "vitest";
import { EDIT_FRAME_JS, editModeHtml, scriptJson } from "./html-edit.ts";

const CFG = { nonce: "N1", sha256: "a".repeat(64), parentOrigin: "https://otto.example" };
const strip = (s: string) => s.replace(/<script>[\s\S]*?\}\)\(\{[\s\S]*?\}\);<\/script>/, "").replace(/<!--otto-edit:N1:\d+-->/g, "");

describe("editModeHtml", () => {
  it("<head> 맨 앞에 스크립트, 조각마다 바로 앞에 주석 — 그 밖은 그대로", () => {
    const src = "<!doctype html><html><head><title>t</title></head><body><h1>가</h1><p>나 &amp; 다</p></body></html>";
    const pieces = htmlPieces(src);
    const out = editModeHtml(src, pieces, CFG);
    expect(out.startsWith("<!doctype html><html><head><script>")).toBe(true);
    expect(out).toContain("<h1><!--otto-edit:N1:0-->가</h1><p><!--otto-edit:N1:1-->나 &amp; 다</p>");
    expect(out.match(/<!--otto-edit:N1:\d+-->/g)).toHaveLength(pieces.length);
    expect(strip(out)).toBe(src);
  });

  it("head 가 없으면 <html> 뒤, 그것도 없으면 맨 앞(BOM 뒤)", () => {
    expect(editModeHtml("<html lang=ko><p>x</p>", htmlPieces("<html lang=ko><p>x</p>"), CFG).startsWith("<html lang=ko><script>")).toBe(true);
    const bom = "﻿x<p>y</p>";
    const out = editModeHtml(bom, htmlPieces(bom), CFG);
    expect(out.startsWith("﻿<script>")).toBe(true);
    // 첫 조각이 스크립트 자리와 같은 곳에서 시작하면 스크립트가 앞
    expect(out).toMatch(/<\/script><!--otto-edit:N1:0-->x<p><!--otto-edit:N1:1-->y/);
  });

  it("설정 JSON 이 </script·<!-- 를 만들지 않는다", () => {
    const src = "<p>&lt;/script&gt;&lt;!--</p>";
    const out = editModeHtml(src, htmlPieces(src), CFG);
    const script = out.slice(out.indexOf("<script>") + 8, out.indexOf("</script>"));
    expect(script).not.toMatch(/<\/script|<!--/i);
    expect(JSON.parse(scriptJson({ a: "</script><!--\u2028" }))).toEqual({ a: "</script><!--\u2028" });
    expect(out.indexOf("</script>")).toBe(out.lastIndexOf("</script>"));
  });

  it("칸 스크립트는 문법이 맞는 함수 식이고 부모 출처로만 보낸다", () => {
    expect(() => new Function(`return ${EDIT_FRAME_JS};`)).not.toThrow();
    expect(typeof new Function(`return ${EDIT_FRAME_JS};`)()).toBe("function");
    expect(EDIT_FRAME_JS).toContain("ev.source !== window.parent");
    expect(EDIT_FRAME_JS).toContain("CFG.parentOrigin");
    expect(EDIT_FRAME_JS).not.toMatch(/fetch\(|XMLHttpRequest|<\/script/i);
  });
});
