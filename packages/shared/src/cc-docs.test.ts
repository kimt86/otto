// 문서 탭(3차 D) 순수 규칙: 경로 모양·형식·머리글 맞추기·칸 나누기·제목·요약
import { describe, expect, it } from "vitest";
import {
  DOC_RAW_CHUNK,
  docDate,
  docMime,
  docPathShape,
  docRawType,
  docSummary,
  docTitle,
  fenceMask,
  filePathShape,
  headingIs,
  isAudioExt,
  isMediaExt,
  isSecretName,
  isTextBytes,
  isVideoExt,
  mdSections,
  normHeading,
  researchFolderOf,
  ownerSectionNames,
  SECTION_NAMES,
} from "./cc-docs.ts";
import { CoreToRelay, DOC_RAW_CHUNK_B64_MAX, RelayToCore } from "./relay.ts";

describe("docPathShape: 문서 범위", () => {
  it("맨 위 5·worklog 바로 아래 md/pdf/그림·research 폴더 아래 3단계만", () => {
    for (const p of ["CLAUDE.md", "CURRENT.md", "NOTES.md", "HANDOFF.md", "README.md", "worklog/2026-10-26-가.md", "worklog/a.PDF", "worklog/b.webp", "research/f/a.md", "research/f/a/b.txt", "research/f/a/b/c.json"])
      expect([p, docPathShape(p).ok]).toEqual([p, true]);
    for (const p of ["AGENTS.md", "claude.md", "docs/x.md", "src/a.ts", "worklog/a.txt", "worklog/s/a.md", "research/a.md", "research/f/a/b/c/d.md", "worklog", "research/f"])
      expect([p, docPathShape(p).ok]).toEqual([p, false]);
    expect(docPathShape("CLAUDE.md")).toMatchObject({ kind: "rule", scope: "top" });
    expect(docPathShape("CURRENT.md")).toMatchObject({ kind: "state" });
    expect(docPathShape("NOTES.md")).toMatchObject({ kind: "notes" });
    expect(docPathShape("README.md")).toMatchObject({ kind: "other" });
    expect(docPathShape("worklog/a.md")).toMatchObject({ kind: "worklog" });
    expect(docPathShape("research/f/a.md")).toMatchObject({ kind: "research" });
  });

  it("..·절대 경로·점 이름·빈 조각·역슬래시·NUL·제어 글자·너무 긴 경로·문자열 아님", () => {
    const bad = ["", "..", "../x.md", "research/f/../../.env", "/etc/passwd", "C:/x.md", ".env", ".git/config", "research/.f/a.md", "research/f/.a.md", "./CLAUDE.md", "worklog//a.md", "worklog/", "research\\f\\a.md", "CLAUDE.md\0", "worklog/a\n.md", "x".repeat(1001)];
    for (const p of bad) expect([p, docPathShape(p).ok]).toEqual([p, false]);
    for (const v of [null, undefined, 42, {}, ["CLAUDE.md"]]) expect(docPathShape(v).ok).toBe(false);
  });

  it("올바른 유니코드가 아닌 경로(홀로 선 대리 글자)는 막는다. 짝이 맞는 대리 글자(그림 글자)는 받는다", () => {
    const bad = ["CLAUDE.md\uD800", "worklog/a\uD800.md", "worklog/a\uDC00.md", "research/f/\uDBFF/a.md", "\uDC00worklog/a.md", "worklog/a\uDC00\uD800.md", "research/f/a\uD83D.md"];
    for (const p of bad) expect([p, docPathShape(p)]).toEqual([p, { ok: false, reason: "경로가 올바른 유니코드가 아닙니다" }]);
    for (const p of ["worklog/2026-10-26-\uD83D\uDE00.md", "research/f/\uD83D\uDE00/a.md", "worklog/한글-\uFFFD.md"])
      expect([p, docPathShape(p).ok]).toEqual([p, true]);
  });

  it("research 폴더 경로", () => {
    expect(researchFolderOf("research/2026-10-26-가/a/b.md")).toBe("research/2026-10-26-가");
    expect(researchFolderOf("research/2026-10-26-가")).toBe("research/2026-10-26-가");
    expect(researchFolderOf("worklog/a.md")).toBe(null);
    expect(researchFolderOf("research/.x")).toBe(null);
  });
});

