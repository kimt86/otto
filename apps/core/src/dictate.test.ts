import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { DICTATE_PATH, DictateService, DictateText, TOKEN_TTL_MS } from "./dictate.ts";
import type { SonioxToken } from "./g2/soniox.ts";
import type { SttCallbacks, SttStream } from "./g2/sonioxline.ts";

const tok = (text: string, is_final: boolean, extra: Partial<SonioxToken> = {}): SonioxToken => ({ text, is_final, ...extra });

describe("DictateText", () => {
  it("확정은 쌓고 비확정은 바꾸며, 말끝 표시·번역은 뺀다", () => {
    const t = new DictateText();
    t.push([tok("안녕", true), tok("하세", false)]);
    expect([t.final, t.partial]).toEqual(["안녕", "하세"]);
    t.push([tok("하세요", true), tok("<end>", true), tok("Hello", true, { translation_status: "translation" }), tok(" 모", false)]);
    expect([t.final, t.partial]).toEqual(["안녕하세요", " 모"]);
    t.push([tok("<fin>", true)]);
    expect([t.final, t.partial]).toEqual(["안녕하세요", ""]);
  });

  it("말끝 표시마다 끝난 한 마디를 돌려준다(O-37 음성 조작) — 빈 마디·번역은 빼고, 끝냄에 남은 것은 flush", () => {
    const t = new DictateText();
    expect(t.push([tok("오늘 ", true), tok("탭", false)])).toEqual([]);
    expect(t.push([tok("탭", true), tok("<end>", true), tok("Today", true, { translation_status: "translation" })])).toEqual(["오늘 탭"]);
    // 말끝이 겹쳐 와도 빈 마디는 내지 않는다
    expect(t.push([tok("<fin>", true)])).toEqual([]);
    expect(t.push([tok(" 위로", true), tok("<end>", true), tok(" 뒤로", true), tok("<end>", true)])).toEqual(["위로", "뒤로"]);
    expect(t.push([tok(" 보내", true)])).toEqual([]);
    expect(t.flush()).toBe("보내");
    expect(t.flush()).toBeNull();
    expect(t.final).toBe("오늘 탭 위로 뒤로 보내");
  });
});

/** 가짜 Soniox: 보낸 소리를 모으고, 시험이 토큰을 흘린다 */
class FakeStt implements SttStream {
  sent: Buffer[] = [];
  ended = false;
  closed = false;
  cb: SttCallbacks;
  opened: Promise<void>;
  private resolveOpen!: () => void;
  constructor(cb: SttCallbacks) {
    this.cb = cb;
    this.opened = new Promise((r) => (this.resolveOpen = r));
  }
  open(): Promise<void> {
    return this.opened;
  }
  letOpen() {
    this.resolveOpen();
  }
  send(pcm: Buffer) {
    this.sent.push(pcm);
  }
  end() {
    this.ended = true;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.cb.onClose();
  }
}

let server: Server | null = null;
let svc: DictateService | null = null;
afterEach(async () => {
  svc?.close();
  await new Promise((r) => (server ? server.close(r) : r(null)));
  server = null;
});

async function setup(opts: { stt?: boolean; now?: () => number } = {}) {
  const streams: FakeStt[] = [];
  const audits: { action: string; detail: Record<string, unknown> }[] = [];
  svc = new DictateService({
    stt:
      opts.stt === false
        ? null
        : (cb) => {
            const s = new FakeStt(cb);
            streams.push(s);
            return s;
          },
    audit: (_a, action, _t, detail) => audits.push({ action, detail }),
    ...(opts.now ? { now: opts.now } : {}),
  });
  server = createServer();
  const s = svc;
  server.on("upgrade", (req, socket, head) => {
    if (!s.upgrade(req, socket, head)) socket.destroy();
  });
  await new Promise<void>((r) => server!.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  const connect = (path = DICTATE_PATH) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    const msgs: Record<string, unknown>[] = [];
    ws.on("message", (d, bin) => {
      if (!bin) msgs.push(JSON.parse(String(d)) as Record<string, unknown>);
    });
    const closed = new Promise<number>((r) => ws.on("close", (code) => r(code)));
    const opened = new Promise<void>((r, j) => {
      ws.on("open", () => r());
      ws.on("error", j);
    });
    return { ws, msgs, closed, opened };
  };
  return { svc: s, streams, audits, connect };
}

const until = async (f: () => boolean, ms = 2000) => {
  const t = Date.now();
  while (!f()) {
    if (Date.now() - t > ms) throw new Error("기다림 시간 초과");
    await new Promise((r) => setTimeout(r, 5));
  }
};

