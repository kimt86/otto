#!/usr/bin/env node
// OTTO 에 마이크 소리 보내기 — 예제 클라이언트(의존성 없음, Node 22 이상: 전역 WebSocket).
// 규약 문서: docs/external-mic.md. 안경 플러그인·웹 「폰 마이크로 듣기」와 같은 규약이다.
//
// 소리는 표준 입력으로 받는다: s16le · 16kHz · 모노 날것(raw PCM). 마이크 → 표준 입력은 ffmpeg·sox 로:
//   macOS   : ffmpeg -loglevel error -f avfoundation -i ":0" -ac 1 -ar 16000 -f s16le - | node otto-mic.mjs
//   Windows : ffmpeg -loglevel error -f dshow -i audio="마이크 이름" -ac 1 -ar 16000 -f s16le - | node otto-mic.mjs
//   sox     : rec -q -t raw -r 16000 -b 16 -c 1 -e signed-integer - | node otto-mic.mjs
//
// 처음 실행하면 4자리 연결 번호가 뜬다 → OTTO 앱 「들은 것」 위 마이크 줄(또는 푸시 알림의 「허용」)에서 허용 → 받은 기기 토큰을 상태 파일에 저장(권한 600).
// 그 뒤로는 실행만 하면 바로 보낸다. 끝내기: Ctrl+C(→ bye 를 보내 「녹음 끊김」 알림을 걸지 않는다).
//
// 환경 변수:
//   OTTO_MIC_URL    기본 wss://otto-api.akadia.app/g2/stream
//   OTTO_MIC_STATE  기본 ~/.otto-mic.json (기기 ID·토큰)
//   OTTO_MIC_NAME   기기 ID 앞부분(기본 ext) — 처음 만들 때만
//   OTTO_MIC_LABEL  OTTO 마이크 목록에 보일 이름(기본 이 컴퓨터 이름) — 처음 짝 맺을 때 적힌다(앱에서 바꿀 수 있다)
//   OTTO_MIC_QUIET  1 이면 자막을 출력하지 않음
//   OTTO_MIC_TAKEOVER  다른 기기(안경·폰 마이크)가 이미 듣는 중일 때: ask(기본 — /dev/tty 가 있으면 거기서 y/N, 없으면 no) · yes(대체) · no(안 켬)
//
// OTTO 는 여러 마이크가 붙어 있어도 한 번에 하나만 듣는다(O-25 — 들은 것 화면에서 고르거나 자동: 가장 나중에 켠 것).
// 이 마이크를 듣는지 바뀌면 { "event": "mic", "heard": true|false } 를 표준 출력에 JSON 한 줄로 알린다. 듣지 않는 동안에도 붙어 있다.
// 옛 core(12-07 규약)의 busy·replaced 도 그대로 알아듣는다: 종료 코드 0 끝냄, 3 대체하지 않아 안 켬, 4 다른 기기로 넘어가 멈춤.
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, createReadStream, createWriteStream, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, hostname } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";

const URL_ = process.env.OTTO_MIC_URL || "wss://otto-api.akadia.app/g2/stream";
const STATE = process.env.OTTO_MIC_STATE || path.join(homedir(), ".otto-mic.json");
const QUIET = process.env.OTTO_MIC_QUIET === "1";
const LABEL = (process.env.OTTO_MIC_LABEL || hostname().replace(/\.local$/, "")).slice(0, 40);
const TAKEOVER = ["yes", "no"].includes(process.env.OTTO_MIC_TAKEOVER ?? "") ? process.env.OTTO_MIC_TAKEOVER : "ask";

/** 종료 코드 */
export const EXIT_DECLINED = 3;
export const EXIT_REPLACED = 4;
/** 다른 기기로 넘어가 닫힘(core REPLACED_CODE) */
const REPLACED_CODE = 4004;
const KIND_NAME = { glasses: "안경", phone: "폰 마이크", external: "다른 도구" };
/** 「안경이」·「폰 마이크가」 */
const subj = (kind) => ({ glasses: "안경이", phone: "폰 마이크가", external: "다른 도구가" })[kind] ?? "다른 기기가";

export const RATE = 16_000;
export const FRAME_MS = 100;
const FRAME_BYTES = (RATE * FRAME_MS) / 1000 * 2; // s16le 100ms = 3200바이트
/** 끊긴 동안 모아 둘 소리(넘으면 오래된 것부터 버림) */
const MAX_QUEUE_MS = 3 * 60_000;
/** 아직 못 나간 게 이만큼 넘으면 새 소리를 건너뜀(μ-law 3초분) */
const BACKLOG_BYTES = 3 * RATE;
const STAT_MS = 10_000;

