// 글 조각 표·편집 적용(decisions O-24, 명세 6.3·6.6절). 합성 자료만.
import { describe, expect, it } from "vitest";
import { applySourceEdits, editsToSource, encodePieceText, fileEolOf, headInsertAt, htmlPieces, isUtf8Text, pieceSourceEdit } from "./html-text.ts";

const texts = (src: string) => htmlPieces(src).map((p) => p.text);

describe("htmlPieces", () => {
  it("태그·주석·doctype·CDATA 를 빼고 글 노드만, 번호는 0 부터", () => {
    const src = "<!doctype html><html><head><title>제목</title></head><body><h1>안녕</h1><!-- 주석 --><p>둘<b>셋</b></p><![CDATA[x]]></body></html>";
    const ps = htmlPieces(src);
    expect(ps.map((p) => p.text)).toEqual(["안녕", "둘", "셋"]);
    expect(ps.map((p) => p.i)).toEqual([0, 1, 2]);
    for (const p of ps) expect(src.slice(p.start, p.end)).toBe(p.text);
  });

  it("문자 참조를 푼다(이름·숫자·16진·옛 이름 ; 없이·C1 바꿈·잘못된 숫자)", () => {
    expect(texts("<p>a &amp; b&lt;c&gt; d&nbsp;e</p>")).toEqual(["a & b<c> d e"]);
    expect(texts("<p>&#65;&#x42;&#X43;&#128;&#0;&#xD800;&#x110000;</p>")).toEqual(["ABC€���"]);
    // 옛 이름은 ; 없이도: &notit; → ¬it;, &copy2 → ©2, 모르는 이름은 그대로
    expect(texts("<p>&notit; &copy2 &zzz; & x</p>")).toEqual(["¬it; ©2 &zzz; & x"]);
    expect(texts("<p>&notin;&NotEqualTilde;</p>")).toEqual(["∉≂̸"]);
  });

  it("CRLF·CR 은 LF 로", () => {
    expect(texts("<p>a\r\nb\rc</p>")).toEqual(["a\nb\nc"]);
  });

  it("BOM 은 0번 글자로 두되 조각에 넣지 않는다", () => {
    const ps = htmlPieces("﻿가나<p>다</p>");
    expect(ps.map((p) => [p.start, p.text])).toEqual([
      [1, "가나"],
      [6, "다"],
    ]);
  });

  it("<pre>·<listing> 바로 뒤 줄바꿈 하나는 빼고 그 뒤에서 시작", () => {
    const src = "<pre>\n\n코드</pre><listing>\r\nx</listing><div>\ny</div>";
    const ps = htmlPieces(src);
    expect(ps.map((p) => p.text)).toEqual(["\n코드", "x", "\ny"]);
    expect(ps[0]!.start).toBe(6);
  });

  it("raw text 요소·template·svg·math 안은 뺀다", () => {
    const src =
      "<script>var a='<p>x</p>';</script><style>p{}</style><textarea>t</textarea><title>T</title><xmp><b>x</b></xmp><noscript>n</noscript><iframe>i</iframe>" +
      "<template><p>안</p></template><svg><text>그림</text><svg><g>깊이</g></svg>밖아님</svg><math><mi>x</mi></math><p>보임</p>";
    expect(texts(src)).toEqual(["보임"]);
  });

  it("</script 뒤에 이름 글자가 붙으면 끝이 아니다", () => {
    expect(texts("<script>a</scripts>b</script><p>c</p>")).toEqual(["c"]);
  });

  it("plaintext 뒤 전부를 뺀다", () => {
    expect(texts("<p>a</p><plaintext><p>b")).toEqual(["a"]);
  });

  it("ASCII 공백만인 조각은 빼고 NBSP 는 남긴다", () => {
    expect(texts("<ul>\n  <li>a</li>\n  <li>&nbsp;</li>\n</ul>")).toEqual(["a", " "]);
  });

  it("깨진 HTML: 태그가 아닌 < , 따옴표 안 > , 닫히지 않은 주석·태그", () => {
    expect(texts("<p>1 < 2 <3 a<-b</p>")).toEqual(["1 < 2 <3 a<-b"]);
    expect(texts('<a title="x>y" href=\'a>b\'>링크</a>')).toEqual(["링크"]);
    expect(texts("<p>a</p><!-- 끝 없음 <p>b</p>")).toEqual(["a"]);
    expect(texts("<p>a</p><div class=")).toEqual(["a"]);
    expect(texts("<p>a</><b>c</b></ 7>d")).toEqual(["a", "c", "d"]);
  });
});

