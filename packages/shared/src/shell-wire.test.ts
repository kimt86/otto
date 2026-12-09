import { describe, expect, it } from "vitest";
import {
  ClientCmd,
  decodeClient,
  decodeRelayShell,
  decodeServer,
  encodeEvent,
  encodeInput,
  encodeOutput,
  encodePause,
  encodeRelayShell,
  encodeResize,
  encodeResume,
  FLOW,
  FlowControl,
} from "./shell-wire.ts";

const te = new TextEncoder();
const td = new TextDecoder();

describe("셸 프레임(ttyd 식 첫 바이트 명령)", () => {
  it("입력: '0' + UTF-8 그대로 — 한글·제어 문자 포함", () => {
    const f = encodeInput("ls 한글\x1b[A\r");
    expect(f[0]).toBe(ClientCmd.input);
    expect(String.fromCharCode(f[0]!)).toBe("0");
    const d = decodeClient(f);
    expect(d?.t === "input" && td.decode(d.data)).toBe("ls 한글\x1b[A\r");
    // 버퍼를 글자 수×3 잡고 잘라 낸 것이라 꼬리에 빈 바이트가 없다
    expect(f.length).toBe(1 + te.encode("ls 한글\x1b[A\r").length);
  });

  it("크기·멈춤·다시: ttyd 와 같은 글자 '1' '2' '3'", () => {
    expect(decodeClient(encodeResize(120, 40))).toEqual({ t: "resize", cols: 120, rows: 40 });
    expect(String.fromCharCode(encodeResize(1, 1)[0]!)).toBe("1");
    expect([...encodePause()]).toEqual(["2".charCodeAt(0)]);
    expect([...encodeResume()]).toEqual(["3".charCodeAt(0)]);
    expect(decodeClient(encodePause())).toEqual({ t: "pause" });
    expect(decodeClient(encodeResume())).toEqual({ t: "resume" });
  });

  it("모르는·깨진 프레임은 null", () => {
    expect(decodeClient(new Uint8Array())).toBeNull();
    expect(decodeClient(Uint8Array.of(0x39, 1, 2))).toBeNull();
    expect(decodeClient(Uint8Array.of(ClientCmd.input))).toBeNull();
    expect(decodeClient(Uint8Array.of(ClientCmd.resize, 0x7b))).toBeNull();
    expect(decodeClient(Uint8Array.from([ClientCmd.resize, ...te.encode('{"cols":1.5,"rows":2}')]))).toBeNull();
    expect(decodeServer(Uint8Array.of(0x39))).toBeNull();
  });

  it("출력은 바이트 그대로 한 번만 감싼다(JSON·base64 없음), 다시 그리기·알림도", () => {
    const bytes = te.encode("\x1b[1m굵게\x1b[0m");
    const f = encodeOutput(bytes);
    expect(f.length).toBe(bytes.length + 1);
    expect(decodeServer(f)).toEqual({ t: "output", data: bytes });
    expect(decodeServer(encodeOutput(bytes, true))?.t).toBe("replay");
    expect(decodeServer(encodeEvent({ t: "ready", shellId: "abcdefgh", created: true }))).toEqual({ t: "event", event: { t: "ready", shellId: "abcdefgh", created: true } });
  });

  it("relay → core: [종류][ID 길이][ID][바이트]. 틀린 ID 는 null", () => {
    const f = encodeRelayShell("sh_abcdefgh", te.encode("하나"), false);
    expect(decodeRelayShell(f)).toEqual({ shellId: "sh_abcdefgh", data: te.encode("하나"), replay: false });
    expect(decodeRelayShell(encodeRelayShell("sh_abcdefgh", new Uint8Array(), true))).toEqual({ shellId: "sh_abcdefgh", data: new Uint8Array(), replay: true });
    expect(decodeRelayShell(encodeRelayShell("../x", te.encode("a"), false))).toBeNull();
    expect(decodeRelayShell(Uint8Array.of(9, 0))).toBeNull();
    expect(decodeRelayShell(Uint8Array.of(1, 50, 65))).toBeNull();
  });
});

describe("흐름 제어(ttyd writeData)", () => {
  function setup(o: { limit: number; highWater: number; lowWater: number } = FLOW) {
    const done: (() => void)[] = [];
    const writes: number[] = [];
    const sent: string[] = [];
    const fc = new FlowControl(
      (d, cb) => {
        writes.push(d.length);
        if (cb) done.push(cb);
      },
      (c) => sent.push(c),
      o,
    );
    return { fc, done, writes, sent };
  }

  it("limit 까지는 콜백 없이 쓰고, 넘을 때마다 콜백을 하나 건다", () => {
    const t = setup({ limit: 10, highWater: 2, lowWater: 1 });
    t.fc.push(new Uint8Array(6));
    t.fc.push(new Uint8Array(4));
    expect(t.done).toHaveLength(0);
    t.fc.push(new Uint8Array(1));
    expect(t.done).toHaveLength(1);
    expect(t.writes).toEqual([6, 4, 1]);
  });

  it("걸린 콜백이 highWater 를 넘으면 PAUSE 한 번, lowWater 아래로 내려오면 RESUME 한 번", () => {
    const t = setup({ limit: 0, highWater: 2, lowWater: 1 });
    for (let i = 0; i < 5; i++) t.fc.push(new Uint8Array(1));
    expect(t.sent).toEqual(["pause"]);
    expect(t.fc.isPaused).toBe(true);
    t.done.shift()!();
    t.done.shift()!();
    t.done.shift()!();
    expect(t.sent).toEqual(["pause"]); // 아직 2개 남음
    t.done.shift()!();
    expect(t.sent).toEqual(["pause"]); // 1개 — lowWater 아래가 아님
    t.done.shift()!();
    expect(t.sent).toEqual(["pause", "resume"]);
    expect(t.fc.pendingCallbacks).toBe(0);
  });

  it("ttyd 기본값: 100000 바이트마다 콜백, 10 넘으면 멈춤", () => {
    const t = setup();
    for (let i = 0; i < 11; i++) t.fc.push(new Uint8Array(100_001));
    expect(t.sent).toEqual(["pause"]);
    expect(t.fc.pendingCallbacks).toBe(11);
  });

  it("reset 뒤에는 멈춤 없이 새로", () => {
    const t = setup({ limit: 0, highWater: 0, lowWater: 0 });
    t.fc.push(new Uint8Array(1));
    expect(t.fc.isPaused).toBe(true);
    t.fc.reset();
    expect(t.fc.isPaused).toBe(false);
    t.done.shift()!(); // 지난 콜백이 늦게 와도 음수가 되지 않는다
    expect(t.fc.pendingCallbacks).toBe(0);
  });
});
