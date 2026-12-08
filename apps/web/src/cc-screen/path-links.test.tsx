import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { docsHash } from "../nav.ts";
import { findPaths, PathLink, pathTarget, remarkSessionPaths, SessionPathContext } from "./path-links.tsx";

const CWD = "/Users/a/Projects/otto";
const ctx = { host: "mbp", sessionId: "s1", cwd: CWD };
const docs = (rel: string) => `#/sessions/mbp/s1/docs/${rel.split("/").map(encodeURIComponent).join("/")}`;

describe("pathTarget: 세션 폴더 안 경로만 레포 기준 상대 경로로", () => {
  it("절대·~/·상대·./ 꼴, 끝 줄 번호는 뗀다", () => {
    expect(pathTarget(`${CWD}/apps/web/src/App.tsx`, CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("~/Projects/otto/NOTES.md", CWD)).toBe("NOTES.md");
    expect(pathTarget("apps/web/src/App.tsx:42", CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("apps/web/src/App.tsx:42:7", CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("apps/web/src/App.tsx#L10-L20", CWD)).toBe("apps/web/src/App.tsx");
    expect(pathTarget("./research/x/기준.md", CWD)).toBe("research/x/기준.md");
    expect(pathTarget(".claude/agents/otto-measurer.md", CWD)).toBe(".claude/agents/otto-measurer.md");
    expect(pathTarget(`${CWD}/apps/web/src/App.tsx`, `${CWD}/`)).toBe("apps/web/src/App.tsx");
  });
  it("폴더 밖·같은 이름으로 시작하는 옆 폴더·.. ·폴더 없는 이름·확장자 없음·주소 꼴·세션 폴더 모름은 null", () => {
    expect(pathTarget("/Users/a/Projects/soom/x.ts", CWD)).toBeNull();
    expect(pathTarget("/Users/a/Projects/otto-wt-x/a.ts", CWD)).toBeNull();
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
    expect(findPaths("고친 곳(apps/web/src/App.tsx:42)과 /Users/a/Projects/otto/NOTES.md.").map((f) => f.raw)).toEqual([
      "apps/web/src/App.tsx:42",
      "/Users/a/Projects/otto/NOTES.md",
    ]);
    expect(findPaths("and/or 그리고 1/2")).toEqual([]);
    // 한글 이름 경로, 경로 뒤에 붙은 조사
    expect(findPaths("research/2026-10-30-모모화면-정리/기준.md를 보고 apps/web/src/App.tsx에서").map((f) => f.raw)).toEqual([
      "research/2026-10-30-모모화면-정리/기준.md",
      "apps/web/src/App.tsx",
    ]);
  });
});

// 답 글(ReplyBlock)·도구 줄(ToolRow) 마크업 시험은 그 부품(cc-screen/turn.tsx)이 오는 U41 이 옮긴다. 여기서는 remark 플러그인과 PathLink 를 바로 본다.
type Node = { type: string; value?: string; url?: string; children?: Node[] };
const run = (tree: Node) => {
  remarkSessionPaths(ctx)()(tree as never);
  return tree;
};

describe("세션 답 글(remark 플러그인)", () => {
  it("글 속 세션 폴더 안 경로는 문서 탭 링크, 글자는 그대로", () => {
    const t = run({ type: "root", children: [{ type: "paragraph", children: [{ type: "text", value: "apps/web/src/App.tsx:42 를 고쳤어요." }] }] });
    expect(t.children![0]!.children).toEqual([
      { type: "link", url: docs("apps/web/src/App.tsx"), children: [{ type: "text", value: "apps/web/src/App.tsx:42" }] },
      { type: "text", value: " 를 고쳤어요." },
    ]);
  });
  it("인라인 코드는 글 전체가 경로일 때만, 이미 링크인 것·폴더 밖은 그대로", () => {
    const t = run({
      type: "root",
      children: [
        { type: "inlineCode", value: `${CWD}/NOTES.md` },
        { type: "inlineCode", value: "cat apps/web/src/App.tsx" },
        { type: "link", url: "https://a.com", children: [{ type: "text", value: "apps/web/src/App.tsx" }] },
        { type: "text", value: "/Users/a/Projects/soom/x.ts" },
      ],
    });
    expect(t.children![0]).toEqual({ type: "link", url: docs("NOTES.md"), children: [{ type: "inlineCode", value: `${CWD}/NOTES.md` }] });
    expect(t.children![1]).toEqual({ type: "inlineCode", value: "cat apps/web/src/App.tsx" });
    expect(t.children![2]!.children).toEqual([{ type: "text", value: "apps/web/src/App.tsx" }]);
    expect(t.children![3]).toEqual({ type: "text", value: "/Users/a/Projects/soom/x.ts" });
  });
});

describe("도구 줄 경로(PathLink)", () => {
  const link = (path: string, withCtx = true) => {
    const el = <PathLink path={path} />;
    return renderToStaticMarkup(withCtx ? <SessionPathContext.Provider value={ctx}>{el}</SessionPathContext.Provider> : el);
  };
  it("세션 폴더 안(~/ 꼴)이면 문서 탭 링크 — 주소는 nav.ts docsHash", () => {
    expect(link("~/Projects/otto/apps/web/src/App.tsx")).toContain(`href="${docs("apps/web/src/App.tsx")}"`);
    expect(docs("CURRENT.md")).toBe(docsHash("mbp", "s1", "CURRENT.md"));
  });
  it("폴더 밖 파일·세션 자리를 모르면 글 그대로", () => {
    expect(link("~/Projects/soom/a.ts")).not.toContain("ccs-pathlink");
    expect(link("~/Projects/otto/apps/web/src/App.tsx", false)).not.toContain("ccs-pathlink");
  });
});
