import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { addWindow, groupOf, isMusic, KEEP_MS, mainGroup, mergeMinutes, minuteRow, ringSlice, SoundScene, soundRuns, timeAt, type MinuteAcc, type Spawner } from "./sound.ts";

// 2026-10-27 14:00:00 KST
const T0 = Date.parse("2026-10-27T05:00:00.000Z");

describe("소리 묶기(순수 계산)", () => {
  it("라벨 → 갈래: 말·음악·탈것·부엌·생활·바깥, 글라스 잡음(팬·벌레·바람)은 noise, 모르는 건 other", () => {
    expect(["speech", "chatter", "laughter"].map(groupOf)).toEqual(["talk", "talk", "talk"]);
    expect(["music", "singing", "piano", "drum_kit"].map(groupOf)).toEqual(["music", "music", "music", "music"]);
    expect(["subway_metro", "bus", "traffic_noise"].map(groupOf)).toEqual(["vehicle", "vehicle", "vehicle"]);
    expect(["dishes_pots_pans", "cutlery_silverware"].map(groupOf)).toEqual(["kitchen", "kitchen"]);
    expect(["door", "typing"].map(groupOf)).toEqual(["home", "home"]);
    expect(["bird", "rain"].map(groupOf)).toEqual(["outdoor", "outdoor"]);
    expect(["mechanical_fan", "insect", "wind", "silence"].map(groupOf)).toEqual(["noise", "noise", "noise", "noise"]);
    expect(groupOf("lion_roar")).toBe("other");
  });

  it("한 분 모으기: 신뢰도 0.3 아래는 안 세고, 한 창에서 갈래는 한 번만. 대표는 잡음 아닌 가장 많은 갈래(창의 20% 이상)", () => {
    const acc: MinuteAcc = { minute: T0, windows: 0, labels: {}, groups: {} };
    addWindow(acc, { at: T0, top: [["music", 0.8], ["singing", 0.6], ["speech", 0.4], ["lion_roar", 0.2]] });
    addWindow(acc, { at: T0 + 3000, top: [["mechanical_fan", 0.9], ["music", 0.5]] });
    addWindow(acc, { at: T0 + 6000, top: [["mechanical_fan", 0.9]] });
    expect(acc.windows).toBe(3);
    expect(acc.groups).toEqual({ music: 2, talk: 1, noise: 2 });
    expect(acc.labels).toEqual({ music: 2, singing: 1, speech: 1, mechanical_fan: 2 });
    expect(mainGroup(acc.groups, acc.windows)).toBe("music");
    // 잡음뿐이거나 잡음 아닌 갈래가 20% 아래면 noise
    expect(mainGroup({ noise: 20 }, 20)).toBe("noise");
    expect(mainGroup({ noise: 20, talk: 3 }, 20)).toBe("noise");
    expect(mainGroup({ noise: 20, talk: 4 }, 20)).toBe("talk");
    expect(minuteRow("g2-a", acc)).toEqual({
      deviceId: "g2-a",
      minuteAt: "2026-10-27T05:00:00.000Z",
      windows: 3,
      main: "music",
      groups: { music: 2, talk: 1, noise: 2 },
      top: [["mechanical_fan", 2], ["music", 2], ["singing", 1], ["speech", 1]],
    });
  });

  it("같은 분 줄은 합치고, 대표가 같은 이어진 분은 한 토막(2분 넘게 비면 끊음)", () => {
    const m = (min: number, main: string, w = 20) => ({ deviceId: "g", minuteAt: new Date(T0 + min * 60_000).toISOString(), windows: w, main, groups: { [main]: w }, top: [[main === "music" ? "music" : "speech", w]] as [string, number][] });
    const merged = mergeMinutes([m(0, "music", 8), m(0, "music", 12), m(1, "music"), m(2, "talk"), m(3, "talk"), m(6, "talk")]);
    expect(merged.map((x) => [x.minuteAt.slice(11, 16), x.windows, x.main])).toEqual([
      ["05:00", 20, "music"],
      ["05:01", 20, "music"],
      ["05:02", 20, "talk"],
      ["05:03", 20, "talk"],
      ["05:06", 20, "talk"],
    ]);
    expect(soundRuns(merged)).toEqual([
      { from: "2026-10-27T05:00:00.000Z", to: "2026-10-27T05:02:00.000Z", main: "music", minutes: 2 },
      { from: "2026-10-27T05:02:00.000Z", to: "2026-10-27T05:04:00.000Z", main: "talk", minutes: 2 },
      { from: "2026-10-27T05:06:00.000Z", to: "2026-10-27T05:07:00.000Z", main: "talk", minutes: 1 },
    ]);
  });

  it("표본 위치 → 녹음 시각: 그 앞 마지막 조각 시각 + 거리(끊긴 구간 뒤에도 제 시각)", () => {
    const marks = [
      { pos: 0, at: T0 },
      { pos: 16_000, at: T0 + 1000 },
      // 여기서 10분 끊겼다가 다시
      { pos: 32_000, at: T0 + 600_000 },
    ];
    expect(timeAt(marks, 8000)).toBe(T0 + 500);
    expect(timeAt(marks, 48_000)).toBe(T0 + 601_000);
    expect(timeAt([], 0)).toBeNull();
  });
});

