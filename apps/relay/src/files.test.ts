// 파일 탭 relay 쪽(O-24, 명세 2·4·6절): 뿌리 정하기·직접 훑기(상한·깊이·건너뜀·따로 된 레포·링크 잠금)·찾기·읽기·원본 조각·
// 자동 흐름(비밀 이름·git 밖)·HTML 글자 편집 원자적 쓰기와 충돌·대화 글 경로 풀기. 합성 자료만.
import type { FilesOp } from "@otto/shared";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { FilesResultOf } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { answerFiles, editHtml, filesRoot, findFiles, listFiles, readFileRaw, readFileText, resetFilesCache, resolvePaths } from "./files.ts";

let tmp: string;
let repo: string;
const put = (p: string, body: string | Buffer = "x") => {
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, body);
};
const sha = (b: string | Buffer) => createHash("sha256").update(b).digest("hex");
const git = (...a: string[]) => execFileSync("git", ["-C", repo, ...a], { stdio: "ignore" });

beforeEach(() => {
  resetFilesCache();
  tmp = realpathSync(mkdtempSync(path.join(tmpdir(), "otto-files-")));
  repo = path.join(tmp, "repo");
  mkdirSync(repo);
  execFileSync("git", ["init", "-q", repo]);
  put(path.join(repo, "README.md"), "# 안녕\n");
  put(path.join(repo, "docs/a.md"), "a");
  put(path.join(repo, "docs/b.html"), "<p>b</p>");
  put(path.join(repo, ".env"), "K=v");
  put(path.join(repo, "node_modules/x/i.js"), "x");
  put(path.join(repo, "sub/.git/HEAD"), "ref");
  put(path.join(repo, "sub/s.md"), "s");
  put(path.join(repo, "bin.dat"), Buffer.from([1, 0, 2, 3]));
  put(path.join(tmp, "outside.txt"), "밖");
  symlinkSync(path.join(tmp, "outside.txt"), path.join(repo, "out-link"));
  symlinkSync(path.join(repo, "docs/a.md"), path.join(repo, "in-link.md"));
  symlinkSync(path.join(repo, "docs"), path.join(repo, "dir-link"));
});
afterEach(() => resetFilesCache());

describe("뿌리", () => {
  it("git 맨 위가 뿌리, 홈·맨 위·홈 위는 거절", async () => {
    const r = await filesRoot(path.join(repo, "docs"), { home: path.join(tmp, "home") });
    expect(r).toEqual({ ok: true, root: repo, git: true });
    expect(await filesRoot(tmp, { home: tmp })).toMatchObject({ ok: false, denied: expect.any(String) });
    expect(await filesRoot(tmp, { home: path.join(tmp, "home") })).toMatchObject({ ok: false, denied: expect.any(String) });
    expect(await filesRoot("/", { home: path.join(tmp, "home") })).toMatchObject({ ok: false, denied: expect.any(String) });
    expect(await filesRoot("상대")).toMatchObject({ ok: false, error: expect.any(String) });
  });
});

