import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReadingMarkdown } from "./reading-md.tsx";

describe("읽기 지면 마크다운(유튜브 → 글)", () => {
  const md = "## 요약\n\n**굵게** 와 [링크](https://example.com)\n\n> 인용\n\n| 항목 | 내용 |\n|---|---|\n| 무게 | 4kg |\n\n![그림](a.png)";
  const h = renderToStaticMarkup(<ReadingMarkdown md={md} imgSrc={(s) => `/x/${s}`} />);
  it("굵게·인용·제목을 날글자 없이 그린다", () => {
    expect(h).toContain("<strong>굵게</strong>");
    expect(h).toContain("<blockquote>");
    expect(h).toContain("<h2>요약</h2>");
    expect(h).not.toContain("**");
  });
  it("표는 옆으로 밀 수 있는 칸 안에 그린다", () => {
    expect(h).toContain('class="reading-md__table"');
    expect(h).toContain("<th>항목</th>");
    expect(h).toContain("<td>4kg</td>");
  });
  it("바깥 링크는 새 탭, 그림 주소는 imgSrc 로", () => {
    expect(h).toContain('href="https://example.com" target="_blank" rel="noreferrer"');
    expect(h).toContain('src="/x/a.png"');
  });
});