describe("pieceSourceEdit · editsToSource · applySourceEdits", () => {
  it("가운데만 새로 쓰고 원본 &nbsp; 는 바이트 그대로", () => {
    const src = "<p>앞&nbsp;가운데 &amp; 뒤</p>";
    const [p] = htmlPieces(src);
    const e = pieceSourceEdit(src, p!, "앞 바꿈 & 뒤", "\n");
    const out = src.slice(0, e.start) + e.text + src.slice(e.end);
    expect(out).toBe("<p>앞&nbsp;바꿈 &amp; 뒤</p>");
    expect(e.start).toBeGreaterThan(src.indexOf("&nbsp;") + 5);
  });

  it("새 글의 & < > NBSP 는 참조로", () => {
    expect(encodePieceText("a&b<c>d ")).toBe("a&amp;b&lt;c&gt;d&nbsp;");
    const src = "<p>x</p>";
    const r = editsToSource(src, htmlPieces(src), [{ i: 0, old: "x", text: "<b>& " }]);
    expect(r.ok && applySourceEdits(src, r.sourceEdits)).toEqual({ ok: true, out: "<p>&lt;b&gt;&amp;&nbsp;</p>" });
  });

  it("줄바꿈은 조각의 줄끝, 없으면 파일의 줄끝", () => {
    const crlf = "<html>\r\n<p>a\r\nb</p>\r\n<p>c</p>";
    expect(fileEolOf(crlf)).toBe("\r\n");
    const ps = htmlPieces(crlf);
    const r = editsToSource(crlf, ps, [
      { i: 0, old: "a\nb", text: "a\nx\nb" },
      { i: 1, old: "c", text: "c\nd" },
    ]);
    expect(r.ok && applySourceEdits(crlf, r.sourceEdits)).toEqual({ ok: true, out: "<html>\r\n<p>a\r\nx\r\nb</p>\r\n<p>c\r\nd</p>" });
    const lfPieceInCrlfFile = "<p>a\nb</p>\r\n";
    const p2 = htmlPieces(lfPieceInCrlfFile)[0]!;
    const e = pieceSourceEdit(lfPieceInCrlfFile, p2, "a\nb\nc", "\r\n");
    expect(e.text).toBe("\nc");
    expect(fileEolOf("no newline")).toBe("\n");
  });

  it("앞의 맨 & 와 새 글이 이어져 참조가 되면 조각 전체를 다시 쓴다", () => {
    const src = "<p>R & D</p>";
    const p = htmlPieces(src)[0]!;
    expect(p.text).toBe("R & D");
    const e = pieceSourceEdit(src, p, "R &amp; D", "\n");
    const out = src.slice(0, e.start) + e.text + src.slice(e.end);
    expect(htmlPieces(out)[0]!.text).toBe("R &amp; D");
  });

  it("대리 글자 쌍·참조를 쪼개지 않는다", () => {
    const src = "<p>😀&#x1F600;끝</p>";
    const p = htmlPieces(src)[0]!;
    expect(p.text).toBe("😀😀끝");
    const e = pieceSourceEdit(src, p, "😀😁끝", "\n");
    expect(src.slice(e.start, e.end)).toBe("&#x1F600;");
    expect(e.text).toBe("😁");
  });

  it("고친 범위 밖은 바이트까지 같다(왕복)", () => {
    const src = "﻿<!doctype html>\r\n<html><head><style>p{color:red}</style></head><body>\r\n<h1>제목&nbsp;하나</h1>\r\n<p>본문 &copy; 2026</p><svg><text>그림</text></svg>\r\n</body></html>";
    const ps = htmlPieces(src);
    const r = editsToSource(src, ps, [{ i: 1, old: "본문 © 2026", text: "본문 © 2027" }]);
    if (!r.ok) throw new Error(r.reason);
    expect(r.changed).toBe(1);
    const a = applySourceEdits(src, r.sourceEdits);
    if (!a.ok) throw new Error(a.reason);
    expect(a.out).toBe(src.replace("2026", "2027"));
  });

  it("old 가 다르거나 번호가 겹치면 거절, 같은 글은 뺀다", () => {
    const src = "<p>a</p><p>b</p>";
    const ps = htmlPieces(src);
    expect(editsToSource(src, ps, [{ i: 0, old: "x", text: "y" }])).toMatchObject({ ok: false, i: 0 });
    expect(editsToSource(src, ps, [{ i: 9, old: "a", text: "y" }])).toMatchObject({ ok: false, i: 9 });
    expect(
      editsToSource(src, ps, [
        { i: 0, old: "a", text: "y" },
        { i: 0, old: "a", text: "z" },
      ]),
    ).toMatchObject({ ok: false });
    expect(editsToSource(src, ps, [{ i: 1, old: "b", text: "b" }])).toEqual({ ok: true, sourceEdits: [], changed: 0 });
  });

  it("applySourceEdits: 조각 밖·조각 둘에 걸침·겹침·태그 글자를 거절", () => {
    const src = "<p>abc</p><p>def</p>";
    expect(applySourceEdits(src, [{ start: 0, end: 2, text: "x" }])).toMatchObject({ ok: false });
    expect(applySourceEdits(src, [{ start: 4, end: 14, text: "x" }])).toMatchObject({ ok: false });
    expect(
      applySourceEdits(src, [
        { start: 3, end: 5, text: "x" },
        { start: 4, end: 6, text: "y" },
      ]),
    ).toMatchObject({ ok: false, reason: expect.stringContaining("겹") });
    expect(applySourceEdits(src, [{ start: 3, end: 4, text: "<script>" }])).toMatchObject({ ok: false });
    expect(applySourceEdits(src, [{ start: 3, end: 6, text: "xyz" }])).toEqual({ ok: true, out: "<p>xyz</p><p>def</p>" });
    // 조각 끝에 붙이기(빈 범위)
    expect(applySourceEdits(src, [{ start: 6, end: 6, text: "!" }])).toEqual({ ok: true, out: "<p>abc!</p><p>def</p>" });
  });
});