describe("목록(직접 훑기)", () => {
  it("폴더 먼저·이름순, 건너뜀(node_modules)·따로 된 레포(nested)·링크(안쪽 파일만 열림, 밖·폴더는 잠금), 크기·kind 채움", async () => {
    const r = await listFiles(repo, true, "", false);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(FilesResultOf.list.safeParse(r).success).toBe(true);
    const by = Object.fromEntries(r.list.entries.map((e) => [e.name, e]));
    expect(r.list.entries.map((e) => e.name)).toEqual([".git", "dir-link", "docs", "node_modules", "sub", ".env", "bin.dat", "in-link.md", "out-link", "README.md"]);
    expect(by["node_modules"]).toMatchObject({ type: "dir", skipped: true });
    expect(by[".git"]).toMatchObject({ type: "dir", skipped: true });
    expect(by["sub"]).toMatchObject({ type: "dir", skipped: true, nested: true });
    expect(by["dir-link"]).toMatchObject({ locked: true });
    expect(by["out-link"]).toMatchObject({ locked: true });
    expect(by["in-link.md"]!.locked).toBeUndefined();
    expect(by["README.md"]).toMatchObject({ size: 9, kind: "text" });
    expect(by["bin.dat"]).toMatchObject({ kind: "binary" });
    expect(r.list.partial).toBeUndefined();
  });

  it("거절: .git 안·링크 폴더·건너뛴 폴더·따로 된 레포·없는 폴더", async () => {
    expect(await listFiles(repo, true, ".git", false)).toMatchObject({ status: "denied" });
    expect(await listFiles(repo, true, "dir-link", false)).toMatchObject({ status: "denied", reason: "열 수 없는 링크입니다" });
    expect(await listFiles(repo, true, "node_modules", false)).toMatchObject({ status: "denied" });
    expect(await listFiles(repo, true, "sub", false)).toMatchObject({ status: "denied" });
    expect(await listFiles(repo, true, "없음", false)).toEqual({ status: "missing" });
  });

  it("상한: 항목 수를 넘으면 partial, 훑지 않은 폴더는 그 폴더만 바로 읽고 partial", async () => {
    for (let i = 0; i < 30; i++) put(path.join(repo, `many/f${i}.txt`));
    const r = await listFiles(repo, true, "", true, { walkMax: 12 });
    expect(r).toMatchObject({ status: "ok", list: { partial: true } });
    const m = await listFiles(repo, true, "many", false, { walkMax: 12 });
    expect(m.status === "ok" && m.list.entries.length).toBe(30);
    expect(m).toMatchObject({ list: { partial: true } });
  });

  it("상한: 깊이·시간·폴더당 항목", async () => {
    put(path.join(repo, "a/b/c/d.txt"));
    expect(await listFiles(repo, true, "", true, { depthMax: 1 })).toMatchObject({ list: { partial: true } });
    let t = 0;
    expect(await listFiles(repo, true, "", true, { now: () => (t += 6000) })).toMatchObject({ list: { partial: true } });
    resetFilesCache();
    const r = await listFiles(repo, true, "", true, { dirMax: 3 });
    expect(r).toMatchObject({ list: { truncated: true } });
    expect(r.status === "ok" && r.list.entries).toHaveLength(3);
  });

  it("색인은 5초 기억하고 fresh 는 다시 훑는다", async () => {
    let now = 1000;
    await listFiles(repo, true, "", false, { now: () => now });
    put(path.join(repo, "new.md"));
    const a = await listFiles(repo, true, "", false, { now: () => now });
    expect(a.status === "ok" && a.list.entries.some((e) => e.name === "new.md")).toBe(false);
    const b = await listFiles(repo, true, "", true, { now: () => now });
    expect(b.status === "ok" && b.list.entries.some((e) => e.name === "new.md")).toBe(true);
    now += 10_000;
  });
});

