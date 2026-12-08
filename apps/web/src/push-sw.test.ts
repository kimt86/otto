// 서비스 워커 푸시 처리(public/push-sw.js — U44 O-14 받는 쪽): command 알림 payload 의 undo 동작이 알림 단추로 달리고,
// notificationclick(action=undo)이 오면 undo API 를 fetch 한다(가짜 self·fetch 로 파일을 그대로 돌린다).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = readFileSync(join(import.meta.dirname, "..", "public", "push-sw.js"), "utf8");
const ORIGIN = "https://otto.example.test";

type Listener = (e: unknown) => void;
interface Shown {
  title: string;
  opts: { body: string; tag?: string; data: { url: string; actions: unknown[] }; actions?: { action: string; title: string }[] };
}

/** push-sw.js 를 가짜 self 위에서 돌린다 — fetch 는 기록만, 답은 fetchOk */
function load(o: { fetchOk?: boolean; fetchThrows?: boolean; windows?: { url: string }[] } = {}) {
  const listeners = new Map<string, Listener>();
  const shown: Shown[] = [];
  const fetched: { url: string; init: RequestInit }[] = [];
  const opened: string[] = [];
  const navigated: string[] = [];
  const wins = (o.windows ?? []).map((w) => ({ url: w.url, focus: async () => {}, navigate: async (u: string) => void navigated.push(u) }));
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, fn: Listener) => void listeners.set(type, fn),
    registration: { showNotification: async (title: string, opts: Shown["opts"]) => void shown.push({ title, opts }) },
    clients: { matchAll: async () => wins, openWindow: async (u: string) => void opened.push(u) },
  };
  const fetchFake = async (url: string, init: RequestInit) => {
    fetched.push({ url, init });
    if (o.fetchThrows) throw new Error("가짜 끊김");
    return { ok: o.fetchOk ?? true, status: o.fetchOk === false ? 500 : 200 };
  };
  new Function("self", "fetch", SRC)(self, fetchFake);
  const fire = async (type: string, e: Record<string, unknown>) => {
    let wait: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ ...e, waitUntil: (p: Promise<unknown>) => void (wait = p) });
    await wait;
  };
  return { shown, fetched, opened, navigated, fire };
}

/** core 알림 엔진이 command 결과로 보내는 payload 모양(core push/service.ts PushMessage — U29) */
const commandPayload = {
  title: "내일 15:00 치과 넣었어요",
  body: "",
  url: "/#/heard",
  tag: "otto-command-12",
  actions: [{ action: "undo", title: "되돌리기", post: "/api/commands/12/undo" }],
};
const pushEvent = (d: unknown) => ({ data: { json: () => d, text: () => JSON.stringify(d) } });

describe("서비스 워커: 명령 결과 알림의 되돌리기", () => {
  it("command 알림 payload 의 undo 동작이 알림 단추(action undo · 「되돌리기」)로 달리고 data 에 post 주소가 남는다", async () => {
    const sw = load();
    await sw.fire("push", pushEvent(commandPayload));
    expect(sw.shown).toHaveLength(1);
    const n = sw.shown[0]!;
    expect(n.title).toBe("내일 15:00 치과 넣었어요");
    expect(n.opts.actions).toEqual([{ action: "undo", title: "되돌리기" }]);
    expect(n.opts.data).toEqual({ url: "/#/heard", actions: commandPayload.actions });
    expect(n.opts.tag).toBe("otto-command-12");
  });

  it("동작이 없는 알림은 단추를 달지 않는다(예전 모양 그대로)", async () => {
    const sw = load();
    await sw.fire("push", pushEvent({ title: "OTTO 보고", body: "가짜", url: "/#/today" }));
    expect(sw.shown[0]!.opts.actions).toBeUndefined();
    expect(sw.shown[0]!.opts.data).toEqual({ url: "/#/today", actions: [] });
  });

  it("notificationclick(action=undo) → undo API 를 POST 로 fetch 하고, 성공하면 창을 열지 않는다", async () => {
    const sw = load();
    let closed = 0;
    await sw.fire("notificationclick", { action: "undo", notification: { close: () => void closed++, data: { url: "/#/heard", actions: commandPayload.actions } } });
    expect(closed).toBe(1);
    expect(sw.fetched).toHaveLength(1);
    expect(sw.fetched[0]!.url).toBe(`${ORIGIN}/api/commands/12/undo`);
    expect(sw.fetched[0]!.init.method).toBe("POST");
    expect(sw.fetched[0]!.init.credentials).toBe("same-origin");
    expect(sw.opened).toEqual([]);
  });

  it("되돌리기 API 가 실패하면(서버 오류·끊김) 들은 것 화면을 연다 — 거기서 다시 누를 수 있다", async () => {
    for (const o of [{ fetchOk: false }, { fetchThrows: true }]) {
      const sw = load(o);
      await sw.fire("notificationclick", { action: "undo", notification: { close: () => {}, data: { url: "/#/heard", actions: commandPayload.actions } } });
      expect(sw.fetched).toHaveLength(1);
      expect(sw.opened).toEqual([`${ORIGIN}/#/heard`]);
    }
  });

  it("본문을 누르면(action 없음) API 를 부르지 않고 열린 창을 그 주소로 옮긴다", async () => {
    const sw = load({ windows: [{ url: `${ORIGIN}/#/today` }] });
    await sw.fire("notificationclick", { action: "", notification: { close: () => {}, data: { url: "/#/heard", actions: commandPayload.actions } } });
    expect(sw.fetched).toEqual([]);
    expect(sw.navigated).toEqual([`${ORIGIN}/#/heard`]);
  });

  it("다른 출처·/api 밖 post 주소는 부르지 않는다", async () => {
    const sw = load();
    await sw.fire("notificationclick", {
      action: "undo",
      notification: { close: () => {}, data: { url: "/#/heard", actions: [{ action: "undo", title: "되돌리기", post: "https://evil.example.test/api/x" }] } },
    });
    expect(sw.fetched).toEqual([]);
    expect(sw.opened).toEqual([`${ORIGIN}/#/heard`]);
  });
});
