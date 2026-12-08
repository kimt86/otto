import { describe, expect, it } from "vitest";
import { withSubject } from "./josa.ts";

describe("조사", () => {
  it("받침 따라 이/가", () => {
    expect(withSubject("사용자")).toBe("사용자가");
    expect(withSubject("가나다")).toBe("가나다가");
    expect(withSubject("홍길동")).toBe("홍길동이");
  });
});
