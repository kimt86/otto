// OTTO 도구의 레포 읽기(docs.dir·docs.read)와 대표 이미지(docs.icon) — 256KB 자르기, 거부 경로, .gitignore, 홈·맨 위 거절. 파일 탭은 files.test.ts(O-24).
import { execFileSync } from "node:child_process";
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { DOC_READ_MAX, RelayToCore } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EventBuffer } from "./buffer.ts";
import { CoreLink } from "./core-link.ts";
import { answerDocs, findIcon, listDir, readDoc } from "./docs.ts";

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
      ["HANDOFF.md", "링크가 가리키는 곳을 열지 않습니다(비밀값이 들 수 있는 파일이라 열지 않습니다)"],
      ["research/2026-10-26-가/git.md", "링크가 가리키는 곳을 열지 않습니다(.git 안은 열지 않습니다)"],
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
    expect(await readDoc(repo, "research/2026-10-26-가/x.md")).toMatchObject({ ok: true, status: "ok", text: "x" });
    // 파일 탭: 문서 범위 밖·레포 안 링크·점 이름 폴더도 연다
    put(path.join(repo, ".claude", "agents", "a.md"), "에이전트");
    expect(await readDoc(repo, "src/a.md")).toMatchObject({ ok: true, status: "ok", text: "SECRET-SRC" });
    expect(await readDoc(repo, "README.md")).toMatchObject({ ok: true, status: "ok", text: "SECRET-SRC" });
    expect(await readDoc(repo, ".claude/agents/a.md")).toMatchObject({ ok: true, status: "ok", text: "에이전트" });
    expect(await readDoc(repo, "worklog/sub/없음.md")).toEqual({ ok: true, status: "missing" });
  });

  it("올바른 유니코드가 아닌 경로(홀로 선 대리 글자)는 missing 이 아니라 denied — U+FFFD 로 바뀐 이름의 파일이 있어도 열지 않는다", async () => {
    put(path.join(repo, "worklog", "2026-10-26-a\uFFFD.md"), "# 바뀐 이름\n");
    put(path.join(repo, "research", "2026-10-26-가", "a\uFFFD.png"), "png");
    const reason = "경로가 올바른 유니코드가 아닙니다";
    for (const p of ["worklog/2026-10-26-a\uD800.md", "worklog/2026-10-26-a\uDC00.md", "CLAUDE.md\uD800", "research/2026-10-26-가/\uDBFF/a.md"])
      expect([p, await readDoc(repo, p)]).toEqual([p, { ok: true, status: "denied", reason }]);
    // 답 메시지도 denied
    const out = [
      await answerDocs({ t: "docs.read", cmdId: "u1", cwd: repo, path: "worklog/2026-10-26-a\uD800.md" }),
    ];
    expect(out[0]).toEqual({ t: "docs.read.result", cmdId: "u1", ok: true, status: "denied", reason });
  });

  it("하드 링크는 막지 않는다(사용자 결정)", async () => {
    put(path.join(repo, "worklog", "2026-10-26-원본.md"), "# 원본\n");
    linkSync(path.join(repo, "worklog", "2026-10-26-원본.md"), path.join(repo, "CURRENT.md"));
    expect(await readDoc(repo, "CURRENT.md")).toMatchObject({ ok: true, status: "ok", text: "# 원본\n" });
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
    expect(await readDoc(repo, "a.tmp")).toEqual({ ok: true, status: "denied", reason: "git 이 무시하는 파일(.gitignore)이라 열지 않습니다" });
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
  it("git 저장소가 아닌 폴더: 읽기·폴더 목록 모두 거절(O-24 부터 문서 범위 예외 없음)", async () => {
    const plain = path.join(tmp, "plain");
    put(path.join(plain, "CLAUDE.md"), "# 규칙\n");
    put(path.join(plain, "src", "a.ts"), "A");
    const no = "git 저장소가 아닌 폴더라 열지 않습니다";
    expect(await readDoc(plain, "CLAUDE.md")).toEqual({ ok: true, status: "denied", reason: no });
    expect(await readDoc(plain, "src/a.ts")).toEqual({ ok: true, status: "denied", reason: no });
    expect(await listDir(plain, "")).toEqual({ ok: false, status: "denied", reason: no });
  });
  it("뿌리가 장비 맨 위(/)나 홈이면 거절(세션 폴더가 ~ 여도 홈 전체가 열리지 않는다)", async () => {
    const no = "홈이나 장비 맨 위가 뿌리인 세션이라 열지 않습니다";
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
      await answerDocs({ t: "docs.read", cmdId: "b", cwd: repo, path: "CLAUDE.md" }, log),
      await answerDocs({ t: "docs.read", cmdId: "c", cwd: repo, path: "../outside/secret.md" }, log),
      await answerDocs({ t: "docs.read", cmdId: "d", cwd: repo, path: "NOTES.md" }, log),
      await answerDocs({ t: "docs.read", cmdId: "g", cwd: path.join(tmp, "없음"), path: "a.md" }, log),
    ];
    for (const m of out) expect(RelayToCore.safeParse(m).success).toBe(true);
    expect(out[0]).toMatchObject({ t: "docs.read.result", ok: true, status: "ok", text: "# 규칙 SECRET-BODY\n" });
    expect(out[1]).toMatchObject({ t: "docs.read.result", cmdId: "c", ok: true, status: "denied" });
    expect(out[2]).toEqual({ t: "docs.read.result", cmdId: "d", ok: true, status: "missing" });
    expect(out[3]).toEqual({ t: "docs.read.result", cmdId: "g", ok: false, error: "세션 폴더를 찾지 못했습니다" });
    expect(logs.length).toBe(2);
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
    expect(JSON.parse(FakeWS.last.sent[0]!)).toMatchObject({ t: "hello", caps: expect.arrayContaining(["docs", "files.tab"]) });
    FakeWS.last.receive({ t: "welcome", lastSeq: 0 });
    FakeWS.last.receive({ t: "docs.dir", cmdId: "c1", cwd: repo, path: "" });
    FakeWS.last.receive({ t: "docs.read", cmdId: "c2", cwd: repo, path: "CLAUDE.md" });
    FakeWS.last.receive({ t: "docs.icon", cmdId: "c3", cwd: repo });
    FakeWS.last.receive({ t: "docs.read", cmdId: "bad1", cwd: "상대", path: "CLAUDE.md" });
    FakeWS.last.receive({ t: "docs.read", cmdId: "bad2", cwd: repo, path: "x".repeat(1001) });
    FakeWS.last.receive({ t: "docs.dir", cmdId: "bad3", cwd: repo });
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all(pending);
    expect(pending).toHaveLength(3);
    const out = FakeWS.last.sent.slice(1).map((s) => JSON.parse(s) as { cmdId: string; t: string }).sort((a, b) => a.cmdId.localeCompare(b.cmdId));
    expect(out.map((m) => [m.cmdId, m.t])).toEqual([
      ["c1", "docs.dir.result"],
      ["c2", "docs.read.result"],
      ["c3", "docs.icon.result"],
    ]);
    link.stop();
  });
});

