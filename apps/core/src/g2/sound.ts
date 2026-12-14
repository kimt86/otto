// 소리 상황 1단계(2026-10-27 사용자 「소리로 지금 상황을 알아채기」, research/2026-10-27-소리-상황/조사.md): 글라스 소리를 맥에서 바로 분류해
// 1분마다 「무슨 소리가 났나」를 DB(listen_sounds)에 남긴다. 장소·노래 알아채기(2·3단계)의 재료다. 돈·키·바깥 전송 없음.
//   - 분류: Apple SoundAnalysis 내장 분류기(라벨 303개)를 Swift 도구(native/sound-classify.swift)로 기기마다 띄워 PCM 을 흘린다. 3초 창마다 상위 5개.
//     처음 쓸 때 core 가 스스로 빌드한다(<data>/bin, 소스가 더 새로우면 다시). swiftc 가 없거나 빌드에 실패하면 이 기능만 쉰다.
//   - 시각: 도구는 받은 표본 수(pos)만 안다 — core 가 보낸 조각마다 (pos, 녹음 시각)을 적어 두고 이어 붙인다(끊긴 구간이 있어도 제 시각).
//     저장한 pcm 파일은 끊긴 구간을 비우지 않고 이어 쓰므로 밤에 파일로 돌리면 시각이 밀린다 — 그래서 실시간으로 한다.
//   - 묶음: 라벨을 몇 갈래(말소리·음악·탈것·부엌·생활·바깥·잡음·기타)로 묶는다. 신뢰도 MIN_CONF 이상인 라벨만, 창마다 갈래는 한 번씩 센다.
//     글라스 마이크는 기기·바람 잡음을 mechanical_fan·insect·wind 로 많이 부른다(조사 2-1) → 「잡음」 갈래로 따로 두고 대표에서 뺀다.
//   - 1분 대표(main): 잡음 아닌 갈래 중 가장 많이 나온 것(그 분 창의 MAIN_SHARE 이상일 때), 아니면 noise.
//   - 보관: KEEP_MS(30일, 자막 기한 D-18 과 같게 — 2026-10-27 메인 판단, 사용자 추천안 「30일」) 지난 줄은 한 시간마다 지운다.
//   - 받아 쓴 글은 보지도 담지도 않는다. 소리는 음악 찾기(onWindow — g2/song.ts)를 켰을 때만 그쪽에 넘긴다(최근 RING_MS 만 들고 있음).
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import type { Repo, SoundMinute } from "../db/repo.ts";

export const RATE = 16_000;
/** 라벨을 셀 신뢰도(분류기는 라벨마다 따로 0~1 — 합이 1 이 아니다) */
export const MIN_CONF = 0.3;
/** 1분 대표가 되려면 그 분 창의 이만큼 이상 */
export const MAIN_SHARE = 0.2;
/** 기록 보관 */
export const KEEP_MS = 30 * 24 * 3600_000;
/** 조각이 이만큼 안 오면 도구를 닫는다(마이크 꺼짐·연결 끊김) — 그 분까지 적는다 */
export const IDLE_MS = 2 * 60_000;
/** 도구가 죽으면 이만큼 뒤에야 다시 띄운다 */
const RESPAWN_MS = 60_000;
const SWIFTC = "/usr/bin/swiftc";

export const GROUPS = ["talk", "music", "vehicle", "kitchen", "home", "outdoor", "noise", "other"] as const;
export type SoundGroup = (typeof GROUPS)[number];
// 아래 라벨은 모델 자료(상황 한 줄·대화 정리 둘레, service.ts)에만 쓴다(지시문 정책: 한국어 그대로)
export const GROUP_LABEL: Record<SoundGroup, string> = {
  talk: "말소리", // i18n-ignore
  music: "음악", // i18n-ignore
  vehicle: "차·지하철", // i18n-ignore
  kitchen: "부엌·식당", // i18n-ignore
  home: "생활 소리", // i18n-ignore
  outdoor: "바깥 소리", // i18n-ignore
  noise: "잡음·조용함", // i18n-ignore
  other: "기타", // i18n-ignore
};

const words = (s: string) => s.trim().split(/\s+/);
const TALK = words(`speech shout yell battle_cry children_shouting screaming whispering laughter baby_laughter giggling snicker belly_laugh
  chuckle_chortle crying_sobbing baby_crying chatter crowd babble cheering applause booing`);
