// 세션 답 글(ReplyBlock)·도구 줄(ToolRow)의 경로 링크 — 모모 path-links.test 중 turn.tsx 를 쓰던 시험(U17 이 미뤄 둔 것).
// turn.tsx 가 U40 에서 (지금은 지운) opencode.tsx 의 import 닫힘으로 먼저 왔으므로 여기서 되살린다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SessionPathContext } from "./path-links.tsx";
import { ReplyBlock, replyImageSrc, ToolRow } from "./turn.tsx";
import type { ToolStep, Turn } from "./turns.ts";

const CWD = "/Users/a/Projects/otto";
const ctx = { host: "mbp", sessionId: "s1", cwd: CWD };
const docs = (rel: string, line?: number) => `#/workshop/session/mbp/s1/files/${rel.split("/").map(encodeURIComponent).join("/")}${line ? `?l=${line}` : ""}`;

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
      ["```", "apps/web/src/App.tsx", "```", "", "https://a.com/apps/x.js 와 [보기](https://b.com/c.md), /Users/a/Projects/other/x.ts, `cat apps/web/src/App.tsx`"].join("\n"),
    );
    expect(h).not.toContain("ccs-pathlink");
    expect(h).toContain('<a href="https://a.com/apps/x.js" target="_blank"');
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
  const row = (s: ToolStep) =>
    renderToStaticMarkup(
      <SessionPathContext.Provider value={ctx}>
        <ToolRow step={s} />
      </SessionPathContext.Provider>,
    );
  it("Read·Edit·Write 요약 경로(~/ 꼴)가 세션 폴더 안이면 링크", () => {
    expect(row(step("Read", "~/Projects/otto/apps/web/src/App.tsx"))).toContain(`href="${docs("apps/web/src/App.tsx")}"`);
    expect(row(step("Edit", "~/Projects/otto/CURRENT.md"))).toContain(`href="${docs("CURRENT.md")}"`);
  });
  it("폴더 밖 파일·파일 도구가 아닌 줄(Bash·Grep)은 글 그대로", () => {
    expect(row(step("Read", "~/Projects/other/a.ts"))).not.toContain("ccs-pathlink");
    expect(row(step("Bash", "cat apps/web/src/App.tsx"))).not.toContain("ccs-pathlink");
    expect(row(step("Grep", "foo  ~/Projects/otto/apps/web/src/App.tsx"))).not.toContain("ccs-pathlink");
  });
});