/** 가짜 분류 도구: 받은 바이트를 세고, emit(pos, top) 으로 창 결과를 낸다 */
function fakeTool() {
  const procs: { stdin: PassThrough; stdout: PassThrough; got: number; emit: (pos: number, top: [string, number][]) => void; exit: (code: number) => void; ended: boolean }[] = [];
  const spawn: Spawner = () => {
    const p = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill: () => void };
    p.stdin = new PassThrough();
    p.stdout = new PassThrough();
    p.stderr = new PassThrough();
    p.kill = () => {};
    const rec = {
      stdin: p.stdin,
      stdout: p.stdout,
      got: 0,
      ended: false,
      emit: (pos: number, top: [string, number][]) => p.stdout.write(`${JSON.stringify({ pos, top })}\n`),
      exit: (code: number) => p.emit("exit", code),
    };
    p.stdin.on("data", (d: Buffer) => (rec.got += d.length));
    p.stdin.on("finish", () => {
      rec.ended = true;
      setImmediate(() => p.emit("exit", 0));
    });
    procs.push(rec);
    return p as never;
  };
  return { spawn, procs };
}

const tick = () => new Promise((r) => setImmediate(r));

describe("SoundScene — 도구를 띄워 1분마다 DB 에", () => {
  it("조각을 흘려 보내고, 분이 바뀌면 앞 분을 적는다. 기기가 끊기면 도구를 닫고 그 분까지 적는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const tool = fakeTool();
    const clock = { t: T0 };
    const s = new SoundScene({ repo, bin: "/x", spawn: tool.spawn, now: () => clock.t });
    const second = new Int16Array(16_000);
    // 14:00:58 부터 4초
    for (let i = 0; i < 4; i++) s.push("g2-a", second, T0 + 58_000 + i * 1000);
    expect(tool.procs).toHaveLength(1);
    await tick();
    expect(tool.procs[0]!.got).toBe(4 * 32_000);
    tool.procs[0]!.emit(0, [["music", 0.9]]); // 14:00:58 → 00분
    tool.procs[0]!.emit(48_000, [["speech", 0.7]]); // 14:01:01 → 01분: 00분을 적는다
    await tick();
    expect(repo.soundMinutes("2026-10-27T05:00:00.000Z", "2026-10-27T05:02:00.000Z")).toEqual([
      expect.objectContaining({ deviceId: "g2-a", minuteAt: "2026-10-27T05:00:00.000Z", windows: 1, main: "music", top: [["music", 1]] }),
    ]);
    s.end("g2-a");
    await tick();
    await tick();
    expect(tool.procs[0]!.ended).toBe(true);
    expect(repo.soundMinutes("2026-10-27T05:00:00.000Z", "2026-10-27T05:02:00.000Z").map((m) => [m.minuteAt.slice(14, 16), m.main])).toEqual([
      ["00", "music"],
      ["01", "talk"],
    ]);
    // 다시 오면 새 도구
    s.push("g2-a", second, T0 + 300_000);
    expect(tool.procs).toHaveLength(2);
    s.close();
  });

  it("음악 찾기 잇기: 창마다 음악인지와 그 창 끝까지의 마지막 소리를 넘긴다(들고 있는 건 최근 20초)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const tool = fakeTool();
    const s = new SoundScene({ repo, bin: "/x", spawn: tool.spawn, now: () => T0 });
    const got: { at: number; music: boolean; clip: Int16Array | null; old: Int16Array | null }[] = [];
    s.setWindowHook((_d, at, music, clip) => got.push({ at, music, clip: clip(12_000), old: clip(21_000) }));
    // 1초 조각 30개 — 조각마다 값이 초 번호
    for (let i = 0; i < 30; i++) s.push("g2-a", new Int16Array(16_000).fill(i), T0 + i * 1000);
    tool.procs[0]!.emit(24 * 16_000, [["music", 0.8], ["speech", 0.6]]); // 24~27초 창
    tool.procs[0]!.emit(27 * 16_000, [["speech", 0.9], ["music", 0.2]]);
    await tick();
    expect(got.map((g) => [g.at - T0, g.music])).toEqual([
      [24_000, true],
      [27_000, false],
    ]);
    // 24~27 창 끝(27초)까지 12초 = 15~26초 조각
    expect(got[0]!.clip).toHaveLength(12 * 16_000);
    expect([got[0]!.clip![0], got[0]!.clip!.at(-1)]).toEqual([15, 26]);
    // 20초보다 오래된 소리는 없다
    expect(got[0]!.old).toBeNull();
    s.close();
  });

  it("ringSlice·isMusic", () => {
    const ring = [
      { pos: 0, pcm: new Int16Array([1, 2, 3]) },
      { pos: 3, pcm: new Int16Array([4, 5]) },
      { pos: 7, pcm: new Int16Array([8]) },
    ];
    expect([...ringSlice(ring, 1, 5)!]).toEqual([2, 3, 4, 5]);
    expect(ringSlice(ring, 4, 8)).toBeNull(); // 5~6 이 빔
    expect(ringSlice(ring, 5, 9)).toBeNull();
    expect(isMusic([["speech", 0.9], ["singing", 0.31]])).toBe(true);
    expect(isMusic([["music", 0.29]])).toBe(false);
  });

  it("도구가 멈추면(0 아닌 끝) 1분 동안 다시 띄우지 않는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const tool = fakeTool();
    const clock = { t: T0 };
    const s = new SoundScene({ repo, bin: "/x", spawn: tool.spawn, now: () => clock.t });
    s.push("g2-a", new Int16Array(1600), T0);
    tool.procs[0]!.exit(1);
    s.push("g2-a", new Int16Array(1600), T0 + 100);
    expect(tool.procs).toHaveLength(1);
    clock.t = T0 + 61_000;
    s.push("g2-a", new Int16Array(1600), T0 + 61_000);
    expect(tool.procs).toHaveLength(2);
    s.close();
  });

  it("30일 지난 줄은 지운다", () => {
    const repo = new Repo(openDb(":memory:"));
    const s = new SoundScene({ repo, bin: "/x", spawn: fakeTool().spawn, now: () => T0 });
    const row = (ms: number) => ({ deviceId: "g", minuteAt: new Date(ms).toISOString(), windows: 20, main: "talk", groups: { talk: 20 }, top: [["speech", 20]] as [string, number][] });
    repo.addSoundMinute(row(T0 - KEEP_MS - 60_000));
    repo.addSoundMinute(row(T0 - KEEP_MS + 60_000));
    expect(s.sweep()).toBe(1);
    expect(repo.soundMinutes("2000-01-01T00:00:00.000Z", "2100-01-01T00:00:00.000Z")).toHaveLength(1);
    s.close();
  });
});

