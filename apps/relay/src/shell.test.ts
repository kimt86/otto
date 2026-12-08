import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import os from "node:os";
import { ShellHost, shellEnv, startDir, type PtyLike, type SpawnPty } from "./shell.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

class FakePty implements PtyLike {
  readonly pid = 1;
  written: string[] = [];
  sizes: [number, number][] = [];
  killed: string | undefined;
  private dataCb: ((d: string) => void) | undefined;
  private exitCb: ((e: { exitCode: number; signal?: number }) => void) | undefined;
  onData(cb: (d: string) => void) {
    this.dataCb = cb;
    return { dispose: () => (this.dataCb = undefined) };
  }
  onExit(cb: (e: { exitCode: number; signal?: number }) => void) {
    this.exitCb = cb;
    return { dispose: () => (this.exitCb = undefined) };
  }
  write(d: string) {
    this.written.push(d);
  }
  resize(c: number, r: number) {
    this.sizes.push([c, r]);
  }
  kill(sig?: string) {
    this.killed = sig ?? "SIGTERM";
  }
  emit(d: string) {
    this.dataCb?.(d);
  }
  exit(code: number) {
    this.exitCb?.({ exitCode: code });
  }
}

function setup(opts = {}) {
  const ptys: FakePty[] = [];
  const spawned: { cols: number; rows: number; cwd: string; env: Record<string, string> }[] = [];
  const spawn: SpawnPty = (o) => {
    spawned.push(o);
    const p = new FakePty();
    ptys.push(p);
    return p;
  };
  const out: [string, string, unknown][] = [];
  const host = new ShellHost(spawn, { output: (id, d, replay) => out.push(["out", id, { d, replay }]), exit: (id, code, reason) => out.push(["exit", id, { code, reason }]) }, opts);
  return { host, ptys, spawned, out };
}

describe("모모 전용 셸 (relay)", () => {
  it("열면 웹 화면 크기로 띄우고, 출력은 잠깐 모아 보내고, 입력·크기 바꾸기는 셸로", async () => {
    const t = setup();
    t.host.open("sh-1", 46, 30);
    expect(t.spawned[0]).toMatchObject({ cols: 46, rows: 30 });
    t.ptys[0]!.emit("tkuser ~ % ");
    t.ptys[0]!.emit("ls\r\n");
    await vi.advanceTimersByTimeAsync(20);
    expect(t.out).toEqual([["out", "sh-1", { d: "tkuser ~ % ls\r\n", replay: false }]]);
    expect(t.host.input("sh-1", "pwd\r")).toBe(true);
    expect(t.ptys[0]!.written).toEqual(["pwd\r"]);
    t.host.resize("sh-1", 120, 40);
    t.host.resize("sh-1", 120, 40);
    expect(t.ptys[0]!.sizes).toEqual([[120, 40]]);
    expect(t.host.input("없음", "x")).toBe(false);
  });

  it("웹이 떠나도 셸은 남고, 다시 열면 지난 출력을 한 번에 보낸다. 아무도 안 보면 시간이 지나 끝낸다", async () => {
    const t = setup({ idleMs: 60_000 });
    t.host.open("sh-1", 80, 24);
    t.ptys[0]!.emit("첫 출력\r\n");
    await vi.advanceTimersByTimeAsync(20);
    t.host.detach("sh-1");
    t.ptys[0]!.emit("안 볼 때 나온 출력\r\n");
    await vi.advanceTimersByTimeAsync(20);
    expect(t.out).toHaveLength(1);
    t.host.open("sh-1", 50, 20);
    expect(t.spawned).toHaveLength(1);
    expect(t.out.at(-1)).toEqual(["out", "sh-1", { d: "첫 출력\r\n안 볼 때 나온 출력\r\n", replay: true }]);
    expect(t.ptys[0]!.sizes).toEqual([[50, 20]]);
    t.host.detach("sh-1");
    await vi.advanceTimersByTimeAsync(59_000);
    expect(t.host.size).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(t.host.size).toBe(0);
    expect(t.ptys[0]!.killed).toBe("SIGHUP");
    expect(t.out.at(-1)).toMatchObject(["exit", "sh-1", { reason: expect.stringContaining("오래") }]);
  });

  it("셸이 스스로 끝나면(exit) 알리고 목록에서 뺀다. 개수 한도를 넘으면 띄우지 않는다", async () => {
    const t = setup({ max: 2 });
    t.host.open("sh-1", 80, 24);
    t.host.open("sh-2", 80, 24);
    t.host.open("sh-3", 80, 24);
    expect(t.spawned).toHaveLength(2);
    expect(t.out).toContainEqual(["exit", "sh-3", { code: null, reason: expect.stringContaining("2개") }]);
    t.ptys[0]!.exit(0);
    expect(t.host.list().map((s) => s.shellId)).toEqual(["sh-2"]);
    expect(t.out).toContainEqual(["exit", "sh-1", { code: 0, reason: expect.stringContaining("코드 0") }]);
  });

  it("셸 환경에는 relay 토큰 같은 비밀값을 넘기지 않는다", () => {
    const env = shellEnv({ PATH: "/usr/bin", HOME: "/Users/a", OTTO_RELAY_TOKEN: "secret", OTTO_RELAY_DIR: "/x", MOMO_RELAY_TOKEN: "old", GITHUB_TOKEN: "x", OPENAI_API_KEY: "y", LANG: undefined });
    expect(env).toMatchObject({ PATH: "/usr/bin", HOME: "/Users/a", TERM: "xterm-256color", LANG: "ko_KR.UTF-8", OTTO_WEB_SHELL: "1" });
    expect(Object.keys(env)).not.toContain("OTTO_RELAY_TOKEN");
    expect(Object.keys(env)).not.toContain("OTTO_RELAY_DIR");
    expect(Object.keys(env)).not.toContain("MOMO_RELAY_TOKEN");
    expect(Object.keys(env)).not.toContain("GITHUB_TOKEN");
    expect(Object.keys(env)).not.toContain("OPENAI_API_KEY");
  });

  it("시작 폴더: 있는 폴더면 거기서, 없거나 상대 경로면 홈에서", () => {
    const t = setup();
    t.host.open("sh-1", 80, 24, os.tmpdir());
    expect(t.spawned[0]!.cwd).toBe(os.tmpdir());
    expect(startDir("/없는/폴더")).toBe(os.homedir());
    expect(startDir("상대/경로")).toBe(os.homedir());
    expect(startDir(undefined)).toBe(os.homedir());
  });

  it("크기는 말이 되는 범위로 자른다", () => {
    const t = setup();
    t.host.open("sh-1", 2, 9999);
    expect(t.spawned[0]).toMatchObject({ cols: 10, rows: 200 });
  });
});