describe("찾기·읽기·원본", () => {
  it("이름 찾기: 경로에 들면, 건너뛴 폴더 안은 없음, 상한", async () => {
    const r = await findFiles(repo, true, "A.MD", false);
    expect(r.status === "ok" && r.matches.map((m) => m.path)).toEqual(["docs/a.md"]);
    const n = await findFiles(repo, true, "i.js", false);
    expect(n.status === "ok" && n.matches).toEqual([]);
    expect(await findFiles(repo, true, "", false, { findMax: 2 })).toMatchObject({ truncated: true });
  });

  it("읽기: 앞 256KB(잘린 UTF-8 글자 떼기)·글 아니면 denied·링크 밖 denied·비밀 이름은 사람이 열면 열림", async () => {
    put(path.join(repo, "big.txt"), `${"a".repeat(9)}한`);
    expect(await readFileText(repo, "big.txt", { readMax: 10 })).toMatchObject({ status: "ok", text: "a".repeat(9), truncated: true, size: 12 });
    expect(await readFileText(repo, "bin.dat")).toMatchObject({ status: "denied" });
    expect(await readFileText(repo, "out-link")).toMatchObject({ status: "denied", reason: "열 수 없는 링크입니다" });
    expect(await readFileText(repo, "dir-link/a.md")).toMatchObject({ status: "denied", reason: "열 수 없는 링크입니다" });
    expect(await readFileText(repo, "in-link.md")).toMatchObject({ status: "ok", text: "a" });
    expect(await readFileText(repo, ".env")).toMatchObject({ status: "ok", text: "K=v" });
    expect(await readFileText(repo, "../outside.txt")).toMatchObject({ status: "denied" });
  });

  it("원본: 조각·offset·too-large·범위 밖", async () => {
    put(path.join(repo, "r.bin"), Buffer.from("0123456789"));
    expect(await readFileRaw(repo, true, "r.bin", 0, false, { chunk: 4 })).toMatchObject({ status: "ok", chunk: Buffer.from("0123").toString("base64"), size: 10, done: false });
    expect(await readFileRaw(repo, true, "r.bin", 8, false, { chunk: 4 })).toMatchObject({ chunk: Buffer.from("89").toString("base64"), done: true });
    expect(await readFileRaw(repo, true, "r.bin", 0, false, { rawMax: 5 })).toEqual({ status: "too-large", size: 10 });
    // 소리·영상만 20MB 를 넘는다, len 만큼만(O-121)
    for (const n of ["big.mp4", "big.bin"]) (await import("node:fs")).truncateSync((writeFileSync(path.join(repo, n), "x"), path.join(repo, n)), 21 * 1024 * 1024);
    expect(await readFileRaw(repo, true, "big.mp4", 20 * 1024 * 1024 + 5, false, {}, 3)).toMatchObject({ status: "ok", chunk: "AAAA", done: false });
    expect(await readFileRaw(repo, true, "big.bin", 0, false)).toMatchObject({ status: "too-large" });
    const under = path.join(repo, "docs");
    const op = { op: "raw", path: "b.html", offset: 0, from: "cwd" } as const;
    expect(await answerFiles({ t: "files", cmdId: "c", sessionId: "s", cwd: under, op } as never)).toMatchObject({ ok: true, r: { status: "ok", path: "docs/b.html" } });
    expect(await readFileRaw(repo, true, "r.bin", 11, false)).toMatchObject({ status: "denied" });
  });

  it("자동 흐름(auto): 비밀 이름(조각 어디든)·git 이 보지 않는 파일은 막는다", async () => {
    put(path.join(repo, ".gitignore"), "ignored.html\n");
    put(path.join(repo, "ignored.html"), "x");
    put(path.join(repo, ".aws/config.js"), "x");
    git("add", "-A");
    expect(await readFileRaw(repo, true, ".env", 0, true)).toMatchObject({ status: "denied" });
    expect(await readFileRaw(repo, true, ".aws/config.js", 0, true)).toMatchObject({ status: "denied" });
    expect(await readFileRaw(repo, true, "ignored.html", 0, true)).toMatchObject({ status: "denied", reason: expect.stringContaining("git") });
    expect(await readFileRaw(repo, true, "docs/b.html", 0, true)).toMatchObject({ status: "ok" });
    expect(await readFileRaw(repo, true, "ignored.html", 0, false)).toMatchObject({ status: "ok" });
  });

  it("대화 글 경로 풀기: 있는 파일만, 비밀·git 밖 제외, :줄·./·절대 경로", async () => {
    const r = await resolvePaths(repo, true, ["./docs/a.md:3", `${repo}/README.md`, ".env", "없음.md", "/etc/hosts", "docs"]);
    expect(r).toEqual({ status: "ok", files: [{ input: "./docs/a.md:3", path: "docs/a.md" }, { input: `${repo}/README.md`, path: "README.md" }] });
  });
});

