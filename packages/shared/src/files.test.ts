// 파일 탭(O-24) 순수 규칙: 경로 모양·비밀 이름·보기 종류·형식 판정·대화 글 경로 후보·relay files 메시지 모양.
import { describe, expect, it } from "vitest";
import {
  FILES_CHUNK,
  FILES_CHUNK_B64_MAX,
  candidateRel,
  isScratchPath,
  scratchPathShape,
  scratchSecret,
  dirShape,
  directViewType,
  fileKindOf,
  inGitDir,
  isSecretFile,
  keyViewType,
  queryShape,
  rawContentType,
  relPathShape,
  viewKindOf,
} from "./files.ts";
import { CoreToRelay, FilesResultOf, RelayToCore } from "./relay.ts";

describe("경로 모양", () => {
  it("레포 상대 경로: 점 이름·한글·확장자 없음은 된다", () => {
    for (const p of ["a.md", "docs/한글.md", ".claude/x.md", "Makefile", "a b/c.txt"]) expect([p, relPathShape(p).ok]).toEqual([p, true]);
  });
  it("빈 값·절대·..·.·빈 조각·역슬래시·제어 글자·홀로 선 대리 글자·너무 긺은 막는다", () => {
    for (const p of ["", "/etc/passwd", "../x", "a/../b", "./a", "a//b", "a/", "a\\b", "a\u0000b", "a\u001fb", "a\ud800", "x".repeat(1001), 3])
      expect([p, relPathShape(p).ok]).toEqual([p, false]);
  });
  it("폴더는 빈 값이 뿌리, .git 은 대소문자 무시", () => {
    expect(dirShape("")).toEqual({ ok: true, parts: [] });
    expect(inGitDir(["a", ".GIT", "x"])).toBe(true);
    expect(inGitDir(["a.git"])).toBe(false);
  });
  it("찾을 글: 1~100자, 제어 글자 없음", () => {
    expect(queryShape("abc").ok).toBe(true);
    expect(queryShape("").ok).toBe(false);
    expect(queryShape("a".repeat(101)).ok).toBe(false);
    expect(queryShape("a\nb").ok).toBe(false);
  });
});

describe("비밀 이름 판정(마지막 이름만, 대소문자 무시)", () => {
  it("비밀", () => {
    for (const n of [".env", ".ENV", ".env.local", "prod.env", "a/b/server.pem", "x.KEY", "a.p12", "a.pfx", "a.jks", "a.keystore", "a.ppk", "a.kdbx", "id_rsa", "id_ed25519_work", ".netrc", ".pgpass", ".npmrc", ".pypirc", ".git-credentials", ".htpasswd", "credentials", "credentials.json", "client_secret.yaml", "my-secret.toml", "Secrets.TXT"])
      expect([n, isSecretFile(n)]).toEqual([n, true]);
  });
  it("비밀 아님", () => {
    for (const n of [".env.example", "id_rsa.pub", "secret.ts", "credentials.md", "secrets/readme.md", "envelope.ts", "key.ts", "README.md"]) expect([n, isSecretFile(n)]).toEqual([n, false]);
  });
});

describe("보기 종류(4.1 표 순서)", () => {
  it("확장자가 먼저인 것과 kind 를 보는 것", () => {
    const k = (path: string, kind?: "text" | "pdf" | "image" | "binary") => viewKindOf({ path, kind });
    expect(k("a.html", "binary")).toBe("html");
    expect(k("a.svg")).toBe("svg");
    expect(k("a.xml")).toBe("text");
    expect(k("a.mp3", "binary")).toBe("audio");
    expect(k("a.mov", "binary")).toBe("video");
    expect(k("a.xlsx", "binary")).toBe("xlsx");
    expect(k("a.docx", "binary")).toBe("docx");
    expect(k("a.pdf", "pdf")).toBe("pdf");
    expect(k("a.png", "image")).toBe("image");
    expect(k("a.bin", "binary")).toBe("binary");
    expect(k("a.tsv", "text")).toBe("csv");
    expect(k("a.jsonl", "text")).toBe("json");
    expect(k("a.ipynb", "text")).toBe("ipynb");
    expect(k("a.md", "text")).toBe("markdown");
    expect(k("noext", "pdf")).toBe("pdf");
    expect(k("a.ts", "text")).toBe("text");
    expect(viewKindOf({ path: "a.md", locked: true })).toBe("locked");
  });
  it("kind 판정: PDF 머리·그림 확장자·NUL·UTF-8", () => {
    const b = (s: string) => new TextEncoder().encode(s);
    expect(fileKindOf("x", b("%PDF-1.7"))).toBe("pdf");
    expect(fileKindOf("a.png", b("x"))).toBe("image");
    expect(fileKindOf("a.bin", new Uint8Array([1, 0, 2]))).toBe("binary");
    expect(fileKindOf("a.txt", new Uint8Array([0xff, 0xfe, 0x41]))).toBe("binary");
    expect(fileKindOf("a.txt", b("한글"))).toBe("text");
  });
  it("형식: 원본은 PDF·그림만 원래 형식, 바로 보기에 HTML·js 없음, 열쇠 보기에 js", () => {
    expect(rawContentType("a.pdf")).toBe("application/pdf");
    expect(rawContentType("a.html")).toBe("application/octet-stream");
    expect(rawContentType("a.svg")).toBe("application/octet-stream");
    expect(directViewType("a.svg")).toBe("image/svg+xml");
    expect(directViewType("a.js")).toBeNull();
    expect(keyViewType("a.js")).toMatch(/^text\/javascript/);
  });
});

