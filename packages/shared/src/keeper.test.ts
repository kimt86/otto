import { describe, expect, it } from "vitest";
import {
  encodeInputFrame,
  encodeJson,
  encodeOutputFrame,
  FrameDecoder,
  isKeeperPane,
  KEEPER_MAX_FRAME,
  KeeperEvent,
  KeeperFrameError,
  keeperIdOf,
  KeeperRequest,
  paneOf,
  type KeeperFrame,
} from "./keeper.ts";

const cat = (...a: Uint8Array[]) => new Uint8Array(Buffer.concat(a));
const text = (b: Uint8Array) => Buffer.from(b).toString("utf8");
const plain = (f: KeeperFrame) => (f.kind === "json" ? f : { ...f, data: text(f.data) });

describe("칸 이름", () => {
  it("relay hook 의 PANE_RE 를 지나고 herdr 칸과 갈린다", () => {
    expect(paneOf("abc123xyz0")).toBe("wkabc123xyz0:p1");
    expect(/^w[0-9A-Za-z]+:p[0-9A-Za-z]+$/.test(paneOf("abc123xyz0"))).toBe(true);
    expect(keeperIdOf("wkabc123xyz0:p1")).toBe("abc123xyz0");
    expect(keeperIdOf("abc123xyz0")).toBe("abc123xyz0");
    expect(isKeeperPane("w2X:p7")).toBe(false);
    expect(keeperIdOf("w2X:p7")).toBeNull();
    expect(keeperIdOf("../../etc")).toBeNull();
  });
});

describe("프레임", () => {
  const stream = cat(encodeJson({ id: 1, op: "list", 글: "한글🙂" }), encodeOutputFrame("abcdef", 2 ** 40 + 7, Buffer.from("출력👩‍💻\x1b[0m")), encodeInputFrame("abcdef", "입력"), encodeOutputFrame("abcdef", 0, new Uint8Array()));
  const want = [
    { kind: "json", value: { id: 1, op: "list", 글: "한글🙂" } },
    { kind: "output", session: "abcdef", seq: 2 ** 40 + 7, data: "출력👩‍💻\x1b[0m" },
    { kind: "input", session: "abcdef", data: "입력" },
    { kind: "output", session: "abcdef", seq: 0, data: "" },
  ];

  it("어떤 크기로 조각나도 같은 프레임이 나온다", () => {
    for (let size = 1; size <= stream.length; size++) {
      const d = new FrameDecoder();
      const got: unknown[] = [];
      for (let i = 0; i < stream.length; i += size) for (const f of d.push(stream.subarray(i, i + size))) got.push(plain(f));
      expect(got).toEqual(want);
      expect(d.buffered).toBe(0);
    }
  });

  it("8MB 를 넘으면 보내지도 받지도 않는다(받는 쪽은 머리만 보고 거절)", () => {
    expect(() => encodeOutputFrame("abcdef", 0, new Uint8Array(KEEPER_MAX_FRAME))).toThrow(KeeperFrameError);
    const head = new Uint8Array(4);
    new DataView(head.buffer).setUint32(0, KEEPER_MAX_FRAME + 1);
    expect(() => [...new FrameDecoder().push(head)]).toThrow(KeeperFrameError);
    const big = encodeOutputFrame("abcdef", 0, new Uint8Array(KEEPER_MAX_FRAME - 16));
    expect(big.length).toBe(KEEPER_MAX_FRAME + 4);
    expect([...new FrameDecoder().push(big)]).toHaveLength(1);
  });

  it("깨진 프레임은 던지고, 그 뒤로는 쓰지 못한다", () => {
    const broken: [string, number[]][] = [
      ["길이 0", [0, 0, 0, 0]],
      ["모르는 종류", [0, 0, 0, 1, 9]],
      ["깨진 JSON", [0, 0, 0, 2, 0, 0x7b]],
      ["깨진 UTF-8", [0, 0, 0, 4, 0, 0x22, 0xff, 0x22]],
      ["빈 id", [0, 0, 0, 2, 2, 0]],
      ["id 가 프레임보다 긺", [0, 0, 0, 3, 2, 9, 0x61]],
      ["seq 가 모자람", [0, 0, 0, 5, 1, 1, 0x61, 0, 0]],
      ["seq 가 너무 큼", [0, 0, 0, 11, 1, 1, 0x61, 255, 255, 255, 255, 255, 255, 255, 255]],
    ];
    for (const [name, bytes] of broken) {
      const d = new FrameDecoder();
      expect(() => [...d.push(Uint8Array.from(bytes))], name).toThrow(KeeperFrameError);
      expect(() => [...d.push(encodeJson(1))], name).toThrow(KeeperFrameError);
    }
  });

  it("깨진 프레임 앞의 멀쩡한 프레임은 나온다", () => {
    const got: KeeperFrame[] = [];
    expect(() => {
      for (const f of new FrameDecoder().push(cat(encodeJson({ a: 1 }), Uint8Array.of(0, 0, 0, 1, 7)))) got.push(f);
    }).toThrow(KeeperFrameError);
    expect(got).toHaveLength(1);
  });
});

describe("요청·소식 검사", () => {
  const ok = (v: unknown) => KeeperRequest.safeParse(v).success;
  it("바른 요청", () => {
    expect(ok({ id: 1, op: "hello", proto: 1, client: "t" })).toBe(true);
    expect(ok({ id: 1, op: "create", cwd: "/", cols: 80, rows: 24, argv: ["cat"], env: { A: "1" }, meta: { a: { b: 1 } } })).toBe(true);
    expect(ok({ id: 1, op: "attach", session: "wkabcdef:p1", cols: 80, rows: 24, view: true })).toBe(true);
    expect(ok({ id: 1, op: "text", session: "abcdef", text: "a\nb", paste: "required", enter: true })).toBe(true);
    expect(ok({ id: 1, op: "create", cwd: "/", cols: 80, rows: 24, key: "claude:1", minCols: 80 })).toBe(true);
  });
  it("틀린 요청", () => {
    expect(ok({ id: 1, op: "nope" })).toBe(false);
    expect(ok({ id: 1, op: "text", session: "abcdef", text: "a", paste: "maybe" })).toBe(false);
    expect(ok({ id: 1, op: "create", cwd: "/", cols: 0, rows: 24 })).toBe(false);
    expect(ok({ id: 1, op: "create", cwd: "/", cols: 80, rows: 24, command: "a\nb" })).toBe(false);
    expect(ok({ id: 1, op: "set", session: "abcdef", resume: "claude\r" })).toBe(false);
    expect(ok({ id: 1, op: "create", cwd: "/", cols: 80, rows: 24, env: { "A=B": "1" } })).toBe(false);
    expect(ok({ id: 1, op: "kill", session: "w2X:p7" })).toBe(false);
  });
  it("소식은 모르는 열쇠가 더 있어도 읽는다(새 판과 섞여도)", () => {
    expect(KeeperEvent.safeParse({ ev: "bell", session: "abcdef", more: 1 }).success).toBe(true);
  });

  it("끝남의 closed 는 있어도 없어도 된다(옛 지킴이는 싣지 않는다)", () => {
    const e = { ev: "exited", session: "abcdef1234", at: 1, code: 1, signal: null };
    expect(KeeperEvent.parse(e)).toEqual(e);
    expect(KeeperEvent.parse({ ...e, closed: true })).toEqual({ ...e, closed: true });
  });
});