describe("HTML 글자 편집 저장", () => {
  const src = "<!doctype html>\r\n<p>A &amp; B</p>";
  const at = src.indexOf("B<");

  it("원자적 쓰기: 같은 폴더 임시 파일 → rename, 권한 유지, 임시 파일 남지 않음", async () => {
    const f = path.join(repo, "docs/e.html");
    put(f, src);
    chmodSync(f, 0o640);
    const r = await editHtml(repo, "docs/e.html", sha(src), [{ start: at, end: at + 1, text: "C" }]);
    const out = "<!doctype html>\r\n<p>A &amp; C</p>";
    expect(r).toEqual({ status: "ok", sha256: sha(out), size: out.length, before: src.length });
    expect(readFileSync(f, "utf8")).toBe(out);
    expect(statSync(f).mode & 0o777).toBe(0o640);
    expect(readdirSync(path.join(repo, "docs")).filter((n) => n.includes("otto-edit"))).toEqual([]);
  });

  it("충돌: 기준 sha 가 다르면 changed, 쓰기 직전에 바뀌어도 changed(임시 파일만 지움)", async () => {
    const f = path.join(repo, "docs/e.html");
    put(f, src);
    expect(await editHtml(repo, "docs/e.html", sha("다른"), [{ start: at, end: at + 1, text: "C" }])).toEqual({ status: "changed", sha256: sha(src) });
    const r = await editHtml(repo, "docs/e.html", sha(src), [{ start: at, end: at + 1, text: "C" }], { beforeRename: async () => writeFileSync(f, `${src}!`) });
    expect(r).toEqual({ status: "changed", sha256: sha(`${src}!`) });
    expect(readFileSync(f, "utf8")).toBe(`${src}!`);
    expect(readdirSync(path.join(repo, "docs")).filter((n) => n.includes("otto-edit"))).toEqual([]);
  });

  it("거절: html 아님·링크 밖·5MB 넘음·UTF-8 아님·태그 글자", async () => {
    put(path.join(repo, "docs/l.html"), "<p>x</p>");
    put(path.join(repo, "bad.html"), Buffer.from([0x3c, 0xff, 0x3e]));
    expect(await editHtml(repo, "docs/a.md", sha("a"), [{ start: 0, end: 1, text: "b" }])).toMatchObject({ status: "denied" });
    expect(await editHtml(repo, "docs/b.html", sha("<p>b</p>"), [{ start: 3, end: 4, text: "c" }], { editMax: 3 })).toEqual({ status: "too-large", size: 8 });
    expect(await editHtml(repo, "bad.html", sha(Buffer.from([0x3c, 0xff, 0x3e])), [{ start: 0, end: 1, text: "c" }])).toMatchObject({ status: "denied" });
    expect(await editHtml(repo, "docs/b.html", sha("<p>b</p>"), [{ start: 3, end: 4, text: "<i>" }])).toMatchObject({ status: "denied" });
    expect(await editHtml(repo, "없음.html", sha("x"), [{ start: 0, end: 1, text: "c" }])).toEqual({ status: "missing" });
  });

  it("answerFiles: 홈 뿌리면 denied(resolve 는 빈 목록), 결과는 core 스키마를 지난다", async () => {
    const home = await answerFiles({ t: "files", cmdId: "c", cwd: tmp, op: { op: "list", dir: "" } }, () => {}, { home: tmp });
    expect(home).toMatchObject({ ok: true, r: { status: "denied" } });
    const res = await answerFiles({ t: "files", cmdId: "c", cwd: tmp, op: { op: "resolve", paths: ["a"] } }, () => {}, { home: tmp });
    expect(res.r).toEqual({ status: "ok", files: [] });
    const logs: string[] = [];
    const ok = await answerFiles({ t: "files", cmdId: "c", cwd: repo, op: { op: "find", q: "md" } }, (s) => logs.push(s), { home: path.join(tmp, "home") });
    expect(FilesResultOf.find.safeParse(ok.r).success).toBe(true);
  });
});