const MUSIC = words(`music singing choir_singing yodeling rapping humming plucked_string_instrument guitar electric_guitar bass_guitar
  acoustic_guitar steel_guitar_slide_guitar guitar_tapping guitar_strum banjo sitar mandolin zither ukulele keyboard_musical piano electric_piano
  organ electronic_organ hammond_organ synthesizer harpsichord percussion drum_kit drum snare_drum bass_drum timpani tabla cymbal hi_hat
  tambourine rattle_instrument gong mallet_percussion marimba_xylophone glockenspiel vibraphone steelpan orchestra brass_instrument french_horn
  trumpet trombone bowed_string_instrument violin_fiddle cello double_bass wind_instrument flute saxophone clarinet oboe bassoon harp
  harmonica accordion bagpipes didgeridoo shofar theremin disc_scratching`);
const VEHICLE = words(`boat_water_vehicle sailing rowboat_canoe_kayak motorboat_speedboat car_horn power_windows vehicle_skidding car_passing_by
  race_car truck air_horn reverse_beeps bus emergency_vehicle police_siren ambulance_siren fire_engine_siren motorcycle traffic_noise
  rail_transport train train_whistle train_horn railroad_car train_wheels_squealing subway_metro aircraft helicopter airplane engine
  engine_knocking engine_starting engine_idling engine_accelerating_revving`);
const KITCHEN = words(`dishes_pots_pans cutlery_silverware chopping_food frying_food microwave_oven blender glass_clink boiling liquid_pouring
  liquid_filling_container chewing biting slurp`);
const HOME = words(`door door_bell door_sliding door_slam knock drawer_open_close water_tap_faucet sink_filling_washing bathtub_filling_washing
  hair_dryer toilet_flush toothbrush vacuum_cleaner zipper keys_jangling coin_dropping scissors electric_shaver typing typewriter
  typing_computer_keyboard writing telephone telephone_bell_ringing ringtone alarm_clock printer camera sewing_machine`);
const OUTDOOR = words(`dog dog_bark dog_howl dog_bow_wow dog_growl dog_whimper cat cat_purr cat_meow horse_clip_clop horse_neigh cow_moo pig_oink
  sheep_bleat fowl chicken chicken_cluck rooster_crow turkey_gobble duck_quack goose_honk bird bird_vocalization bird_chirp_tweet bird_squawk
  pigeon_dove_coo crow_caw owl_hoot bird_flapping frog frog_croak wind_rustling_leaves thunderstorm thunder rain raindrop stream_burbling
  waterfall ocean sea_waves bicycle bicycle_bell skateboard`);
// 글라스 마이크 잡음으로 자주 나오는 것(조사 2-1: mechanical_fan·insect·wind 가 1·3·4등) + 조용함
const NOISE = words(`mechanical_fan air_conditioner insect cricket_chirp mosquito_buzz fly_buzz bee_buzz wind wind_noise_microphone breathing
  click tick tick_tock silence water`);
const GROUP_OF = new Map<string, SoundGroup>();
for (const [g, list] of [
  ["talk", TALK],
  ["music", MUSIC],
  ["vehicle", VEHICLE],
  ["kitchen", KITCHEN],
  ["home", HOME],
  ["outdoor", OUTDOOR],
  ["noise", NOISE],
] as const)
  for (const l of list) GROUP_OF.set(l, g);

export const groupOf = (label: string): SoundGroup => GROUP_OF.get(label) ?? "other";

/** 이 창에 음악이 들렸나 — 음악 갈래 라벨이 MIN_CONF 이상(말과 함께여도) */
export const isMusic = (top: [string, number][]) => top.some(([l, c]) => c >= MIN_CONF && groupOf(l) === "music");

/** 음악 찾기에 넘길 수 있게 들고 있는 최근 소리 */
export const RING_MS = 20_000;
const WINDOW_SAMPLES = 3 * RATE;

/** 도구가 낸 3초 창 하나 */
export interface SoundWindow {
  /** 창 시작 녹음 시각(ms) */
  at: number;
  top: [string, number][];
}

/** 한 분 모으기 */
export interface MinuteAcc {
  /** 분 시작(ms, UTC 분 경계 — 한국 시각과 분 경계가 같다) */
  minute: number;
  windows: number;
  labels: Record<string, number>;
  groups: Partial<Record<SoundGroup, number>>;
}

const minuteOf = (ms: number) => Math.floor(ms / 60_000) * 60_000;

export function addWindow(acc: MinuteAcc, w: SoundWindow): void {
  acc.windows++;
  const seen = new Set<SoundGroup>();
  for (const [label, conf] of w.top) {
    if (conf < MIN_CONF) continue;
    acc.labels[label] = (acc.labels[label] ?? 0) + 1;
    seen.add(groupOf(label));
  }
  for (const g of seen) acc.groups[g] = (acc.groups[g] ?? 0) + 1;
}

