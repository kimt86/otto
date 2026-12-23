// 파일 탭(O-24) 웹: 트리 줄 펴기·키보드·개요·머리 줄 글·새 창 주소·오류 화면 글, HTML 미리보기 칸 격리(소스 검사)·메시지 받기 규칙.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FileEntry, FilesList } from "@otto/shared/files";
import { parseFrameMessage, reapplyEdits } from "@otto/shared/html-edit-msg";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FilesError, keyViewUrl } from "./files-api.ts";
import { HtmlPreview } from "./files-html.tsx";
import { agoText, ancestorsOf, failView, fileWindowHash, homeCrumbs, homeSpot, typedHome, fileWindowOf, lineCountOf, overviewOf, parentOf, treeKey, treeRows } from "./files-model.ts";
import { filesHash, parseHash } from "../nav.ts";
import { imageTarget, linkTarget } from "./files-md-model.ts";
import { FilesTab } from "./files-tab.tsx";

const f = (p: string, o: Partial<FileEntry> = {}): FileEntry => ({ name: p.slice(p.lastIndexOf("/") + 1), path: p, type: "file", ...o });
const d = (p: string, o: Partial<FileEntry> = {}): FileEntry => ({ name: p.slice(p.lastIndexOf("/") + 1), path: p, type: "dir", ...o });
const list = (dir: string, entries: FileEntry[], o: Partial<FilesList> = {}): FilesList => ({ root: "/Users/demo/proj", git: true, dir, entries, truncated: false, walk: true, ...o });

describe("트리", () => {
  const root = list("", [d("docs"), d("node_modules", { skipped: true }), f("README.md")]);
  const lists = new Map([["docs", list("docs", [d("docs/img"), f("docs/a.md")])]]);
  it("펼친 폴더만 따라 줄을 편다(깊이·읽는 중)", () => {
    const rows = treeRows(root, lists, new Set(["docs", "docs/img"]));
    expect(rows.map((r) => [r.entry.path, r.depth, r.open, r.loading])).toEqual([
      ["docs", 0, true, false],
      ["docs/img", 1, true, true],
      ["docs/a.md", 1, false, false],
      ["node_modules", 0, false, false],
      ["README.md", 0, false, false],
    ]);
    // 건너뛴 폴더는 펼쳐도 「읽는 중」이 아니다(까닭 줄)
    expect(treeRows(root, lists, new Set(["node_modules"])).find((r) => r.entry.path === "node_modules")).toMatchObject({ open: true, loading: false });
  });
  it("키보드: ↑↓ 이동, → 펼치기/첫 자식, ← 접기/부모, Home·End", () => {
    const closed = treeRows(root, lists, new Set());
    expect(treeKey(closed, null, "ArrowDown")).toEqual({ focus: "docs" });
    expect(treeKey(closed, "docs", "ArrowDown")).toEqual({ focus: "node_modules" });
    expect(treeKey(closed, "node_modules", "ArrowUp")).toEqual({ focus: "docs" });
    expect(treeKey(closed, "docs", "ArrowRight")).toEqual({ toggle: "docs", open: true });
    const open = treeRows(root, lists, new Set(["docs"]));
    expect(treeKey(open, "docs", "ArrowRight")).toEqual({ focus: "docs/img" });
    expect(treeKey(open, "docs", "ArrowLeft")).toEqual({ toggle: "docs", open: false });
    expect(treeKey(open, "docs/a.md", "ArrowLeft")).toEqual({ focus: "docs" });
    expect(treeKey(open, "docs/a.md", "ArrowRight")).toBeNull();
    expect(treeKey(open, "docs/a.md", "End")).toEqual({ focus: "README.md" });
    expect(treeKey(open, "README.md", "Home")).toEqual({ focus: "docs" });
    expect(treeKey(open, "docs", "Enter")).toBeNull();
  });
  it("조상 폴더·부모", () => {
    expect(ancestorsOf("a/b/c.md")).toEqual(["a", "a/b"]);
    expect(ancestorsOf("c.md")).toEqual([]);
    expect(parentOf("a/b/c.md")).toBe("a/b");
    expect(parentOf("c.md")).toBe("");
  });
});