describe("스크래치 파일(O-50)", () => {
  // 「/tmp/claude-<uid>/…」 를 시험 폴더 <tmp>/claude-<uid>/… 로 읽는다(tmpDir). uid 는 이 프로세스 것
  const uid = process.getuid!();
  const S = `/tmp/claude-${uid}/s/1/scratchpad`;
  let o: { tmpDir: string; uid: number };
  let sroot: string;
  beforeEach(() => {
    o = { tmpDir: tmp, uid };
    sroot = path.join(tmp, `claude-${uid}`);
    mkdirSync(path.join(sroot, "s/1/scratchpad"), { recursive: true, mode: 0o700 });
    chmodSync(sroot, 0o700);
    put(path.join(sroot, "s/1/scratchpad/report.md"), "# 보고\n");
    put(path.join(sroot, "s/1/scratchpad/deep7-v2.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2]));
    put(path.join(sroot, "s/1/scratchpad/.env"), "K=v");
    put(path.join(sroot, "s/1/scratchpad/server.pem"), "k");
    put(path.join(sroot, ".aws/note.txt"), "x");
    symlinkSync(path.join(tmp, "outside.txt"), path.join(sroot, "s/1/scratchpad/out.txt"));
    symlinkSync(path.join(sroot, "s/1/scratchpad/report.md"), path.join(sroot, "s/1/scratchpad/in.md"));
    symlinkSync(tmp, path.join(sroot, "s/1/scratchpad/updir"));
    symlinkSync(path.join(sroot, "s/1/scratchpad/.env"), path.join(sroot, "s/1/scratchpad/plain.txt"));
  });
  const ask = (op: { op: "scratch.read"; path: string } | { op: "scratch.raw"; path: string; offset: number }, more: object = {}) =>
    answerFiles({ t: "files", cmdId: "c", cwd: repo, op }, () => {}, { ...o, ...more });

  it("스크래치 파일을 읽고(글·원본), 답은 core 스키마를 지난다. 세션 폴더가 홈이어도 열린다", async () => {
    const r = await ask({ op: "scratch.read", path: `${S}/report.md` }, { home: repo });
    expect(r).toMatchObject({ ok: true, r: { status: "ok", text: "# 보고\n", truncated: false } });
    expect(FilesResultOf["scratch.read"].safeParse(r.r).success).toBe(true);
    const raw = await ask({ op: "scratch.raw", path: `${S}/deep7-v2.jpg`, offset: 0 });
    expect(FilesResultOf["scratch.raw"].safeParse(raw.r).success).toBe(true);
    expect(Buffer.from((raw.r as { chunk: string }).chunk, "base64")).toEqual(Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2]));
    // /private/tmp 꼴도 같은 뿌리
    expect((await ask({ op: "scratch.read", path: `/private${S}/report.md` })).r).toMatchObject({ status: "ok" });
    // 뿌리 안을 가리키는 링크는 따라간다
    expect((await ask({ op: "scratch.read", path: `${S}/in.md` })).r).toMatchObject({ status: "ok", text: "# 보고\n" });
  });

  it("거절: 다른 uid·스크래치 밖·..·밖을 가리키는 링크(파일·폴더)·비밀 이름(실제 경로 포함)·폴더", async () => {
    const denied = async (p: string) => ((await ask({ op: "scratch.read", path: p })).r as { status: string }).status;
    expect(await denied(`/tmp/claude-${uid + 1}/s/1/scratchpad/report.md`)).toBe("denied");
    expect(await denied("/tmp/other/report.md")).toBe("denied");
    expect(await denied(`${S}/../../../../repo/README.md`)).toBe("denied");
    expect(await denied(`${S}/out.txt`)).toBe("denied");
    expect(await denied(`${S}/updir/outside.txt`)).toBe("denied");
    expect(await denied(`${S}/.env`)).toBe("denied");
    expect(await denied(`${S}/server.pem`)).toBe("denied");
    expect(await denied(`/tmp/claude-${uid}/.aws/note.txt`)).toBe("denied");
    expect(await denied(`${S}/plain.txt`)).toBe("denied");
    expect(await denied(S)).toBe("denied");
    expect(await denied(`${S}/없음.md`)).toBe("missing");
    expect(((await ask({ op: "scratch.raw", path: `${S}/server.pem`, offset: 0 })).r as { status: string }).status).toBe("denied");
  });

  it("뿌리가 남이 쓸 수 있는 폴더면 열지 않는다, 뿌리가 없으면 missing", async () => {
    chmodSync(sroot, 0o777);
    expect((await ask({ op: "scratch.read", path: `${S}/report.md` })).r).toMatchObject({ status: "denied" });
    chmodSync(sroot, 0o700);
    expect((await ask({ op: "scratch.read", path: `${S}/report.md` }, { tmpDir: path.join(tmp, "none") })).r).toMatchObject({ status: "missing" });
  });

  it("상한은 저장소와 같다: 원본 20MB 넘음 too-large, 글은 앞부분만", async () => {
    expect((await ask({ op: "scratch.raw", path: `${S}/deep7-v2.jpg`, offset: 0 }, { rawMax: 3 })).r).toMatchObject({ status: "too-large", size: 6 });
    expect((await ask({ op: "scratch.read", path: `${S}/report.md` }, { readMax: 2 })).r).toMatchObject({ status: "ok", text: "# ", truncated: true });
  });
});

