import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import { decidePermission, hasShellMeta, parseCcPolicy, SAFE_CC_POLICY } from "./permission-policy.ts";

// 실제 정책 파일로 검사한다 — 사용자가 고칠 파일의 기본값이 의도대로인지 확인하는 것이 목적
const policy = parseCcPolicy(readFileSync(path.resolve(import.meta.dirname, "../../../config/cc-policy.yaml"), "utf8"));
const bash = (command: string) => decidePermission({ toolName: "Bash", toolInput: { command } }, policy);

describe("Bash 명령", () => {
  it.each([
    "ls -la",
    "git status -s",
    "git diff HEAD~1",
    "pnpm test",
    "pnpm test --filter @otto/core",
    "npx vitest run src/a.test.ts",
    "pytest -k foo",
    "go test ./...",
    "cargo test",
    "cat README.md",
    'grep -rn "TODO" src',
  ])("자동 허용: %s", (c) => {
    expect(bash(c).kind).toBe("allow");
  });

  it.each([
    "git push origin main",
    "rm -rf node_modules",
    "rm -f a.txt",
    "sudo ls",
    "find . -name '*.tmp' -delete",
    "git log --output=/tmp/x",
    "rg --pre ./evil foo",
    "cat .env",
    "cat apps/.env.local",
    "ls ~/.ssh/",
    "killall node",
  ])("위험·민감 → 주의 카드: %s", (c) => {
    expect(bash(c)).toMatchObject({ kind: "ask", danger: true });
  });

  it.each([
    "pnpm test && git push",
    "ls; rm x",
    "cat a | sh",
    "ls > out.txt",
    "echo $(whoami)",
    "ls `pwd`",
    "pnpm test &",
    "ls\nrm x",
  ])("복합 명령은 목록에 있어도 카드: %j", (c) => {
    expect(bash(c).kind).toBe("ask");
  });

  it.each(["pnpm install", "git commit -m x", "node script.js", "FOO=1 pnpm test", "lsof -i", "git", "testing"])(
    "목록에 없으면 카드(주의 없음): %s",
    (c) => {
      expect(bash(c)).toMatchObject({ kind: "ask", danger: false });
    },
  );

  it("단어 단위로만 맞춘다(pnpm test 가 pnpm testx 를 허용하지 않음)", () => {
    expect(bash("pnpm testx").kind).toBe("ask");
    expect(bash("catalog").kind).toBe("ask");
  });

  it("process.env 같은 문자열은 민감 경로가 아니다", () => {
    expect(bash('grep -rn process.env src').kind).toBe("allow");
  });
});

describe("도구", () => {
  it("읽기 전용 도구는 자동 허용, 민감 경로면 주의 카드", () => {
    expect(decidePermission({ toolName: "Read", toolInput: { file_path: "/Users/a/p/src/x.ts" } }, policy).kind).toBe("allow");
    expect(decidePermission({ toolName: "Read", toolInput: { file_path: "/Users/a/.ssh/id_ed25519" } }, policy)).toMatchObject({
      kind: "ask",
      danger: true,
    });
    expect(decidePermission({ toolName: "Grep", toolInput: { pattern: "x", path: "/Users/a/p/.env" } }, policy).kind).toBe("ask");
  });

  it("쓰기·네트워크 도구는 카드", () => {
    for (const toolName of ["Write", "Edit", "WebFetch", "mcp__x__y"]) {
      expect(decidePermission({ toolName, toolInput: { file_path: "/tmp/a" } }, policy)).toMatchObject({ kind: "ask", danger: false });
    }
  });
});

describe("정책 파일", () => {
  it("파일이 없을 때 쓰는 정책은 아무것도 자동 허용하지 않는다", () => {
    expect(decidePermission({ toolName: "Read", toolInput: {} }, SAFE_CC_POLICY).kind).toBe("ask");
    expect(decidePermission({ toolName: "Bash", toolInput: { command: "ls" } }, SAFE_CC_POLICY).kind).toBe("ask");
  });

  it("모르는 키·잘못된 정규식·메타문자가 든 자동 허용 명령은 거부", () => {
    expect(() => parseCcPolicy("auto_allow:\n  tool: [Read]\n")).toThrow();
    expect(() => parseCcPolicy("always_ask:\n  bash_patterns: ['(']\n")).toThrow(/정규식/);
    expect(() => parseCcPolicy("auto_allow:\n  bash: ['ls | sh']\n")).toThrow(/메타문자/);
  });

  it("셸 메타문자 판별", () => {
    expect(hasShellMeta("a && b")).toBe(true);
    expect(hasShellMeta("a $(b)")).toBe(true);
    expect(hasShellMeta("echo $HOME")).toBe(false);
  });
});

describe("OTTO 기본 규칙(모모 NOTES 17행)", () => {
  it("읽기 전용 도구와 시험 명령만 자동 허용하고 복합 명령은 사람에게 묻는다", () => {
    expect(decidePermission({ toolName: "Read", toolInput: { file_path: "/p/a.ts" } }, policy).kind).toBe("allow");
    expect(bash("pnpm test").kind).toBe("allow");
    for (const c of ["pnpm test && git push", "ls; rm -rf x", "cat a | sh", "pnpm test $(whoami)", "git status > out.txt"]) expect(bash(c).kind).not.toBe("allow");
    expect(decidePermission({ toolName: "Edit", toolInput: { file_path: "/p/a.ts" } }, policy).kind).not.toBe("allow");
  });
});

describe("판단 까닭의 언어(O-51 ②-2b) — 승인 카드에 보이는 글", () => {
  it("ko 는 옮기기 전 글 그대로, en 은 영어", () => {
    expect(bash("").reason).toBe("명령이 비어 있음");
    expect(bash("ls | head").reason).toBe("여러 명령을 잇거나 리다이렉션이 있는 명령");
    expect(decidePermission({ toolName: "Nope", toolInput: {} }, policy).reason).toBe("자동 허용 목록에 없는 도구");
    setLanguage("en");
    try {
      expect(bash("").reason).toBe("Empty command");
      expect(decidePermission({ toolName: "Nope", toolInput: {} }, policy).reason).toBe("Tool not on the auto-allow list");
    } finally {
      setLanguage("ko");
    }
  });
});