describe("개요·머리 줄", () => {
  it("레포 이름·맨 위 수·README", () => {
    expect(overviewOf(list("", [d("a"), d("b"), f("x.ts"), f("Readme.MD")]))).toEqual({ name: "proj", dirs: 2, files: 2, readme: "Readme.MD" });
    expect(overviewOf(list("", [f("README.md", { locked: true })])).readme).toBeNull();
  });
  it("줄 수·수정 N분 전", () => {
    expect(lineCountOf("a\nb\n")).toBe(2);
    expect(lineCountOf("a\nb")).toBe(2);
    expect(lineCountOf("")).toBe(0);
    const now = Date.parse("2026-12-10T12:00:00Z");
    expect(agoText("2026-12-10T11:59:40Z", now)).toBe("방금 수정");
    expect(agoText("2026-12-10T11:45:00Z", now)).toBe("수정 15분 전");
    expect(agoText("2026-12-10T09:00:00Z", now)).toBe("수정 3시간 전");
    expect(agoText("2026-12-08T09:00:00Z", now)).toBe("수정 2일 전");
    expect(agoText(undefined, now)).toBeNull();
  });
  it("새 창 주소는 왕복한다(한글·빈칸·줄)", () => {
    const h = fileWindowHash("mbp", "s 1", "docs/한 글.md", 7);
    expect(fileWindowOf(h)).toEqual({ host: "mbp", sessionId: "s 1", path: "docs/한 글.md", line: 7 });
    expect(fileWindowOf("#/workshop")).toBeNull();
  });
  it("오류 → 화면 글(8절)", () => {
    expect(failView(new FilesError(409, { error: "offline" })).message).toBe("장비가 오프라인입니다");
    expect(failView(new FilesError(409, { error: "old_relay" })).kind).toBe("old");
    expect(failView(new FilesError(404, { error: "session" })).message).toBe("세션을 찾을 수 없습니다");
    expect(failView(new FilesError(404, { error: "missing" })).message).toBe("파일을 찾을 수 없습니다 — 지워졌거나 옮겨졌을 수 있습니다");
    expect(failView(new FilesError(403, { message: ".git 안은 열지 않습니다" }))).toEqual({ kind: "denied", message: "열 수 없는 파일입니다", why: ".git 안은 열지 않습니다" });
    expect(failView(new FilesError(413, {})).message).toBe("20MB가 넘는 파일은 OTTO에서 받을 수 없습니다. 장비에서 여세요.");
  });
});

describe("HTML 미리보기", () => {
  it("칸은 allow-scripts 만 — allow-same-origin 을 주지 않는다(소스 검사), 열쇠 주소·편집 질의", () => {
    const src = readFileSync(path.join(import.meta.dirname, "files-html.tsx"), "utf8");
    expect(src).toContain('sandbox="allow-scripts"');
    expect(src).toContain('referrerPolicy="no-referrer"');
    expect(src.replace(/\/\/.*$/gm, "")).not.toContain("allow-same-origin");
    expect(keyViewUrl("/v/K/", "a b/c.html")).toBe("/v/K/a%20b/c.html");
    expect(keyViewUrl("/v/K/", "c.html", true)).toBe("/v/K/c.html?otto-edit=1");
  });
  it("메시지는 칸 창(source)과 모양이 맞을 때만 — 소스에 source 검사가 있고, 칸의 save 로 저장하지 않는다", () => {
    const src = readFileSync(path.join(import.meta.dirname, "files-html.tsx"), "utf8");
    expect(src).toContain("e.source !== frame.current.contentWindow");
    expect(src).toContain("parseFrameMessage(e.data)");
    expect(parseFrameMessage({ type: "otto-edit", v: 1, kind: "save" })).toEqual({ type: "otto-edit", v: 1, kind: "save" });
    expect(parseFrameMessage({ type: "otto-edit", v: 2, kind: "save" })).toBeNull();
    expect(reapplyEdits([{ i: 1, old: "가", text: "나" }], [{ i: 0, text: "가" }])).toEqual({ applied: [{ i: 0, old: "가", text: "나" }], failed: [] });
  });
  it("첫 그림: 안내 줄·여는 중(편집 단추는 넓은 화면만, 아니면 까닭)", () => {
    const html = renderToStaticMarkup(<HtmlPreview host="mbp" sessionId="s1" path="a.html" canEdit={false} editBlockedWhy="편집은 넓은 화면(PC)에서 할 수 있습니다" />);
    expect(html).toContain("스크립트는 OTTO와 떨어진 칸에서 돕니다 (네트워크·OTTO 접근 없음)");
    expect(html).toContain("키보드를 칸으로");
    expect(html).toContain("편집은 넓은 화면(PC)에서 할 수 있습니다");
    expect(html).not.toContain("<iframe");
  });
});

describe("파일 탭 첫 그림", () => {
  it("목록을 읽는 중·찾기 칸·트리 접기", () => {
    const html = renderToStaticMarkup(<FilesTab host="mbp" sessionId="s1" path="" />);
    expect(html).toContain('aria-label="파일 이름 찾기"');
    expect(html).toContain("목록을 읽는 중…");
    expect(html).toContain('aria-label="목록 새로 읽기"');
  });
});