describe("headInsertAt · isUtf8Text", () => {
  it("<head> 뒤, 없으면 <html> 뒤, 없으면 doctype 뒤, 없으면 맨 앞(BOM 뒤)", () => {
    expect(headInsertAt("<!doctype html><html lang=ko><head data-x='>'><title>t</title>")).toBe("<!doctype html><html lang=ko><head data-x='>'>".length);
    expect(headInsertAt("<!doctype html><html><body>")).toBe("<!doctype html><html>".length);
    expect(headInsertAt("<!DOCTYPE html>\n<p>x")).toBe("<!DOCTYPE html>".length);
    expect(headInsertAt("﻿<p>x</p>")).toBe(1);
    expect(headInsertAt("<!-- <head> --><p>x</p>")).toBe(0);
  });

  it("UTF-8 엄격 읽기, BOM 은 남기고 NUL 이면 null", () => {
    expect(isUtf8Text(new Uint8Array([0xef, 0xbb, 0xbf, 0x61]))).toBe("﻿a");
    expect(isUtf8Text(new Uint8Array([0x61, 0x00]))).toBeNull();
    expect(isUtf8Text(new Uint8Array([0xff, 0x61]))).toBeNull();
    expect(isUtf8Text(new TextEncoder().encode("한글"))).toBe("한글");
  });
});