/** 1분 대표 갈래: 잡음 아닌 갈래 중 가장 많은 것(창의 MAIN_SHARE 이상), 아니면 noise */
export function mainGroup(groups: Partial<Record<SoundGroup, number>>, windows: number): SoundGroup {
  let best: SoundGroup = "noise";
  let n = 0;
  for (const g of GROUPS) {
    if (g === "noise") continue;
    const c = groups[g] ?? 0;
    if (c > n) [best, n] = [g, c];
  }
  return windows > 0 && n / windows >= MAIN_SHARE ? best : "noise";
}

/** 모은 한 분 → DB 줄(라벨은 많이 나온 5개만) */
export function minuteRow(deviceId: string, acc: MinuteAcc): Omit<SoundMinute, "id"> {
  const top = Object.entries(acc.labels)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5);
  return {
    deviceId,
    minuteAt: new Date(acc.minute).toISOString(),
    windows: acc.windows,
    main: mainGroup(acc.groups, acc.windows),
    groups: acc.groups,
    top,
  };
}

/** 같은 분 줄(도구가 다시 뜬 경우)을 합친다 — 분 순서로 */
export function mergeMinutes(rows: Omit<SoundMinute, "id">[]): Omit<SoundMinute, "id">[] {
  const by = new Map<string, { windows: number; groups: Partial<Record<SoundGroup, number>>; labels: Record<string, number>; deviceId: string }>();
  for (const r of rows) {
    const k = r.minuteAt;
    const m = by.get(k) ?? { windows: 0, groups: {}, labels: {}, deviceId: r.deviceId };
    m.windows += r.windows;
    for (const [g, c] of Object.entries(r.groups) as [SoundGroup, number][]) m.groups[g] = (m.groups[g] ?? 0) + c;
    for (const [l, c] of r.top) m.labels[l] = (m.labels[l] ?? 0) + c;
    by.set(k, m);
  }
  return [...by.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, m]) => minuteRow(m.deviceId, { minute: Date.parse(k), windows: m.windows, labels: m.labels, groups: m.groups }));
}

/** 이어진 분들(대표가 같고 RUN_GAP_MIN 안으로 이어짐)을 한 토막으로 — 「14:02~14:20 음악」 */
export interface SoundRun {
  from: string;
  /** 마지막 분이 끝난 시각 */
  to: string;
  /** 갈래(SoundGroup) */
  main: string;
  minutes: number;
}
const RUN_GAP_MS = 2 * 60_000;
export function soundRuns(minutes: Pick<SoundMinute, "minuteAt" | "main">[]): SoundRun[] {
  const runs: SoundRun[] = [];
  for (const m of minutes) {
    const at = Date.parse(m.minuteAt);
    const last = runs.at(-1);
    if (last && last.main === m.main && at - Date.parse(last.to) < RUN_GAP_MS) {
      last.to = new Date(at + 60_000).toISOString();
      last.minutes++;
    } else runs.push({ from: m.minuteAt, to: new Date(at + 60_000).toISOString(), main: m.main, minutes: 1 });
  }
  return runs;
}

// ── 도구 띄우기 ──

export type Spawner = (bin: string) => ChildProcessWithoutNullStreams;

interface Stream {
  proc: ChildProcessWithoutNullStreams;
  /** 지금까지 보낸 표본 수 */
  sent: number;
  /** 보낸 조각: 표본 위치 → 녹음 시각(오래된 것은 버린다) */
  marks: { pos: number; at: number }[];
  /** 도구가 낸 줄 중 아직 줄바꿈이 안 온 것 */
  rest: string;
  acc: MinuteAcc | null;
  lastAt: number;
  idle: ReturnType<typeof setTimeout> | null;
  /** 최근 소리 조각(표본 위치 순) — 음악 찾기를 켰을 때만 */
  ring: { pos: number; pcm: Int16Array }[];
}

/** 3초 창 하나가 끝났을 때(음악 찾기): at 창 시작 녹음 시각, clip(ms) 그 창 끝까지의 마지막 ms 소리(없으면 null) */
export type WindowHook = (deviceId: string, at: number, music: boolean, clip: (ms: number) => Int16Array | null) => void;

export class SoundScene {
  private readonly repo: Repo;
  private readonly bin: string;
  private readonly source: string | null;
  private readonly spawnTool: Spawner;
  private readonly now: () => number;
  private readonly log: (m: string) => void;
  private onWindow: WindowHook | null = null;
  private readonly streams = new Map<string, Stream>();
  private readonly deadUntil = new Map<string, number>();
  private ready: boolean;
  private building: Promise<boolean> | null = null;
  private sweepTimer: ReturnType<typeof setInterval>;
  private closed = false;

