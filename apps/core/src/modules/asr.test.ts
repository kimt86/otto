// 들은 것 받아쓰기 모듈(U11) 시험: 실제 core(포트 0·임시 데이터·메모리 비밀) + 가짜 spawn.
// - OTTO_BACKGROUND=off 면 whisper·qwen 을 띄우지 않고 소리 분류도 만들지 않는다(가짜 spawn 기록 0건)
// - 켜면 Qwen3 가 있으면 qwen 만(8808), 없으면 whisper 셋(8803·8805·8804)
// - POST /api/dictate: Soniox 키가 없으면 409, 있으면 한 번 쓰는 토큰
import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { startCore, type RunningCore } from "../core.ts";
import type { SoundScene } from "../g2/sound.ts";
import { MODULES } from "./index.ts";
import { createAsrModule, type AsrModuleOptions } from "./asr.ts";

const running: RunningCore[] = [];
afterEach(async () => {
  for (const c of running.splice(0)) await c.stop();
});

const tmp = (p: string) => mkdtempSync(path.join(tmpdir(), p));

function testEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return {
    OTTO_DATA_DIR: tmp("otto-asr-mod-"),
    OTTO_WEB_PORT: "0",
    OTTO_MACHINE_PORT: "0",
    OTTO_RELAY_PORT: "0",
    OTTO_SECRETS: "memory",
    OTTO_TEST_MODE: "1",
    OTTO_ACCESS: "off",
    OTTO_BACKGROUND: "off",
    OTTO_CC_POLICY_FILE: path.join(tmp("otto-cc-pol-"), "none.yaml"),
    OTTO_POLICY_FILE: path.join(tmp("otto-pol-"), "none.yaml"),
    ...extra,
  };
}

interface SpawnCall {
  cmd: string;
  args: string[];
}

/** 가짜 spawn: 부른 기록만 남기고 아무것도 띄우지 않는다 */
function fakeSpawn() {
  const calls: SpawnCall[] = [];
  const spawn = ((cmd: string, args: string[]) => {
    calls.push({ cmd, args: [...args] });
    const p = new EventEmitter() as EventEmitter & { stderr: EventEmitter; stdout: EventEmitter; kill: () => void };
    p.stderr = new EventEmitter();
    p.stdout = new EventEmitter();
    p.kill = () => {};
    return p;
  }) as unknown as NonNullable<AsrModuleOptions["spawn"]>;
  return { calls, spawn };
}

async function start(env: NodeJS.ProcessEnv, o: AsrModuleOptions): Promise<RunningCore> {
  const modules = MODULES.map((m) => (m.name === "asr" ? createAsrModule(o) : m));
  const core = await startCore({ env, modules, log: () => {} });
  running.push(core);
  return core;
}

const portOf = (c: SpawnCall) => c.args[c.args.indexOf("--port") + 1];

describe("로컬 받아쓰기 서버(whisper·qwen) 띄우기", () => {
  it("OTTO_BACKGROUND=off 면 실행 파일·모델이 다 있어도 spawn 이 한 번도 안 불리고 소리 분류도 안 만든다", async () => {
    const f = fakeSpawn();
    let sounds = 0;
    await start(testEnv(), { spawn: f.spawn, exists: () => true, makeSounds: () => (sounds++, {} as SoundScene) });
    expect(f.calls).toHaveLength(0);
    expect(sounds).toBe(0);
  });

  it("켜면 Qwen3 가 있을 때 qwen 만 8808 에 띄운다(whisper 는 GPU 를 비워 주려고 안 띄움)", async () => {
    const f = fakeSpawn();
    const core = await start(testEnv({ OTTO_BACKGROUND: "on", OTTO_G2_SOUND: "off" }), { spawn: f.spawn, exists: () => true });
    expect(f.calls.map(portOf)).toEqual(["8808"]);
    expect(f.calls[0]!.cmd).toMatch(/apps\/asr\/\.venv\/bin\/python$/);
    expect(core.ctx.services.get("g2.asr")?.qwen).toBeTruthy();
  });

  it("Qwen3 가 없으면 whisper 셋을 8803(한국어)·8805(영어)·8804(정확)에 띄운다", async () => {
    const f = fakeSpawn();
    const exists = (file: string) => !file.includes("apps/asr") && !file.includes("qwen");
    await start(testEnv({ OTTO_BACKGROUND: "on", OTTO_G2_SOUND: "off" }), { spawn: f.spawn, exists });
    expect(f.calls.map((c) => c.args[c.args.indexOf("--port") + 1]).sort()).toEqual(["8803", "8804", "8805"]);
    const en = f.calls.find((c) => c.args.includes("8805"))!;
    expect(en.args[en.args.indexOf("-l") + 1]).toBe("en");
  });

  it("OTTO_WHISPER_PORT 로 포트를 옮기면 +1·+2·+5 간격이 따라간다", async () => {
    const f = fakeSpawn();
    await start(testEnv({ OTTO_BACKGROUND: "on", OTTO_G2_SOUND: "off", OTTO_WHISPER_PORT: "28850" }), { spawn: f.spawn, exists: () => true });
    expect(f.calls.map(portOf)).toEqual(["28855"]);
  });

  it("실행 파일·모델이 없으면 아무것도 띄우지 않는다", async () => {
    const f = fakeSpawn();
    await start(testEnv({ OTTO_BACKGROUND: "on", OTTO_G2_SOUND: "off" }), { spawn: f.spawn, exists: () => false });
    expect(f.calls).toHaveLength(0);
  });

  it("소리 분류는 켠 background 에서만 만들고 OTTO_G2_SOUND=off 면 안 만든다", async () => {
    let made = 0;
    const fake = { ensure: async () => true, close: () => {} } as unknown as SoundScene;
    const core = await start(testEnv({ OTTO_BACKGROUND: "on" }), { spawn: fakeSpawn().spawn, exists: () => false, makeSounds: () => (made++, fake) });
    expect(made).toBe(1);
    expect(core.ctx.services.get("g2.asr")?.sounds()).toBe(fake);
    await core.stop();
    running.pop();
    const off = await start(testEnv({ OTTO_BACKGROUND: "on", OTTO_G2_SOUND: "off" }), { spawn: fakeSpawn().spawn, exists: () => false, makeSounds: () => (made++, fake) });
    expect(made).toBe(1);
    expect(off.ctx.services.get("g2.asr")?.sounds()).toBeNull();
  });
});

describe("POST /api/dictate", () => {
  it("Soniox 키가 없으면 409 no_stt", async () => {
    const core = await start(testEnv(), { spawn: fakeSpawn().spawn, exists: () => false });
    const r = await core.web.request("/api/dictate", { method: "POST" });
    expect(r.status).toBe(409);
    expect((await r.json()) as { error: string }).toMatchObject({ error: "no_stt" });
  });

  it("키가 있으면 한 번 쓰는 토큰과 소리 보낼 경로를 준다", async () => {
    const core = await start(testEnv({ OTTO_SONIOX_API_KEY: "test-key" }), { spawn: fakeSpawn().spawn, exists: () => false });
    const r = await core.web.request("/api/dictate", { method: "POST" });
    expect(r.status).toBe(200);
    const j = (await r.json()) as { token: string; path: string };
    expect(j.token.length).toBeGreaterThan(20);
    expect(j.path).toBe("/api/dictate/stream");
  });
});
