import { describe, expect, it } from "vitest";
import { clipText, redactSecrets } from "./redact.ts";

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
    for (const t of ["pnpm -r test 통과", "author: 사용자", "token 수 2만", "file_path=/Users/x/a.md"]) expect(redactSecrets(t)).toBe(t);
  });

  it("긴 글은 앞부분과 원래 길이", () => {
    expect(clipText("abc", 5)).toBe("abc");
    expect(clipText("abcdefgh", 3)).toBe("abc… (8자)");
  });
});

// 모모 redact.test 의 「S2a 프로토콜 섞임」(relay.ts 규약)은 U06 이 relay.ts 와 함께 이 파일을 모모 것으로 덮어쓸 때 돌아온다.
