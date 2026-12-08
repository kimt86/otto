import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { MD_PLUGINS, unmatchedClose } from "./markdown-links.ts";

const html = (s: string) => renderToStaticMarkup(<Markdown remarkPlugins={MD_PLUGINS}>{s}</Markdown>);

describe("괄호 속 자동 링크(사용자 10-30)", () => {
  it("짝 없는 ) 앞에서 끊고, 뒤 글자는 글로 남긴다", () => {
    expect(html("페이지(https://claude.ai/artifact/FLRSn4)를 보시고")).toBe(
      '<p>페이지(<a href="https://claude.ai/artifact/FLRSn4">https://claude.ai/artifact/FLRSn4</a>)를 보시고</p>',
    );
  });
  it("여는 괄호 없이 붙은 ) 도 끊는다", () => {
    expect(html("주소 https://a.com/x)를")).toBe('<p>주소 <a href="https://a.com/x">https://a.com/x</a>)를</p>');
  });
  it("주소 안의 짝 맞는 괄호는 살린다", () => {
    expect(html("(https://en.wikipedia.org/wiki/Foo_(bar))에서")).toBe(
      '<p>(<a href="https://en.wikipedia.org/wiki/Foo_(bar)">https://en.wikipedia.org/wiki/Foo_(bar)</a>)에서</p>',
    );
    expect(html("https://en.wikipedia.org/wiki/Foo_(bar) 참고")).toBe(
      '<p><a href="https://en.wikipedia.org/wiki/Foo_(bar)">https://en.wikipedia.org/wiki/Foo_(bar)</a> 참고</p>',
    );
  });
  it("www. 자동 링크도 같다", () => {
    expect(html("(www.a.com/x)에서")).toBe('<p>(<a href="http://www.a.com/x">www.a.com/x</a>)에서</p>');
  });
  it("괄호 뒤가 빈칸·구두점이면 예전처럼", () => {
    expect(html("(https://a.com/x) 보고")).toBe('<p>(<a href="https://a.com/x">https://a.com/x</a>) 보고</p>');
    expect(html("(https://a.com/x).")).toBe('<p>(<a href="https://a.com/x">https://a.com/x</a>).</p>');
  });
  it("[글](주소)·<주소> 꼴은 건드리지 않는다", () => {
    expect(html("[보기](https://a.com/x)를")).toBe('<p><a href="https://a.com/x">보기</a>를</p>');
    expect(html("<https://a.com/x)y>")).toBe('<p><a href="https://a.com/x)y">https://a.com/x)y</a></p>');
  });
  it("코드 안 주소는 링크가 아니다", () => {
    expect(html("`(https://a.com/x)를`")).toBe("<p><code>(https://a.com/x)를</code></p>");
  });
});

describe("unmatchedClose", () => {
  it("짝 없는 첫 ) 자리", () => {
    expect(unmatchedClose("a)b")).toBe(1);
    expect(unmatchedClose("a(b)c)d")).toBe(5);
    expect(unmatchedClose("a(b)c")).toBe(-1);
  });
});
