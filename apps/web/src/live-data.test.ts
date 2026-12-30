// G3-2: 열린 화면이 core 변경 이벤트에 다시 읽기 — 가짜 SSE(EventsConnection + 가짜 SourceLike) → window 이벤트 "otto:data" → liveRefresh.
// 지난 이벤트(replay)는 알리지 않고, 연달아 온 이벤트는 묶여 한 번, 읽는 중·바쁠 때는 그 뒤로, 숨겼다 돌아오면 한 번. 시험 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import { EventsConnection, type SourceLike } from "./events.ts";
import { manualTimers } from "./test-timers.ts";
import { DATA_TYPES, dataHandlers, joinHandlers, liveRefresh, onData, recordsEventFor, relayData, REFRESH_WAIT, type DataEvent } from "./live-data.ts";

class FakeSource implements SourceLike {
  readyState = 1;
  onopen: ((ev: Event) => unknown) | null = null;
  onerror: ((ev: Event) => unknown) | null = null;
  private ls = new Map<string, ((ev: MessageEvent) => void)[]>();
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.ls.set(type, [...(this.ls.get(type) ?? []), fn]);
  }
  close() {}
  emit(type: string, data: unknown, id = "") {
    for (const fn of this.ls.get(type) ?? []) fn({ data: JSON.stringify(data), lastEventId: id } as MessageEvent);
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("App → otto:data(가짜 SSE)", () => {
  function wire() {
    const target = new EventTarget();
    const got: DataEvent[] = [];
    onData((e) => got.push(e), target);
    let src: FakeSource | null = null;
    const conn = new EventsConnection("/api/events", dataHandlers((e) => relayData(e, target)), {
      make: () => (src = new FakeSource()),
      setTimer: () => 0,
      clearTimer: () => {},
    });
    conn.start();
    src!.onopen?.(new Event("open"));
    return { got, src: src! };
  }

  it("ready 전 지난 이벤트(replay)는 알리지 않고, 그 뒤 것은 이름·자료 그대로 알린다", () => {
    const { got, src } = wire();
    src.emit("todos.changed", { id: 1, op: "created" }, "5");
    expect(got).toEqual([]);
    src.emit("ready", {}, "5");
    src.emit("todos.changed", { id: 2, op: "created" }, "6");
    src.emit("records.changed", { app: "ledger", id: 3, op: "created" }, "7");
    src.emit("g2.caption", { text: "x" }, "8"); // 받는 목록 밖
    expect(got).toEqual([
      { type: "todos.changed", data: { id: 2, op: "created" } },
      { type: "records.changed", data: { app: "ledger", id: 3, op: "created" } },
    ]);
  });

  it("받는 이름: 할 일·계획·기록·한 줄·명령·후보함", () => {
    expect([...DATA_TYPES]).toEqual(["todos.changed", "plan.changed", "records.changed", "records.line", "command.run", "candidates.changed", "records.summary", "machines.changed"]);
  });

  it("joinHandlers: 같은 이름은 둘 다 부른다(들은 것 command.run·candidates.changed 를 지키며 더함)", () => {
    const calls: string[] = [];
    const h = joinHandlers({ "command.run": () => calls.push("core"), "a.b": () => calls.push("ab") }, { "command.run": () => calls.push("data"), "todos.changed": () => calls.push("todos") });
    const ev = {} as MessageEvent;
    h["command.run"]!(ev, { replay: false });
    h["a.b"]!(ev, { replay: false });
    h["todos.changed"]!(ev, { replay: false });
    expect(calls).toEqual(["core", "data", "ab", "todos"]);
  });
});

describe("liveRefresh — 묶어서 다시 읽기", () => {
  function setup(o: { busy?: () => boolean; run?: () => unknown; match?: (e: DataEvent) => boolean } = {}) {
    const target = new EventTarget();
    const vis = new EventTarget();
    let visible = true;
    const t = manualTimers();
    let runs = 0;
    const r = liveRefresh({
      types: ["todos.changed", "plan.changed"],
      run: o.run ?? (() => void runs++),
      ...(o.busy ? { busy: o.busy } : {}),
      ...(o.match ? { match: o.match } : {}),
      target,
      visibility: { target: vis, visible: () => visible },
      setTimer: t.setTimer,
      clearTimer: t.clearTimer,
    });
    const send = (type: DataEvent["type"], data: Record<string, unknown> = {}) => relayData({ type, data }, target);
    const setVisible = (v: boolean) => {
      visible = v;
      vis.dispatchEvent(new Event("visibilitychange"));
    };
    return { r, t, send, setVisible, runs: () => runs };
  }

  it("연달아 온 이벤트는 묶여 한 번(기다림 REFRESH_WAIT), 받지 않는 이름은 무시", () => {
    const s = setup();
    s.send("todos.changed");
    s.send("plan.changed");
    s.send("todos.changed");
    s.send("records.line");
    expect(s.runs()).toBe(0);
    expect(s.t.waits()).toEqual([REFRESH_WAIT]);
    s.t.flush();
    expect(s.runs()).toBe(1);
    expect(s.t.pending()).toBe(0);
    s.send("records.changed");
    expect(s.t.pending()).toBe(0);
  });

  it("묶는 시간은 300~500ms", () => {
    expect(REFRESH_WAIT).toBeGreaterThanOrEqual(300);
    expect(REFRESH_WAIT).toBeLessThanOrEqual(500);
  });

  it("읽는 중에 온 이벤트는 끝난 뒤 한 번 더(겹쳐 부르지 않는다)", async () => {
    let release = () => {};
    let runs = 0;
    const s = setup({
      run: () => {
        runs++;
        return new Promise<void>((r) => (release = r));
      },
    });
    s.send("todos.changed");
    s.t.flush();
    expect(runs).toBe(1);
    s.send("todos.changed");
    s.send("plan.changed");
    expect(s.t.pending()).toBe(0);
    release();
    await tick();
    expect(s.t.pending()).toBe(1);
    s.t.flush();
    expect(runs).toBe(2);
  });

  it("바쁘면(누르는 중·고치는 중) 읽지 않고 미뤘다가 끝나면 읽는다", () => {
    let busy = true;
    const s = setup({ busy: () => busy });
    s.send("todos.changed");
    s.t.flush();
    expect(s.runs()).toBe(0);
    expect(s.t.pending()).toBe(1);
    s.t.flush();
    expect(s.runs()).toBe(0);
    busy = false;
    s.t.flush();
    expect(s.runs()).toBe(1);
  });

  it("match 로 좁힌다", () => {
    const s = setup({ match: (e) => e.data.ok === true });
    s.send("todos.changed", { ok: false });
    expect(s.t.pending()).toBe(0);
    s.send("todos.changed", { ok: true });
    s.t.flush();
    expect(s.runs()).toBe(1);
  });

  it("숨겨졌다 돌아오면 한 번(보이는 채 온 visibilitychange 는 무시), stop 뒤에는 아무것도", () => {
    const s = setup();
    s.setVisible(true);
    expect(s.t.pending()).toBe(0);
    s.setVisible(false);
    s.setVisible(true);
    s.t.flush();
    expect(s.runs()).toBe(1);
    s.r.stop();
    s.send("todos.changed");
    s.setVisible(false);
    s.setVisible(true);
    expect(s.t.pending()).toBe(0);
  });
});

describe("기록 앱 화면이 받을 이벤트", () => {
  const ev = (type: DataEvent["type"], data: Record<string, unknown>): DataEvent => ({ type, data });
  it("records.changed 는 그 앱일 때만, records.line 은 그 앱에 넣었거나 되돌렸을 때", () => {
    expect(recordsEventFor("ledger", ev("records.changed", { app: "ledger", op: "created" }))).toBe(true);
    expect(recordsEventFor("ledger", ev("records.changed", { app: "diary", op: "created" }))).toBe(false);
    expect(recordsEventFor("ledger", ev("records.line", { status: "applied", made: [{ app: "meal", id: 1 }, { app: "ledger", id: 2 }] }))).toBe(true);
    expect(recordsEventFor("ledger", ev("records.line", { status: "applied", made: [{ app: "meal", id: 1 }] }))).toBe(false);
    expect(recordsEventFor("ledger", ev("records.line", { status: "undone", made: [] }))).toBe(true);
    expect(recordsEventFor("custom:3", ev("records.changed", { app: "custom:3", op: "app.updated" }))).toBe(true);
    expect(recordsEventFor("ledger", ev("todos.changed", { app: "ledger" }))).toBe(false);
  });
});
