import { describe, expect, it } from "vitest";
import { clipText, redactSecrets } from "./redact.ts";
import { CoreToRelay, HookEvent, RelayToCore } from "./relay.ts";

describe("비밀값 가리기", () => {
  it("흔한 토큰 모양과 키=값을 가린다", () => {
    const cases: [string, string][] = [
      [`토큰 ${["sk", "ant", "oat01", "abcdefghijklmnopqrstuvwxyz"].join("-")} 끝`, "토큰 [가림] 끝"],
      ["ghp_abcdefghijklmnopqrstuvwxyz0123", "[가림]"],
      ["Authorization: Bearer abcdefghijklmnopqrstuvwx", "Authorization: [가림] [가림]"],
      ["export API_KEY=abcdef123456", "export API_KEY=[가림]"],
      [`{"client_secret": "${"GOC" + "SPX"}-abcdefghijkl"}`, '{"client_secret": "[가림]"}'],
      ["password: hunter2hunter2", "password: [가림]"],
      ["AKIAABCDEFGHIJKLMNOP", "[가림]"],
      [`-----BEGIN RSA ${"PRIVATE"} KEY-----\nabc\n-----END RSA ${"PRIVATE"} KEY-----`, "[가림]"],
    ];
    for (const [a, b] of cases) expect(redactSecrets(a)).toBe(b);
  });

  it("보통 글은 그대로", () => {
    for (const t of ["pnpm -r test 통과", "author: 길동", "token 수 2만", "file_path=/Users/x/a.md"]) expect(redactSecrets(t)).toBe(t);
  });

  it("긴 글은 앞부분과 원래 길이", () => {
    expect(clipText("abc", 5)).toBe("abc");
    expect(clipText("abcdefgh", 3)).toBe("abc… (8자)");
  });
});

describe("S2a 프로토콜 섞임", () => {
  it("새 필드(branch·agentId·welcome caps)는 선택 — 없어도 지나고, 옛 쪽 스키마는 버린다", () => {
    expect(HookEvent.safeParse({ hook: "Stop", sessionId: "s", pane: null, cwd: null }).success).toBe(true);
    expect(HookEvent.parse({ hook: "SubagentStart", sessionId: "s", pane: null, cwd: null, agentId: "a1", branch: "main" })).toMatchObject({ agentId: "a1", branch: "main" });
    expect(CoreToRelay.parse({ t: "welcome", lastSeq: 3 })).toEqual({ t: "welcome", lastSeq: 3 });
    expect(CoreToRelay.parse({ t: "welcome", lastSeq: 3, caps: ["hooks.subagent"] })).toMatchObject({ caps: ["hooks.subagent"] });
  });

  it("status.doc 은 절대 경로만, 결과는 200KB 까지", () => {
    expect(CoreToRelay.safeParse({ t: "status.doc", cmdId: "c", cwd: "상대" }).success).toBe(false);
    expect(CoreToRelay.safeParse({ t: "refresh", cmdId: "c" }).success).toBe(true);
    const doc = { path: "/p/CURRENT.md", text: "가", mtime: "2026-10-21T00:00:00.000Z" };
    expect(RelayToCore.safeParse({ t: "status.doc.result", cmdId: "c", ok: true, doc }).success).toBe(true);
    expect(RelayToCore.safeParse({ t: "status.doc.result", cmdId: "c", ok: true, doc: { ...doc, text: "a".repeat(200 * 1024 + 1) } }).success).toBe(false);
  });
});