describe("대화 글 경로 후보", () => {
  it("상대·./·뿌리 아래 절대 경로·:줄", () => {
    expect(candidateRel("docs/a.md", "/r")).toEqual({ path: "docs/a.md" });
    expect(candidateRel("./docs/a.md:12", "/r")).toEqual({ path: "docs/a.md", line: 12 });
    expect(candidateRel("/r/x/y.ts:3:4", "/r/")).toEqual({ path: "x/y.ts", line: 3 });
    expect(candidateRel("/other/y.ts", "/r")).toBeNull();
    expect(candidateRel("../y.ts", "/r")).toBeNull();
  });
});

describe("relay files 메시지 모양", () => {
  it("명령: op 마다 검사, 편집은 1~200개·sha256", () => {
    const ok = (op: unknown) => CoreToRelay.safeParse({ t: "files", cmdId: "c", cwd: "/r", op }).success;
    expect(ok({ op: "list", dir: "" })).toBe(true);
    expect(ok({ op: "find", q: "a" })).toBe(true);
    expect(ok({ op: "raw", path: "a.png", offset: 0, auto: true })).toBe(true);
    expect(ok({ op: "edit", path: "a.html", baseSha256: "a".repeat(64), edits: [{ start: 0, end: 1, text: "x" }] })).toBe(true);
    expect(ok({ op: "edit", path: "a.html", baseSha256: "a".repeat(64), edits: [] })).toBe(false);
    expect(ok({ op: "edit", path: "a.html", baseSha256: "x", edits: [{ start: 0, end: 1, text: "x" }] })).toBe(false);
    expect(ok({ op: "rm", path: "a" })).toBe(false);
    expect(CoreToRelay.safeParse({ t: "files", cmdId: "c", cwd: "상대", op: { op: "list", dir: "" } }).success).toBe(false);
  });
  it("답: 조각 2MB(base64) 상한, 항목 모양", () => {
    expect(RelayToCore.safeParse({ t: "files.result", cmdId: "c", ok: true, r: { anything: 1 } }).success).toBe(true);
    const b64 = Buffer.alloc(FILES_CHUNK).toString("base64");
    expect(b64.length).toBe(FILES_CHUNK_B64_MAX);
    const raw = (chunk: string) => FilesResultOf.raw.safeParse({ status: "ok", chunk, size: 1, mtime: "2026-12-09T00:00:00.000Z", done: true }).success;
    expect(raw(b64)).toBe(true);
    expect(raw(`${b64}AAAA`)).toBe(false);
    const list = (e: unknown) => FilesResultOf.list.safeParse({ status: "ok", list: { root: "/r", git: true, dir: "", entries: [e], truncated: false } }).success;
    expect(list({ name: "a", path: "a", type: "file", kind: "text" })).toBe(true);
    expect(list({ name: "a", path: "../a", type: "file" })).toBe(false);
    expect(list({ name: "a", path: "a", type: "link" })).toBe(false);
  });
});

describe("스크래치 경로(O-50)", () => {
  it("scratchPathShape: /tmp·/private/tmp 의 claude-<uid> 아래 파일만", () => {
    expect(scratchPathShape("/tmp/claude-501/s/156517034720/scratchpad/deep7-v2.jpg")).toEqual({ ok: true, uid: 501, parts: ["s", "156517034720", "scratchpad", "deep7-v2.jpg"] });
    expect(scratchPathShape("/private/tmp/claude-502/a.md")).toMatchObject({ ok: true, uid: 502 });
    for (const p of ["/tmp/other/a.md", "/tmp/claude-/a.md", "/tmp/claude-abc/a.md", "/tmp/claude-501", "/tmp/claude-501/", "tmp/claude-501/a.md", "/var/tmp/claude-501/a.md", "/tmp/claude-501/../x", "/tmp/claude-501/a/./b", "/tmp/claude-501//a", "/tmp/claude-501/a\\b", "/tmp/claude-501/a\u0000b", `/tmp/claude-501/${"a".repeat(1000)}`, 3])
      expect(scratchPathShape(p).ok, String(p)).toBe(false);
    expect(isScratchPath("/tmp/claude-501/a.png")).toBe(true);
  });
  it("scratchSecret: 마지막 이름 isSecretFile + 조각 어디든 isSecretName", () => {
    expect(scratchSecret(["s", ".env"])).toBe(true);
    expect(scratchSecret(["s", "id_ed25519"])).toBe(true);
    expect(scratchSecret([".netrc"])).toBe(true);
    expect(scratchSecret(["credentials.json"])).toBe(true);
    expect(scratchSecret(["s", "report.md"])).toBe(false);
  });
});
