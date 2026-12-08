import { describe, expect, it } from "vitest";
import { KeepAwake } from "./wake.ts";

describe("화면 꺼짐 막기(0.3.0)", () => {
  it("API 가 없으면 unsupported, 거절되면 error — 던지지 않는다", async () => {
    const a = new KeepAwake({});
    await a.request();
    expect(a.state).toBe("unsupported");
    const b = new KeepAwake({ wakeLock: { request: async () => Promise.reject(new Error("NotAllowedError")) } });
    await b.request();
    expect(b.state).toBe("error");
  });

  it("걸리면 on, 풀리면 off, 다시 앞으로 나와 부르면 다시 건다(걸려 있으면 그대로)", async () => {
    let n = 0;
    let release: () => void = () => {};
    const lock = { released: false, addEventListener: (_t: "release", f: () => void) => void (release = f) };
    const a = new KeepAwake({ wakeLock: { request: async () => (n++, lock) } });
    await a.request();
    expect(a.state).toBe("on");
    await a.request();
    expect(n).toBe(1);
    lock.released = true;
    release();
    expect(a.state).toBe("off");
    await a.request();
    expect(n).toBe(2);
    expect(a.state).toBe("on");
  });
});
