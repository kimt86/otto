// 파일 탭 뷰어(O-24, 명세 4.1·4.2) — 합성 자료만. renderToStaticMarkup(DOM 없음).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FILES_CSV_COLS, FILES_JSONL_LINES, FILES_NB_OUTPUT_MAX } from "@otto/shared/files";
import { CodeView, CsvView, DocxBlocks, JsonView, MarkdownView, NotebookView, parseJsonView, parseNotebook, Unviewable, XlsxSheets } from "./files-viewers.tsx";
import { imageTarget, lineCountOf, linkTarget, parseCsv, resolveRelative, stripAnsi } from "./files-md-model.ts";

const html = (n: React.ReactNode) => renderToStaticMarkup(<>{n}</>);

describe("CodeView", () => {
  it("줄 번호는 글 마디 하나, 번호와 글이 한 스크롤 칸 안", () => {
    const h = html(<CodeView text={"a\nb\n<c>\n"} />);
    expect(h).toContain('<pre class="files-code__nums" aria-hidden="true">1\n2\n3</pre>');
    expect(h).toContain('<pre class="files-code__text">a\nb\n&lt;c&gt;\n</pre>');
    expect(h.match(/class="files-code"/g)).toHaveLength(1);
  });
  it("줄 수(끝 줄바꿈 하나는 줄로 치지 않음)", () => {
    expect(lineCountOf("")).toBe(0);
    expect(lineCountOf("a")).toBe(1);
    expect(lineCountOf("a\n")).toBe(1);
    expect(lineCountOf("a\n\nb")).toBe(3);
  });
});

describe("MarkdownView", () => {
  const md = (text: string, path = "docs/a.md") => html(<MarkdownView text={text} path={path} host="mbp" sessionId="s1" />);
  it("레포 안 링크는 파일 탭 주소, 바깥은 새 탭, 그 밖은 글자", () => {
    const h = md("[옆](b.md) [위](../README.md#x) [밖](https://e.com) [나쁜](javascript:alert(1)) [비밀](../.env) [깃](../.git/config)");
    expect(h).toContain('href="#/workshop/session/mbp/s1/files/docs/b.md"');
    expect(h).toContain('href="#/workshop/session/mbp/s1/files/README.md"');
    expect(h).toContain('href="https://e.com" target="_blank" rel="noreferrer noopener"');
    expect(h).not.toContain("javascript:");
    expect(h).toContain('<span class="files-md__deadlink">비밀</span>');
    expect(h).toContain('<span class="files-md__deadlink">깃</span>');
  });
  it("레포 그림은 원본 주소로, 바깥·data 그림은 그리지 않음", () => {
    const h = md("![가](img/a.png) ![바깥](https://e.com/x.png) ![데](data:image/png;base64,AAAA)");
    expect(h).toContain('src="/api/cc/sessions/mbp/s1/files/raw?path=docs%2Fimg%2Fa.png"');
    expect(h).not.toContain('src="https://e.com');
    expect(h).not.toContain('src="data:');
    expect(h).toContain("그림: 바깥");
  });
  it("원시 HTML 은 그리지 않는다", () => {
    const h = md('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n글 <b>굵게</b>');
    // 원시 HTML 은 요소가 되지 않는다(글자로 새어 보이는 것은 무해)
    expect(h).not.toContain("<script");
    expect(h).not.toContain("<img");
    expect(h).not.toContain("<b>");
  });
  it("주소 풀기", () => {
    expect(resolveRelative("../../x", "a/b.md")).toBeNull();
    expect(resolveRelative("./c%20d.md?q#h", "a/b.md")).toBe("a/c d.md");
    expect(imageTarget("a.svg", "x.md")).toBeNull();
    expect(linkTarget("id_rsa", "x.md")).toBeNull();
    expect(linkTarget("src/main.ts", "x.md")).toBe("src/main.ts");
    // 스크래치 문서(O-50) 안 상대 주소는 같은 스크래치 폴더 안 절대 경로로, 밖·비밀 이름은 null
    expect(imageTarget("deep7.jpg", "/tmp/claude-501/s/1/report.md")).toBe("/tmp/claude-501/s/1/deep7.jpg");
    expect(linkTarget("../b.md", "/tmp/claude-501/s/1/report.md")).toBe("/tmp/claude-501/s/b.md");
    expect(linkTarget("../../../x.md", "/tmp/claude-501/s/1/report.md")).toBeNull();
    expect(linkTarget(".env", "/tmp/claude-501/s/1/report.md")).toBeNull();
  });
});

describe("CSV", () => {
  it("따옴표·줄바꿈 든 칸·CRLF·BOM", () => {
    expect(parseCsv('﻿a,"b,""c""",d\r\n"줄\n바꿈",2\n', ",").rows).toEqual([
      ["a", 'b,"c"', "d"],
      ["줄\n바꿈", "2"],
    ]);
    expect(parseCsv("x\ty\n", "\t").rows).toEqual([["x", "y"]]);
  });
  it("5,000행 × 100열 상한", () => {
    const long = parseCsv(Array.from({ length: 5003 }, (_, i) => String(i)).join("\n"), ",");
    expect(long.rows).toHaveLength(5000);
    expect(long.cut).toBe(true);
    const wide = parseCsv(Array.from({ length: 105 }, (_, i) => i).join(","), ",");
    expect(wide.rows[0]).toHaveLength(FILES_CSV_COLS);
    expect(wide.cut).toBe(true);
    expect(parseCsv("a,b\n", ",").cut).toBe(false);
  });
  it("표로 그리고 잘렸으면 알림", () => {
    const h = html(<CsvView text={"이름,값\n<a>,1"} tsv={false} />);
    expect(h).toContain("<td>&lt;a&gt;</td>");
    expect(h).not.toContain("앞 5,000행");
    expect(html(<CsvView text={Array.from({ length: 101 }, () => "x").join(",")} tsv={false} />)).toContain("앞 5,000행");
  });
});