  constructor(deps: {
    repo: Repo;
    /** 빌드한 도구 경로 */
    bin: string;
    /** Swift 소스 — 있으면 도구가 없거나 소스가 더 새로울 때 빌드한다 */
    source?: string | null;
    spawn?: Spawner;
    now?: () => number;
    log?: (m: string) => void;
  }) {
    this.repo = deps.repo;
    this.bin = deps.bin;
    this.source = deps.source ?? null;
    this.spawnTool = deps.spawn ?? ((bin) => spawn(bin, [], { stdio: ["pipe", "pipe", "pipe"] }));
    this.now = deps.now ?? Date.now;
    this.log = deps.log ?? (() => {});
    // 시험은 spawn 을 넣어 빌드 없이 바로 쓴다
    this.ready = !!deps.spawn;
    this.sweepTimer = setInterval(() => this.sweep(), 3600_000);
    this.sweepTimer.unref?.();
  }

  /** 음악 찾기 잇기(main) — 그 뒤 창마다 부른다 */
  setWindowHook(h: WindowHook | null): void {
    this.onWindow = h;
  }

  /** 도구가 없거나 낡았으면 빌드(한 번만 — 실패하면 core 를 다시 켤 때까지 쉰다). 쓸 수 있으면 true */
  ensure(): Promise<boolean> {
    if (this.ready) return Promise.resolve(true);
    this.building ??= this.build();
    return this.building;
  }