describe("형식", () => {
  it("원본은 확장자로만: pdf·그림·소리·영상·글, 모르는 형식은 octet-stream(내려받기만), svg·html 은 null", () => {
    expect(docRawType("a.pdf")).toBe("application/pdf");
    expect(docRawType("a.PNG")).toBe("image/png");
    expect(docRawType("a.jpeg")).toBe("image/jpeg");
    expect(docRawType("a.avif")).toBe("image/avif");
    expect(docRawType("a.mp3")).toBe("audio/mpeg");
    expect(docRawType("a.mov")).toBe("video/quicktime");
    expect(docRawType("a.md")).toBe("text/plain; charset=utf-8");
    expect(docRawType("a.json")).toBe("application/json; charset=utf-8");
    for (const p of ["a.svg", "a.html", "a.htm", "a.xhtml", "a.xml"]) expect([p, docRawType(p)]).toEqual([p, null]);
    for (const p of ["a.out", "a", "a.exe", ".png", "Makefile", "data.db"]) expect([p, docRawType(p)]).toEqual([p, "application/octet-stream"]);
    expect(docMime("a.svg")).toBe("image/svg+xml");
    expect(docMime("a.out")).toBe("application/octet-stream");
    expect(docMime("a.md")).toBe("text/markdown");
  });

  it("날짜·글 판정", () => {
    expect(docDate("2026-10-26-가.md")).toBe("2026-10-26");
    expect(docDate("TEMPLATE.md")).toBe(null);
    expect(docDate("2026-13-40-x")).toBe(null);
    expect(isTextBytes(Buffer.from("가나"), false)).toBe(true);
    expect(isTextBytes(Buffer.from([0x61, 0]), false)).toBe(false);
    expect(isTextBytes(Buffer.from([0xe9]), false)).toBe(false);
    // 앞부분만 읽어 끝 글자가 갈렸으면 봐준다
    expect(isTextBytes(Buffer.from("가").subarray(0, 2), true)).toBe(true);
    expect(isTextBytes(Buffer.from("가").subarray(0, 2), false)).toBe(false);
  });
});

describe("마크다운 칸", () => {
  it("머리글 견주기: 앞 번호·띄어쓰기·문장 부호를 빼고 앞부분으로", () => {
    expect(headingIs("1. 끝내는 기준(구현 전에 정한 것)", ...SECTION_NAMES.criteria)).toBe(true);
    expect(headingIs("끝내는 기준 (구현 전에 정한 것)", "끝내는 기준")).toBe(true);
    expect(headingIs("한 줄 답:", "한 줄 답")).toBe(true);
    // 주인 이름으로 쓴 칸은 설정 이름으로 더한다(이름은 코드에 두지 않음 — 시험은 가짜 이름)
    expect(headingIs("가짜민준 결정이 필요한 것", ...SECTION_NAMES.userDecision)).toBe(false);
    expect(headingIs("가짜민준 결정이 필요한 것", ...ownerSectionNames("가짜민준").userDecision)).toBe(true);
    expect(headingIs("가짜민준이 답해야 하는 것", ...ownerSectionNames("가짜민준").ask)).toBe(true);
    expect(headingIs("가짜하나가 답해야 하는 것", ...ownerSectionNames("가짜하나").ask)).toBe(true);
    expect(headingIs("사용자에게 물을 것", ...ownerSectionNames().ask)).toBe(true);
    expect(ownerSectionNames("사용자")).toEqual(ownerSectionNames());
    expect(headingIs("사용자 결정이 필요한 것", ...SECTION_NAMES.userDecision)).toBe(true);
    expect(headingIs("사용자가 답해야 하는 것", ...SECTION_NAMES.current.ask)).toBe(true);
    expect(headingIs("알아낸 것", "끝내는 기준")).toBe(false);
    expect(headingIs("", "결정")).toBe(false);
    expect(normHeading("2) 결정 — 가짜민준")).toBe("결정가짜민준");
  });

  it("코드 블록 안 # 은 머리글이 아니다(``` 과 ~~~, 더 긴 울타리)", () => {
    const t = "# 위\n```md\n# 안\n```\n## 칸\n~~~~\n## 안2\n~~~\n~~~~\n### 아래\n";
    const s = mdSections(t);
    expect(s.map((x) => [x.level, x.title])).toEqual([
      [0, ""],
      [1, "위"],
      [2, "칸"],
      [3, "아래"],
    ]);
    expect(fenceMask(["```", "# x", "```", "# y"])).toEqual([true, true, true, false]);
    expect(docTitle("```\n# 아님\n```\n## 둘째\n# 첫째\n")).toBe("첫째");
    expect(docTitle("제목 없음")).toBe(null);
  });

  it("한 줄 답 첫 문단(주석 빼고, 200자)", () => {
    expect(docSummary("# t\n\n## 한 줄 답\n\n<!--\n여러 줄 주석\n-->\n- 답이다\n  이어짐\n\n다음\n## 무엇을 했나\n")).toBe("답이다 이어짐");
    expect(docSummary(`## 한 줄 답\n${"가".repeat(300)}\n`)).toHaveLength(200);
    expect(docSummary("## 무엇을 했나\n없음\n")).toBe(null);
    expect(docSummary("## 한 줄 답\n\n## 다음\n")).toBe(null);
  });
});

