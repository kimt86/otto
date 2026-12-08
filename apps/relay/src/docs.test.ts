// 세션 레포 문서 읽기(3차 D, caps docs) — 원문 6.2·7절: 범위·순서·상한·빈 목록, 256KB 자르기, 원본 조각, 거부 경로 전부.
import { execFileSync } from "node:child_process";
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { DOC_MAX_RESEARCH_DIRS, DOC_MAX_RESEARCH_FILES, DOC_MAX_WORKLOG, DOC_READ_MAX, RelayToCore, type DocItem } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EventBuffer } from "./buffer.ts";
import { CoreLink } from "./core-link.ts";
import { answerDocs, checkDocPath, findIcon, listDir, listDocs, readDoc, readDocRaw, writeDoc } from "./docs.ts";

let tmp: string;
let repo: string;
let outside: string;

const put = (p: string, body: string | Buffer = "x") => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
};
/** mtime 을 정해 둔다(정렬 시험) */
const at = (p: string, iso: string) => utimesSync(p, new Date(iso), new Date(iso));

beforeEach(() => {
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "otto-docs-")));
  repo = path.join(tmp, "repo");
  outside = path.join(tmp, "outside");
  // 「모든 파일」은 진짜 git 저장소만 연다(.gitignore 확인에 git 을 부른다)
  mkdirSync(repo, { recursive: true });
  execFileSync("git", ["init", "-q", repo]);
  put(path.join(outside, "secret.md"), "# 밖\nSECRET-OUTSIDE\n");
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const paths = (items: DocItem[]) => items.map((i) => i.path);