// ── μ-law(G.711) ─────────────────────────────────────────────
const BIAS = 0x84;
const CLIP = 32635;
export function mulaw(sample) {
  let s = Math.max(-32768, Math.min(32767, Math.round(sample)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exp = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exp > 0; exp--, mask >>= 1);
  const mant = (s >> (exp + 3)) & 0x0f;
  return ~(sign | (exp << 4) | mant) & 0xff;
}

// ── 자동 증폭: 최근 가장 큰 소리가 0.5 가 되게 1~16배(OTTO에서 이어받은 웹 phone-mic.ts AutoGain 과 같음) ──
// OTTO 는 0.1초 창의 소리가 일정 크기(s16 500)를 넘어야 말로 본다. PC·폰 마이크는 안경보다 10배쯤 작아 안 키우면 자막이 안 나온다.
export class AutoGain {
  peak = 0;
  gain = 16;
  decay = Math.pow(0.5, FRAME_MS / 10_000);
  /** s16 샘플 배열(Int16Array) → 키운 Int16Array */
  push(pcm) {
    let p = 0;
    for (let i = 0; i < pcm.length; i++) p = Math.max(p, Math.abs(pcm[i]) / 32768);
    this.peak = Math.max(p, this.peak * this.decay);
    const want = Math.max(1, Math.min(16, 0.5 / Math.max(this.peak, 1e-6)));
    const from = Math.min(this.gain, want);
    const out = new Int16Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) out[i] = Math.max(-32768, Math.min(32767, pcm[i] * (from + ((want - from) * i) / pcm.length)));
    this.gain = want;
    return out;
  }
}

/** 프레임: "G2U1" + float64 LE(이 조각 녹음 시작 시각, 유닉스 ms) + μ-law 바이트 */
export function frame(at, pcm) {
  const out = new Uint8Array(4 + 8 + pcm.length);
  out.set([0x47, 0x32, 0x55, 0x31], 0);
  new DataView(out.buffer).setFloat64(4, at, true);
  for (let i = 0; i < pcm.length; i++) out[12 + i] = mulaw(pcm[i]);
  return out;
}

function loadState() {
  if (existsSync(STATE)) {
    const s = JSON.parse(readFileSync(STATE, "utf8"));
    if (typeof s.deviceId === "string") return s;
  }
  const name = (process.env.OTTO_MIC_NAME || "ext").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 20) || "ext";
  const s = { deviceId: `${name}-${randomBytes(6).toString("hex")}`, token: null };
  saveState(s);
  return s;
}
function saveState(s) {
  writeFileSync(STATE, JSON.stringify(s, null, 2), { mode: 0o600 });
  chmodSync(STATE, 0o600);
}

const log = (m) => process.stderr.write(`[otto-mic] ${m}\n`);
const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);

/** 터미널(/dev/tty)에서 y/N 을 묻는다. 터미널이 없으면(바깥 에이전트가 띄운 프로세스 등) null */
function askTty(question) {
  let fd;
  try {
    fd = openSync("/dev/tty", "r+");
  } catch {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    const input = createReadStream("", { fd, autoClose: false });
    const output = createWriteStream("", { fd, autoClose: false });
    const rl = createInterface({ input, output });
    rl.question(`${question} [y/N] `, (a) => {
      rl.close();
      input.destroy();
      closeSync(fd);
      resolve(/^y(es)?$/i.test(a.trim()));
    });
  });
}

