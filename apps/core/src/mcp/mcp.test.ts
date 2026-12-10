// 원격 MCP(2026-12-07): 토큰(해시만·지우면 바로 막힘) · 인증 401·429 · JSON-RPC 흐름 · 긴 폴링 커서·밀려남 · 구독 유지/풀림 · 감사 로그에 글 없음
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { openDb } from "../db/db.ts";
import { Repo, type ListenConversation, type ListenSegment } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { LiveFeed } from "../g2/live-feed.ts";
import type { LiveNotes } from "../g2/live-notes.ts";
import { G2Service, type LiveSnapshot } from "../g2/service.ts";
import { IDLE_MS, KEEP_MS, McpLiveBuffer } from "./live-buffer.ts";
import { AUDIT_FLUSH_MS, FAIL_MAX, McpServer, type McpG2 } from "./server.ts";
import { MCP_TOKENS_KEY, McpTokenStore } from "./tokens.ts";

/** machine 리스너 대신 server.mount 만 붙인 앱 */
const mounted = (server: McpServer) => {
  const a = new Hono();
  server.mount(a);
  return a;
};

/** 가짜 G2 기기 종류(시험이 바꾼다) */
let devKind: "glasses" | "phone" | "external" = "glasses";

/** 손으로 돌리는 시계·타이머 */
function clock(start = Date.parse("2026-12-07T01:00:00Z")) {
  let t = start;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let n = 0;
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = ++n;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        const next = [...timers.entries()].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) break;
        timers.delete(next[0]);
        t = next[1].at;
        next[1].fn();
      }
      t = end;
    },
    get pending() {
      return timers.size;
    },
  };
}

const cap = (id: number, text: string, final = true, at = `2026-12-07T01:00:${String(id % 60).padStart(2, "0")}.000Z`) => ({
  t: "caption" as const,
  deviceId: "dev-a",
  c: { id, at, text, final, speaker: "1", lang: "en" },
});

const NOTES: LiveNotes = {
  conversationId: 7,
  kind: "meeting",
  title: "주간 점검",
  summary: "일정 확인",
  topics: [{ title: "일정", points: ["금요일 마감"] }],
  decisions: ["금요일 배포"],
  todos: [{ who: "나", what: "자료 정리", due: "목요일" }],
  questions: [],
  startedAt: "2026-12-07T00:50:00.000Z",
  at: "2026-12-07T01:00:00.000Z",
  lines: 12,
  ended: false,
};

function fakeG2(feed: LiveFeed, over: Partial<McpG2> = {}): McpG2 & { notesOn: boolean | null } {
  const conv: ListenConversation = {
    id: 7,
    deviceId: "dev-a",
    startedAt: "2026-12-07T00:50:00.000Z",
    endedAt: "2026-12-07T01:00:00.000Z",
    status: "open",
    closedAt: null,
    segments: 3,
    chars: 40,
    decision: null,
    decidedBy: null,
    decisionRule: null,
    decisionReason: null,
    decidedAt: null,
    label: null,
  };
  const segs: ListenSegment[] = [1, 2, 3].map((i) => ({
    id: i,
    conversationId: 7,
    startAt: `2026-12-07T00:5${i}:00.000Z`,
    endAt: `2026-12-07T00:5${i}:03.000Z`,
    text: `문장 ${i}`,
    speaker: String(i % 2),
    stream: 1,
    lang: "ko",
  }));
  const g: McpG2 & { notesOn: boolean | null } = {
    notesOn: true,
    liveFeed: feed,
    liveSnapshot: (): LiveSnapshot => ({
      at: "2026-12-07T01:00:00.000Z",
      devices: [
        {
          deviceId: "dev-a",
          kind: devKind,
          heard: true,
          connectedAt: "2026-12-07T00:40:00.000Z",
          lastFrameAt: "2026-12-07T00:59:59.000Z",
          micOn: true,
          micHold: null,
          battery: 80,
          glasses: "connected",
          percent: 99,
          translate: true,
          liveNotes: true,
          conversation: { id: 7, startedAt: conv.startedAt, endedAt: conv.endedAt },
          captions: segs.map((s) => ({ id: -s.id, at: s.startAt, text: s.text, final: true, speaker: s.speaker!, lang: "ko" })),
          hints: [{ id: 1, scene: "curious", kind: "x", title: "비밀 힌트", quote: "q", due: null, dueTime: null, saidAt: "", createdAt: "", shown: null, shownAt: null }],
          interim: null,
          interimKo: null,
          recap: { lines: ["요점"], at: "" },
          notes: null,
          phrases: null,
          situation: { text: "상황", at: "" },
          song: "",
          waits: [],
        },
      ],
    }),
    liveNotesOn: (): boolean | null => g.notesOn,
    translateOn: () => true,
    liveNotes: (d: string) => (d === "dev-a" ? NOTES : null),
    devices: () => [{ id: "dev-a" }, { id: "dev-b" }],
    listConversations: (day: string) => (day === "2026-12-07" ? [{ ...conv, preview: "문장 1" }] : day === "2026-12-06" ? [{ ...conv, id: 6, status: "closed" as const, preview: "어제" }] : []),
    conversation: (id: number) => (id === 7 ? { conversation: conv, segments: segs } : null),
    ...over,
  };
  return g;
}

