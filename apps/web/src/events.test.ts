// 실시간 연결 상태(머리줄 점)와 다시 붙기(events.ts).
import { describe, expect, it, vi } from "vitest";
import { EventsConnection, READY_WAIT, RETRY_DELAYS, type SourceLike } from "./events.ts";

class FakeSource implements SourceLike {
  readyState = 0;
  onopen: ((ev: Event) => unknown) | null = null;
  onerror: ((ev: Event) => unknown) | null = null;
  listeners = new Map<string, (ev: MessageEvent) => void>();
  closed = false;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.listeners.set(type, fn);
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
  open() {
    this.readyState = 1;
    this.onopen?.(new Event("open"));
  }
  /** 브라우저가 스스로 다시 붙는 끊김(CONNECTING) 또는 영영 닫힘(CLOSED, 오류 코드 응답) */
  fail(closed: boolean) {
    this.readyState = closed ? 2 : 0;
    this.onerror?.(new Event("error"));
  }
  emit(type: string, data: object, id = "") {
    this.listeners.get(type)?.({ data: JSON.stringify(data), lastEventId: id } as MessageEvent);
  }
}

function setup() {
  const made: FakeSource[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  /** ready 기다림(READY_WAIT)은 다시 열기 타이머와 따로 모은다 */
  const readyTimers: { fn: () => void; ms: number }[] = [];
  const onReopen = vi.fn();
  const got: string[] = [];
  const replays: boolean[] = [];
  const c = new EventsConnection("/api/events", {
    "cc.session_updated": (ev, info) => {
      got.push(ev.data as string);
      replays.push(info.replay);
    },
  }, {
    onReopen,
    make: (url) => {
      const s = new FakeSource(url);
      made.push(s);
      return s;
    },
    setTimer: (fn, ms) => (ms === READY_WAIT ? readyTimers : timers).push({ fn, ms }),
    clearTimer: () => {},
  });
  const states: string[] = [];
  c.subscribe(() => states.push(c.getState()));
  return { c, made, timers, readyTimers, onReopen, got, states, replays };
}

describe("실시간 연결", () => {
  it("처음엔 연결 중 → 열리면 연결됨", () => {
    const { c, made } = setup();
    c.start();
    expect(c.getState()).toBe("connecting");
    made[0]!.open();
    expect(c.getState()).toBe("open");
  });

  it("브라우저가 스스로 다시 붙는 끊김: 다시 연결 중 → 열리면 연결됨 + 놓친 것 다시 읽기", () => {
    const { c, made, onReopen, timers } = setup();
    c.start();
    made[0]!.open();
    made[0]!.fail(false);
    expect(c.getState()).toBe("reconnecting");
    expect(timers).toHaveLength(0); // 브라우저가 붙는다
    made[0]!.open();
    expect(c.getState()).toBe("open");
    expect(onReopen).toHaveBeenCalledOnce();
  });

  it("서버가 오류 코드로 답해 닫히면: 간격을 늘려 가며 새로 연다, 받은 마지막 이벤트 뒤부터(?since=)", () => {
    const { c, made, timers, onReopen, got } = setup();
    c.start();
    made[0]!.open();
    made[0]!.emit("cc.session_updated", { state: "done" }, "41");
    expect(got).toHaveLength(1);
    made[0]!.fail(true);
    expect(c.getState()).toBe("reconnecting");
    expect(made[0]!.closed).toBe(true);
    expect(timers.map((t) => t.ms)).toEqual([RETRY_DELAYS[0]]);
    timers[0]!.fn();
    expect(made[1]!.url).toBe("/api/events?since=41");
    made[1]!.fail(true);
    expect(timers.map((t) => t.ms)).toEqual([RETRY_DELAYS[0], RETRY_DELAYS[1]]);
    timers[1]!.fn();
    made[2]!.open();
    expect(c.getState()).toBe("open");
    expect(onReopen).toHaveBeenCalledOnce();
    // 새 연결에도 처리가 걸려 있다
    made[2]!.emit("cc.session_updated", { state: "working" }, "42");
    expect(got).toHaveLength(2);
  });

  it("처음부터 못 붙으면 다시 붙어도 onReopen 은 안 부른다(처음 읽기는 App 이 따로)", () => {
    const { c, made, timers, onReopen } = setup();
    c.start();
    made[0]!.fail(true);
    expect(c.getState()).toBe("connecting");
    timers[0]!.fn();
    made[1]!.open();
    expect(onReopen).not.toHaveBeenCalled();
  });

  it("nudge: 닫혀 기다리는 중이면 바로 다시 연다. stop 뒤에는 아무것도 안 한다", () => {
    const { c, made, timers } = setup();
    c.start();
    made[0]!.open();
    made[0]!.fail(true);
    c.nudge();
    expect(made).toHaveLength(2);
    made[1]!.open();
    c.nudge(); // 연결돼 있으면 그대로
    expect(made).toHaveLength(2);
    c.stop();
    made[1]!.fail(true);
    expect(timers).toHaveLength(1);
  });

  it("상태가 바뀔 때만 알린다", () => {
    const { c, made, states } = setup();
    c.start();
    made[0]!.open();
    made[0]!.fail(false);
    made[0]!.fail(false);
    made[0]!.open();
    expect(states).toEqual(["open", "reconnecting", "open"]);
  });

  it("처음 연결(since 없음)에서 ready 전에 온 것은 지난 이벤트(replay) — 토스트 안 띄움, ready 뒤는 지금 일 (S3 고침 3)", () => {
    const { c, made, replays, got } = setup();
    c.start();
    expect(made[0]!.url).toBe("/api/events");
    made[0]!.open();
    made[0]!.emit("cc.session_updated", { state: "ended" }, "7");
    made[0]!.emit("ready", { lastId: 9 }, "9");
    made[0]!.emit("cc.session_updated", { state: "done" }, "10");
    expect(got).toHaveLength(2); // 화면 데이터는 둘 다 고친다
    expect(replays).toEqual([true, false]);
  });

  it("ready 의 번호로 이어 받는다: 이벤트를 하나도 못 받고 끊겨도 다시 열 때 ?since= 를 붙이고, 그때 온 것은 놓친 것(알림)", () => {
    const { c, made, timers, replays } = setup();
    c.start();
    made[0]!.open();
    made[0]!.emit("ready", { lastId: 120 }, "120");
    made[0]!.fail(true);
    timers[0]!.fn();
    expect(made[1]!.url).toBe("/api/events?since=120");
    made[1]!.open();
    made[1]!.emit("cc.session_updated", { state: "done" }, "121");
    expect(replays).toEqual([false]);
  });

  it("처음 연결이 ready 전에 닫혀 since 없이 다시 열면, 새 연결도 ready 전까지는 지난 이벤트", () => {
    const { c, made, timers, replays } = setup();
    c.start();
    made[0]!.fail(true);
    timers[0]!.fn();
    expect(made[1]!.url).toBe("/api/events");
    made[1]!.open();
    made[1]!.emit("cc.session_updated", { state: "ended" }, "");
    expect(replays).toEqual([true]);
  });

  it("ready 를 안 보내는 옛 서버: 열린 뒤 READY_WAIT 가 지나면 그 뒤 것은 지금 일(토스트가 영영 막히지 않게)", () => {
    const { c, made, readyTimers, replays } = setup();
    c.start();
    made[0]!.open();
    made[0]!.emit("cc.session_updated", { state: "ended" }, "5");
    expect(readyTimers).toHaveLength(1);
    readyTimers[0]!.fn();
    made[0]!.emit("cc.session_updated", { state: "done" }, "6");
    expect(replays).toEqual([true, false]);
  });
});