describe("listDocs: 순서·범위·항목", () => {
  it("맨 위 문서(정해진 순서) → worklog(최신이 위) → research(최근 폴더, 얕은 것·이름 순). 제목·요약·날짜·형식", async () => {
    put(path.join(repo, "README.md"), "# 읽어 보기\n");
    put(path.join(repo, "CURRENT.md"), "지금 작업 상태 — 마지막 갱신 2026-10-26\n\n## 진행 중\n- 일\n");
    put(path.join(repo, "CLAUDE.md"), "# 모모 — 작업 규칙\n");
    put(path.join(repo, "NOTES.md"), "오래 갈 사실\n\n## 결정\n");
    put(path.join(repo, "AGENTS.md"), "# 범위 밖\n");
    put(path.join(repo, "worklog", "2026-10-21-가.md"), "# 가 (2026-10-21)\n\n## 한 줄 답\n<!-- 주석 -->\n가는 됐다.\n이어지는 줄.\n\n둘째 문단\n");
    put(path.join(repo, "worklog", "2026-10-26-나.md"), "```\n# 코드 안 머리글\n```\n# 나 (2026-10-26)\n\n## 1. 한 줄 답:\n나도 됐다\n");
    put(path.join(repo, "worklog", "2026-10-23-그림.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]));
    put(path.join(repo, "worklog", "TEMPLATE.md"), "# 제목 (YYYY-MM-DD)\n");
    put(path.join(repo, "worklog", "메모.txt"), "범위 밖(worklog 는 md·pdf·그림만)");
    put(path.join(repo, "worklog", "sub", "2026-10-27-안.md"), "# 하위 폴더는 범위 밖\n");
    put(path.join(repo, "research", "2026-10-20-옛", "a.md"), "# 옛\n");
    put(path.join(repo, "research", "2026-10-26-새", "z.md"), "# 지\n");
    put(path.join(repo, "research", "2026-10-26-새", "b.txt"), "글");
    put(path.join(repo, "research", "2026-10-26-새", "out", "x.json"), "{}");
    put(path.join(repo, "research", "2026-10-26-새", "out", "bin.dat"), Buffer.from([1, 0, 2]));
    put(path.join(repo, "research", "2026-10-26-새", "p.pdf"), "%PDF-1.7");
    put(path.join(repo, "research", "바로-아래.md"), "# research 바로 아래 파일은 범위 밖\n");
    const r = await listDocs(path.join(repo));
    if (!r.ok) throw new Error(r.error);
    expect(paths(r.items)).toEqual([
      "CLAUDE.md",
      "CURRENT.md",
      "NOTES.md",
      "README.md",
      "worklog/2026-10-26-나.md",
      "worklog/2026-10-23-그림.png",
      "worklog/2026-10-21-가.md",
      "worklog/TEMPLATE.md",
      "research/2026-10-26-새/b.txt",
      "research/2026-10-26-새/p.pdf",
      "research/2026-10-26-새/z.md",
      "research/2026-10-26-새/out/bin.dat",
      "research/2026-10-26-새/out/x.json",
      "research/2026-10-20-옛/a.md",
    ]);
    const by = new Map(r.items.map((i) => [i.path, i]));
    expect(by.get("CLAUDE.md")).toMatchObject({ kind: "rule", title: "모모 — 작업 규칙", date: null, summary: null, mime: "text/markdown", binary: false });
    expect(by.get("CURRENT.md")).toMatchObject({ kind: "state", title: null });
    expect(by.get("NOTES.md")!.kind).toBe("notes");
    expect(by.get("README.md")!.kind).toBe("other");
    expect(by.get("worklog/2026-10-21-가.md")).toMatchObject({ kind: "worklog", date: "2026-10-21", title: "가 (2026-10-21)", summary: "가는 됐다. 이어지는 줄." });
    // 코드 블록 안 # 은 제목이 아니다, 머리글은 앞 번호·문장 부호를 빼고 맞춘다
    expect(by.get("worklog/2026-10-26-나.md")).toMatchObject({ title: "나 (2026-10-26)", summary: "나도 됐다" });
    expect(by.get("worklog/2026-10-23-그림.png")).toMatchObject({ mime: "image/png", binary: true, title: null });
    expect(by.get("research/2026-10-26-새/z.md")).toMatchObject({ kind: "research", date: "2026-10-26", title: "지", summary: null });
    expect(by.get("research/2026-10-26-새/out/bin.dat")).toMatchObject({ binary: true, mime: "application/octet-stream" });
    expect(by.get("research/2026-10-26-새/b.txt")).toMatchObject({ binary: false, mime: "text/plain" });
    expect(by.get("research/2026-10-26-새/p.pdf")).toMatchObject({ binary: true, mime: "application/pdf" });
    for (const it of r.items) {
      expect(it.size).toBeGreaterThan(0);
      expect(Number.isNaN(Date.parse(it.mtime))).toBe(false);
    }
  });

  it("문서가 없는 레포는 빈 목록(오류 아님). 세션 폴더가 하위 폴더면 저장소 최상위, 저장소가 아니면 세션 폴더 자체", async () => {
    mkdirSync(path.join(repo, "src", "deep"), { recursive: true });
    expect(await listDocs(path.join(repo, "src", "deep"))).toEqual({ ok: true, items: [] });
    put(path.join(repo, "CLAUDE.md"), "# 뿌리\n");
    put(path.join(repo, "src", "deep", "CLAUDE.md"), "# 하위\n");
    const sub = await listDocs(path.join(repo, "src", "deep"));
    expect(sub.ok && sub.items.map((i) => i.title)).toEqual(["뿌리"]);
    // 저장소가 아닌 폴더
    put(path.join(outside, "CURRENT.md"), "상태\n");
    const out = await listDocs(outside);
    expect(out.ok && paths(out.items)).toEqual(["CURRENT.md"]);
    expect(await listDocs("상대/경로")).toEqual({ ok: false, error: "세션 폴더가 절대 경로가 아닙니다" });
    expect(await listDocs(path.join(tmp, "없음"))).toEqual({ ok: false, error: "세션 폴더를 찾지 못했습니다" });
  });

  it("점 이름·.git·범위 밖 링크·레포 밖 링크는 목록에 없다. 폴더 링크는 따라가지 않고, worklog·research 폴더 자체가 링크면 읽지 않는다. 하드 링크는 둔다", async () => {
    put(path.join(repo, ".env"), "TOKEN=SECRET-ENV");
    put(path.join(repo, "src", "a.md"), "# 소스\n");
    put(path.join(repo, "research", "2026-10-26-가", ".hidden.md"), "# 숨김\n");
    put(path.join(repo, "research", "2026-10-26-가", ".dot", "x.md"), "# 숨김 폴더\n");
    put(path.join(repo, "research", "2026-10-26-가", "ok.md"), "# 됨\n");
    symlinkSync(path.join(outside, "secret.md"), path.join(repo, "research", "2026-10-26-가", "out.md"));
    symlinkSync(path.join(repo, ".env"), path.join(repo, "research", "2026-10-26-가", "env.md"));
    symlinkSync(path.join(repo, "src", "a.md"), path.join(repo, "research", "2026-10-26-가", "src.md"));
    symlinkSync(path.join(repo, ".git", "config"), path.join(repo, "research", "2026-10-26-가", "git.md"));
    symlinkSync(path.join(repo, "research", "2026-10-26-가", "ok.md"), path.join(repo, "research", "2026-10-26-가", "inscope.md"));
    symlinkSync(outside, path.join(repo, "research", "2026-10-26-가", "dirlink"));
    symlinkSync(outside, path.join(repo, "research", "2026-10-25-링크폴더"));
    linkSync(path.join(repo, "research", "2026-10-26-가", "ok.md"), path.join(repo, "research", "2026-10-26-가", "hard.md"));
    symlinkSync(path.join(repo, ".git"), path.join(repo, "CLAUDE.md"));
    // worklog 폴더 자체가 링크
    put(path.join(outside, "wl", "2026-10-26-밖.md"), "# 밖\n");
    symlinkSync(path.join(outside, "wl"), path.join(repo, "worklog"));
    const r = await listDocs(repo);
    if (!r.ok) throw new Error(r.error);
    expect(paths(r.items)).toEqual(["research/2026-10-26-가/hard.md", "research/2026-10-26-가/inscope.md", "research/2026-10-26-가/ok.md"]);
    expect(JSON.stringify(r)).not.toMatch(/SECRET|밖|소스|숨김/);
  });

  it("상한: worklog 500개, research 폴더 30개·폴더당 100개(얕은 것 먼저)·3단계까지·훑기 2000항목", async () => {
    for (let i = 0; i < DOC_MAX_WORKLOG + 10; i++) {
      const f = path.join(repo, "worklog", `2026-01-01-w${String(i).padStart(4, "0")}.md`);
      put(f, "# w\n");
      at(f, new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString());
    }
    for (let i = 0; i < DOC_MAX_RESEARCH_DIRS + 2; i++) put(path.join(repo, "research", `2026-09-${String(i + 1).padStart(2, "0")}-r`, "a.md"), "# r\n");
    const big = path.join(repo, "research", "2026-10-01-큰");
    for (let i = 0; i < DOC_MAX_RESEARCH_FILES + 20; i++) put(path.join(big, "deep", `f${String(i).padStart(3, "0")}.md`), "d");
    put(path.join(big, "z-top.md"), "얕은 것");
    put(path.join(big, "a", "b", "c", "4단계.md"), "범위 밖");
    put(path.join(big, "a", "b", "3단계.md"), "됨");
    const r = await listDocs(repo);
    if (!r.ok) throw new Error(r.error);
    const wl = r.items.filter((i) => i.kind === "worklog");
    expect(wl).toHaveLength(DOC_MAX_WORKLOG);
    // 날짜가 같으면 mtime 이 최근인 것부터
    expect(wl[0]!.path).toBe("worklog/2026-01-01-w0509.md");
    const folders = [...new Set(r.items.filter((i) => i.kind === "research").map((i) => i.path.split("/")[1]))];
    expect(folders).toHaveLength(DOC_MAX_RESEARCH_DIRS);
    expect(folders[0]).toBe("2026-10-01-큰");
    expect(folders).not.toContain("2026-09-01-r");
    expect(folders).not.toContain("2026-09-02-r");
    const bigItems = r.items.filter((i) => i.path.startsWith("research/2026-10-01-큰/"));
    expect(bigItems).toHaveLength(DOC_MAX_RESEARCH_FILES);
    expect(bigItems[0]!.path).toBe("research/2026-10-01-큰/z-top.md");
    expect(paths(bigItems)).not.toContain("research/2026-10-01-큰/a/b/c/4단계.md");
    // 2000항목을 넘게 훑지 않는다: 항목 2100개 폴더에서 뒤쪽은 안 보인다
    const wide = path.join(repo, "research", "2026-12-31-넓음");
    for (let i = 0; i < 2100; i++) put(path.join(wide, `n${String(i).padStart(4, "0")}`, "x.md"), "x");
    const r2 = await listDocs(repo);
    const wideItems = r2.ok ? r2.items.filter((i) => i.path.startsWith("research/2026-12-31-넓음/")) : [];
    expect(wideItems.length).toBeLessThanOrEqual(DOC_MAX_RESEARCH_FILES);
  }, 60_000);
});

describe("readDoc: 256KB·글만·거부 경로", () => {
  it("글을 읽는다(size·mtime). 300KB 파일은 256KB 에서 UTF-8 글자를 깨지 않게 자르고 truncated", async () => {
    put(path.join(repo, "CURRENT.md"), "## 진행 중\n- 하나\n");
    const ok = await readDoc(repo, "CURRENT.md");
    expect(ok).toMatchObject({ ok: true, status: "ok", text: "## 진행 중\n- 하나\n", size: Buffer.byteLength("## 진행 중\n- 하나\n") });
    expect("truncated" in ok).toBe(false);
    // 한글(3바이트)로 300KB — 256KB 경계가 글자 가운데에 오게 앞에 1바이트
    const body = "a" + "가".repeat(100 * 1024);
    put(path.join(repo, "worklog", "2026-10-26-큰.md"), body);
    const r = await readDoc(repo, "worklog/2026-10-26-큰.md");
    if (!r.ok || r.status !== "ok") throw new Error("실패");
    expect(r.truncated).toBe(true);
    expect(r.size).toBe(Buffer.byteLength(body));
    expect(Buffer.byteLength(r.text)).toBeLessThanOrEqual(DOC_READ_MAX);
    expect(Buffer.byteLength(r.text)).toBeGreaterThan(DOC_READ_MAX - 3);
    expect(r.text.includes("�")).toBe(false);
    expect(body.startsWith(r.text)).toBe(true);
  });

  it("없으면 missing, 이진·UTF-8 아님·폴더·FIFO 는 denied(멈추지 않음)", async () => {
    expect(await readDoc(repo, "NOTES.md")).toEqual({ ok: true, status: "missing" });
    expect(await readDoc(repo, "worklog/2026-10-26-없음.md")).toEqual({ ok: true, status: "missing" });
    put(path.join(repo, "research", "2026-10-26-가", "bin.md"), Buffer.from([0x23, 0x20, 0, 0x41]));
    put(path.join(repo, "research", "2026-10-26-가", "latin1.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    mkdirSync(path.join(repo, "research", "2026-10-26-가", "폴더"), { recursive: true });
    execFileSync("mkfifo", [path.join(repo, "research", "2026-10-26-가", "fifo.md")]);
    for (const p of ["research/2026-10-26-가/bin.md", "research/2026-10-26-가/latin1.txt", "research/2026-10-26-가/폴더", "research/2026-10-26-가/fifo.md"]) {
      const t0 = Date.now();
      const r = await readDoc(repo, p);
      expect(r.ok && r.status).toBe("denied");
      expect(Date.now() - t0).toBeLessThan(2000);
    }
    // 파일 탭: 글이 아니면 binary·size 를 함께(웹은 「글이 아닌 파일」 + 내려받기)
    expect(await readDoc(repo, "research/2026-10-26-가/bin.md")).toEqual({ ok: true, status: "denied", reason: "글 파일이 아니라 읽지 않습니다", binary: true, size: 4 });
  });

  it("거부 경로: ..·절대 경로·.git·비밀 파일·레포 밖 링크·.git/비밀 파일을 가리키는 링크·잘못된 입력(파일 탭: 문서 범위 밖·점 이름은 연다)", async () => {
    put(path.join(repo, ".env"), "TOKEN=SECRET-ENV");
    put(path.join(repo, "src", "a.md"), "SECRET-SRC");
    put(path.join(repo, "CLAUDE.md"), "# 규칙\n");
    symlinkSync(path.join(outside, "secret.md"), path.join(repo, "NOTES.md"));
    symlinkSync(path.join(repo, ".env"), path.join(repo, "HANDOFF.md"));
    symlinkSync(path.join(repo, "src", "a.md"), path.join(repo, "README.md"));
    put(path.join(repo, "research", "2026-10-26-가", "x.md"), "x");
    symlinkSync(path.join(repo, ".git", "config"), path.join(repo, "research", "2026-10-26-가", "git.md"));
    symlinkSync(outside, path.join(repo, "research", "2026-10-26-링크"));
    symlinkSync(path.join(repo, ".git", "config"), path.join(repo, "src", "git-link.md"));
    symlinkSync(path.join(repo, ".env"), path.join(repo, "src", "env-link.txt"));
    const cases: [string, string][] = [
      ["../outside/secret.md", "`..` 은 받지 않습니다"],
      ["research/2026-10-26-가/../../.env", "`..` 은 받지 않습니다"],
      [path.join(repo, "CLAUDE.md"), "절대 경로는 받지 않습니다"],
      ["/etc/passwd", "절대 경로는 받지 않습니다"],
      [".env", "비밀값이 들 수 있는 파일이라 열지 않습니다"],
      ["src/.env.local", "비밀값이 들 수 있는 파일이라 열지 않습니다"],
      [".git/config", ".git 안은 열지 않습니다"],
      ["NOTES.md", "레포 밖을 가리키는 링크라 열지 않습니다"],
      ["HANDOFF.md", "링크가 문서 범위 밖을 가리켜 열지 않습니다"],
      ["README.md", "링크가 문서 범위 밖을 가리켜 열지 않습니다"],
      ["research/2026-10-26-가/git.md", ".git 안은 열지 않습니다"],
      ["src/git-link.md", "링크가 가리키는 곳을 열지 않습니다(.git 안은 열지 않습니다)"],
      ["src/env-link.txt", "링크가 가리키는 곳을 열지 않습니다(비밀값이 들 수 있는 파일이라 열지 않습니다)"],
      ["research/2026-10-26-링크/secret.md", "레포 밖을 가리키는 링크라 열지 않습니다"],
      ["", "경로가 없습니다"],
      ["CLAUDE.md\0", "경로에 쓸 수 없는 글자가 있습니다"],
      ["research\\2026\\x.md", "경로에 쓸 수 없는 글자가 있습니다"],
      ["./CLAUDE.md", "경로 모양이 맞지 않습니다"],
      ["worklog//a.md", "경로 모양이 맞지 않습니다"],
    ];
    for (const [p, reason] of cases) expect([p, await readDoc(repo, p)]).toEqual([p, { ok: true, status: "denied", reason }]);
    expect((await checkDocPath(repo, 42 as unknown as string)).ok).toBe(false);
    expect(await readDoc(repo, "research/2026-10-26-가/x.md")).toMatchObject({ ok: true, status: "ok", text: "x" });
    // 파일 탭: 문서 범위 밖·레포 안 링크·점 이름 폴더도 연다
    put(path.join(repo, ".claude", "agents", "a.md"), "에이전트");
    expect(await readDoc(repo, "src/a.md")).toMatchObject({ ok: true, status: "ok", text: "SECRET-SRC" });
    expect(await readDoc(repo, ".claude/agents/a.md")).toMatchObject({ ok: true, status: "ok", text: "에이전트" });
    expect(await readDoc(repo, "worklog/sub/없음.md")).toEqual({ ok: true, status: "missing" });
  });

  it("올바른 유니코드가 아닌 경로(홀로 선 대리 글자)는 missing 이 아니라 denied — U+FFFD 로 바뀐 이름의 파일이 있어도 열지 않는다", async () => {
    put(path.join(repo, "worklog", "2026-10-26-a\uFFFD.md"), "# 바뀐 이름\n");
    put(path.join(repo, "research", "2026-10-26-가", "a\uFFFD.png"), "png");
    const reason = "경로가 올바른 유니코드가 아닙니다";
    for (const p of ["worklog/2026-10-26-a\uD800.md", "worklog/2026-10-26-a\uDC00.md", "CLAUDE.md\uD800", "research/2026-10-26-가/\uDBFF/a.md"])
      expect([p, await readDoc(repo, p)]).toEqual([p, { ok: true, status: "denied", reason }]);
    for (const p of ["research/2026-10-26-가/a\uD800.png", "research/2026-10-26-가/a\uDC00.png"])
      expect([p, await readDocRaw(repo, p, 0)]).toEqual([p, { ok: false, status: "denied", reason }]);
    // 답 메시지도 denied
    const out = [
      await answerDocs({ t: "docs.read", cmdId: "u1", cwd: repo, path: "worklog/2026-10-26-a\uD800.md" }),
      await answerDocs({ t: "docs.raw", cmdId: "u2", cwd: repo, path: "research/2026-10-26-가/a\uD800.png", offset: 0 }),
    ];
    expect(out[0]).toEqual({ t: "docs.read.result", cmdId: "u1", ok: true, status: "denied", reason });
    expect(out[1]).toMatchObject({ t: "docs.raw.result", cmdId: "u2", ok: false, status: "denied", reason });
  });

  it("하드 링크는 막지 않는다(사용자 결정)", async () => {
    put(path.join(repo, "worklog", "2026-10-26-원본.md"), "# 원본\n");
    linkSync(path.join(repo, "worklog", "2026-10-26-원본.md"), path.join(repo, "CURRENT.md"));
    expect(await readDoc(repo, "CURRENT.md")).toMatchObject({ ok: true, status: "ok", text: "# 원본\n" });
  });
});

describe("readDocRaw: 형식·20MB·2MB 조각·조각마다 다시 검사", () => {
  it("2MB 조각으로 나눠 준다(offset·done), size·mtime 은 조각마다", async () => {
    const buf = Buffer.alloc(5 * 1024 * 1024 + 7);
    for (let i = 0; i < buf.length; i++) buf[i] = i % 251;
    put(path.join(repo, "research", "2026-10-26-가", "a.pdf"), buf);
    const parts: Buffer[] = [];
    for (let off = 0, done = false; !done; ) {
      const r = await readDocRaw(repo, "research/2026-10-26-가/a.pdf", off);
      if (!r.ok) throw new Error(JSON.stringify(r));
      const b = Buffer.from(r.chunk, "base64");
      expect(b.length).toBeLessThanOrEqual(2 * 1024 * 1024);
      expect(r.size).toBe(buf.length);
      parts.push(b);
      off += b.length;
      done = r.done;
    }
    expect(parts).toHaveLength(3);
    expect(Buffer.concat(parts).equals(buf)).toBe(true);
    // 빈 파일은 조각 하나(done)
    put(path.join(repo, "worklog", "2026-10-26-빈.png"), "");
    expect(await readDocRaw(repo, "worklog/2026-10-26-빈.png", 0)).toMatchObject({ ok: true, chunk: "", size: 0, done: true });
  });

  it("svg·html 거절(모르는 형식은 받음), 20MB 넘음 거절(size), offset 이 크기보다 크면 거절, 링크한 확장자가 다르면 거절, FIFO 거절", async () => {
    put(path.join(repo, "research", "2026-10-26-가", "x.svg"), "<svg onload=alert(1)/>");
    put(path.join(repo, "research", "2026-10-26-가", "x.html"), "<script>alert(1)</script>");
    put(path.join(repo, "research", "2026-10-26-가", "x.out"), "결과");
    put(path.join(repo, "research", "2026-10-26-가", "real.svg"), "<svg/>");
    symlinkSync(path.join(repo, "research", "2026-10-26-가", "real.svg"), path.join(repo, "research", "2026-10-26-가", "fake.png"));
    put(path.join(repo, "research", "2026-10-26-가", "small.png"), "png");
    execFileSync("mkfifo", [path.join(repo, "research", "2026-10-26-가", "pipe.png")]);
    const denied = async (p: string, off = 0) => {
      const r = await readDocRaw(repo, p, off);
      return r.ok ? "ok" : "status" in r ? `${r.status}:${"reason" in r ? r.reason : ""}` : `error:${r.error}`;
    };
    expect(await denied("research/2026-10-26-가/x.svg")).toBe("denied:이 형식은 받지 않습니다(svg·html 등 스크립트가 들 수 있는 형식)");
    expect(await denied("research/2026-10-26-가/x.html")).toBe("denied:이 형식은 받지 않습니다(svg·html 등 스크립트가 들 수 있는 형식)");
    // 파일 탭: 모르는 형식은 octet-stream 으로 받는다(내려받기)
    expect(await denied("research/2026-10-26-가/x.out")).toBe("ok");
    expect(await denied("research/2026-10-26-가/fake.png")).toBe("denied:링크한 파일과 실제 파일의 형식이 달라 받지 않습니다");
    expect(await denied("research/2026-10-26-가/small.png", 99)).toBe("denied:offset 이 파일 크기보다 큽니다");
    expect(await denied("research/2026-10-26-가/pipe.png")).toBe("denied:보통 파일이 아닙니다");
    expect(await denied("research/2026-10-26-가/없음.png")).toBe("missing:");
    expect(await denied("../outside/secret.md")).toBe("denied:`..` 은 받지 않습니다");
    expect(await denied("research/2026-10-26-가/small.png", -1)).toBe("denied:offset 이 맞지 않습니다");
    // 20MB 상한(시험은 작은 상한으로)
    put(path.join(repo, "research", "2026-10-26-가", "big.pdf"), Buffer.alloc(2000));
    expect(await readDocRaw(repo, "research/2026-10-26-가/big.pdf", 0, { rawMax: 1999 })).toMatchObject({ ok: false, status: "denied", size: 2000 });
    // 진짜 20MB 넘는 파일
    put(path.join(repo, "research", "2026-10-26-가", "huge.pdf"), Buffer.alloc(20 * 1024 * 1024 + 1));
    expect(await readDocRaw(repo, "research/2026-10-26-가/huge.pdf", 0)).toEqual({ ok: false, status: "denied", reason: "20MB 를 넘어 받지 않습니다", size: 20 * 1024 * 1024 + 1 });
  });

  it("조각 사이에 파일을 링크로 바꿔도 다음 조각에서 다시 검사해 막는다", async () => {
    const f = path.join(repo, "research", "2026-10-26-가", "a.png");
    put(f, Buffer.alloc(10));
    expect((await readDocRaw(repo, "research/2026-10-26-가/a.png", 0, { rawChunk: 4 })).ok).toBe(true);
    rmSync(f);
    put(path.join(outside, "b.png"), Buffer.alloc(10));
    symlinkSync(path.join(outside, "b.png"), f);
    expect(await readDocRaw(repo, "research/2026-10-26-가/a.png", 4, { rawChunk: 4 })).toEqual({ ok: false, status: "denied", reason: "레포 밖을 가리키는 링크라 열지 않습니다" });
  });
});

describe("「모든 파일」 범위(보안 리뷰 10-28): 진짜 저장소만·홈/맨 위 거절·.gitignore 뺌", () => {
  it(".gitignore 에 걸린 파일·폴더는 목록·읽기·원본에서 빠지고, 추적 중인 파일은 걸려도 보인다", async () => {
    put(path.join(repo, ".gitignore"), "data/\nout.log\n*.tmp\n");
    put(path.join(repo, "data", "momo.db"), "DB");
    put(path.join(repo, "out.log"), "LOG");
    put(path.join(repo, "a.tmp"), "TMP");
    put(path.join(repo, "kept.tmp"), "KEPT");
    put(path.join(repo, "src", "a.ts"), "A");
    execFileSync("git", ["-C", repo, "add", "-f", "kept.tmp"]);
    const r = await listDir(repo, "");
    expect(r.ok && r.entries.map((e) => e.name)).toEqual(["src", ".gitignore", "kept.tmp"]);
    expect(await readDoc(repo, "data/momo.db")).toEqual({ ok: true, status: "denied", reason: "git 이 무시하는 파일(.gitignore)이라 열지 않습니다" });
    expect(await readDoc(repo, "out.log")).toEqual({ ok: true, status: "denied", reason: "git 이 무시하는 파일(.gitignore)이라 열지 않습니다" });
    expect(await readDocRaw(repo, "a.tmp", 0)).toEqual({ ok: false, status: "denied", reason: "git 이 무시하는 파일(.gitignore)이라 열지 않습니다" });
    expect(await listDir(repo, "data")).toEqual({ ok: false, status: "denied", reason: "git 이 무시하는 파일(.gitignore)이라 열지 않습니다" });
    expect(await readDoc(repo, "kept.tmp")).toMatchObject({ status: "ok", text: "KEPT" });
    // 무시하는 곳을 가리키는 링크도 실제 자리로 본다
    symlinkSync(path.join(repo, "data", "momo.db"), path.join(repo, "src", "db-link"));
    expect(await readDoc(repo, "src/db-link")).toEqual({ ok: true, status: "denied", reason: "git 이 무시하는 파일(.gitignore)이라 열지 않습니다" });
  });
  it("이름이 pathspec 마법(:!x)이어도 목록이 막히지 않고, 무시 대상을 가리키는 링크는 목록에서도 빠진다, research 의 비밀 이름도 막힌다", async () => {
    put(path.join(repo, ".gitignore"), "data/\n");
    put(path.join(repo, ":!y.txt"), "Y");
    put(path.join(repo, "data", "secret.txt"), "S");
    symlinkSync(path.join(repo, "data", "secret.txt"), path.join(repo, "l.txt"));
    symlinkSync(path.join(repo, "data"), path.join(repo, "d2"));
    const r = await listDir(repo, "");
    expect(r.ok && r.entries.map((e) => e.name)).toEqual([".gitignore", ":!y.txt"]);
    put(path.join(repo, "research", "2026-10-26-가", "id_rsa"), "KEY");
    expect(await readDoc(repo, "research/2026-10-26-가/id_rsa")).toEqual({ ok: true, status: "denied", reason: "비밀값이 들 수 있는 파일이라 열지 않습니다" });
  });
  it("git 저장소가 아닌 폴더: 문서는 그대로, 문서 밖·폴더 목록은 거절", async () => {
    const plain = path.join(tmp, "plain");
    put(path.join(plain, "CLAUDE.md"), "# 규칙\n");
    put(path.join(plain, "src", "a.ts"), "A");
    expect(await readDoc(plain, "CLAUDE.md")).toMatchObject({ status: "ok" });
    const no = "git 저장소가 아닌 폴더라 「모든 파일」을 열지 않습니다(문서만)";
    expect(await readDoc(plain, "src/a.ts")).toEqual({ ok: true, status: "denied", reason: no });
    expect(await listDir(plain, "")).toEqual({ ok: false, status: "denied", reason: no });
  });
  it("뿌리가 장비 맨 위(/)나 홈이면 거절(세션 폴더가 ~ 여도 홈 전체가 열리지 않는다)", async () => {
    const no = "홈이나 장비 맨 위가 뿌리인 세션이라 「모든 파일」을 열지 않습니다(문서만)";
    expect(await readDoc("/", "etc/hosts")).toEqual({ ok: true, status: "denied", reason: no });
    expect(await listDir("/", "")).toEqual({ ok: false, status: "denied", reason: no });
    expect(await listDir(homedir(), "")).toEqual({ ok: false, status: "denied", reason: no });
  });
});

describe("findIcon: 프로젝트 대표 이미지", () => {
  const add = () => execFileSync("git", ["-C", repo, "add", "-A"]);
  it("추적 중인 그림만 규칙 순서로 — 큰 파일·추적 안 한 파일·레포 밖 링크는 건너뛴다", async () => {
    expect(await findIcon(repo)).toEqual({ ok: true, path: null });
    put(path.join(repo, "web", "static", "logo.png"), "L");
    put(path.join(repo, "apps", "web", "public", "icons", "icon-512.png"), "5");
    add();
    expect(await findIcon(path.join(repo, "apps"))).toEqual({ ok: true, path: "apps/web/public/icons/icon-512.png" });
    // 앞 단계 후보가 512KB 를 넘으면 다음 후보
    put(path.join(repo, "apps", "web", "public", "icons", "icon-192.png"), Buffer.alloc(512 * 1024 + 1));
    // 추적하지 않는 파일(git add 전)은 후보가 아니다
    put(path.join(repo, "public", "apple-touch-icon.png"), "A");
    execFileSync("git", ["-C", repo, "add", "apps"]);
    expect(await findIcon(repo)).toEqual({ ok: true, path: "apps/web/public/icons/icon-512.png" });
    // 레포 밖을 가리키는 링크는 추적 중이어도 건너뛴다
    put(path.join(outside, "x.png"), "SECRET");
    mkdirSync(path.join(repo, ".momo"), { recursive: true });
    symlinkSync(path.join(outside, "x.png"), path.join(repo, ".momo", "icon.png"));
    add();
    expect(await findIcon(repo)).toEqual({ ok: true, path: "public/apple-touch-icon.png" });
    const m = await answerDocs({ t: "docs.icon", cmdId: "c1", cwd: repo });
    expect(m).toEqual({ t: "docs.icon.result", cmdId: "c1", ok: true, path: "public/apple-touch-icon.png" });
    expect(RelayToCore.safeParse(m).success).toBe(true);
  });

  it("git 저장소가 아닌 폴더·홈은 대표 이미지 없음", async () => {
    const plain = path.join(tmp, "plain");
    put(path.join(plain, "icon.png"));
    expect(await findIcon(plain)).toEqual({ ok: true, path: null });
    expect(await findIcon(homedir())).toEqual({ ok: true, path: null });
  });
});

describe("listDir: 파일 탭 폴더 목록", () => {
  const names = (r: Awaited<ReturnType<typeof listDir>>) => (r.ok ? r.entries.map((e) => (e.dir ? `${e.name}/` : e.name)) : r);
  it("레포 뿌리: 폴더 먼저·이름 순, .git·비밀 파일은 빼고 점 이름·.env.example 은 보인다, 크기·폴더", async () => {
    put(path.join(repo, "b.ts"), "12345");
    put(path.join(repo, "a.md"), "x");
    put(path.join(repo, "src", "x.ts"));
    put(path.join(repo, ".claude", "a.md"));
    put(path.join(repo, ".env"), "TOKEN=SECRET");
    put(path.join(repo, ".env.local"), "TOKEN=SECRET");
    put(path.join(repo, ".env.example"), "TOKEN=");
    put(path.join(repo, "keys", "server.pem"), "SECRET");
    const r = await listDir(repo, "");
    expect(names(r)).toEqual([".claude/", "keys/", "src/", ".env.example", "a.md", "b.ts"]);
    expect(r.ok && r.entries.find((e) => e.name === "b.ts")).toMatchObject({ dir: false, size: 5 });
    expect(r.ok && r.entries.find((e) => e.name === "src")).toMatchObject({ dir: true, size: 0 });
    expect(names(await listDir(repo, "keys"))).toEqual([]);
    expect(names(await listDir(repo, "src"))).toEqual(["x.ts"]);
  });
  it("세션 폴더가 하위 폴더여도 레포 뿌리 기준", async () => {
    put(path.join(repo, "apps", "web", "a.ts"));
    put(path.join(repo, "top.md"));
    expect(names(await listDir(path.join(repo, "apps", "web"), ""))).toEqual(["apps/", "top.md"]);
  });
  it("링크: 레포 안을 가리키면 그 종류로, 레포 밖·.git·비밀 파일을 가리키면 뺀다", async () => {
    put(path.join(repo, "src", "x.ts"));
    put(path.join(repo, ".env"), "SECRET");
    symlinkSync(path.join(repo, "src"), path.join(repo, "src-link"));
    symlinkSync(path.join(repo, "src", "x.ts"), path.join(repo, "x-link.ts"));
    symlinkSync(outside, path.join(repo, "out-link"));
    symlinkSync(path.join(outside, "secret.md"), path.join(repo, "out.md"));
    symlinkSync(path.join(repo, ".git"), path.join(repo, "git-link"));
    symlinkSync(path.join(repo, ".env"), path.join(repo, "env-link"));
    symlinkSync(path.join(repo, "없음"), path.join(repo, "broken"));
    expect(names(await listDir(repo, ""))).toEqual(["src/", "src-link/", "x-link.ts"]);
  });
  it("거절: 레포 밖 링크 폴더·.git·..·폴더 아님, 없으면 missing", async () => {
    put(path.join(repo, "a.md"));
    symlinkSync(outside, path.join(repo, "out-link"));
    expect(await listDir(repo, "out-link")).toEqual({ ok: false, status: "denied", reason: "레포 밖을 가리키는 링크라 열지 않습니다" });
    expect(await listDir(repo, ".git")).toEqual({ ok: false, status: "denied", reason: ".git 안은 열지 않습니다" });
    expect(await listDir(repo, "../outside")).toEqual({ ok: false, status: "denied", reason: "`..` 은 받지 않습니다" });
    expect(await listDir(repo, "a.md")).toEqual({ ok: false, status: "denied", reason: "폴더가 아닙니다" });
    expect(await listDir(repo, "없음")).toEqual({ ok: false, status: "missing" });
  });
  it("많으면 앞부분 + truncated", async () => {
    for (let i = 0; i < 5; i++) put(path.join(repo, "many", `f${i}.txt`));
    const r = await listDir(repo, "many", { max: 3 });
    expect(r.ok && [r.entries.length, r.truncated]).toEqual([3, true]);
    const r2 = await listDir(repo, "many", { scan: 2 });
    expect(r2.ok && r2.truncated).toBe(true);
  });
  it("answerDocs docs.dir: 답 메시지가 스키마를 통과한다", async () => {
    put(path.join(repo, "a.md"));
    const ok = await answerDocs({ t: "docs.dir", cmdId: "c1", cwd: repo, path: "" });
    expect(RelayToCore.safeParse(ok).success).toBe(true);
    expect(ok).toMatchObject({ t: "docs.dir.result", ok: true, entries: [{ name: "a.md", dir: false }] });
    const logs: string[] = [];
    const no = await answerDocs({ t: "docs.dir", cmdId: "c2", cwd: repo, path: "비밀폴더/.git" }, (l) => logs.push(l));
    expect(no).toEqual({ t: "docs.dir.result", cmdId: "c2", ok: true, status: "denied", reason: ".git 안은 열지 않습니다" });
    expect(RelayToCore.safeParse(no).success).toBe(true);
    // 기록에는 경로 대신 길이만
    expect(logs.join("\n")).not.toContain("비밀폴더");
  });
});

describe("answerDocs: 답 메시지 모양·기록", () => {
  it("답은 RelayToCore 스키마를 통과하고, 기록에는 경로·내용이 없다(종류·길이만)", async () => {
    put(path.join(repo, "CLAUDE.md"), "# 규칙 SECRET-BODY\n");
    put(path.join(repo, "worklog", "2026-10-26-가.pdf"), "%PDF");
    const logs: string[] = [];
    const log = (s: string) => logs.push(s);
    const out = [
      await answerDocs({ t: "docs.list", cmdId: "a", cwd: repo }, log),
      await answerDocs({ t: "docs.read", cmdId: "b", cwd: repo, path: "CLAUDE.md" }, log),
      await answerDocs({ t: "docs.read", cmdId: "c", cwd: repo, path: "../outside/secret.md" }, log),
      await answerDocs({ t: "docs.read", cmdId: "d", cwd: repo, path: "NOTES.md" }, log),
      await answerDocs({ t: "docs.raw", cmdId: "e", cwd: repo, path: "worklog/2026-10-26-가.pdf", offset: 0 }, log),
      await answerDocs({ t: "docs.raw", cmdId: "f", cwd: repo, path: "worklog/2026-10-26-가.svg", offset: 0 }, log),
      await answerDocs({ t: "docs.list", cmdId: "g", cwd: path.join(tmp, "없음") }, log),
    ];
    for (const m of out) expect(RelayToCore.safeParse(m).success).toBe(true);
    expect(out[0]).toMatchObject({ t: "docs.list.result", ok: true });
    expect(out[1]).toMatchObject({ t: "docs.read.result", ok: true, status: "ok", text: "# 규칙 SECRET-BODY\n" });
    expect(out[2]).toEqual({ t: "docs.read.result", cmdId: "c", ok: true, status: "denied", reason: "`..` 은 받지 않습니다" });
    expect(out[3]).toEqual({ t: "docs.read.result", cmdId: "d", ok: true, status: "missing" });
    expect(out[4]).toMatchObject({ t: "docs.raw.result", ok: true, chunk: Buffer.from("%PDF").toString("base64"), size: 4, done: true });
    expect(out[5]).toMatchObject({ t: "docs.raw.result", ok: false, status: "denied" });
    expect(out[6]).toEqual({ t: "docs.list.result", cmdId: "g", ok: false, error: "세션 폴더를 찾지 못했습니다" });
    expect(logs.length).toBe(3);
    expect(logs.join("\n")).not.toMatch(/SECRET|outside|secret|CLAUDE|2026-10-26|\.svg/);
  });
});

describe("CoreLink: docs.* 명령 → onDocs, 형식이 틀린 명령은 버린다", () => {
  class FakeWS extends EventTarget {
    static last: FakeWS;
    readyState = 1;
    sent: string[] = [];
    constructor(_url: string) {
      super();
      FakeWS.last = this;
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(s);
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
  }
  const noop = () => {};

  it("hello caps 에 docs, 세 명령이 onDocs 로 가고 답을 보낸다", async () => {
    put(path.join(repo, "CLAUDE.md"), "# 규칙\n");
    const pending: Promise<void>[] = [];
    const link: CoreLink = new CoreLink({
      url: "ws://x",
      host: "mbp",
      token: "t".repeat(40),
      version: "0",
      buffer: new EventBuffer(path.join(tmp, "buf")),
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: {
        onReady: noop,
        onDown: noop,
        onDecision: noop,
        onPrompt: noop,
        onInterrupt: noop,
        onWorktreeRemove: noop,
        onSessionExit: noop,
        onTranscript: noop,
        onShell: noop,
        onSession: noop,
        onTrust: noop,
        onStatusDoc: noop,
        onRefresh: noop,
        onLive: noop,
        onCommands: noop,
        // main.ts 와 같은 모양
        onDocs: (m) => void pending.push(answerDocs(m).then((r) => void link.send(r))),
      },
    });
    link.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(JSON.parse(FakeWS.last.sent[0]!)).toMatchObject({ t: "hello", caps: expect.arrayContaining(["docs", "files.write"]) });
    FakeWS.last.receive({ t: "welcome", lastSeq: 0 });
    FakeWS.last.receive({ t: "docs.list", cmdId: "c1", cwd: repo });
    FakeWS.last.receive({ t: "docs.read", cmdId: "c2", cwd: repo, path: "CLAUDE.md" });
    FakeWS.last.receive({ t: "docs.raw", cmdId: "c3", cwd: repo, path: "CLAUDE.md", offset: 0 });
    FakeWS.last.receive({ t: "docs.write", cmdId: "c4", cwd: repo, path: "CLAUDE.md", text: "# 고침\n", base: "0".repeat(64) });
    FakeWS.last.receive({ t: "docs.write", cmdId: "bad5", cwd: repo, path: "CLAUDE.md", text: "# 고침\n", base: "짧음" });
    FakeWS.last.receive({ t: "docs.read", cmdId: "bad1", cwd: "상대", path: "CLAUDE.md" });
    FakeWS.last.receive({ t: "docs.read", cmdId: "bad2", cwd: repo, path: "x".repeat(1001) });
    FakeWS.last.receive({ t: "docs.raw", cmdId: "bad3", cwd: repo, path: "CLAUDE.md", offset: -1 });
    FakeWS.last.receive({ t: "docs.raw", cmdId: "bad4", cwd: repo, path: "CLAUDE.md" });
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all(pending);
    expect(pending).toHaveLength(4);
    const out = FakeWS.last.sent.slice(1).map((s) => JSON.parse(s) as { cmdId: string; t: string }).sort((a, b) => a.cmdId.localeCompare(b.cmdId));
    expect(out.map((m) => [m.cmdId, m.t])).toEqual([
      ["c1", "docs.list.result"],
      ["c2", "docs.read.result"],
      ["c3", "docs.raw.result"],
      ["c4", "docs.write.result"],
    ]);
    link.stop();
  });
});

describe("writeDoc: 파일 탭 편집(11-12) — 읽기와 같은 범위만, 그사이 바뀌면 거절", () => {
  const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
  /** 읽어서 받은 sha256 */
  const baseOf = async (rel: string) => {
    const r = await readDoc(repo, rel);
    if (!r.ok || r.status !== "ok" || !r.sha256) throw new Error(`읽기 실패 ${JSON.stringify(r)}`);
    return r.sha256;
  };

  it("읽기의 sha256 은 파일 전체 바이트 해시(잘린 파일에는 없음)", async () => {
    put(path.join(repo, "src", "a.ts"), "export const a = 1;\n");
    expect(await baseOf("src/a.ts")).toBe(sha("export const a = 1;\n"));
    put(path.join(repo, "big.txt"), "a".repeat(300 * 1024));
    const big = await readDoc(repo, "big.txt");
    expect(big).toMatchObject({ status: "ok", truncated: true });
    expect("sha256" in big).toBe(false);
  });

  it("고친 글이 디스크에 그대로 쓰이고(권한 유지) 새 sha256·size 를 돌려준다. 문서 범위·링크 파일도 같다", async () => {
    const f = path.join(repo, "src", "a.ts");
    put(f, "export const a = 1;\n// 긴 꼬리 줄이 있던 파일\n");
    chmodSync(f, 0o640);
    const r = await writeDoc(repo, "src/a.ts", "export const a = 2;\n", await baseOf("src/a.ts"));
    expect(r).toMatchObject({ ok: true, status: "ok", size: Buffer.byteLength("export const a = 2;\n"), sha256: sha("export const a = 2;\n") });
    expect(readFileSync(f, "utf8")).toBe("export const a = 2;\n");
    expect(statSync(f).mode & 0o777).toBe(0o640);
    // 문서 범위(CLAUDE.md — git 없는 폴더도 읽기처럼)
    put(path.join(repo, "CLAUDE.md"), "# 규칙\n");
    expect(await writeDoc(repo, "CLAUDE.md", "# 규칙 고침\n", await baseOf("CLAUDE.md"))).toMatchObject({ status: "ok" });
    expect(readFileSync(path.join(repo, "CLAUDE.md"), "utf8")).toBe("# 규칙 고침\n");
    // 레포 안 링크는 실제 파일에 쓴다
    symlinkSync(f, path.join(repo, "link.ts"));
    expect(await writeDoc(repo, "link.ts", "L\n", await baseOf("link.ts"))).toMatchObject({ status: "ok" });
    expect(readFileSync(f, "utf8")).toBe("L\n");
  });

  it("그사이 디스크 파일이 바뀌었으면 쓰지 않고 conflict(지금 sha256)", async () => {
    const f = path.join(repo, "src", "a.ts");
    put(f, "처음\n");
    const base = await baseOf("src/a.ts");
    writeFileSync(f, "세션이 고침\n");
    expect(await writeDoc(repo, "src/a.ts", "내가 고침\n", base)).toMatchObject({ ok: true, status: "conflict", sha256: sha("세션이 고침\n") });
    expect(readFileSync(f, "utf8")).toBe("세션이 고침\n");
  });

  it("범위 밖·비밀 파일·.git·.gitignore·잘린 크기·바이너리·UTF-8 아님·없는 파일·NUL 글은 거절하고 디스크는 그대로", async () => {
    const base = sha("x");
    put(path.join(repo, ".gitignore"), "data/\n");
    put(path.join(repo, "data", "a.txt"), "x");
    put(path.join(repo, ".env"), "x");
    put(path.join(repo, "id_rsa"), "x");
    put(path.join(repo, ".git", "config2"), "x");
    symlinkSync(path.join(outside, "secret.md"), path.join(repo, "out.md"));
    put(path.join(repo, "big.txt"), "a".repeat(300 * 1024));
    put(path.join(repo, "bin.dat"), Buffer.from([1, 0, 2]));
    put(path.join(repo, "latin1.txt"), Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    put(path.join(repo, "ok.txt"), "x");
    const cases: [string, string][] = [
      ["../outside/secret.md", "`..` 은 받지 않습니다"],
      ["/etc/hosts", ""],
      [".env", ""],
      ["id_rsa", ""],
      [".git/config2", ""],
      ["out.md", "레포 밖을 가리키는 링크라 열지 않습니다"],
      ["data/a.txt", "git 이 무시하는 파일(.gitignore)이라 열지 않습니다"],
      ["big.txt", "256KB 를 넘는 파일(앞부분만 보임)이라 편집하지 않습니다"],
      ["bin.dat", "글 파일이 아니라 편집하지 않습니다"],
      ["latin1.txt", "글 파일이 아니라 편집하지 않습니다"],
    ];
    for (const [rel, reason] of cases) {
      const r = await writeDoc(repo, rel, "덮어씀", base);
      expect(r, rel).toMatchObject({ ok: true, status: "denied", ...(reason ? { reason } : {}) });
    }
    expect(await writeDoc(repo, "없음.txt", "새 파일", base)).toEqual({ ok: true, status: "missing" });
    // 하드 링크(레포 밖 파일과 같은 파일): 읽기는 되지만 쓰기는 거절
    linkSync(path.join(outside, "secret.md"), path.join(repo, "hard.md"));
    expect(await readDoc(repo, "hard.md")).toMatchObject({ status: "ok" });
    expect(await writeDoc(repo, "hard.md", "덮어씀", sha("# 밖\nSECRET-OUTSIDE\n"))).toEqual({ ok: true, status: "denied", reason: "하드 링크된 파일이라 편집하지 않습니다(레포 밖 파일과 같은 파일일 수 있음)" });
    expect(await writeDoc(repo, "ok.txt", "a\0b", base)).toMatchObject({ status: "denied" });
    expect(await writeDoc(repo, "ok.txt", "가".repeat(100 * 1024), base)).toMatchObject({ status: "denied", reason: "256KB 를 넘어 저장하지 않습니다" });
    // 아무것도 바뀌지 않았다
    expect(readFileSync(path.join(outside, "secret.md"), "utf8")).toBe("# 밖\nSECRET-OUTSIDE\n");
    expect(readFileSync(path.join(repo, ".env"), "utf8")).toBe("x");
    expect(readFileSync(path.join(repo, "data", "a.txt"), "utf8")).toBe("x");
    expect(readFileSync(path.join(repo, "ok.txt"), "utf8")).toBe("x");
    expect(readFileSync(path.join(repo, "big.txt")).length).toBe(300 * 1024);
    // 새 파일은 만들지 않았다
    expect(() => statSync(path.join(repo, "없음.txt"))).toThrow();
  });

  it("홈·git 아닌 폴더 뿌리의 문서 밖 파일은 거절(읽기와 같다)", async () => {
    const plain = path.join(tmp, "plain");
    put(path.join(plain, "src", "a.ts"), "A");
    expect(await writeDoc(plain, "src/a.ts", "B", sha("A"))).toEqual({ ok: true, status: "denied", reason: "git 저장소가 아닌 폴더라 「모든 파일」을 열지 않습니다(문서만)" });
    expect(readFileSync(path.join(plain, "src", "a.ts"), "utf8")).toBe("A");
  });

  it("원래 파일의 UTF-8 BOM 은 지킨다(읽은 글에는 BOM 이 없다)", async () => {
    const f = path.join(repo, "bom.txt");
    put(f, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("처음")]));
    const r = await readDoc(repo, "bom.txt");
    expect(r).toMatchObject({ status: "ok", text: "처음" });
    expect(await writeDoc(repo, "bom.txt", "고침", await baseOf("bom.txt"))).toMatchObject({ status: "ok" });
    expect(readFileSync(f).subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
    expect(readFileSync(f).subarray(3).toString("utf8")).toBe("고침");
  });

  it("answerDocs docs.write: 답은 스키마를 통과하고, 기록에는 내용·경로가 없다", async () => {
    put(path.join(repo, "src", "secret-name.ts"), "OLD-BODY\n");
    const logs: string[] = [];
    const ok = await answerDocs({ t: "docs.write", cmdId: "w1", cwd: repo, path: "src/secret-name.ts", text: "NEW-BODY\n", base: sha("OLD-BODY\n") }, (s) => logs.push(s));
    const conflict = await answerDocs({ t: "docs.write", cmdId: "w2", cwd: repo, path: "src/secret-name.ts", text: "NEW-BODY-2\n", base: sha("OLD-BODY\n") }, (s) => logs.push(s));
    const denied = await answerDocs({ t: "docs.write", cmdId: "w3", cwd: repo, path: ".env", text: "TOKEN=1", base: sha("x") }, (s) => logs.push(s));
    for (const m of [ok, conflict, denied]) expect(RelayToCore.safeParse(m).success).toBe(true);
    expect(ok).toMatchObject({ t: "docs.write.result", cmdId: "w1", ok: true, status: "ok", sha256: sha("NEW-BODY\n") });
    expect(conflict).toMatchObject({ t: "docs.write.result", cmdId: "w2", ok: true, status: "conflict", sha256: sha("NEW-BODY\n") });
    expect(denied).toMatchObject({ t: "docs.write.result", cmdId: "w3", ok: true, status: "denied" });
    expect(logs).toHaveLength(3);
    expect(logs.join("\n")).not.toMatch(/BODY|secret-name|TOKEN|\.env/);
  });
});
