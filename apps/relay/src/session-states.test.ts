// 세션 상태 파일 읽기(O-119). 값은 지어낸 것, 모양은 2026-12-30 실측(2.1.358).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { LiveSession } from "@otto/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESEND_MS, SessionStates } from "./session-states.ts";

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(tmpdir(), "otto-states-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const T = Date.parse("2026-12-30T10:00:00Z");
const file = (pid: number, o: object) => writeFileSync(path.join(dir, `${pid}.json`), JSON.stringify({ pid, sessionId: `s${pid}`, cwd: "/w", entrypoint: "cli", kind: "interactive", status: "idle", statusUpdatedAt: T, ...o }));

describe("세션 상태 파일", () => {
  it("살아 있는 세션만, 상태와 바뀐 때를 읽는다", () => {
    file(1, { status: "waiting", waitingFor: "permission prompt" });
    file(2, { status: "shell" });
    file(3, {}); // 죽은 프로세스
    file(4, { entrypoint: "sdk-cli" });
    file(5, { status: undefined }); // 옛 판
    writeFileSync(path.join(dir, "1.abc.key"), "x");
    const got = vi.fn();
    new SessionStates(dir, got, (pid) => pid !== 3).scan(T);
    expect(got.mock.calls[0]![0]).toEqual([
      { sessionId: "s1", status: "waiting", since: "2026-12-30T10:00:00.000Z", waitingFor: "permission prompt" },
      { sessionId: "s2", status: "shell", since: "2026-12-30T10:00:00.000Z" },
    ]);
    for (const s of got.mock.calls[0]![0]) expect(LiveSession.safeParse(s).success).toBe(true);
  });
  it("같으면 다시 보내지 않다가 5초마다 한 번 보낸다. 고쳐 쓰는 중인 파일은 전 값을 지킨다", () => {
    file(1, {});
    const got = vi.fn();
    const s = new SessionStates(dir, got, () => true);
    s.scan(T);
    s.scan(T + 1000);
    writeFileSync(path.join(dir, "1.json"), '{"pid":1,"sess');
    s.scan(T + 2000);
    expect(got).toHaveBeenCalledTimes(1);
    s.scan(T + RESEND_MS);
    expect(got).toHaveBeenCalledTimes(2);
    expect(got.mock.calls[1]![0]).toHaveLength(1);
    s.stop();
  });
  it("폴더를 못 읽으면 아무것도 보내지 않는다(세션이 없다는 뜻이 아니다)", () => {
    const got = vi.fn();
    new SessionStates(path.join(dir, "none"), got, () => true).scan(T);
    expect(got).not.toHaveBeenCalled();
  });
  it("파일이 바뀌면 바로 부른다", async () => {
    file(1, {});
    const got = vi.fn();
    const s = new SessionStates(dir, got, () => true);
    s.start();
    await new Promise((r) => setTimeout(r, 100));
    file(1, { status: "busy", statusUpdatedAt: T + 1 });
    await vi.waitFor(() => expect(got.mock.lastCall![0][0].status).toBe("busy"), { timeout: 1500, interval: 10 });
    s.stop();
  });
  it("시작 시각이 다르면(같은 pid 를 남이 받음) 세션이 아니다. 칸 짝짓기에는 상태 없는 옛 판도 든다", () => {
    file(1, { procStart: "Mon Dec 28 14:11:33 2026", version: "2.1.358" });
    file(2, { procStart: "Tue Dec 29 00:00:00 2026" });
    file(3, { status: undefined });
    file(4, { kind: "bg" });
    const got = vi.fn();
    const s = new SessionStates(dir, got, (_pid, id) => !id.procStart?.startsWith("Tue"));
    s.scan(T);
    expect(got.mock.calls[0]![0].map((x: LiveSession) => x.sessionId)).toEqual(["s1", "s4"]);
    expect(s.process(1)).toMatchObject({ sessionId: "s1", terminal: true, version: "2.1.358" });
    expect(s.process(2)).toBeUndefined();
    expect(s.process(3)?.terminal).toBe(true);
    expect(s.process(4)?.terminal).toBe(false);
  });
});
