// G1-7: 뒤 작업을 켠 채 「실제 MODULES 전체」를 한 프로세스에서 올리고 내리는 길(바꿔치기 날 launchd 가 처음 밟는 길)의 시험.
// core.test.ts 의 「켜져 있으면 background 가 불린다」 시험은 가짜 모듈 둘로 본다. 여기는 실제 모듈 전부를 등록 순서대로
// setup → routes → 리스너 → attach → background 까지 올리고, 리듬 스케줄러 tick 한 번 뒤 stop 한다.
// 바깥은 전부 끈다: 포트는 28800~28809 칸만, 데이터는 임시 폴더, 비밀은 memory, Aside·opencode·whisper/qwen·소리 분류·yt-dlp·ffmpeg 는
// env 로 끄거나 없는 경로로 돌리고, 하위 프로세스(child_process)·바깥 fetch 는 기록해 0건임을 본다.
import { mkdirSync, mkdtempSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// 하위 프로세스 부름 기록: 실제 구현에 그대로 넘기되(없는 경로라 ENOENT), 무엇을 부르려 했는지 남긴다.
const spawned: string[] = [];
vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  const rec = (name: string, fn: unknown) =>
    ((...a: unknown[]) => {
      spawned.push(`${name} ${String(a[0])}`);
      return (fn as (...x: unknown[]) => unknown)(...a);
    }) as never;
  return { ...real, spawn: rec("spawn", real.spawn), execFile: rec("execFile", real.execFile), execFileSync: rec("execFileSync", real.execFileSync), execSync: rec("execSync", real.execSync), exec: rec("exec", real.exec), fork: rec("fork", real.fork) };
});

import { startCore, type RunningCore } from "./core.ts";
import { MODULES } from "./modules/index.ts";

/** 이 시험이 쓰는 포트 칸(28800~28809). web·machine·relay + 가짜 opencode 주소(아무도 안 듣는 포트) */
const PORTS = { web: 28800, machine: 28801, relay: 28802, opencode: 28803 };

const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    s.once("connect", () => (s.destroy(), resolve(true)));
    s.once("error", () => resolve(false));
  });

/** 지금 살아 있는 핸들 종류별 수(타이머·소켓·자식 프로세스·서버) */
function handles(): Record<string, number> {
  const m: Record<string, number> = {};
  for (const r of process.getActiveResourcesInfo()) m[r] = (m[r] ?? 0) + 1;
  return m;
}

/** setInterval·setTimeout 을 감싸 「만들었고 아직 안 치운(안 울린)」 것의 목록을 만든다(unref 여부와 상관없이) */
function trackTimers() {
  const live = new Map<unknown, string>();
  const { setInterval: si, setTimeout: st, clearInterval: ci, clearTimeout: ct } = globalThis;
  const where = () => (new Error().stack ?? "").split("\n").slice(3, 5).join(" <- ").replace(/\s+/g, " ");
  globalThis.setInterval = ((fn: (...a: unknown[]) => void, ms?: number, ...a: unknown[]) => {
    const t = si(fn, ms, ...a);
    live.set(t, `interval ${ms}ms ${where()}`);
    return t;
  }) as typeof setInterval;
  globalThis.setTimeout = ((fn: (...a: unknown[]) => void, ms?: number, ...a: unknown[]) => {
    const t: unknown = st((...x: unknown[]) => {
      live.delete(t);
      fn(...x);
    }, ms, ...a);
    const w = where();
    // 시험 자신의 fetch(undici 내부 타이머)는 세지 않는다
    if (!w.includes("undici")) live.set(t, `timeout ${ms}ms ${w}`);
    return t;
  }) as typeof setTimeout;
  globalThis.clearInterval = ((t: never) => (live.delete(t), ci(t))) as typeof clearInterval;
  globalThis.clearTimeout = ((t: never) => (live.delete(t), ct(t))) as typeof clearTimeout;
  return {
    live,
    restore() {
      Object.assign(globalThis, { setInterval: si, setTimeout: st, clearInterval: ci, clearTimeout: ct });
    },
  };
}

