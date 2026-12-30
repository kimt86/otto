// OTTO 로 옮기며 더한 relay 시험(U07): 기본 설정(~/.otto-relay·8802·8810), 버퍼 재전송, 세션 닫기는 /exit, 셸 spawn-helper 권한.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HookEvent } from "@otto/shared";
import { EventBuffer } from "./buffer.ts";
import { DEFAULTS, loadRelayConfig, relayDirFor } from "./config.ts";
import { CoreLink } from "./core-link.ts";
import { SessionCloser, type ExitHerdr } from "./close-session.ts";
import type { PaneInfo } from "./terminal.ts";
import { TEE_COMMAND, teeCommand, teeScript } from "./statusline-tee.ts";

const dirs: string[] = [];
const tmp = (p = "otto-u07-") => {
  const d = mkdtempSync(path.join(os.tmpdir(), p));
  dirs.push(d);
  return d;
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("기본 설정", () => {
  it("relay 폴더는 <HOME>/.otto-relay, OTTO_RELAY_DIR 로 바꾼다", () => {
    expect(relayDirFor({}, "/Users/u")).toBe("/Users/u/.otto-relay");
    expect(relayDirFor({ OTTO_RELAY_DIR: "/tmp/x" }, "/Users/u")).toBe("/tmp/x");
    // 모모 이름은 보지 않는다
    expect(relayDirFor({ MOMO_RELAY_DIR: "/tmp/m" }, "/Users/u")).toBe("/Users/u/.otto-relay");
  });

  it("모듈을 새로 읽으면 RELAY_DIR 이 환경 변수의 임시 폴더를 따른다", async () => {
    const d = tmp();
    vi.stubEnv("OTTO_RELAY_DIR", d);
    vi.resetModules();
    const fresh = await import("./config.ts");
    expect(fresh.RELAY_DIR).toBe(d);
    writeFileSync(path.join(d, "config.json"), JSON.stringify({ host: "mbp", ...fresh.DEFAULTS }));
    expect(fresh.loadRelayConfig()).toMatchObject({ dir: d, host: "mbp", hookPort: 8810, coreUrl: "ws://127.0.0.1:8802/relay" });
  });

  it("hook 은 8810, core 는 relay 리스너 8802 — 모모(8790·8782)와 안 겹친다", () => {
    expect(DEFAULTS.hookPort).toBe(8810);
    expect(DEFAULTS.coreUrl).toBe("ws://127.0.0.1:8802/relay");
    expect(DEFAULTS.hookPort).not.toBe(8790);
    const d = tmp();
    writeFileSync(path.join(d, "config.json"), JSON.stringify({ host: "mbp", ...DEFAULTS }));
    expect(loadRelayConfig(d).hookPort).toBe(8810);
  });

  it("상태줄 중계 명령: 기본 폴더면 ~/.otto-relay, 다른 폴더면 절대 경로. 스크립트는 그 폴더에만 쓴다", () => {
    expect(TEE_COMMAND).toBe("bash ~/.otto-relay/statusline-tee.sh");
    expect(teeCommand("/h/.otto-relay", "/h")).toBe(TEE_COMMAND);
    expect(teeCommand("/t/relay", "/h")).toBe("bash '/t/relay/statusline-tee.sh'");
    const s = teeScript("/t/relay");
    expect(s).toContain("'/t/relay/statusline'");
    expect(s).not.toMatch(/momo/);
  });
});

describe("이벤트 버퍼 + core 연결: ack 전까지 남고 다시 연결하면 다시 보낸다", () => {
  class FakeWS extends EventTarget {
    static all: FakeWS[] = [];
    readyState = 1;
    sent: { t: string; seq?: number }[] = [];
    constructor(_url: string) {
      super();
      FakeWS.all.push(this);
      queueMicrotask(() => this.dispatchEvent(new Event("open")));
    }
    send(s: string) {
      this.sent.push(JSON.parse(s));
    }
    close() {}
    receive(m: unknown) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(m) }));
    }
    drop() {
      this.readyState = 3;
      this.dispatchEvent(Object.assign(new Event("close"), { code: 1006, reason: "" }));
    }
  }
  const ev = (n: number): HookEvent => ({ hook: "UserPromptSubmit", sessionId: "s1", pane: null, cwd: "/p", prompt: `요청 ${n}` });
  const noop = () => {};

  it("보냈지만 ack 안 된 이벤트는 파일에 남고, 끊겼다 다시 붙으면 core 의 lastSeq 다음부터 다시 보낸다", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    FakeWS.all = [];
    const dir = tmp();
    const buffer = new EventBuffer(dir);
    for (let i = 1; i <= 3; i++) buffer.append(`2026-12-08T00:00:0${i}.000Z`, ev(i));
    const link = new CoreLink({
      url: "ws://127.0.0.1:8802/relay",
      host: "mbp",
      token: "t".repeat(40),
      version: "0.0.0",
      buffer,
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      handlers: { onReady: noop, onDown: noop, onDecision: noop, onPrompt: noop, onInterrupt: noop, onWorktreeRemove: noop, onSessionExit: noop, onTranscript: noop, onShell: noop, onSession: noop, onTrust: noop, onStatusDoc: noop, onRefresh: noop, onLive: noop, onCommands: noop, onDocs: noop },
    });
    link.start();
    await Promise.resolve();
    const first = FakeWS.all[0]!;
    first.receive({ t: "welcome", lastSeq: 0 });
    expect(first.sent.filter((m) => m.t === "event").map((m) => m.seq)).toEqual([1, 2, 3]);
    first.receive({ t: "ack", seq: 1 });
    expect(buffer.size).toBe(2);
    // 파일에도 남아 있다(relay 가 다시 떠도 잃지 않음)
    expect(new EventBuffer(dir).after(0).map((e) => e.seq)).toEqual([2, 3]);

    first.drop();
    expect(FakeWS.all).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeWS.all).toHaveLength(2);
    const second = FakeWS.all[1]!;
    expect(second.sent[0]).toMatchObject({ t: "hello", epoch: buffer.epoch });
    second.receive({ t: "welcome", lastSeq: 1 });
    expect(second.sent.filter((m) => m.t === "event").map((m) => m.seq)).toEqual([2, 3]);
    second.receive({ t: "ack", seq: 3 });
    expect(buffer.size).toBe(0);
    link.stop();
  });
});