describe("세션 답 글 그림(2026-12-14 「세션에서 그림 깨져 보여」)", () => {
  it("세션 폴더 안 로컬 그림은 파일 탭 원본 길로, http(s) 는 그대로", () => {
    expect(replyImageSrc(`${CWD}/docs/shot.png`, ctx)).toBe("/api/cc/sessions/mbp/s1/files/raw?path=docs%2Fshot.png");
    expect(replyImageSrc("docs/a b/x.jpg".replace(" ", "_"), ctx)).toBe("/api/cc/sessions/mbp/s1/files/raw?path=docs%2Fa_b%2Fx.jpg");
    expect(replyImageSrc("https://a.com/x.png", null)).toBe("https://a.com/x.png");
  });
  it("세션 폴더 밖·그림 아닌 파일·data:·자리 모름은 null", () => {
    expect(replyImageSrc("/tmp/other/deep7-v2.jpg", ctx)).toBeNull();
    expect(replyImageSrc("/Users/a/Pictures/x.png", ctx)).toBeNull();
    expect(replyImageSrc(`${CWD}/NOTES.md`, ctx)).toBeNull();
    expect(replyImageSrc("data:image/png;base64,AAAA", ctx)).toBeNull();
    expect(replyImageSrc(`${CWD}/x.png`, null)).toBeNull();
  });
  it("Claude Code 스크래치 폴더 그림(O-50)은 원본 길에 절대 경로로. svg·비밀 이름·다른 꼴은 null", () => {
    const sc = "/tmp/claude-501/s/156517034720/scratchpad/deep7-v2.jpg";
    expect(replyImageSrc(sc, ctx)).toBe(`/api/cc/sessions/mbp/s1/files/raw?path=${encodeURIComponent(sc)}`);
    expect(replyImageSrc(`/private${sc}`, ctx)).toBe(`/api/cc/sessions/mbp/s1/files/raw?path=${encodeURIComponent(`/private${sc}`)}`);
    expect(replyImageSrc("/tmp/claude-501/s/1/a.svg", ctx)).toBeNull();
    expect(replyImageSrc("/tmp/claude-501/../x.png", ctx)).toBeNull();
    expect(replyImageSrc("/tmp/claude-501/s/server.pem", ctx)).toBeNull();
    expect(replyImageSrc(sc, null)).toBeNull();
  });
  it("못 여는 그림은 깨진 그림 대신 이름 한 줄, 여는 그림은 새 탭 원본 링크 속 img", () => {
    const out = reply("![2화 새 그림 미리보기](/tmp/other/deep7-v2.jpg)");
    expect(out).not.toContain("<img");
    expect(out).toContain("그림 · 2화 새 그림 미리보기 — 세션 폴더 밖 파일이라 여기서 못 열어요");
    const sc = reply("![2화 새 그림 미리보기](/tmp/claude-501/s/156517034720/scratchpad/deep7-v2.jpg)");
    expect(sc).toContain(`<img src="/api/cc/sessions/mbp/s1/files/raw?path=${encodeURIComponent("/tmp/claude-501/s/156517034720/scratchpad/deep7-v2.jpg")}"`);
    const ok = reply(`![시안](${CWD}/docs/shot.png)`);
    expect(ok).toContain('<a class="ccs-prose__img" href="/api/cc/sessions/mbp/s1/files/raw?path=docs%2Fshot.png" target="_blank" rel="noreferrer"><img src="/api/cc/sessions/mbp/s1/files/raw?path=docs%2Fshot.png" alt="시안"');
  });
});

describe("스크래치 파일 링크(O-50)", () => {
  const SC = "/tmp/claude-501/s/156517034720/scratchpad";
  const sh = (abs: string, line?: number) => `#/workshop/session/mbp/s1/files/${abs.split("/").map(encodeURIComponent).join("/")}${line ? `?l=${line}` : ""}`;
  it("답 글의 스크래치 경로는 파일 탭 주소(절대 경로 그대로)로, 비밀 이름·스크래치 밖 /tmp 는 글 그대로", () => {
    const h = reply(`보고서는 ${SC}/report.md 에, 표는 \`${SC}/t.csv:3\` 에. 키 ${SC}/.env 와 /tmp/other/x.md 는 그대로.`);
    expect(h).toContain(`<a href="${sh(`${SC}/report.md`)}" data-otto-path="${SC}/report.md" class="ccs-pathlink">`);
    expect(h).toContain(`href="${sh(`${SC}/t.csv`, 3)}"`);
    expect(h).not.toContain(".env</a>");
    expect(h).not.toContain("/tmp/other/x.md</a>");
    expect(sh(`${SC}/report.md`)).toBe(`#/workshop/session/mbp/s1/files//tmp/claude-501/s/156517034720/scratchpad/report.md`);
  });
  it("도구 줄(Write)의 스크래치 경로도 링크", () => {
    const step = { id: "t", name: "Write", summary: `${SC}/report.md`, input: "", result: "", status: "ok" } as unknown as ToolStep;
    const h = renderToStaticMarkup(
      <SessionPathContext.Provider value={ctx}>
        <ToolRow step={step} />
      </SessionPathContext.Provider>,
    );
    expect(h).toContain(`href="${sh(`${SC}/report.md`)}"`);
    expect(h).toContain("스크래치 파일 보기(읽기만)");
  });
});