  private build(): Promise<boolean> {
    const src = this.source;
    if (!src || !existsSync(src)) {
      this.log("소리 분류: Swift 소스가 없어 쉰다");
      return Promise.resolve(false);
    }
    if (existsSync(this.bin) && statSync(this.bin).mtimeMs >= statSync(src).mtimeMs) return Promise.resolve((this.ready = true));
    if (!existsSync(SWIFTC)) {
      this.log("소리 분류: swiftc 가 없어 쉰다");
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      mkdirSync(path.dirname(this.bin), { recursive: true, mode: 0o700 });
      const p = spawn(SWIFTC, ["-O", src, "-o", this.bin], { stdio: ["ignore", "ignore", "pipe"] });
      let err = "";
      p.stderr.on("data", (d: Buffer) => {
        err = (err + d.toString()).slice(-4000);
      });
      const t = setTimeout(() => p.kill(), 300_000);
      p.on("error", (e) => {
        clearTimeout(t);
        this.log(`소리 분류 빌드 실패: ${e.message}`);
        resolve(false);
      });
      p.on("exit", (code) => {
        clearTimeout(t);
        if (code === 0) {
          this.log("소리 분류 도구 빌드 끝");
          resolve((this.ready = true));
        } else {
          this.log(`소리 분류 빌드 실패(${code}): ${err.trim().split("\n").slice(-3).join(" / ")}`);
          resolve(false);
        }
      });
    });
  }

  /** 글라스 소리 조각(녹음 시각 at, 16kHz s16le) */
  push(deviceId: string, pcm: Int16Array, at: number): void {
    if (this.closed || !pcm.length) return;
    if (!this.ready) {
      void this.ensure();
      return;
    }
    let s = this.streams.get(deviceId);
    if (!s) {
      if ((this.deadUntil.get(deviceId) ?? 0) > this.now()) return;
      const started = this.start(deviceId);
      if (!started) return;
      s = started;
    }
    s.marks.push({ pos: s.sent, at });
    if (s.marks.length > 400) s.marks.splice(0, s.marks.length - 400);
    if (this.onWindow) {
      s.ring.push({ pos: s.sent, pcm: pcm.slice() });
      const keep = s.sent + pcm.length - (RING_MS / 1000) * RATE;
      while (s.ring.length > 1 && s.ring[0]!.pos + s.ring[0]!.pcm.length <= keep) s.ring.shift();
    }
    s.sent += pcm.length;
    s.lastAt = this.now();
    const buf = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    if (s.proc.stdin.writable) s.proc.stdin.write(buf);
    if (s.idle) clearTimeout(s.idle);
    s.idle = setTimeout(() => this.end(deviceId), IDLE_MS);
    s.idle.unref?.();
  }

  /** 그 기기 도구를 닫는다(남은 창을 받아 그 분까지 적는다) */
  end(deviceId: string): void {
    const s = this.streams.get(deviceId);
    if (!s) return;
    if (s.idle) clearTimeout(s.idle);
    s.idle = null;
    s.proc.stdin.end();
  }

  close(): void {
    this.closed = true;
    clearInterval(this.sweepTimer);
    for (const id of [...this.streams.keys()]) this.end(id);
  }

  /** 지난 기록 지우기 — 지운 수 */
  sweep(): number {
    const before = new Date(this.now() - KEEP_MS).toISOString();
    // 찾은 노래(g2/song.ts)도 같은 기한
    this.repo.deleteSongsBefore(before);
    return this.repo.deleteSoundsBefore(before);
  }

  private start(deviceId: string): Stream | null {
    let proc: ChildProcessWithoutNullStreams;
    try {
      proc = this.spawnTool(this.bin);
    } catch (e) {
      this.log(`소리 분류 도구를 못 띄움: ${e instanceof Error ? e.message : String(e)}`);
      this.deadUntil.set(deviceId, this.now() + RESPAWN_MS);
      return null;
    }
    const s: Stream = { proc, sent: 0, marks: [], rest: "", acc: null, lastAt: this.now(), idle: null, ring: [] };
    this.streams.set(deviceId, s);
    proc.stdout.on("data", (d: Buffer) => {
      s.rest += d.toString();
      let i: number;
      while ((i = s.rest.indexOf("\n")) >= 0) {
        const line = s.rest.slice(0, i);
        s.rest = s.rest.slice(i + 1);
        this.line(deviceId, s, line);
      }
    });
    proc.stderr.on("data", (d: Buffer) => this.log(`소리 분류: ${d.toString().trim().slice(0, 300)}`));
    proc.stdin.on("error", () => {});
    proc.on("error", (e) => this.log(`소리 분류 도구 오류: ${e.message}`));
    proc.on("exit", (code) => {
      if (this.streams.get(deviceId) === s) this.streams.delete(deviceId);
      if (s.idle) clearTimeout(s.idle);
      this.flush(deviceId, s);
      if (code !== 0 && !this.closed) {
        this.log(`소리 분류 도구가 멈춤(${code}) — ${RESPAWN_MS / 1000}초 뒤 다시`);
        this.deadUntil.set(deviceId, this.now() + RESPAWN_MS);
      }
    });
    return s;
  }

  private line(deviceId: string, s: Stream, line: string): void {
    let m: { pos?: unknown; top?: unknown };
    try {
      m = JSON.parse(line) as typeof m;
    } catch {
      return;
    }
    if (typeof m.pos !== "number" || !Array.isArray(m.top)) return;
    const top = m.top.filter((x): x is [string, number] => Array.isArray(x) && typeof x[0] === "string" && typeof x[1] === "number");
    const at = timeAt(s.marks, m.pos);
    if (at === null) return;
    const minute = minuteOf(at);
    if (s.acc && s.acc.minute !== minute) this.flush(deviceId, s);
    s.acc ??= { minute, windows: 0, labels: {}, groups: {} };
    addWindow(s.acc, { at, top });
    const end = m.pos + WINDOW_SAMPLES;
    try {
      this.onWindow?.(deviceId, at, isMusic(top), (ms) => ringSlice(s.ring, end - (ms / 1000) * RATE, end));
    } catch (e) {
      this.log(`음악 찾기 잇기 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private flush(deviceId: string, s: Stream): void {
    if (!s.acc || !s.acc.windows) return;
    try {
      this.repo.addSoundMinute(minuteRow(deviceId, s.acc));
    } catch (e) {
      this.log(`소리 기록 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
    s.acc = null;
  }
}

/** 들고 있는 조각에서 [from, to) 표본(앞쪽이 모자라거나 가운데가 비면 null) */
export function ringSlice(ring: { pos: number; pcm: Int16Array }[], from: number, to: number): Int16Array | null {
  if (to <= from || !ring.length || ring[0]!.pos > from) return null;
  const out = new Int16Array(to - from);
  let filled = from;
  for (const c of ring) {
    const a = Math.max(c.pos, filled);
    const b = Math.min(c.pos + c.pcm.length, to);
    if (b <= a) continue;
    if (a > filled) return null;
    out.set(c.pcm.subarray(a - c.pos, b - c.pos), a - from);
    filled = b;
  }
  return filled >= to ? out : null;
}

/** 표본 위치 → 녹음 시각: 그 위치 앞 마지막 조각의 시각 + 거리 */
export function timeAt(marks: { pos: number; at: number }[], pos: number): number | null {
  let hit: { pos: number; at: number } | null = null;
  for (let i = marks.length - 1; i >= 0; i--) {
    if (marks[i]!.pos <= pos) {
      hit = marks[i]!;
      break;
    }
  }
  if (!hit) return marks.length ? marks[0]!.at : null;
  return hit.at + ((pos - hit.pos) / RATE) * 1000;
}
