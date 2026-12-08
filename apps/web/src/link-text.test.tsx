// 글 속 주소를 링크로(link-text.tsx)
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LinkText, splitLinks } from "./link-text.tsx";

describe("글 속 주소 → 링크", () => {
  it("주소만 링크로, 앞뒤 글과 줄바꿈은 그대로", () => {
    expect(splitLinks("시안은 https://claude.ai/artifact/abc 입니다.\n볼까요?")).toEqual([
      { text: "시안은 " },
      { text: "https://claude.ai/artifact/abc", href: "https://claude.ai/artifact/abc" },
      { text: " 입니다.\n볼까요?" },
    ]);
  });
  it("끝의 문장 부호·짝 없는 괄호·붙은 조사는 링크 밖, 주소 안 짝 맞는 괄호는 안", () => {
    const hrefs = (s: string) => splitLinks(s).filter((p) => p.href).map((p) => p.href);
    expect(hrefs("여기(https://a.com/x)를 보세요.")).toEqual(["https://a.com/x"]);
    expect(hrefs("https://a.com/x.")).toEqual(["https://a.com/x"]);
    expect(hrefs("https://a.com/x를 열까요?")).toEqual(["https://a.com/x"]);
    expect(hrefs("https://ko.wikipedia.org/wiki/A_(B) 와 http://b.io/?q=1&r=2")).toEqual(["https://ko.wikipedia.org/wiki/A_(B)", "http://b.io/?q=1&r=2"]);
    expect(hrefs("주소 없음 https:// 만")).toEqual([]);
    expect(splitLinks("여기(https://a.com/x)를").map((p) => p.text).join("")).toBe("여기(https://a.com/x)를");
  });
  it("그리기: 새 창 링크, 주소가 없으면 글 그대로", () => {
    const html = renderToStaticMarkup(<p><LinkText text="보기 https://a.com/x 끝" /></p>);
    expect(html).toBe('<p>보기 <a class="linktext" href="https://a.com/x" target="_blank" rel="noreferrer">https://a.com/x</a> 끝</p>');
    expect(renderToStaticMarkup(<p><LinkText text="<b>그냥 글</b>" /></p>)).toBe("<p>&lt;b&gt;그냥 글&lt;/b&gt;</p>");
  });
});