describe("JSON", () => {
  it("나무: 접기는 details, 글은 글자로", () => {
    const h = html(<JsonView text={'{"a":[1,true,null],"b":{"c":"<x>"}}'} lines={false} />);
    expect(h).toContain("<details");
    expect(h).toContain("&quot;&lt;x&gt;&quot;");
    expect(h).toContain("[3]");
  });
  it("못 읽으면 fallback(까닭)", () => {
    const h = html(<JsonView text="{나쁨" lines={false} fallback={(r) => <i>{r}</i>} />);
    expect(h).toMatch(/<i>JSON 을 읽지 못했습니다/);
    expect(html(<JsonView text="{" lines={false} />)).toContain("이 형식으로 보여 줄 수 없습니다");
  });
  it("JSONL: 줄마다 뿌리, 빈 줄 건너뜀, 틀린 줄 번호, 5,000줄", () => {
    const ok = parseJsonView('{"a":1}\n\n[2]\n', true);
    expect(ok.ok && ok.roots.map((r) => r.line)).toEqual([1, 3]);
    const bad = parseJsonView('{"a":1}\n{x', true);
    expect(!bad.ok && bad.reason).toMatch(/^2번째 줄/);
    const many = parseJsonView(Array.from({ length: FILES_JSONL_LINES + 3 }, (_, i) => String(i)).join("\n"), true);
    expect(many.ok && many.roots.length).toBe(FILES_JSONL_LINES);
    expect(many.ok && many.cut).toBe(true);
  });
});

describe("노트북", () => {
  const nb = (cells: unknown[]) => JSON.stringify({ nbformat: 4, cells });
  it("셀·출력(글 상한·그림·오류 ANSI 걷기)", () => {
    const big = "x".repeat(FILES_NB_OUTPUT_MAX + 10);
    const p = parseNotebook(
      nb([
        { cell_type: "markdown", source: ["# 제목\n", "<script>x</script>"] },
        {
          cell_type: "code",
          execution_count: 3,
          source: "print(1)",
          outputs: [
            { output_type: "stream", name: "stdout", text: [big] },
            { output_type: "display_data", data: { "image/png": "iVBORw0KGgo=\n", "text/plain": "<Figure>" } },
            { output_type: "error", ename: "E", evalue: "v", traceback: ["\u001b[31mTraceback\u001b[0m"] },
            { output_type: "display_data", data: { "image/png": "<svg onload=1>" } },
          ],
        },
      ]),
    );
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    const outs = p.cells[1]!.outputs;
    expect(outs[0]).toMatchObject({ kind: "text", cut: true });
    expect((outs[0] as { text: string }).text).toHaveLength(FILES_NB_OUTPUT_MAX);
    expect(outs[1]).toEqual({ kind: "image", src: "data:image/png;base64,iVBORw0KGgo=" });
    expect(outs[2]).toMatchObject({ kind: "text", text: "Traceback\n", error: true });
    expect(outs[3]).toMatchObject({ kind: "text" });
    expect(stripAnsi("\u001b[1;32mok\u001b[0m")).toBe("ok");
  });
  it("그리기: In [3], 잘림 알림, 마크다운 셀의 HTML 은 버림", () => {
    const h = html(
      <NotebookView
        text={nb([
          { cell_type: "markdown", source: "<script>a</script>제목" },
          { cell_type: "code", execution_count: 3, source: "x", outputs: [{ output_type: "stream", text: "y".repeat(FILES_NB_OUTPUT_MAX + 1) }] },
        ])}
      />,
    );
    expect(h).toContain("In [3]");
    expect(h).toContain("앞 20,000자까지만");
    expect(h).not.toContain("<script");
  });
  it("cells 가 없으면 fallback", () => {
    expect(html(<NotebookView text="{}" fallback={(r) => <i>{r}</i>} />)).toContain("cells");
  });
});

describe("xlsx·docx 그리기", () => {
  it("시트 표·고르기·잘림 알림·안내 글", () => {
    const h = html(<XlsxSheets x={{ sheets: [{ name: "가", rows: [["1", "<b>"]], truncated: true }, { name: "나", rows: [], truncated: false }] }} pick="0" onPick={() => {}} />);
    expect(h).toContain("가");
    expect(h).toContain("나");
    expect(h).toContain("&lt;b&gt;");
    expect(h).toContain("앞 2,000행");
    expect(h).toContain("글자 모양·쪽 나눔도 원본과 다를 수 있습니다");
  });
  it("docx 블록", () => {
    const h = html(
      <DocxBlocks
        blocks={[
          { kind: "heading", level: 1, text: "제목" },
          { kind: "para", text: "항목", list: { level: 1, label: "가." } },
          { kind: "placeholder", what: "그림" },
        ]}
      />,
    );
    expect(h).toContain('<h2 class="files-docx__h files-docx__h--1">제목</h2>');
    expect(h).toContain('<span class="files-docx__label">가.</span>항목');
    expect(h).toContain("[그림 — 여기서는 그리지 않음]");
  });
});

describe("Unviewable", () => {
  it("까닭 + 코드로 보기 + 내려받기", () => {
    const h = html(<Unviewable reason="깨짐" onCode={() => {}} downloadHref="/x?download=1" />);
    expect(h).toContain("이 형식으로 보여 줄 수 없습니다");
    expect(h).toContain("깨짐");
    expect(h).toContain("코드로 보기");
    expect(h).toContain('href="/x?download=1"');
  });
});