describe("relay 메시지 스키마(docs)", () => {
  it("명령: cwd 절대 경로, path 1000자, offset 0~20MB", () => {
    expect(CoreToRelay.safeParse({ t: "docs.list", cmdId: "c", cwd: "/p" }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "docs.list", cmdId: "c", cwd: "p" }).success).toBe(false);
    expect(CoreToRelay.safeParse({ t: "docs.read", cmdId: "c", cwd: "/p", path: "CLAUDE.md" }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "docs.read", cmdId: "c", cwd: "/p", path: "" }).success).toBe(false);
    expect(CoreToRelay.safeParse({ t: "docs.raw", cmdId: "c", cwd: "/p", path: "a.pdf", offset: 0 }).success).toBe(true);
    expect(CoreToRelay.safeParse({ t: "docs.raw", cmdId: "c", cwd: "/p", path: "a.pdf", offset: 1.5 }).success).toBe(false);
    expect(CoreToRelay.safeParse({ t: "docs.raw", cmdId: "c", cwd: "/p", path: "a.pdf", offset: 20 * 1024 * 1024 + 1 }).success).toBe(false);
  });

  it("답: 글 256KB·조각 2MB(base64)·모르는 kind 거절", () => {
    expect(RelayToCore.safeParse({ t: "docs.read.result", cmdId: "c", ok: true, status: "ok", text: "a".repeat(256 * 1024) }).success).toBe(true);
    expect(RelayToCore.safeParse({ t: "docs.read.result", cmdId: "c", ok: true, status: "ok", text: "a".repeat(256 * 1024 + 1) }).success).toBe(false);
    expect(RelayToCore.safeParse({ t: "docs.read.result", cmdId: "c", ok: true, status: "maybe" }).success).toBe(false);
    const b64 = Buffer.alloc(DOC_RAW_CHUNK).toString("base64");
    expect(b64.length).toBe(DOC_RAW_CHUNK_B64_MAX);
    expect(RelayToCore.safeParse({ t: "docs.raw.result", cmdId: "c", ok: true, chunk: b64, size: 1, mtime: "x", done: true }).success).toBe(true);
    expect(RelayToCore.safeParse({ t: "docs.raw.result", cmdId: "c", ok: true, chunk: `${b64}AAAA`, size: 1, mtime: "x", done: true }).success).toBe(false);
    expect(RelayToCore.safeParse({ t: "docs.raw.result", cmdId: "c", ok: true, chunk: "<script>", size: 1, mtime: "x", done: true }).success).toBe(false);
    const item = { path: "CLAUDE.md", kind: "rule", size: 1, mtime: "2026-10-26T00:00:00.000Z", date: null, title: null, summary: null, mime: "text/markdown", binary: false };
    expect(RelayToCore.safeParse({ t: "docs.list.result", cmdId: "c", ok: true, items: [item] }).success).toBe(true);
    expect(RelayToCore.safeParse({ t: "docs.list.result", cmdId: "c", ok: true, items: [{ ...item, kind: "secret" }] }).success).toBe(false);
    expect(RelayToCore.safeParse({ t: "docs.list.result", cmdId: "c", ok: true, items: [{ ...item, title: "x".repeat(201) }] }).success).toBe(false);
  });
});

