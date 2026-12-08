import { describe, expect, it } from "vitest";
import { KEYS, withCtrl } from "./terminal-screen.ts";

describe("터미널 키", () => {
  it("Ctrl 조합과 키 버튼", () => {
    expect(withCtrl("c")).toBe("\x03");
    expect(withCtrl("D")).toBe("\x04");
    expect(withCtrl("[")).toBe("\x1b");
    expect(withCtrl("1")).toBe("1");
    expect(withCtrl("ab")).toBe("ab");
    expect(KEYS.shiftTab).toBe("\x1b[Z");
  });
});
