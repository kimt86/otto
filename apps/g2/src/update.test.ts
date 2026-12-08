import { describe, expect, it } from "vitest";
import { noticeHtml } from "./ui.ts";
import { httpBase, newerRemote, parseBad } from "./update.ts";

const running = { version: "0.4.6", sha: "5251c0e", dirty: false, builtAt: "2026-11-05T04:38:00.000Z" };
const meta = (sha: string, builtAt: string, version = "0.4.7") =>
  JSON.stringify({ version, sha, dirty: false, builtAt, sha256: "a".repeat(64), bytes: 10 });

describe("새 판 알림(0.4.7)", () => {
  it("서버 주소: wss → https 같은 곳", () => {
    expect(httpBase("wss://otto-api.akadia.app/g2/stream")).toBe("https://otto-api.akadia.app");
    expect(httpBase("ws://127.0.0.1:8800/g2/stream")).toBe("http://127.0.0.1:8800");
    expect(httpBase("엉터리")).toBe("https://otto-api.akadia.app");
  });

  it("지금 도는 판보다 새것일 때만", () => {
    expect(newerRemote(meta("abc1234", "2026-11-05T06:00:00.000Z"), running, [])).toEqual({ version: "0.4.7", sha: "abc1234" });
    // 같은 판·더 옛것·나쁨·깨진 설명은 알리지 않는다
    expect(newerRemote(meta("5251c0e", "2026-11-05T06:00:00.000Z"), running, [])).toBeNull();
    expect(newerRemote(meta("abc1234", "2026-11-05T01:00:00.000Z"), running, [])).toBeNull();
    expect(newerRemote(meta("abc1234", "2026-11-05T06:00:00.000Z"), running, ["abc1234"])).toBeNull();
    expect(newerRemote("{", running, [])).toBeNull();
  });

  it("나쁨 칸 읽기", () => {
    expect(parseBad('["a",1,"b"]')).toEqual(["a", "b"]);
    expect(parseBad("")).toEqual([]);
    expect(parseBad("x")).toEqual([]);
  });

  it("폰 화면 위 알림: 새 판 + 지금 바꾸기 단추(페어링 번호가 먼저)", () => {
    const html = noticeHtml({ link: { kind: "connecting" }, update: { version: "0.4.7", sha: "abc1234" } });
    expect(html).toContain("새 판 0.4.7 (abc1234)");
    expect(html).toContain('data-act="reload"');
    expect(noticeHtml({ link: { kind: "connecting" }, update: null })).toBe("");
    expect(noticeHtml({ link: { kind: "pair", code: "1234" } as never, update: { version: "0.4.7", sha: "abc1234" } })).toContain("1234");
  });
});
