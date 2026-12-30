// GET /api/events — 전역 이벤트 SSE. iOS PWA 는 백그라운드에서 연결이 자주 끊기므로
// Last-Event-ID(또는 ?since=)로 놓친 이벤트를 다시 보내고, 25초마다 ping 을 보내 Cloudflare 유휴 타임아웃(100초)을 피한다.
// 이어 받기 번호가 없는 첫 연결은 지난 이벤트를 보내지 않고 지금 이후만(2026-10-21 S3 고침: 예전엔 가장 오래된 500개를
// 다시 보내 웹이 새로 열자마자 지난 토스트를 띄웠다). 다시 보내기가 끝나면 `ready`(id = 지금 마지막 번호)를 보내
// 웹이 그 번호로 이어 받고, 그 전에 온 것이 지난 이벤트임을 안다.
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { StoredEvent } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";

/** 다시 보내기 끝 표시(웹 events.ts READY_EVENT 와 같은 이름) */
export const READY_EVENT = "ready";

/** 이어 받기 번호: 머리 Last-Event-ID 가 먼저, 없으면 ?since=. 둘 다 없거나 빈 글·숫자 아님이면 null(첫 연결) */
export function resumeFrom(header: string | undefined, since: string | undefined): number | null {
  const raw = header?.trim() || since?.trim();
  if (!raw) return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

const passKey = (type: string, data: object) => {
  const d = data as { host?: string; sessionId?: string };
  return `${type}/${d.host ?? ""}/${d.sessionId ?? ""}`;
};

export function eventRoutes(bus: EventBus): Hono {
  const app = new Hono();

  app.get("/events", (c) => {
    const resume = resumeFrom(c.req.header("last-event-id"), c.req.query("since"));
    return streamSSE(c, async (stream) => {
      const send = (e: StoredEvent) =>
        stream.writeSSE({ id: String(e.id), event: e.type, data: JSON.stringify({ ts: e.ts, ...(e.data as object) }) });

      const pending: StoredEvent[] = [];
      const passing: { type: string; data: object }[] = [];
      let wake: (() => void) | undefined;
      const unpass = bus.onPassing((type, data) => {
        // 느린 화면에 쌓이지 않게: 같은 것의 옛 값은 버린다
        const key = passKey(type, data);
        const i = passing.findIndex((p) => passKey(p.type, p.data) === key);
        if (i >= 0) passing.splice(i, 1);
        passing.push({ type, data });
        wake?.();
      });
      // 구독과 마지막 번호 읽기 사이에 await 가 없어 그 사이 발행된 이벤트를 놓치거나 겹치지 않는다
      const unsubscribe = bus.subscribe((e) => {
        pending.push(e);
        wake?.();
      });
      let sent = resume ?? bus.lastId();
      let replayed = 0;
      if (resume !== null)
        for (const e of bus.replayAfter(resume)) {
          await send(e);
          sent = e.id;
          replayed++;
        }
      await stream.writeSSE({ id: String(sent), event: READY_EVENT, data: JSON.stringify({ lastId: sent, replayed }) });
      let alive = true;
      stream.onAbort(() => {
        alive = false;
        unsubscribe();
        unpass();
        wake?.();
      });
      let lastPing = Date.now();
      while (alive) {
        while (pending.length) {
          const e = pending.shift()!;
          if (e.id > sent) {
            await send(e);
            sent = e.id;
          }
        }
        // 번호(id)를 싣지 않는다 — 이어 받기 번호가 바뀌지 않는다
        while (passing.length && alive) {
          const p = passing.shift()!;
          await stream.writeSSE({ event: p.type, data: JSON.stringify(p.data) });
        }
        if (Date.now() - lastPing > 25_000) {
          await stream.writeSSE({ event: "ping", data: "{}" });
          lastPing = Date.now();
        }
        if (pending.length || passing.length || !alive) continue;
        await new Promise<void>((res) => {
          const timer = setTimeout(res, 1000);
          wake = () => {
            clearTimeout(timer);
            res();
          };
        });
        wake = undefined;
      }
    });
  });

  return app;
}