describe("McpTokenStore", () => {
  it("DB 에는 해시만, 맞는 토큰만 통과, 지우면 바로 막힘, 마지막 사용 시각", () => {
    const repo = new Repo(openDb(":memory:"));
    let t = 1_000_000;
    const s = new McpTokenStore(repo, () => t);
    const a = s.create("테오", "me");
    expect(a.token).toMatch(/^otto_mcp_[A-Za-z0-9_-]{43}$/);
    expect(repo.getKv(MCP_TOKENS_KEY)).not.toContain(a.token);
    expect(s.verify(a.token)).toEqual({ id: a.id, name: "테오" });
    expect(s.verify(a.token + "x")).toBeNull();
    expect(s.verify("")).toBeNull();
    expect(s.list()[0]!.lastUsedAt).toBe(new Date(1_000_000).toISOString());
    expect(s.list()[0]).not.toHaveProperty("tokenHash");
    t += 10_000;
    s.verify(a.token);
    expect(s.list()[0]!.lastUsedAt).toBe(new Date(1_000_000).toISOString()); // 1분에 한 번만 적음
    expect(s.remove(a.id, "me")).toBe(true);
    expect(s.verify(a.token)).toBeNull();
    expect(() => s.create("  ", "me")).toThrow();
    const actions = repo.listAudit(10).map((e) => e.action);
    expect(actions).toEqual(["mcp.token.delete", "mcp.token.create"]);
    expect(JSON.stringify(repo.listAudit(10))).not.toContain(a.token);
  });
});

