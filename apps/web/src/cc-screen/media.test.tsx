// 대화 안 파일(O-121): 무엇을 그리고 무엇을 링크로 두나.
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import { describe, expect, it } from "vitest";
import { drawnItems, mediaAt, mediaSkips, mediaUrl, MEDIA_TAG, remarkMedia, sentFiles, type MediaItem } from "./media-model.ts";
import type { ReplyPart } from "./turns.ts";

const CWD = "/Users/a/Projects/app/web";
const SC = "/private/tmp/claude-501/s/1/scratchpad";
const ctx = { host: "h", sessionId: "s", cwd: CWD };
/** 그린 묶음(이름)과 나머지 글 */
function draw(md: string, skip?: ReadonlySet<string>) {
  const groups: string[][] = [];
  const Tag = (p: { "data-items"?: string }) => (groups.push((JSON.parse(p["data-items"]!) as MediaItem[]).map((m) => m.name)), (<hr />));
  const html = renderToStaticMarkup(<Markdown remarkPlugins={[remarkMedia(ctx, skip)]} components={{ [MEDIA_TAG]: Tag } as never}>{md}</Markdown>);
  return { groups, html };
}
let n = 0;
const send = (input: object, status = "ok"): ReplyPart => ({ kind: "tool", id: `t${n++}`, step: { name: "SendUserFile", input: JSON.stringify(input), status } }) as never;
const text = (id: string, s: string): ReplyPart => ({ kind: "text", id, text: s }) as never;

describe("읽는 자리", () => {
  it("스크래치 · 세션 폴더(세션 폴더 기준) · 그 기기의 홈", () => {
    expect(mediaAt(`${SC}/a.mp4`, ctx)).toMatchObject({ kind: "video", path: `${SC}/a.mp4`, cwd: false });
    expect(mediaAt(`${CWD}/out/a.png`, ctx)).toMatchObject({ kind: "image", path: "out/a.png", cwd: true });
    expect(mediaAt("/Users/a/Music/a.mp3", ctx)).toMatchObject({ kind: "audio", path: "~/Music/a.mp3" });
    expect(mediaAt("~/Music/a.mp3", ctx)!.key).toBe(mediaAt("/Users/a/Music/a.mp3", ctx)!.key);
    expect(mediaAt("/home/dev/pics/a.png", { ...ctx, cwd: "/home/dev/app" })).toMatchObject({ path: "~/pics/a.png" });
    expect(mediaAt("a.png", { ...ctx, cwd: "/Users/a" })).toMatchObject({ path: "~/a.png", cwd: false });
    expect(mediaUrl(ctx, mediaAt("out/a.png", ctx)!)).toBe("/api/cc/sessions/h/s/files/raw?path=out%2Fa.png&from=cwd");
  });
  it("남의 홈 · Library · 비밀 이름 · 그 밖은 열지 않는다", () => {
    for (const p of ["/Users/b/a.png", "/Users/a/Library/a.png", "/Users/a/.ssh/a.png", "~/x/server.pem", "/etc/a.png", `${SC}/../../a.png`, "/tmp/a.png"]) expect(mediaAt(p, ctx), p).toBeNull();
  });
});

describe("답 글", () => {
  it("그림 · 링크 · 홀로 있는 경로는 그리고, 문장 속 경로와 코드는 두고, 웹 주소는 그대로", () => {
    const r = draw(`![시안](out/a.png)\n\n[데모](out/d.mp4)\n\n- \`${SC}/s.mp3\`\n- 문장 속 out/x.png 는 링크\n\n\`\`\`\nout/code.png\n\`\`\`\n\n![웹](https://a.com/x.png)`);
    expect(r.groups).toEqual([["시안", "데모", "s.mp3"]].flatMap((g) => [g.slice(0, 2), g.slice(2)]));
    expect(r.html).toContain("문장 속 out/x.png 는 링크");
    expect(r.html).toContain("out/code.png");
    expect(r.html).toContain('src="https://a.com/x.png"');
  });
  it("같은 파일은 한 번, 이미 그린 그림은 링크로 남는다", () => {
    const r = draw(`![가](out/a.png)\n\n다시 ![나](${CWD}/out/a.png) 봅니다`);
    expect(r.groups).toEqual([["가"]]);
    expect(r.html).toContain('<a href="/Users/a/Projects/app/web/out/a.png">나</a>');
  });
  it("소스 · 글 파일과 줄 번호 링크는 카드로 만들지 않는다. PDF 링크는 글을 두고 카드를 더한다", () => {
    expect(draw("[a](src/a.ts) [b](docs/b.md) [c](out/c.csv#L3)").groups).toEqual([]);
    const r = draw("보고서는 [보고서](out/r.pdf) 입니다.");
    expect(r.groups).toEqual([["보고서"]]);
    expect(r.html).toContain("보고서는 <a");
  });
  it("표는 건드리지 않는다", () => {
    expect(draw("a\n\n![x](out/a.png)").groups).toHaveLength(1);
  });
  it("drawnItems 는 그리는 것과 같다", () => {
    const md = `![시안](out/a.png)\n\n1. ${SC}/s.mp3\n\n문장 out/x.png\n\n\`\`\`\nout/code.png\n\`\`\`\n\n![빈칸](<out/a b.png>)`;
    expect(drawnItems(md, ctx).map((m) => m.path)).toEqual(["out/a.png", "out/a b.png", `${SC}/s.mp3`]);
  });
});

describe("SendUserFile", () => {
  it("된 것만, caption 과 함께. attach 는 카드, 못 여는 자리는 까닭 줄", () => {
    const g = sentFiles([send({ files: [`${SC}/a.png`, "/etc/x.png"], caption: " 화면 ", display: "render" }), send({ files: [`${SC}/b.png`] }, "error"), send({ files: [`${SC}/c.png`], caption: "", display: "attach" })], ctx);
    expect(g.map((x) => [x.caption, x.items.map((m) => [m.kind, m.path])])).toEqual([
      ["화면", [["image", `${SC}/a.png`], ["doc", null]]],
      ["", [["doc", `${SC}/c.png`]]],
    ]);
  });
  it("다시 보낸 파일은 나중 자리에만, 보낸 파일은 글에서 또 그리지 않는다. 결론이 한 일보다 먼저다", () => {
    const parts = [send({ files: [`${SC}/a.png`] }), send({ files: [`${SC}/a.png`, `${SC}/b.png`] }), text("w", "![](out/k.png)"), text("c", `![](${SC}/a.png) ![](out/k.png)`)];
    const sent = sentFiles(parts, ctx);
    expect(sent.map((x) => x.items.length)).toEqual([2]);
    const skip = mediaSkips({ reply: parts } as never, [{ id: "c" }], sent, ctx);
    expect(draw(`![](${SC}/a.png) ![](out/k.png)`, skip.get("c")).groups).toEqual([["k.png"]]);
    expect(draw("![](out/k.png)", skip.get("w")).groups).toEqual([]);
  });
});
