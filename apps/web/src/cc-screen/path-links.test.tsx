import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ReplyBlock, ToolRow } from "./turn.tsx";
import { fileLinkOf } from "./file-window.ts";
import { findPaths, localPathOf, pathTarget, SessionPathContext } from "./path-links.tsx";
import type { ToolStep, Turn } from "./turns.ts";

const CWD = "/Users/a/Projects/momo";
const ctx = { host: "mbp", sessionId: "s1", cwd: CWD };
const docs = (rel: string, line?: number) => `#/workshop/session/mbp/s1/files/${rel.split("/").map(encodeURIComponent).join("/")}${line ? `?l=${line}` : ""}`;

describe("pathTarget: 세션 폴더 안 경로만 레포 기준 상대 경로로", () => {
  it("절대·~/·상대·./ 꼴, 끝 줄 번호는 뗀다", () => {
    expect(pathTarget(`${CWD}/apps/web/src/App.tsx`, CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("~/Projects/momo/NOTES.md", CWD)).toBe("NOTES.md");
    expect(pathTarget("apps/web/src/App.tsx:42", CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("apps/web/src/App.tsx:42:7", CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("apps/web/src/App.tsx#L10-L20", CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("./research/x/기준.md", CWD)).toBe("research/x/기준.md");
    expect(pathTarget(".claude/agents/momo-measurer.md", CWD)).toBe(".claude/agents/momo-measurer.md");
    expect(pathTarget(`${CWD}/apps/web/src/App.tsx`, `${CWD}/`)).toBe("apps/web/src/App.tsx");
  });
  it("폴더 밖·같은 이름으로 시작하는 옆 폴더·.. ·폴더 없는 이름·확장자 없음·주소 꼴·세션 폴더 모름은 null", () => {
    expect(pathTarget("/Users/a/Projects/soom/x.ts", CWD)).toBeNull();
    expect(pathTarget("/Users/a/Projects/momo-wt-x/a.ts", CWD)).toBeNull();
    expect(pathTarget("~/Downloads/a.pdf", CWD)).toBeNull();
    expect(pathTarget("apps/../../etc/passwd.txt", CWD)).toBeNull();
    expect(pathTarget("App.tsx:42", CWD)).toBeNull();
    expect(pathTarget("apps/web/src", CWD)).toBeNull();
    expect(pathTarget("otto.akadia.app/sw.js", CWD)).toBeNull();
    expect(pathTarget("apps/web/src/App.tsx", null)).toBeNull();
    expect(pathTarget("/etc/hosts.txt", "/")).toBeNull();
    expect(pathTarget("cat apps/web/src/App.tsx", CWD)).toBeNull();
  });
});

describe("findPaths: 글 속 후보", () => {
  it("괄호·따옴표 옆, 문장 끝 마침표는 뗀다", () => {
    expect(findPaths("고친 곳(apps/web/src/App.tsx:42)과 /Users/a/Projects/momo/NOTES.md.").map((f) => f.raw)).toEqual([
      "apps/web/src/App.tsx:42",
      "/Users/a/Projects/momo/NOTES.md",
    ]);
    expect(findPaths("and/or 그리고 1/2")).toEqual([]);
    // 한글 이름 경로, 경로 뒤에 붙은 조사
    expect(findPaths("research/2026-10-30-모모화면-정리/기준.md를 보고 apps/web/src/App.tsx에서").map((f) => f.raw)).toEqual([
      "research/2026-10-30-모모화면-정리/기준.md",
      "apps/web/src/App.tsx",
    ]);
  });
});

const turn = (text: string): Turn => ({ request: null, reply: [{ kind: "text", id: "r1", text }] }) as unknown as Turn;
const reply = (text: string, withCtx = true) => {
  const el = <ReplyBlock turn={turn(text)} />;
  return renderToStaticMarkup(withCtx ? <SessionPathContext.Provider value={ctx}>{el}</SessionPathContext.Provider> : el);
};

describe("세션 답 글", () => {
  it("글·인라인 코드 속 세션 폴더 안 경로는 파일 탭 링크(같은 창), 글자는 그대로", () => {
    const h = reply(`apps/web/src/App.tsx:42 를 고쳤고 \`${CWD}/NOTES.md\` 도 봤어요.`);
    expect(h).toContain(`<a href="${docs("apps/web/src/App.tsx", 42)}" data-otto-path="apps/web/src/App.tsx:42" class="ccs-pathlink">apps/web/src/App.tsx:42</a>`);
    expect(h).toContain(`<a href="${docs("NOTES.md")}" data-otto-path="${CWD}/NOTES.md" class="ccs-pathlink"><code>${CWD}/NOTES.md</code></a>`);
    expect(h).not.toMatch(/ccs-pathlink"[^>]*target=/);
  });
  it("코드 블록·주소 링크·[글](주소)·폴더 밖 경로·문장 섞인 인라인 코드는 그대로", () => {
    const h = reply(
      ["```", "apps/web/src/App.tsx", "```", "", "https://a.com/apps/x.js 와 [보기](https://b.com/c.md), /Users/a/Projects/soom/x.ts, `cat apps/web/src/App.tsx`"].join("\n"),
    );
    expect(h).not.toContain("ccs-pathlink");
    expect(h).toContain('<a href="https://a.com/apps/x.js" target="_blank"');
  });
  it("로컬 경로로 건 링크도 파일 링크(O-90): 절대·file://·이름 하나·빈칸·스크래치. 못 여는 것은 글만", () => {
    const h = reply(
      `[글](${CWD}/docs/a.md) [주소](file://${CWD}/b.md) [이름](README.md) [빈칸](<docs/내 글.md>) [그림](/tmp/claude-501/s/1/scratchpad/x.jpg) [밖](/Users/a/Downloads/z.mp4) [비밀](${CWD}/.env)`,
    );
    for (const p of ["docs/a.md", "b.md", "README.md", "docs/내 글.md", "/tmp/claude-501/s/1/scratchpad/x.jpg"]) expect(h).toContain(`href="${docs(p)}" data-otto-path=`);
    expect(h).toContain('class="ccs-prose__dead" title="/Users/a/Downloads/z.mp4 — 세션 폴더 밖');
    expect(h).toContain(">비밀</span>");
    expect(h).not.toContain("target=");
  });
  it("링크 주소 가르기", () => {
    expect(["https://a.com", "mailto:a@b.c", "#/today", "//a.com/x", ""].map(localPathOf)).toEqual([null, null, null, null, null]);
    expect(localPathOf("file:///Users/a/%EA%B8%80.md")).toBe("/Users/a/글.md");
    expect(localPathOf("App.tsx:42")).toBe("App.tsx:42");
    const o = "http://127.0.0.1:8800";
    expect(fileLinkOf(docs("a/b.md", 3), o)).toEqual({ host: "mbp", sessionId: "s1", path: "a/b.md", line: 3 });
    expect(fileLinkOf(`https://otto.akadia.app/${docs("b.mp4")}`, o)?.path).toBe("b.mp4");
    expect([`https://evil.example/${docs("b.mp4")}`, "#/workshop/session/mbp/s1", "#/workshop/session/mbp/s1/files", "#/today", null].map((x) => fileLinkOf(x, o))).toEqual([null, null, null, null, null]);
  });
  it("세션 자리를 모르면(다른 화면) 링크로 바꾸지 않는다", () => {
    expect(reply("apps/web/src/App.tsx", false)).not.toContain("ccs-pathlink");
  });
  it("괄호 속 자동 링크 자르기와 같이 돈다", () => {
    const h = reply("페이지(https://a.com/x)를 apps/web/src/App.tsx 에서");
    expect(h).toContain('<a href="https://a.com/x" target="_blank" rel="noreferrer">https://a.com/x</a>)를');
    expect(h).toContain(`href="${docs("apps/web/src/App.tsx")}"`);
  });
});

describe("도구 줄", () => {
  const step = (name: string, summary: string): ToolStep => ({ id: "t", name, summary, input: "", result: "", status: "ok" }) as unknown as ToolStep;
  const row = (s: ToolStep) => renderToStaticMarkup(<SessionPathContext.Provider value={ctx}><ToolRow step={s} /></SessionPathContext.Provider>);
  it("Read·Edit·Write 요약 경로(~/ 꼴)가 세션 폴더 안이면 링크", () => {
    expect(row(step("Read", "~/Projects/momo/apps/web/src/App.tsx"))).toContain(`href="${docs("apps/web/src/App.tsx")}"`);
    expect(row(step("Edit", "~/Projects/momo/CURRENT.md"))).toContain(`href="${docs("CURRENT.md")}"`);
  });
  it("폴더 밖 파일·파일 도구가 아닌 줄(Bash·Grep)은 글 그대로", () => {
    expect(row(step("Read", "~/Projects/soom/a.ts"))).not.toContain("ccs-pathlink");
    expect(row(step("Bash", "cat apps/web/src/App.tsx"))).not.toContain("ccs-pathlink");
    expect(row(step("Grep", "foo  ~/Projects/momo/apps/web/src/App.tsx"))).not.toContain("ccs-pathlink");
  });
});