describe("McpLiveBuffer", () => {
  it("확정 자막·번역·회의록만 번호, 말하는 중은 마지막 것만, 커서로 이어 읽기", () => {
    const k = clock();
    const feed = new LiveFeed({ now: k.now, setTimer: k.setTimer, clearTimer: k.clearTimer });
    const b = new McpLiveBuffer({ feed, now: k.now, setTimer: k.setTimer, clearTimer: k.clearTimer });
    b.touch();
    const c0 = b.head();
    feed.emit(cap(1, "hel", false));
    feed.emit(cap(1, "hello", false));
    k.advance(300); // live-feed 가 말하는 중 자막을 250ms 에 한 번으로 줄인다
    expect(b.read(c0).items).toEqual([]);
    expect(b.speakingNow().map((s) => s.text)).toEqual(["hello"]);
    feed.emit(cap(1, "hello there"));
    expect(b.speakingNow()).toEqual([]);
    feed.emit({ t: "translation", deviceId: "dev-a", id: 1, at: cap(1, "").c.at, ko: "안녕", stage: "quick" });
    feed.emit({ t: "hint_wait", deviceId: "dev-a", w: { key: "k", scene: "s", kind: "k", title: "힌트", quote: "q", saidAt: "" } });
    feed.emit({ t: "recap", deviceId: "dev-a", lines: ["요점"], at: "" });
    feed.emit({ t: "notes", deviceId: "dev-a", notes: NOTES });
    const r = b.read(c0);
    expect(r.reset).toBeNull();
    expect(r.items.map((i) => i.t)).toEqual(["caption", "translation", "notes"]);
    expect(r.items[0]).toMatchObject({ text: "hello there", translation: "안녕" });
    expect(b.read(r.cursor).items).toEqual([]);
    feed.emit(cap(2, "next"));
    expect(b.read(r.cursor).items.map((i) => (i.t === "caption" ? i.text : i.t))).toEqual(["next"]);
  });

  it("버퍼에서 밀려난 커서는 expired, 다른 epoch·모르는 커서도 알림", () => {
    const k = clock();
    const feed = new LiveFeed({ now: k.now });
    const b = new McpLiveBuffer({ feed, now: k.now, setTimer: k.setTimer, clearTimer: k.clearTimer });
    b.touch();
    const c0 = b.head();
    feed.emit(cap(1, "old"));
    // 그 사이에도 계속 부름(구독 유지) — 4분마다
    for (let left = KEEP_MS - 1000; left > 0; left -= 4 * 60_000) {
      k.advance(Math.min(left, 4 * 60_000));
      b.touch();
    }
    feed.emit(cap(2, "new"));
    k.advance(2000);
    const r = b.read(c0);
    expect(r.reset).toBe("expired");
    expect(r.items.map((i) => (i.t === "caption" ? i.text : ""))).toEqual(["new"]);
    expect(b.read("zzz.1").reset).toBe("restarted");
    expect(b.read("garbage").reset).toBe("invalid");
    expect(b.read(`${c0.split(".")[0]}.999`).reset).toBe("invalid");
  });

  it("마지막 부름 뒤 IDLE_MS 면 구독을 풀고(live-feed 구독자 0), 옛 커서는 restarted", () => {
    const k = clock();
    const feed = new LiveFeed({ now: k.now });
    let released = 0;
    const b = new McpLiveBuffer({ feed, now: k.now, setTimer: k.setTimer, clearTimer: k.clearTimer, onRelease: () => released++ });
    expect(feed.size).toBe(0);
    b.touch();
    expect(feed.size).toBe(1);
    const c0 = b.head();
    k.advance(IDLE_MS - 1000);
    b.touch(); // 부를 때마다 미뤄짐
    k.advance(IDLE_MS - 1000);
    expect(feed.size).toBe(1);
    expect(b.subscribed).toBe(true);
    k.advance(2000);
    expect(feed.size).toBe(0);
    expect(b.subscribed).toBe(false);
    expect(released).toBe(1);
    expect(k.pending).toBe(0);
    feed.emit(cap(1, "nobody hears"));
    b.touch();
    expect(feed.size).toBe(1);
    expect(b.read(c0).reset).toBe("restarted");
    expect(b.read(b.head()).items).toEqual([]);
  });

  it("wait: 새것이 오면 바로, 없으면 시간 넘김", async () => {
    const k = clock();
    const feed = new LiveFeed({ now: k.now });
    const b = new McpLiveBuffer({ feed, now: k.now, setTimer: k.setTimer, clearTimer: k.clearTimer });
    b.touch();
    const c0 = b.head();
    const p = b.wait(c0, 20_000);
    expect(b.waiting).toBe(1);
    feed.emit(cap(1, "arrived"));
    const r = await p;
    expect(r.timedOut).toBe(false);
    expect(r.items).toHaveLength(1);
    const p2 = b.wait(r.cursor, 20_000);
    k.advance(20_000);
    const r2 = await p2;
    expect(r2).toMatchObject({ timedOut: true, items: [], cursor: r.cursor });
    expect(b.waiting).toBe(0);
  });
});

