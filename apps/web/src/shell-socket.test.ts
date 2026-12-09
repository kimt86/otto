// 셸 연결: 표를 받아 붙고(첫 메시지 JSON), 이진 프레임으로 출력·알림을 받고, 입력·크기·흐름 제어를 보낸다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeClient, encodeEvent, encodeOutput } from "@otto/shared/shell-wire";
import { INPUT_CHUNK, ShellSocket, wsUrl } from "./shell-socket.ts";

class FakeWS {
  static last: FakeWS | null = null;
  readyState = 0;
  binaryType = "";
  sent: (string | Uint8Array)[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  readonly url: string;
  constructor(url: string) {
    this.url = url;
    FakeWS.last = this;
  }
  send(d: string | Uint8Array) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  recv(f: Uint8Array) {
    this.onmessage?.({ data: f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength) });
  }
}

afterEach(() => vi.unstubAllGlobals());

function setup() {
  vi.stubGlobal("WebSocket", Object.assign(FakeWS, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 }));
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ token: "표", path: "/api/cc/shells/ws" }), { status: 200, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { protocol: "https:", host: "otto.example" });
  const ev: unknown[] = [];
  const s = new ShellSocket({
    onReady: (id, created) => ev.push(["ready", id, created]),
    onOutput: (d, replay) => ev.push(["out", new TextDecoder().decode(d), replay]),
    onEnd: (kind, reason) => ev.push(["end", kind, reason]),
    onDrop: (reason) => ev.push(["drop", reason]),
  });
  return { s, ev, fetchMock };
}

describe("셸 연결", () => {
  it("wss 주소: https 면 wss", () => {
    expect(wsUrl("/p", { protocol: "https:", host: "a.example" })).toBe("wss://a.example/p");
    expect(wsUrl("/p", { protocol: "http:", host: "127.0.0.1:1" })).toBe("ws://127.0.0.1:1/p");
  });

  it("표 → 붙기 → 첫 메시지 {token, cols, rows} → ready·출력·끝", async () => {
    const { s, ev, fetchMock } = setup();
    await s.connect("mbp", "new", { cols: 80, rows: 24 }, "11111111-2222-4333-8444-555555555555", FakeWS as unknown as typeof WebSocket);
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/cc/shells/mbp/new/ticket?session=11111111-2222-4333-8444-555555555555");
    const ws = FakeWS.last!;
    expect(ws.url).toBe("wss://otto.example/api/cc/shells/ws");
    expect(ws.binaryType).toBe("arraybuffer");
    ws.open();
    expect(JSON.parse(ws.sent[0] as string)).toEqual({ token: "표", cols: 80, rows: 24 });
    ws.recv(encodeEvent({ t: "ready", shellId: "abcdefgh", created: true }));
    ws.recv(encodeOutput(new TextEncoder().encode("안녕")));
    ws.recv(encodeOutput(new TextEncoder().encode("다시"), true));
    ws.recv(encodeEvent({ t: "exit", reason: "끝" }));
    expect(ev).toEqual([["ready", "abcdefgh", true], ["out", "안녕", false], ["out", "다시", true], ["end", "exit", "끝"]]);
    // 끝난 뒤 닫혀도 끊김으로 따로 알리지 않는다
    ws.onclose?.({ code: 1000 });
    expect(ev).toHaveLength(4);
  });

  it("입력은 바로 이진 프레임으로, 긴 붙여넣기는 나눠서. 이어지지 않았으면 버린다", async () => {
    const { s } = setup();
    s.input("버려짐");
    await s.connect("mbp", "abcdefgh", { cols: 80, rows: 24 }, null, FakeWS as unknown as typeof WebSocket);
    const ws = FakeWS.last!;
    s.input("안 감");
    ws.open();
    s.input("ls\r");
    s.input("x".repeat(INPUT_CHUNK + 5));
    s.resize(100, 30);
    s.flow("pause");
    s.flow("resume");
    const frames = ws.sent.slice(1).map((f) => decodeClient(f as Uint8Array));
    expect(frames.map((f) => f?.t)).toEqual(["input", "input", "input", "resize", "pause", "resume"]);
    const f0 = frames[0];
    expect(f0?.t === "input" && new TextDecoder().decode(f0.data)).toBe("ls\r");
    expect(frames[3]).toEqual({ t: "resize", cols: 100, rows: 30 });
  });

  it("까닭 없이 끊기면 onDrop(표가 틀리면 그 까닭)", async () => {
    const { s, ev } = setup();
    await s.connect("mbp", "abcdefgh", { cols: 80, rows: 24 }, null, FakeWS as unknown as typeof WebSocket);
    FakeWS.last!.open();
    FakeWS.last!.onclose?.({ code: 4001 });
    expect(ev).toEqual([["drop", "셸 화면을 여는 표가 맞지 않습니다"]]);
  });
});
