import { describe, expect, it } from "vitest";
import { sessionNameError } from "./cc.ts";

describe("세션 이름 검사(이름 바꾸기 — core SessionName 과 같은 규칙)", () => {
  it("앞뒤 공백을 떼고 한 줄·1~60자·/ 로 시작 금지", () => {
    expect(sessionNameError("momo-g2 플러그인")).toBeNull();
    expect(sessionNameError("  앞뒤 공백  ")).toBeNull();
    expect(sessionNameError("가".repeat(60))).toBeNull();
    expect(sessionNameError("가".repeat(61))).toMatch(/60자/);
    expect(sessionNameError("")).toMatch(/쓰세요/);
    expect(sessionNameError("   ")).toMatch(/쓰세요/);
    expect(sessionNameError("줄\n바꿈")).toMatch(/한 줄/);
    expect(sessionNameError("끝에 줄바꿈\r\n")).toBeNull();
    expect(sessionNameError("/clear")).toMatch(/\//);
    expect(sessionNameError("  /exit")).toMatch(/\//);
    expect(sessionNameError("a/b")).toBeNull();
  });
});