describe("McpServer /mcp", () => {
  let repo: Repo;
  let store: McpTokenStore;
  let k: ReturnType<typeof clock>;
  let feed: LiveFeed;
  let g: ReturnType<typeof fakeG2>;
  let server: McpServer;
  let app: Hono;
  let token: string;
  let ipN = 0;

  beforeEach(() => {
    repo = new Repo(openDb(":memory:"));
    devKind = "glasses";
    k = clock();
    store = new McpTokenStore(repo, k.now);
    token = store.create("시험 도구", "me").token;
    feed = new LiveFeed({ now: k.now, setTimer: k.setTimer, clearTimer: k.clearTimer });
    g = fakeG2(feed);
    const buffer = new McpLiveBuffer({ feed, now: k.now, setTimer: k.setTimer, clearTimer: k.clearTimer, onRelease: () => {} });
    server = new McpServer({ g2: g, tokens: store, audit: (a, b, c, d) => repo.audit(a, b, c, d), now: k.now, buffer });
    app = mounted(server);
    ipN++;
  });
  afterEach(() => server.close());

  const post = (body: unknown, auth: string | null = token, ip = `203.0.113.${ipN}`) =>
    app.request("/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "cf-connecting-ip": ip, ...(auth === null ? {} : { authorization: `Bearer ${auth}` }) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const rpc = async (method: string, params?: unknown, id: number = 1) => {
    const r = await post({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    expect(r.status).toBe(200);
    return (await r.json()) as { result?: Record<string, unknown>; error?: { code: number } };
  };
  const tool = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await rpc("tools/call", { name, arguments: args });
    const res = r.result as { content: { text: string }[]; isError: boolean };
    return { isError: res.isError, data: JSON.parse(res.content[0]!.text.startsWith("{") ? res.content[0]!.text : "null") as Record<string, unknown>, text: res.content[0]!.text };
  };

  it("인증: 없음·틀림·지운 토큰은 401 빈 본문, GET 은 405", async () => {
    const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } };
    for (const auth of [null, "wrong", `${token}x`]) {
      const r = await post(init, auth);
      expect(r.status).toBe(401);
      expect(await r.text()).toBe("");
    }
    expect((await post(init)).status).toBe(200);
    const id = store.list()[0]!.id;
    store.remove(id, "me");
    const r = await post(init);
    expect(r.status).toBe(401);
    expect(await r.text()).toBe("");
    expect((await app.request("/mcp", { method: "GET" })).status).toBe(405);
  });

  it("IP 별 실패가 잦으면 429(다른 IP 는 그대로), 시간이 지나면 풀림", async () => {
    for (let i = 0; i < FAIL_MAX; i++) expect((await post({}, "bad", "198.51.100.9")).status).toBe(401);
    expect((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, token, "198.51.100.9")).status).toBe(429);
    expect((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, token, "198.51.100.10")).status).toBe(200);
    k.advance(10 * 60_000 + 1);
    expect((await post({ jsonrpc: "2.0", id: 1, method: "ping" }, token, "198.51.100.9")).status).toBe(200);
    expect(repo.listAudit(5).some((e) => e.action === "mcp.blocked")).toBe(true);
  });

  it("JSON-RPC: initialize → initialized(202) → tools/list → tools/call, 오류 코드", async () => {
    const i = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(i.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "otto-live" } });
    expect((await rpc("initialize", { protocolVersion: "1999-01-01" })).result!.protocolVersion).toBe("2025-11-25");
    const n = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(n.status).toBe(202);
    expect(await n.text()).toBe("");
    const l = await rpc("tools/list");
    const names = (l.result!.tools as { name: string; inputSchema: unknown; annotations: { readOnlyHint: boolean } }[]).map((t) => t.name);
    expect(names).toEqual(["live_status", "live_transcript", "live_wait", "live_notes", "conversations_list", "conversation_get"]);
    expect((l.result!.tools as { annotations: { readOnlyHint: boolean } }[]).every((t) => t.annotations.readOnlyHint)).toBe(true);
    expect((await rpc("ping")).result).toEqual({});
    expect((await rpc("nope")).error!.code).toBe(-32601);
    expect((await rpc("tools/call", { name: "set_hint", arguments: {} })).error!.code).toBe(-32602);
    const bad = await post("{not json");
    expect(bad.status).toBe(400);
    expect(((await bad.json()) as { error: { code: number } }).error.code).toBe(-32700);
    const batch = await post([
      { jsonrpc: "2.0", id: 1, method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
    ]);
    expect(await batch.json()).toEqual([{ jsonrpc: "2.0", id: 1, result: {} }]);
  });

  it("live_status·live_transcript: 힌트·요점·상황은 안 나가고, 자막·화자·커서", async () => {
    const s = await tool("live_status");
    expect(s.data).toMatchObject({ listening: true, liveNotes: "on", translation: "on", devices: [{ deviceId: "dev-a", source: "glasses", micOn: true, conversation: { id: 7 } }] });
    // 기기 종류는 hello 의 kind(옛 판정은 WEB_MIC_ID 아니면 안경이었다 — 바깥 도구도 안경으로 나갔다)
    devKind = "external";
    expect(((await tool("live_status")).data.devices as { source: string }[])[0]!.source).toBe("external");
    devKind = "phone";
    expect(((await tool("live_transcript")).data.devices as { source: string }[])[0]!.source).toBe("phone-mic");
    devKind = "glasses";
    const t = await tool("live_transcript", { limit: 2 });
    expect(t.text).not.toContain("비밀 힌트");
    expect(t.text).not.toContain("요점");
    expect(t.text).not.toContain("상황");
    const dev = (t.data.devices as { lines: { text: string; speaker: string }[] }[])[0]!;
    expect(dev.lines.map((x) => x.text)).toEqual(["문장 2", "문장 3"]);
    expect(dev.lines[0]!.speaker).toBe("0");
    expect(typeof t.data.cursor).toBe("string");
  });

  it("live_wait: 커서로 새 자막·번역·회의록, 시간 넘김, 밀려남", async () => {
    const t = await tool("live_transcript");
    const cursor = t.data.cursor as string;
    feed.emit(cap(1, "We ship Friday"));
    feed.emit({ t: "translation", deviceId: "dev-a", id: 1, at: cap(1, "").c.at, ko: "금요일에 배포합니다", stage: "polished" });
    feed.emit({ t: "notes", deviceId: "dev-a", notes: NOTES });
    feed.emit(cap(2, "still talk", false));
    const w = await tool("live_wait", { cursor, wait_sec: 5 });
    expect(w.data).toMatchObject({
      timedOut: false,
      captions: [{ deviceId: "dev-a", text: "We ship Friday", translation: "금요일에 배포합니다", speaker: "1" }],
      translations: [],
      notes: [{ deviceId: "dev-a", notes: { title: "주간 점검", decisions: ["금요일 배포"] } }],
      speaking: [{ text: "still talk" }],
    });
    // 아무것도 안 오면 wait_sec 뒤 timedOut
    const p = tool("live_wait", { cursor: w.data.cursor, wait_sec: 3 });
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    k.advance(3000);
    const w2 = await p;
    expect(w2.data).toMatchObject({ timedOut: true, captions: [], cursor: w.data.cursor });
    // 버퍼보다 오래된 커서(그 사이 다른 커서로 계속 부름 — 구독 유지)
    for (let i = 0; i < 3; i++) {
      k.advance(4 * 60_000);
      await tool("live_status");
    }
    feed.emit(cap(3, "later"));
    const w3 = await tool("live_wait", { cursor, wait_sec: 0 });
    expect(w3.data.reset).toBe("expired");
    expect((w3.data.captions as { text: string }[]).map((c) => c.text)).toEqual(["later"]);
  });

  it("구독: 실시간 도구를 부르면 걸리고, 5분 안 부르면 풀림. 지난 대화 도구만으로는 안 걸림", async () => {
    await tool("conversations_list");
    expect(feed.size).toBe(0);
    await tool("live_status");
    expect(feed.size).toBe(1);
    k.advance(IDLE_MS + 1);
    expect(feed.size).toBe(0);
  });

  it("live_notes: 켬이면 회의록, 끔이면 켜는 법 안내", async () => {
    const on = await tool("live_notes");
    expect(on.data).toMatchObject({ liveNotes: "on", notes: [{ deviceId: "dev-a", title: "주간 점검", kind: "meeting" }] });
    g.notesOn = false;
    const off = await tool("live_notes");
    expect(off.data.liveNotes).toBe("off");
    expect(off.data.message).toContain("회의록 쓰기");
  });

  it("conversations_list·conversation_get(기간·페이지·없는 id)", async () => {
    const l = await tool("conversations_list", { from: "2026-12-06", to: "2026-12-07" });
    expect((l.data.conversations as { id: number }[]).map((c) => c.id)).toEqual([7, 6]);
    expect((await tool("conversations_list", { from: "2026-12-07", to: "2026-12-01" })).isError).toBe(true);
    const c = await tool("conversation_get", { id: 7, limit: 2 });
    expect(c.data).toMatchObject({ conversation: { id: 7, lines: 3 }, next_offset: 2 });
    expect((c.data.lines as { text: string }[]).map((x) => x.text)).toEqual(["문장 1", "문장 2"]);
    const none = await tool("conversation_get", { id: 99 });
    expect(none.isError).toBe(true);
  });

  it("감사 로그: 도구·토큰 이름·개수만(대화 글 없음), live_wait 는 모아 한 줄", async () => {
    await tool("live_transcript");
    await tool("conversation_get", { id: 7 });
    const c = (await tool("live_status")).data.cursor as string;
    feed.emit(cap(1, "secret plan words"));
    await tool("live_wait", { cursor: c, wait_sec: 0 });
    await tool("live_wait", { cursor: c, wait_sec: 0 });
    let calls = repo.listAudit(50).filter((e) => e.action === "mcp.call");
    expect(calls.map((e) => e.target)).toEqual(["live_status", "conversation_get", "live_transcript"]);
    k.advance(AUDIT_FLUSH_MS - 60_000);
    await tool("live_status");
    k.advance(60_000);
    await tool("live_wait", { cursor: c, wait_sec: 0 });
    calls = repo.listAudit(50).filter((e) => e.action === "mcp.call");
    expect(calls[0]).toMatchObject({ target: "live_wait", detail: { tool: "live_wait", token: "시험 도구", calls: 3, count: 3 } });
    expect(calls.find((e) => e.target === "conversation_get")!.detail).toEqual({ tool: "conversation_get", token: "시험 도구", count: 3 });
    const all = JSON.stringify(repo.listAudit(100));
    for (const word of ["secret plan", "문장 1", "문장 2", "주간 점검", token]) expect(all).not.toContain(word);
  });
});
