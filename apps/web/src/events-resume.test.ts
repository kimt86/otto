// SSE 이어 받기(U16): 끊겼다 다시 붙을 때 마지막으로 받은 이벤트 번호를 서버에 보낸다.
// 브라우저 EventSource 는 스스로 다시 붙을 때 Last-Event-ID 머리를 보낸다. 서버가 오류 코드로 닫아 우리가 새로 여는 경우는
// 머리를 못 달므로 같은 번호를 ?since= 로 보낸다 — core api/events.ts resumeFrom 이 둘을 같게 받는다(머리가 먼저).
import { describe, expect, it } from "vitest";
import { EventsConnection, type SourceLike } from "./events.ts";

class Src implements SourceLike {
  readyState = 0;
  onopen: ((ev: Event) => unknown) | null = null;
  onerror: ((ev: Event) => unknown) | null = null;
  private l = new Map<string, (ev: MessageEvent) => void>();
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.l.set(type, fn);
  }
  close() {
    this.readyState = 2;
  }
  emit(type: string, id: string) {
    this.l.get(type)?.(new MessageEvent(type, { data: "{}", lastEventId: id }));
  }
}

describe("SSE 클라이언트 이어 받기", () => {
  it("다시 붙을 때 마지막 이벤트 번호(Last-Event-ID 와 같은 값)를 보낸다", () => {
    const made: Src[] = [];
    const timers: Array<() => void> = [];
    const c = new EventsConnection("/api/events", { "otto.report": () => {} }, {
      make: (url) => {
        const s = new Src(url);
        made.push(s);
        return s;
      },
      setTimer: (fn) => {
        timers.push(fn);
        return timers.length;
      },
      clearTimer: () => {},
    });
    c.start();
    expect(made[0]!.url).toBe("/api/events");
    made[0]!.emit("otto.report", "77");
    made[0]!.readyState = 2;
    made[0]!.onerror?.(new Event("error"));
    timers[0]!();
    expect(made[1]!.url).toBe("/api/events?since=77");
    c.stop();
  });

  it("주소에 이미 ? 가 있으면 &since= 로 잇는다", () => {
    const made: Src[] = [];
    const timers: Array<() => void> = [];
    const c = new EventsConnection("/api/events?x=1", { a: () => {} }, {
      make: (url) => {
        const s = new Src(url);
        made.push(s);
        return s;
      },
      setTimer: (fn) => {
        timers.push(fn);
        return 1;
      },
      clearTimer: () => {},
    });
    c.start();
    made[0]!.emit("a", "5");
    made[0]!.readyState = 2;
    made[0]!.onerror?.(new Event("error"));
    timers[0]!();
    expect(made[1]!.url).toBe("/api/events?x=1&since=5");
    c.stop();
  });
});
