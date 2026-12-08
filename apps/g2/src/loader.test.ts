import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { BAD_MAX, CODE_MS, KEYS, META_MS, ShellLoader, START_MS, parseRemote, type Build, type RemoteMeta } from "./loader.ts";

const sum = (s: string) => createHash("sha256").update(s).digest("hex");
const BUNDLED: Build = { version: "0.4.0", sha: "bund111", dirty: false, builtAt: "2026-11-04T05:00:00.000Z" };
const meta = (sha: string, builtAt: string, code: string, over: Partial<RemoteMeta> = {}): RemoteMeta => ({
  version: "0.4.1",
  sha,
  dirty: false,
  builtAt,
  sha256: sum(code),
  bytes: Buffer.byteLength(code),
  ...over,
});

interface Server {
  meta?: RemoteMeta | null;
  code?: string;
  status?: number;
  codeStatus?: number;
  throwMeta?: boolean;
}

function rig(opts: { store?: Record<string, string>; server?: Server; run?: (code: string) => void | Promise<void>; noSubtle?: boolean } = {}) {
  const store = new Map(Object.entries({ "momo.deviceId": "g2-dev", "momo.token": "tok", ...(opts.store ?? {}) }));
  const server = opts.server ?? {};
  const fetches: { url: string; headers: Record<string, string>; timeoutMs: number }[] = [];
  const ran: string[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  let clock = 0;
  let loader!: ShellLoader;
  loader = new ShellLoader("https://otto-api.test/", BUNDLED, {
    get: async (k) => store.get(k) ?? "",
    set: async (k, v) => void store.set(k, v),
    fetchText: async (url, headers, timeoutMs) => {
      fetches.push({ url, headers, timeoutMs });
      clock += 100;
      if (url.includes("remote.json")) {
        if (server.throwMeta) throw new Error("timeout 3000ms");
        if (server.status && server.status !== 200) return { status: server.status, text: "" };
        return { status: server.meta ? 200 : 404, text: server.meta ? JSON.stringify(server.meta) : "" };
      }
      return { status: server.codeStatus ?? 200, text: server.code ?? "" };
    },
    sha256: async (t) => (opts.noSubtle ? null : sum(t)),
    runCode: async (code) => {
      ran.push(`code:${code}`);
      await opts.run?.(code);
    },
    runBundled: async () => {
      ran.push("bundled");
    },
    setTimer: (fn, ms) => void timers.push({ fn, ms }),
    now: () => clock,
  });
  return { loader, store, fetches, ran, timers, flush: () => new Promise((r) => setTimeout(r, 0)) };
}

describe("ShellLoader — 껍데기 판 고르기(기준 K1~K5)", () => {
  it("K1 서버 판이 더 새것이면 받아서 돌고(src remote), 시작 신호 뒤에 저장", async () => {
    const code = "console.log('new')";
    const m = meta("new222", "2026-11-04T06:00:00.000Z", code);
    const r = rig({ server: { meta: m, code }, run: () => r.loader.started() });
    const res = await r.loader.run();
    await r.flush();
    expect(res.src).toBe("remote");
    expect(res.build.sha).toBe("new222");
    expect(r.ran).toEqual([`code:${code}`]);
    expect(r.store.get(KEYS.code)).toBe(code);
    expect(parseRemote(r.store.get(KEYS.meta)!)?.sha).toBe("new222");
    expect(r.store.get(KEYS.trying)).toBe("");
    // 인증 머리·기다림 한도
    expect(r.fetches[0]!.headers).toEqual({ authorization: "Bearer tok", "x-momo-device": "g2-dev" });
    expect(r.fetches[0]!.url).toMatch(/^https:\/\/otto-api\.test\/g2\/app\/remote\.json\?t=/);
    expect(r.fetches[0]!.timeoutMs).toBe(META_MS);
    expect(r.fetches[1]!.url).toBe("https://otto-api.test/g2/app/app.js?sha=new222");
    expect(r.fetches[1]!.timeoutMs).toBe(CODE_MS);
  });

  it("K1 시작 신호 전에는 저장하지 않는다(시도 중 표시만)", async () => {
    const code = "x";
    const r = rig({ server: { meta: meta("new222", "2026-11-04T06:00:00.000Z", code), code } });
    await r.loader.run();
    expect(r.store.get(KEYS.code) ?? "").toBe("");
    expect(r.store.get(KEYS.trying)).toBe("new222");
  });

  it("K2 서버가 안 되면(시간 넘김·404·401·500) 저장한 판(src cache)", async () => {
    const code = "cached()";
    const saved = meta("old111", "2026-11-04T05:30:00.000Z", code);
    for (const server of [{ throwMeta: true }, { meta: null }, { status: 401 }, { status: 500 }] as Server[]) {
      const r = rig({ store: { [KEYS.code]: code, [KEYS.meta]: JSON.stringify(saved) }, server });
      const res = await r.loader.run();
      expect(res.src).toBe("cache");
      expect(res.build.sha).toBe("old111");
      expect(r.ran).toEqual([`code:${code}`]);
    }
  });

  it("K2 저장한 판과 서버 판이 같으면 다시 받지 않는다", async () => {
    const code = "cached()";
    const saved = meta("old111", "2026-11-04T05:30:00.000Z", code);
    const r = rig({ store: { [KEYS.code]: code, [KEYS.meta]: JSON.stringify(saved) }, server: { meta: saved, code } });
    const res = await r.loader.run();
    expect(res.src).toBe("cache");
    expect(r.fetches.length).toBe(1);
  });

  it("K3 저장도 없고 서버도 안 되면 안에 든 판, 안에 든 판이 더 새것이어도 안에 든 판", async () => {
    const a = rig({ server: { throwMeta: true } });
    expect((await a.loader.run()).src).toBe("bundled");
    expect(a.ran).toEqual(["bundled"]);
    const code = "older()";
    const older = meta("old000", "2026-11-04T04:00:00.000Z", code);
    const b = rig({ store: { [KEYS.code]: code, [KEYS.meta]: JSON.stringify(older) }, server: { meta: older, code } });
    const res = await b.loader.run();
    expect(res.src).toBe("bundled");
    expect(res.build).toEqual(BUNDLED);
    expect(b.ran).toEqual(["bundled"]);
    expect(b.fetches.length).toBe(1); // 옛 서버 판은 받지 않음
  });

  it("K6 페어링 전(토큰 없음)이면 서버를 묻지 않는다", async () => {
    const r = rig({ store: { "momo.token": "" }, server: { meta: meta("n", "2026-11-05T00:00:00.000Z", "x"), code: "x" } });
    expect((await r.loader.run()).src).toBe("bundled");
    expect(r.fetches.length).toBe(0);
  });

  it("K4a 서버 판이 시작 전에 throw 하면 같은 켬에서 저장한 판으로, 그 sha 는 나쁨 — 다음에 다시 받지 않음", async () => {
    const good = "good()";
    const saved = meta("old111", "2026-11-04T05:30:00.000Z", good);
    const badCode = "bad()";
    const m = meta("new222", "2026-11-04T06:00:00.000Z", badCode);
    const r = rig({
      store: { [KEYS.code]: good, [KEYS.meta]: JSON.stringify(saved) },
      server: { meta: m, code: badCode },
      run: (c) => {
        if (c === badCode) throw new Error("SyntaxError");
        r.loader.started();
      },
    });
    const res = await r.loader.run();
    await r.flush();
    expect(res.src).toBe("cache");
    expect(r.ran).toEqual([`code:${badCode}`, `code:${good}`]);
    expect(JSON.parse(r.store.get(KEYS.bad)!)).toEqual(["new222"]);
    // 다음 켬: 나쁨이라 받지 않는다
    const r2 = rig({ store: Object.fromEntries(r.store), server: { meta: m, code: badCode }, run: () => r2.loader.started() });
    const res2 = await r2.loader.run();
    expect(res2.src).toBe("cache");
    expect(r2.fetches.length).toBe(1);
  });

  it("K4a 저장한 판이 없으면 throw 뒤 안에 든 판", async () => {
    const badCode = "bad()";
    const r = rig({ server: { meta: meta("new222", "2026-11-04T06:00:00.000Z", badCode), code: badCode }, run: () => { throw new Error("boom"); } });
    const res = await r.loader.run();
    expect(res.src).toBe("bundled");
    expect(r.ran).toEqual([`code:${badCode}`, "bundled"]);
  });

  it("K4a 시작한 뒤의 오류는 판을 바꾸지 않는다", async () => {
    const code = "c()";
    const r = rig({
      server: { meta: meta("new222", "2026-11-04T06:00:00.000Z", code), code },
      run: () => {
        r.loader.started();
        throw new Error("later");
      },
    });
    const res = await r.loader.run();
    expect(res.src).toBe("remote");
    expect(r.ran).toEqual([`code:${code}`]);
    expect(r.store.get(KEYS.bad) ?? "").toBe("");
  });

  it("K4b 지난 켬의 「시도 중」이 남아 있으면 나쁨 — 저장한 판이 그것이면 지우고 안에 든 판", async () => {
    const code = "hang()";
    const saved = meta("old111", "2026-11-04T05:30:00.000Z", code);
    const r = rig({ store: { [KEYS.code]: code, [KEYS.meta]: JSON.stringify(saved), [KEYS.trying]: "old111" }, server: { throwMeta: true } });
    const res = await r.loader.run();
    expect(res.src).toBe("bundled");
    expect(JSON.parse(r.store.get(KEYS.bad)!)).toEqual(["old111"]);
    expect(r.store.get(KEYS.meta)).toBe("");
  });

  it("K4b 시작 신호가 START_MS 안에 없으면 나쁨으로 적는다", async () => {
    const code = "slow()";
    const r = rig({ server: { meta: meta("new222", "2026-11-04T06:00:00.000Z", code), code } });
    await r.loader.run();
    expect(r.timers[0]!.ms).toBe(START_MS);
    r.timers[0]!.fn();
    await r.flush();
    expect(JSON.parse(r.store.get(KEYS.bad)!)).toEqual(["new222"]);
  });

  it("K4 나쁨은 BAD_MAX 개까지만 기억", async () => {
    const r = rig({ store: { [KEYS.bad]: JSON.stringify(["a", "b", "c", "d", "e"]), [KEYS.trying]: "f" }, server: { throwMeta: true } });
    await r.loader.run();
    expect(JSON.parse(r.store.get(KEYS.bad)!)).toEqual(["b", "c", "d", "e", "f"]);
    expect(BAD_MAX).toBe(5);
  });

  it("K5 받은 코드 sha256 이 다르면 쓰지도 저장하지도 않는다", async () => {
    const m = meta("new222", "2026-11-04T06:00:00.000Z", "real()");
    const r = rig({ server: { meta: m, code: "tampered()" }, run: () => r.loader.started() });
    const res = await r.loader.run();
    await r.flush();
    expect(res.src).toBe("bundled");
    expect(r.ran).toEqual(["bundled"]);
    expect(r.store.get(KEYS.code) ?? "").toBe("");
    expect(res.notes.join(" ")).toContain("mismatch");
  });

  it("K5 저장한 코드가 설명과 다르면(반쯤 쓴 저장) 버린다", async () => {
    const saved = meta("old111", "2026-11-04T05:30:00.000Z", "full()");
    const r = rig({ store: { [KEYS.code]: "ful", [KEYS.meta]: JSON.stringify(saved) }, server: { throwMeta: true } });
    expect((await r.loader.run()).src).toBe("bundled");
  });

  it("K5 sha256 을 못 재면 바이트 수로", async () => {
    const code = "한글()";
    const r = rig({ noSubtle: true, server: { meta: meta("new222", "2026-11-04T06:00:00.000Z", code), code } });
    expect((await r.loader.run()).src).toBe("remote");
    const r2 = rig({ noSubtle: true, server: { meta: meta("new222", "2026-11-04T06:00:00.000Z", code), code: "한글(" } });
    expect((await r2.loader.run()).src).toBe("bundled");
  });

  it("parseRemote: 칸이 모자라거나 sha256 이 이상하면 null", () => {
    expect(parseRemote("{}")).toBeNull();
    expect(parseRemote("not json")).toBeNull();
    expect(parseRemote(JSON.stringify({ ...meta("a", "t", "x"), sha256: "zz" }))).toBeNull();
    expect(parseRemote(JSON.stringify(meta("a", "t", "x")))?.sha).toBe("a");
  });
});