describe("세션 닫기는 pane.close 가 아니라 /exit", () => {
  const claude: PaneInfo = { agent: "claude", status: "idle", tabId: "w1:t5", workspaceId: "w1" };
  const shell: PaneInfo = { agent: null, status: "unknown", tabId: "w1:t5", workspaceId: "w1" };

  it("부른 herdr 메서드를 모두 적어 보면 첫 일은 /exit 입력이고, pane 을 닫는 메서드는 부르지 않는다", async () => {
    const infos = [claude, claude, shell];
    const called: string[] = [];
    const base: ExitHerdr & Record<string, unknown> = {
      paneInfo: async () => (infos.length > 1 ? infos.shift()! : infos[0]!),
      prompt: async () => {},
      paneProcesses: async () => ({ shellPid: 100, foreground: [100] }),
      tabPaneCount: async () => 1,
      workspaceTabCount: async () => 3,
      closeTab: async () => {},
      readVisible: async () => "❯ ",
      sendKeys: async () => {},
      closePane: async () => {},
    };
    const h = new Proxy(base, {
      get(t, k: string) {
        const v = t[k];
        return typeof v === "function" ? (...a: unknown[]) => (called.push(`${k} ${a.join(" ")}`.trim()), (v as (...x: unknown[]) => unknown)(...a)) : v;
      },
    });
    await new SessionCloser(h, { exitTimeoutMs: 60, pollMs: 5 }).exit("w1:p9");
    const actions = called.filter((c) => !/^(paneInfo|paneProcesses|tabPaneCount|workspaceTabCount|readVisible)/.test(c));
    expect(actions[0]).toBe("prompt w1:p9 /exit");
    expect(called.some((c) => c.startsWith("closePane"))).toBe(false);
  });

  it("close-session.ts 는 herdr pane.close 를 쓰지 않는다(프로세스를 바로 끝내므로 — 모모 NOTES 41행)", () => {
    const src = readFileSync(path.join(import.meta.dirname, "close-session.ts"), "utf8");
    expect(src).not.toMatch(/["']pane\.close["']/);
    expect(src).toMatch(/\/exit/);
  });
});

describe("node-pty spawn-helper 권한", () => {
  it("실행 권한 없이 풀린 spawn-helper 에 권한을 맞춘다(이미 있으면 그대로)", async () => {
    const { fixSpawnHelper } = await import("./shell.ts");
    const { chmodSync, mkdirSync, statSync } = await import("node:fs");
    const pkg = tmp("otto-pty-");
    const dir = path.join(pkg, "prebuilds", "darwin-arm64");
    mkdirSync(dir, { recursive: true });
    const helper = path.join(dir, "spawn-helper");
    writeFileSync(helper, "x");
    chmodSync(helper, 0o644);
    expect(fixSpawnHelper(pkg, "darwin", "arm64")).toEqual([helper]);
    expect(statSync(helper).mode & 0o111).not.toBe(0);
    expect(fixSpawnHelper(pkg, "darwin", "arm64")).toEqual([]);
  });

  it("설치된 node-pty 의 spawn-helper 도 nodePtySpawn 을 만들면 실행 가능해진다", async () => {
    const { nodePtySpawn } = await import("./shell.ts");
    const { createRequire } = await import("node:module");
    const { existsSync, statSync } = await import("node:fs");
    nodePtySpawn();
    const pkgDir = path.dirname(createRequire(import.meta.url).resolve("node-pty/package.json"));
    const helper = path.join(pkgDir, "prebuilds", `${process.platform}-${process.arch}`, "spawn-helper");
    if (existsSync(helper)) expect(statSync(helper).mode & 0o111).not.toBe(0);
  });
});
