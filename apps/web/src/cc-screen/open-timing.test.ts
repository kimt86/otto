import { describe, expect, it } from "vitest";
import { browserTag, timingLine } from "./open-timing.ts";

const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";
const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";

describe("세션 열기 시간", () => {
  it("Safari 와 Chrome 을 가르고 앱으로 열었는지 붙인다", () => {
    expect(browserTag(SAFARI, true)).toBe("safari-app");
    expect(browserTag(SAFARI, false)).toBe("safari");
    expect(browserTag(CHROME, false)).toBe("chrome");
  });
  it("요청 시작부터 ms 로 단계마다 적는다", () => {
    const line = timingLine({
      tag: "safari-app",
      asked: 1000,
      got: 11_000,
      painted: 11_300,
      items: 80,
      upMin: 312,
      dom: 4210,
      lag: 1840.4,
      res: { startTime: 1002, requestStart: 9000, responseStart: 9500, responseEnd: 10_900, connectStart: 0, connectEnd: 0, nextHopProtocol: "h3", transferSize: 40_960, decodedBodySize: 307_200 },
    });
    expect(line).toBe("safari-app all=10300 json=10000 paint=300 n=80 up=312 dom=4210 lag=1840 start=2 stall=7998 conn=0 ttfb=8500 end=9900 kb=40/300 p=h3");
  });
  it("자원 기록이 없으면 res=- 만", () => {
    expect(timingLine({ tag: "chrome", asked: 0, got: 500, painted: 600, items: 3, upMin: 0, dom: 900, lag: 0, res: null })).toBe("chrome all=600 json=500 paint=100 n=3 up=0 dom=900 lag=0 res=-");
  });
});