describe("홈 폴더(O-97)", () => {
  let home: string;
  const ask = async (op: FilesOp, more: object = {}) => (await answerFiles({ t: "files", cmdId: "c", cwd: "/no/such/dir", op }, () => {}, { home, ...more })).r as { status: string; reason?: string; text?: string; list?: { root: string; dir: string; truncated: boolean; entries: { name: string; path: string; type: string; locked?: true; size?: number; kind?: string }[] } };
  const read = (p: string) => ask({ op: "home.read", path: p });
  const list = (p: string) => ask({ op: "home.list", dir: p });
  beforeEach(() => {
    home = path.join(tmp, "homedir");
    put(path.join(home, "Projects/app/README.md"), "# app\n");
    put(path.join(home, "Projects/app/.env"), "K=v");
    put(path.join(home, "Projects/app/.git/config"), "x");
    put(path.join(home, "Projects/app/.github/a.yml"), "a: 1");
    put(path.join(home, "Downloads/보고 서.txt"), "hi");
    put(path.join(home, "Downloads/server.pem"), "k");
    put(path.join(home, "secrets/a.txt"), "x");
    put(path.join(home, ".ssh/config"), "Host x");
    put(path.join(home, ".zshrc"), "alias a=b");
    put(path.join(home, ".zsh_history"), "ls");
    put(path.join(home, ".claude/AGENTS.md"), "# 규칙");
    put(path.join(home, ".claude/skills/auth-help/SKILL.md"), "s");
    put(path.join(home, ".claude/token-notes.md"), "n");
    put(path.join(home, ".claude/sessions/1.key"), "k");
    put(path.join(home, ".codex/auth.json"), "t");
    put(path.join(home, ".gemini/oauth_creds.json"), "t");
    put(path.join(home, ".otto-relay/state.json"), "t");
    put(path.join(home, ".config/gh/hosts.yml"), "t");
    put(path.join(home, "Library/Mail/a.txt"), "m");
    put(path.join(tmp, "homedir-other/a.txt"), "out");
    symlinkSync(path.join(tmp, "homedir-other"), path.join(home, "outdir"));
    symlinkSync(path.join(home, ".ssh"), path.join(home, "keys"));
    symlinkSync(path.join(home, "Projects/app/.env"), path.join(home, "plain.txt"));
    symlinkSync(path.join(home, "Projects"), path.join(home, "work"));
  });

  it("목록: 세션 폴더와 상관없이 폴더 하나, 점 이름은 뒤에, Library 는 빼고 비밀·밖 링크는 잠금", async () => {
    const r = await list("~");
    expect(FilesResultOf["home.list"].safeParse(r).success).toBe(true);
    expect(r.list!.entries.map((e) => [e.path, e.type, !!e.locked])).toEqual([
      ["~/Downloads", "dir", false],
      ["~/Projects", "dir", false],
      ["~/secrets", "dir", true],
      ["~/work", "dir", false],
      ["~/keys", "file", true],
      ["~/outdir", "file", true],
      ["~/plain.txt", "file", true],
      ["~/.claude", "dir", false],
      ["~/.codex", "dir", false],
      ["~/.config", "dir", true],
      ["~/.gemini", "dir", false],
      ["~/.otto-relay", "dir", true],
      ["~/.ssh", "dir", true],
      ["~/.zsh_history", "file", true],
      ["~/.zshrc", "file", false],
    ]);
    const d = await list("~/Downloads");
    expect(d.list!.entries).toMatchObject([{ path: "~/Downloads/server.pem", locked: true }, { path: "~/Downloads/보고 서.txt", size: 2, kind: "text" }]);
    expect(d.list!.entries[0]).not.toHaveProperty("size");
    // 프로젝트 안의 점 폴더는 보이고 .git·.env 는 잠금. 링크 폴더로도 들어간다
    expect((await list("~/work/app")).list!.entries.map((e) => [e.name, !!e.locked])).toEqual([[".git", true], [".github", false], [".env", true], ["README.md", false]]);
  });

  it("읽기: 글·원본", async () => {
    expect(await read("~/Projects/app/README.md")).toMatchObject({ status: "ok", text: "# app\n" });
    expect(await ask({ op: "home.raw", path: "~/Downloads/보고 서.txt", offset: 0 })).toMatchObject({ status: "ok", size: 2, done: true });
    for (const p of ["~/.zshrc", "~/.claude/AGENTS.md", "~/.claude/token-notes.md"]) expect((await read(p)).status, p).toBe("ok");
    expect(await read("~/Downloads")).toMatchObject({ status: "denied" });
    expect(await read("~/none.txt")).toEqual({ status: "missing" });
    expect(await list("~/Downloads/보고 서.txt")).toEqual({ status: "missing" });
  });

  it("막기: 로그인 정보가 든 점 폴더·Library·비밀 이름·.git·홈 밖(링크·..)", async () => {
    for (const p of ["~/.ssh/config", "~/.zsh_history", "~/.claude/sessions/1.key", "~/.codex/auth.json", "~/.gemini/oauth_creds.json", "~/.otto-relay/state.json", "~/.config/gh/hosts.yml", "~/Library/Mail/a.txt", "~/library/Mail/a.txt", "~/Projects/app/.env", "~/Projects/app/.git/config", "~/secrets/a.txt", "~/keys/config", "~/plain.txt", "~/outdir/a.txt", "~/../homedir-other/a.txt", "~/Projects/../.ssh/config", "/etc/passwd"]) {
      expect((await read(p)).status, p).toBe("denied");
      expect((await ask({ op: "home.raw", path: p, offset: 0 })).status, p).toBe("denied");
    }
    for (const p of ["~/.ssh", "~/Library", "~/secrets", "~/keys", "~/outdir", "~/Projects/app/.git", "~/.."]) expect((await list(p)).status, p).toBe("denied");
  });

  it("많은 폴더는 잘리고, 권한이 없으면 까닭을 말한다", async () => {
    expect((await ask({ op: "home.list", dir: "~" }, { dirMax: 2 })).list).toMatchObject({ truncated: true });
    const shut = path.join(home, "shut");
    mkdirSync(shut);
    chmodSync(shut, 0o000);
    try {
      if (process.getuid!() !== 0) expect((await list("~/shut")).reason).toContain("개인정보 보호");
    } finally {
      chmodSync(shut, 0o700);
    }
  });
});