// 실제 Swift 도구: 이 맥에 swiftc 가 있을 때만(빌드 몇 초)
describe.runIf(existsSync("/usr/bin/swiftc") && process.platform === "darwin")("실제 분류 도구(Apple SoundAnalysis)", { timeout: 120_000 }, () => {
  it("스스로 빌드하고, 6초 조용한 소리 → 3초 창 2개를 1분 줄 하나로 적는다", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-sound-"));
    const repo = new Repo(openDb(":memory:"));
    const logs: string[] = [];
    const s = new SoundScene({
      repo,
      bin: path.join(dir, "bin", "otto-sound-classify"),
      source: path.resolve(import.meta.dirname, "../../native/sound-classify.swift"),
      log: (m) => logs.push(m),
    });
    expect(await s.ensure()).toBe(true);
    for (let i = 0; i < 6; i++) s.push("g2-a", new Int16Array(16_000), T0 + i * 1000);
    s.end("g2-a");
    for (let i = 0; i < 100 && !repo.soundMinutes("2026-10-27T05:00:00.000Z", "2026-10-27T05:01:00.000Z").length; i++) await new Promise((r) => setTimeout(r, 50));
    const [m] = repo.soundMinutes("2026-10-27T05:00:00.000Z", "2026-10-27T05:01:00.000Z");
    expect(m).toMatchObject({ deviceId: "g2-a", windows: 2 });
    expect(logs.filter((l) => l.includes("실패"))).toEqual([]);
    s.close();
  });
});