describe("DictateService", () => {
  it("열리기 전 소리를 모았다가 보내고, 글을 보내고, stop 이면 끝내 done 을 준다", async () => {
    const { svc, streams, audits, connect } = await setup();
    const { token } = svc.issue();
    const c = connect();
    await c.opened;
    c.ws.send(JSON.stringify({ t: "hello", token }));
    await until(() => streams.length === 1);
    c.ws.send(Buffer.from([1, 2, 3, 4]));
    await new Promise((r) => setTimeout(r, 20));
    expect(streams[0]!.sent.length).toBe(0);
    streams[0]!.letOpen();
    await until(() => c.msgs.some((m) => m.t === "ready"));
    expect(streams[0]!.sent.map((b) => [...b])).toEqual([[1, 2, 3, 4]]);
    c.ws.send(Buffer.from([5, 6]));
    await until(() => streams[0]!.sent.length === 2);
    streams[0]!.cb.onTokens([tok("메모", true), tok(" 해", false)]);
    await until(() => c.msgs.some((m) => m.t === "text"));
    expect(c.msgs.find((m) => m.t === "text")).toEqual({ t: "text", final: "메모", partial: " 해" });
    c.ws.send(JSON.stringify({ t: "stop" }));
    await until(() => streams[0]!.ended);
    streams[0]!.cb.onTokens([tok(" 해 줘", true), tok("<fin>", true)]);
    streams[0]!.close();
    expect(await c.closed).toBe(1000);
    expect(c.msgs.at(-1)).toEqual({ t: "done", final: "메모 해 줘" });
    // 말끝(<fin>)에서 한 마디 — done 앞에 온다
    expect(c.msgs.filter((m) => m.t === "utterance")).toEqual([{ t: "utterance", text: "메모 해 줘" }]);
    expect(audits.map((a) => a.action)).toEqual(["dictate.start", "dictate.end"]);
    expect(audits[1]!.detail).toMatchObject({ chars: 6, reason: "stop" });
    // 감사 로그에는 글이 없다
    expect(JSON.stringify(audits)).not.toContain("메모");
  });

  it("말끝 없이 끝나면 남은 확정 글을 마지막 마디로 보낸다", async () => {
    const { svc, streams, connect } = await setup();
    const { token } = svc.issue();
    const c = connect();
    await c.opened;
    c.ws.send(JSON.stringify({ t: "hello", token }));
    await until(() => streams.length === 1);
    streams[0]!.letOpen();
    await until(() => c.msgs.some((m) => m.t === "ready"));
    streams[0]!.cb.onTokens([tok("오늘 탭", true), tok("<end>", true), tok("아래로", true)]);
    await until(() => c.msgs.some((m) => m.t === "utterance"));
    c.ws.send(JSON.stringify({ t: "stop" }));
    await until(() => streams[0]!.ended);
    streams[0]!.close();
    await c.closed;
    expect(c.msgs.filter((m) => m.t === "utterance").map((m) => m.text)).toEqual(["오늘 탭", "아래로"]);
    expect(c.msgs.at(-1)).toEqual({ t: "done", final: "오늘 탭아래로" });
  });

  it("토큰은 해시로만 들고 있고, 붙으면 지운다", async () => {
    const { svc, streams, connect } = await setup();
    const { token } = svc.issue();
    const held = (svc as unknown as { tokens: Map<string, number> }).tokens;
    expect([...held.keys()]).toEqual([createHash("sha256").update(token).digest("hex")]);
    expect([...held.keys()]).not.toContain(token);
    const c = connect();
    await c.opened;
    c.ws.send(JSON.stringify({ t: "hello", token }));
    await until(() => streams.length === 1);
    expect(held.size).toBe(0);
    c.ws.close();
  });

  it("토큰은 한 번만 — 다시 쓰면 4001", async () => {
    const { svc, streams, connect } = await setup();
    const { token } = svc.issue();
    const a = connect();
    await a.opened;
    a.ws.send(JSON.stringify({ t: "hello", token }));
    await until(() => streams.length === 1);
    const b = connect();
    await b.opened;
    b.ws.send(JSON.stringify({ t: "hello", token }));
    expect(await b.closed).toBe(4001);
    a.ws.close();
  });

  it("틀린 토큰·지난 토큰은 4001", async () => {
    let now = 1_000_000;
    const { svc, streams, connect } = await setup({ now: () => now });
    const a = connect();
    await a.opened;
    a.ws.send(JSON.stringify({ t: "hello", token: "nope" }));
    expect(await a.closed).toBe(4001);
    const { token } = svc.issue();
    now += TOKEN_TTL_MS + 1;
    const b = connect();
    await b.opened;
    b.ws.send(JSON.stringify({ t: "hello", token }));
    expect(await b.closed).toBe(4001);
    expect(streams.length).toBe(0);
  });

  it("웹이 먼저 끊으면 Soniox 도 닫고 감사 로그에 client_closed", async () => {
    const { svc, streams, audits, connect } = await setup();
    const { token } = svc.issue();
    const c = connect();
    await c.opened;
    c.ws.send(JSON.stringify({ t: "hello", token }));
    await until(() => streams.length === 1);
    streams[0]!.letOpen();
    await until(() => c.msgs.some((m) => m.t === "ready"));
    c.ws.close();
    await until(() => streams[0]!.closed);
    expect(audits.at(-1)).toMatchObject({ action: "dictate.end", detail: { reason: "client_closed" } });
  });

  it("다른 경로는 받지 않는다", async () => {
    const { connect } = await setup();
    const c = connect("/api/other");
    await expect(c.opened).rejects.toBeTruthy();
  });

  it("키가 없으면 available=false", async () => {
    const { svc } = await setup({ stt: false });
    expect(svc.available).toBe(false);
  });
});