describe("뒤 작업을 켠 실제 모듈 전체", () => {
  let dir: string;
  let running: RunningCore | null = null;
  let fetched: string[];
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "otto-bg-"));
    spawned.length = 0;
    fetched = [];
    const none = path.join(dir, "none"); // 없는 경로
    const env: Record<string, string> = {
      OTTO_DATA_DIR: path.join(dir, "data"),
      OTTO_WEB_PORT: String(PORTS.web),
      OTTO_MACHINE_PORT: String(PORTS.machine),
      OTTO_RELAY_PORT: String(PORTS.relay),
      OTTO_SECRETS: "memory",
      OTTO_TEST_MODE: "1",
      OTTO_ACCESS: "off",
      OTTO_BACKGROUND: "on",
      // Aside·opencode(진짜 4096 이 아니라 시험 포트 — 아무도 안 들음)·받아쓰기 서버·소리 분류·영상·미리보기
      OTTO_ASIDE_BIN: "off",
      OTTO_OPENCODE_URL: `http://127.0.0.1:${PORTS.opencode}`,
      OTTO_OPENCODE_PASSWORD: "test-only",
      OTTO_CLAUDE_PROJECTS: path.join(dir, "claude-projects"),
      OTTO_WHISPER_BIN: path.join(none, "whisper-server"),
      OTTO_QWEN_PYTHON: path.join(none, "python"),
      OTTO_G2_SOUND: "off",
      OTTO_VIDEO_BLOG_DIR: path.join(dir, "video-blog"),
      OTTO_FFMPEG: path.join(none, "ffmpeg"),
      OTTO_FFPROBE: path.join(none, "ffprobe"),
      OTTO_KAKAO_REST_KEY: "",
      OTTO_AUDD_API_TOKEN: "",
      OTTO_SONIOX_API_KEY: "",
      CLAUDE_CODE_OAUTH_TOKEN: "",
    };
    // 모듈 몇 개(videos·drafts·g2·retention)는 core 가 env 를 안 넘기고 process.env 를 읽는다
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    mkdirSync(path.join(dir, "video-blog"), { recursive: true });
    // 바깥 fetch 차단: 127.0.0.1 시험 포트(288xx)만 통과, 나머지는 기록하고 거절
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = String(input instanceof Request ? input.url : input);
      fetched.push(u);
      if (!/^http:\/\/127\.0\.0\.1:288\d\d(\/|$)/.test(u)) throw new Error(`시험: 바깥 호출 차단 ${u}`);
      return realFetch(input, init);
    }) as typeof fetch;
  });

  afterEach(async () => {
    await running?.stop();
    running = null;
    globalThis.fetch = realFetch;
    vi.unstubAllEnvs();
  });

  it("startCore → 리듬 스케줄러 tick → stop 이 던지지 않고, 핸들·리스너·자식 프로세스가 남지 않는다", async () => {
    for (const p of Object.values(PORTS)) expect(await listening(p), `시험 포트 ${p} 가 비어 있어야 한다`).toBe(false);
    const before = handles();
    const timers = trackTimers();
    const logs: string[] = [];
    running = await startCore({ env: process.env, modules: MODULES, log: (m) => logs.push(m) });
    const c = running;
    expect(c.cfg.background).toBe(true);
    expect(c.ports).toEqual({ web: PORTS.web, machine: PORTS.machine, relay: PORTS.relay });
    expect(logs.join("\n")).not.toMatch(/OTTO_BACKGROUND=off/);

    // /api/status: background true · 등록된 모듈 이름 전부(순서대로)
    const status = (await (await realFetch(`http://127.0.0.1:${c.ports.web}/api/status`)).json()) as { background: boolean; modules: string[] };
    expect(status.background).toBe(true);
    expect(status.modules).toEqual(MODULES.map((m) => m.name));
    expect(new Set(status.modules).size).toBe(MODULES.length);

    // 리듬 스케줄러 tick 한 번(background 안에서도 한 번 불렸다 — 여기서 한 번 더, 던지지 않고 끝나야 한다)
    const rhythm = c.ctx.services.get("rhythm");
    expect(rhythm).toBeDefined();
    await expect(rhythm!.scheduler.tick()).resolves.not.toThrow();
    // 떠 있는 동안에는 핸들이 실제로 늘어 있다(아래 「남지 않음」 검사가 빈 검사가 아님을 보인다): 리스너 3개 + 뒤 작업 타이머
    expect(handles().TCPServerWrap ?? 0).toBeGreaterThanOrEqual((before.TCPServerWrap ?? 0) + 3);
    // unref 한 타이머는 getActiveResourcesInfo 에 안 잡히므로, 전역 타이머 함수를 감싸 만든 것·치운 것을 직접 센다
    expect(timers.live.size).toBeGreaterThan(5);

    await c.stop();
    running = null;
    timers.restore();
    // 이 core 가 만든 setInterval·아직 안 울린 setTimeout 이 stop 뒤에 하나도 안 남았다
    expect(timers.live.size, `stop 뒤에도 남은 타이머: ${[...timers.live.values()].join(" | ")}`).toBe(0);

    // 리스너가 닫혔다
    for (const p of [PORTS.web, PORTS.machine, PORTS.relay]) expect(await listening(p)).toBe(false);
    // 이 시험이 연 핸들이 안 남았다(소켓·서버·자식 프로세스·타이머). 타이머는 unref 여도 세어진다
    await new Promise((r) => setTimeout(r, 50));
    const after = handles();
    const leaked = Object.fromEntries(Object.entries(after).filter(([k, n]) => n > (before[k] ?? 0)).map(([k, n]) => [k, n - (before[k] ?? 0)]));
    expect(leaked).toEqual({});

    // 바깥 0건: 하위 프로세스는 전부 이 시험 폴더의 없는 경로뿐, fetch 는 시험 포트뿐
    const outside = spawned.filter((s) => !s.includes(dir));
    expect(outside, `시험 폴더 밖 실행 시도: ${outside.join(" | ")}`).toEqual([]);
    expect(fetched.filter((u) => !u.startsWith("http://127.0.0.1:288"))).toEqual([]);
  });
});