function main() {
  const state = loadState();
  const gain = new AutoGain();
  /** 보낼 프레임 줄(끊긴 동안도 여기 모은다) */
  const queue = [];
  let ws = null;
  let ready = false;
  let stopping = false;
  let retry = 1000;
  let droppedMs = 0;
  let pending = Buffer.alloc(0);
  /** 다음 조각의 녹음 시작 시각 — 표준 입력이 실시간으로 들어온다고 보고, 첫 조각 시각에서 길이만큼 이어 붙인다 */
  let clock = null;
  let replaced = false;

  /** 다른 기기가 이미 듣는 중 → 대체할지(OTTO_MIC_TAKEOVER) */
  const onBusy = async (sock, active) => {
    const who = KIND_NAME[active.kind] ?? "다른 기기";
    out({ event: "busy", active: { kind: active.kind ?? null, deviceId: active.deviceId ?? null, since: active.since ?? null }, takeover: TAKEOVER });
    log(`${subj(active.kind)} 이미 듣는 중입니다`);
    let yes = TAKEOVER === "yes";
    if (TAKEOVER === "ask") yes = (await askTty(`[otto-mic] ${subj(active.kind)} 이미 듣는 중입니다. 대체할까요?`)) ?? false;
    if (sock !== ws) return;
    if (yes) {
      out({ event: "takeover" });
      log(`대체합니다 — ${who}은(는) 멈춥니다`);
      sock.send(JSON.stringify({ t: "takeover" }));
      return;
    }
    out({ event: "declined" });
    log("대체하지 않아 켜지 않습니다");
    stopping = true;
    sock.close(1000, "취소");
    setTimeout(() => process.exit(EXIT_DECLINED), 200);
  };

  const flush = () => {
    while (ready && ws && queue.length && ws.bufferedAmount < BACKLOG_BYTES) {
      ws.send(queue.shift());
    }
  };

  const connect = () => {
    ready = false;
    ws = new WebSocket(URL_);
    ws.binaryType = "arraybuffer";
    ws.onopen = () => {
      retry = 1000;
      // kind: 기기 종류(바깥 도구). OTTO 는 소리를 보내는 기기를 한 번에 하나만 받는다 — 다른 기기가 듣는 중이면 ready 대신 busy
      ws.send(JSON.stringify({ t: "hello", deviceId: state.deviceId, kind: "external", name: LABEL, ...(state.token ? { token: state.token } : {}) }));
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data !== "string") return;
      const m = JSON.parse(ev.data);
      if (m.t === "pair") log(`연결 번호 ${m.code} — OTTO 앱 「들은 것」 위 마이크 줄이나 푸시 알림에서 허용해 주세요(10분 안에). 기기 ID ${state.deviceId}`);
      else if (m.t === "paired") {
        state.token = m.token;
        saveState(state);
        log(`허용됨 — 기기 토큰을 ${STATE} 에 저장했습니다`);
      } else if (m.t === "ready") {
        ready = true;
        log("연결됨 — 소리를 보냅니다");
        ws.send(JSON.stringify({ t: "stat", micOn: true }));
        flush();
      } else if (m.t === "caption" && m.final && m.text && !QUIET) {
        process.stdout.write(`${JSON.stringify({ at: m.at, speaker: m.speaker ?? null, lang: m.lang ?? null, text: m.text })}\n`);
      } else if (m.t === "translation" && m.stage === "polished" && !QUIET) {
        process.stdout.write(`${JSON.stringify({ at: m.at, ko: m.ko })}\n`);
      } else if (m.t === "mic" && typeof m.heard === "boolean") {
        log(m.heard ? "OTTO 가 이 마이크를 듣습니다" : "OTTO 가 다른 마이크를 듣는 중 — 들은 것 화면에서 이 마이크를 고르면 듣습니다");
        out({ event: "mic", heard: m.heard });
      } else if (m.t === "busy") {
        void onBusy(ws, m.active ?? {});
      } else if (m.t === "replaced") {
        replaced = true;
        log(`${KIND_NAME[m.by] ?? "다른 기기"}(으)로 넘어가 멈춥니다 — 다시 켜려면 다시 실행하세요`);
        out({ event: "replaced", by: m.by ?? null, deviceId: m.deviceId ?? null });
      } else if (m.t === "rejected") log(`거절됨: ${m.reason}`);
      // layout·screen·settings·hud·hint·situation·recap·song·stash·pong 등은 안경용 — 무시해도 된다
    };
    ws.onclose = (ev) => {
      ready = false;
      ws = null;
      if (stopping) return;
      // 다른 기기로 넘어감: 다시 붙지 않는다(다시 붙으면 서로 빼앗는다)
      if (ev.code === REPLACED_CODE || replaced) {
        if (!replaced) out({ event: "replaced", by: null, deviceId: null });
        stopping = true;
        process.exit(EXIT_REPLACED);
      }
      if (ev.code === 4001) {
        // 기기 해제됨(또는 토큰이 틀림) → 토큰을 지우고 다시 연결 번호부터
        state.token = null;
        saveState(state);
      }
      log(`끊김(${ev.code} ${ev.reason || ""}) — ${retry / 1000}초 뒤 다시 붙습니다`);
      setTimeout(connect, retry);
      retry = Math.min(retry * 2, 30_000);
    };
    ws.onerror = () => {};
  };

  process.stdin.on("data", (chunk) => {
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= FRAME_BYTES) {
      const raw = pending.subarray(0, FRAME_BYTES);
      pending = pending.subarray(FRAME_BYTES);
      const now = Date.now();
      // 처음이거나 입력이 1초 넘게 밀렸다 쉬었으면 지금 시각에서 다시 센다
      if (clock === null || Math.abs(now - FRAME_MS - clock) > 1000) clock = now - FRAME_MS;
      const pcm = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      queue.push(frame(clock, gain.push(pcm)));
      clock += FRAME_MS;
      while (queue.length * FRAME_MS > MAX_QUEUE_MS) {
        queue.shift();
        droppedMs += FRAME_MS;
      }
    }
    flush();
  });

  const stop = () => {
    if (stopping) return;
    stopping = true;
    flush();
    if (ws && ready) {
      ws.send(JSON.stringify({ t: "stat", micOn: false }));
      ws.send(JSON.stringify({ t: "bye" }));
      setTimeout(() => ws?.close(1000, "멈춤"), 300);
    }
    setTimeout(() => process.exit(0), 600);
  };
  process.stdin.on("end", stop);
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  // 상태 보고(선택): 마이크 켜짐·끊긴 동안 버린 소리. micOn:false 를 보내면 OTTO 가 「소리 없음」 알림을 걸지 않는다
  setInterval(() => {
    if (ready && ws) ws.send(JSON.stringify({ t: "stat", micOn: true, ...(droppedMs ? { skippedMs: droppedMs } : {}) }));
  }, STAT_MS).unref();

  connect();
}

if (process.argv[1]?.endsWith("otto-mic.mjs")) main();