describe("파일 탭 경로(filePathShape·isSecretName)", () => {
  it("레포 안이면 범위 상관없이 된다(점 이름 폴더·코드·확장자 없음 포함)", () => {
    for (const p of ["src/main.ts", "apps/web/src/App.tsx", ".claude/agents/a.md", ".github/workflows/ci.yml", "Makefile", ".env.example", "node_modules/x/package.json", "a/b/c/d/e/f.png", "id_rsa.pub"])
      expect([p, filePathShape(p).ok]).toEqual([p, true]);
  });
  it("`.git`·비밀 파일 이름(조각 어디든)·..·절대 경로·빈 조각은 막는다", () => {
    for (const p of [".git/config", "sub/.git/HEAD", ".GIT/x", ".env", "apps/core/.env", ".env.local", ".envrc", "keys/server.pem", "a.key", "id_ed25519", ".ssh/config", ".aws/credentials", ".npmrc", "../x", "/etc/passwd", "a//b", "./a", "a\\b"])
      expect([p, filePathShape(p).ok]).toEqual([p, false]);
  });
  it("비밀 이름(보안 리뷰 10-28): 흔한 인증 파일·셸 기록·키 묶음", () => {
    for (const n of ["prod.env", "app.env", ".env-prod", ".env_local", ".dev.vars", "credentials.json", "client_secret_123.json", "service-account.json", "terraform.tfstate", "x.tfvars", "AuthKey_AB.p8", "k.asc", "k.gpg", "id_ecdsa_sk", "id_ed25519_sk", ".pgpass", ".htpasswd", ".docker", ".kube", ".cloudflared", ".yarnrc.yml", ".vault-token", ".mcp.json", ".claude.json", ".credentials.json", "login.keychain-db", ".bash_history", ".zsh_history", ".python_history"])
      expect([n, isSecretName(n)]).toEqual([n, true]);
    for (const n of ["id_rsa_github", "id_ed25519_work", "deploy_key", "token.json", "token.pickle", "auth.json", "secrets.yaml", "secrets.json", ".secrets", "a.secret", "kubeconfig", ".boto", ".s3cfg", ".my.cnf", ".terraformrc", "terraform.tfstate.backup", "_netrc", "settings.local.json", "x-firebase-adminsdk-ab.json", "google-services.json", "GoogleService-Info.plist", "keystore.properties", "a.tfvars.json", "a.pkcs12", "a.der", "credentials", "credentials.yml"])
      expect([n, isSecretName(n)]).toEqual([n, true]);
    for (const n of [".env.local.example", "app.env.sample", "README.md", "envelope.ts", "history.md", "key.ts", "keys", "id_rsa.pub", "monkey.json", "credentials.ts", "credentials.md", "service-account.ts", "secret.ts", "tokens.json"]) expect([n, isSecretName(n)]).toEqual([n, false]);
  });
  it("비밀 이름: .env 예시 파일·공개 키는 비밀이 아니다", () => {
    expect(isSecretName(".env")).toBe(true);
    expect(isSecretName(".env.production")).toBe(true);
    expect(isSecretName(".env.example")).toBe(false);
    expect(isSecretName(".env.sample")).toBe(false);
    expect(isSecretName("id_rsa")).toBe(true);
    expect(isSecretName("id_rsa.pub")).toBe(false);
    expect(isSecretName("cert.PEM")).toBe(true);
    expect(isSecretName("environment.ts")).toBe(false);
  });
  it("문서 범위 규칙(docPathShape)은 그대로: 범위 밖·점 이름은 문서가 아니다", () => {
    expect(docPathShape("src/main.ts").ok).toBe(false);
    expect(docPathShape(".claude/x.md").ok).toBe(false);
    expect(docPathShape("CURRENT.md").ok).toBe(true);
  });
  it("그림·PDF·소리·영상 판정", () => {
    expect(isMediaExt("a.png") && isMediaExt("a.pdf") && isAudioExt("a.wav") && isVideoExt("a.webm")).toBe(true);
    expect(isMediaExt("a.ts")).toBe(false);
  });
});