describe("스크래치 파일(O-50)", () => {
  const SC = "/tmp/claude-501/s/156517034720/scratchpad";
  const raw = (p: string, dl = false) => `/api/cc/sessions/mbp/s1/files/raw?path=${encodeURIComponent(p)}${dl ? "&amp;download=1" : ""}`;
  it("트리 없이 그 파일 하나: 그림은 원본 길(절대 경로), 머리 줄 「스크래치(읽기만)」, 새 창 없음", () => {
    const html = renderToStaticMarkup(<FilesTab host="mbp" sessionId="s1" path={`${SC}/deep7-v2.jpg`} />);
    expect(html).not.toContain('aria-label="파일 이름 찾기"');
    expect(html).toContain("레포 목록");
    expect(html).toContain(`src="${raw(`${SC}/deep7-v2.jpg`)}"`);
    expect(html).toContain("스크래치(읽기만) · 그림");
    expect(html).not.toContain(">새 창<");
  });
  it("HTML·SVG 는 원문(글), 소리·영상은 원본을 받아 틀고, PDF 는 새 탭·내려받기", () => {
    expect(renderToStaticMarkup(<FilesTab host="mbp" sessionId="s1" path={`${SC}/a.html`} />)).toContain("스크래치(읽기만) · 글");
    expect(renderToStaticMarkup(<FilesTab host="mbp" sessionId="s1" path={`${SC}/a.html`} />)).not.toContain("<iframe");
    const mp4 = renderToStaticMarkup(<FilesTab host="mbp" sessionId="s1" path={`${SC}/a.mp4`} />);
    // 원본을 받아야 튼다(O-90) — 처음 그림은 받는 중
    expect(mp4).toContain("스크래치(읽기만) · 영상");
    expect(mp4).not.toContain("<video");
    expect(mp4).toContain(raw(`${SC}/a.mp4`, true));
    expect(renderToStaticMarkup(<FilesTab host="mbp" sessionId="s1" path={`${SC}/r.pdf`} />)).toContain("새 탭에서 열기");
  });
  it("주소: …/files//tmp/claude-501/… 이 절대 경로로 돌아온다", async () => {
    const { parseHash, filesHash } = await import("../nav.ts");
    const h = filesHash("mbp", "s1", `${SC}/report.md`, 4);
    expect(parseHash(h)).toEqual({ route: { view: "session", host: "mbp", sessionId: "s1", file: `${SC}/report.md`, line: 4 }, canonical: null });
  });
});

describe("홈 폴더(O-97)", () => {
  it("주소: `/` 로 끝나면 폴더, 아니면 파일. 보던 폴더 아래 파일이면 폴더를 그대로 둔다", () => {
    expect(homeSpot("~/", null)).toEqual({ dir: "~", file: null });
    expect(homeSpot("~/Projects/a/", "~")).toEqual({ dir: "~/Projects/a", file: null });
    expect(homeSpot("~/Projects/a/b.md", null)).toEqual({ dir: "~/Projects/a", file: "~/Projects/a/b.md" });
    expect(homeSpot("~/Projects/a/b.md", "~/Projects")).toEqual({ dir: "~/Projects", file: "~/Projects/a/b.md" });
    expect(homeSpot("~/Projects/a/b.md", "~/Proj")).toMatchObject({ dir: "~/Projects/a" });
    expect(parseHash(filesHash("mbp", "s1", "~/한 글/")).route).toMatchObject({ view: "session", file: "~/한 글/" });
    expect(homeCrumbs("~/a/b")).toEqual([{ name: "~", dir: "~" }, { name: "a", dir: "~/a" }, { name: "b", dir: "~/a/b" }]);
  });
  it("적은 경로: ~/… · 홈 아래 절대 경로만", () => {
    expect(typedHome("~/a/", "/Users/demo")).toBe("~/a");
    expect(typedHome("/Users/demo/a/b.md", "/Users/demo")).toBe("~/a/b.md");
    expect(typedHome("/Users/demo", "/Users/demo")).toBe("~");
    expect(typedHome("/Users/demo2/a", "/Users/demo")).toBe("outside");
    expect(typedHome("메모", "/Users/demo")).toBeNull();
  });
  it("홈 문서의 상대 링크: 홈 안은 홈 경로로, 홈 위·비밀·점 폴더는 링크가 아니다", () => {
    expect(linkTarget("../b.md", "~/a/x.md")).toBe("~/b.md");
    expect(linkTarget("../../b.md", "~/a/x.md")).toBeNull();
    expect(linkTarget("../.ssh/config", "~/a/x.md")).toBeNull();
    expect(imageTarget("img/a.png", "~/a/x.md")).toBe("~/a/img/a.png");
  });
  it("프로젝트와 홈 사이를 오가는 줄이 양쪽에 있다", () => {
    for (const p of ["", "~/"]) {
      const h = renderToStaticMarkup(<FilesTab host="mbp" sessionId="s1" path={p} />);
      expect(h).toContain("프로젝트");
      expect(h).toContain("홈 폴더");
    }
  });
});
