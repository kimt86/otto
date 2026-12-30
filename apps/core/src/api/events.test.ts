// 전역 이벤트 SSE(/api/events): 첫 연결은 지금 이후만, 이어 받기 번호가 있으면 그 뒤 것을 다시 보내고, 다시 보내기 끝에 ready (S3 고침 3)
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { eventRoutes, resumeFrom } from "./events.ts";

interface Sse {
  id: string;
  event: string;
  data: Record<string, unknown>;
}

const open: ReadableStreamDefaultReader<Uint8Array>[] = [];
afterEach(async () => {
  for (const r of open.splice(0)) await r.cancel().catch(() => {});
});

function setup(n: number) {
  const repo = new Repo(openDb(path.join(mkdtempSync(path.join(tmpdir(), "otto-ev-")), "otto.db")));
  const bus = new EventBus(repo);
  for (let i = 1; i <= n; i++) bus.publish("cc.session_updated", { i, state: "ended" });
  return { bus, app: eventRoutes(bus) };
}

/** SSE 를 열어 조건이 맞을 때까지 읽는다(ping 은 뺌) */
async function connect(app: ReturnType<typeof eventRoutes>, url: string, headers: Record<string, string> = {}) {
  const res = await app.request(url, { headers });
  const reader = res.body!.getReader();
  open.push(reader);
  const dec = new TextDecoder();
  let buf = "";
  const got: Sse[] = [];
  const parse = () => {
    let k: number;
    while ((k = buf.indexOf("\n\n")) >= 0) {
      const block = buf.slice(0, k);
      buf = buf.slice(k + 2);
      const f: Record<string, string> = {};
      for (const line of block.split("\n")) {
        const m = /^(\w+): ?(.*)$/.exec(line);
        if (m) f[m[1]!] = m[2]!;
      }
      if (f.event && f.event !== "ping") got.push({ id: f.id ?? "", event: f.event, data: JSON.parse(f.data ?? "{}") as Record<string, unknown> });
    }
  };
  const until = async (pred: (g: Sse[]) => boolean) => {
    const deadline = Date.now() + 3000;
    while (!pred(got)) {
      if (Date.now() > deadline) throw new Error(`시간 초과: ${JSON.stringify(got.map((g) => g.event))}`);
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      parse();
    }
    return got;
  };
  return { until };
}

describe("전역 이벤트 SSE", () => {
  it("since 없는 첫 연결: 지난 이벤트(600개)를 다시 보내지 않고 ready(id = 지금 마지막 번호) 뒤 새 이벤트만", async () => {
    const { bus, app } = setup(600);
    const s = await connect(app, "/events");
    const first = await s.until((g) => g.some((x) => x.event === "ready"));
    expect(first).toEqual([{ id: "600", event: "ready", data: { lastId: 600, replayed: 0 } }]);
    bus.publish("cc.session_updated", { i: 601, state: "done" });
    const all = await s.until((g) => g.length >= 2);
    expect(all[1]).toMatchObject({ id: "601", event: "cc.session_updated", data: { i: 601, state: "done" } });
  });

  it("?since= 나 Last-Event-ID 가 있으면 그 뒤 것만 다시 보내고 ready", async () => {
    const { app } = setup(5);
    const a = await (await connect(app, "/events?since=3")).until((g) => g.some((x) => x.event === "ready"));
    expect(a.map((x) => `${x.event}:${x.id}`)).toEqual(["cc.session_updated:4", "cc.session_updated:5", "ready:5"]);
    expect(a[2]!.data).toEqual({ lastId: 5, replayed: 2 });
    const b = await (await connect(app, "/events", { "last-event-id": "4" })).until((g) => g.some((x) => x.event === "ready"));
    expect(b.map((x) => `${x.event}:${x.id}`)).toEqual(["cc.session_updated:5", "ready:5"]);
    // since=0 은 「처음부터」라는 뜻으로 존중한다(빈 DB 에서 ready id 0 을 받은 웹이 다시 붙을 때)
    const c = await (await connect(app, "/events?since=0")).until((g) => g.some((x) => x.event === "ready"));
    expect(c.filter((x) => x.event === "cc.session_updated")).toHaveLength(5);
  });

  it("재접속: 끊긴 동안 난 이벤트를 Last-Event-ID 뒤부터 다시 보낸다(이미 받은 것은 다시 안 보냄)", async () => {
    const { bus, app } = setup(2);
    const first = await connect(app, "/events");
    await first.until((g) => g.some((x) => x.event === "ready"));
    bus.publish("approval.created", { n: 3 });
    const got = await first.until((g) => g.length >= 2);
    const lastSeen = got[got.length - 1]!.id;
    expect(lastSeen).toBe("3");
    await open.pop()!.cancel(); // 폰이 잠들어 연결이 끊김
    bus.publish("approval.updated", { n: 4 });
    bus.publish("approval.updated", { n: 5 });
    const again = await (await connect(app, "/events", { "last-event-id": lastSeen })).until((g) => g.some((x) => x.event === "ready"));
    expect(again.map((x) => `${x.event}:${x.id}`)).toEqual(["approval.updated:4", "approval.updated:5", "ready:5"]);
    expect(again[0]!.data).toMatchObject({ n: 4 });
  });

  it("이벤트가 하나도 없으면 ready id 0", async () => {
    const { app } = setup(0);
    const a = await (await connect(app, "/events")).until((g) => g.length >= 1);
    expect(a).toEqual([{ id: "0", event: "ready", data: { lastId: 0, replayed: 0 } }]);
  });

  it("이어 받기 번호 읽기: 머리가 먼저, 빈 글·숫자 아님은 첫 연결", () => {
    expect(resumeFrom(undefined, undefined)).toBeNull();
    expect(resumeFrom("", "")).toBeNull();
    expect(resumeFrom("abc", undefined)).toBeNull();
    expect(resumeFrom("12", "3")).toBe(12);
    expect(resumeFrom(undefined, "3")).toBe(3);
    expect(resumeFrom(undefined, "0")).toBe(0);
  });

  it("지나가는 소식은 번호 없이 바로 오고, 다시 붙으면 오지 않는다(O-120)", async () => {
    const { bus, app } = setup(2);
    const a = await connect(app, "/events");
    await a.until((g) => g.some((e) => e.event === "ready"));
    const t0 = Date.now();
    bus.pass("cc.live", { host: "mbp", sessionId: "s1", live: { n: 1 } });
    bus.pass("cc.live", { host: "mbp", sessionId: "s1", live: { n: 2 } });
    const got = await a.until((g) => g.at(-1)?.event === "cc.live");
    expect(Date.now() - t0).toBeLessThan(150);
    expect(got.at(-1)).toMatchObject({ id: "", data: { live: { n: 2 } } });
    const b = await connect(app, "/events?since=0");
    expect((await b.until((g) => g.some((e) => e.event === "ready"))).some((e) => e.event === "cc.live")).toBe(false);
  });
});
