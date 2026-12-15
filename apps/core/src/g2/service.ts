// G2 플러그인 소리 받기(모모 g2/service.ts 에서 옮김 — U14b). 플러그인이 otto-api.akadia.app/g2/stream (machine 리스너, Access 없음)으로 WebSocket 을 연다.
//   1. hello {deviceId, token?} — 토큰이 맞으면 ready, 없거나 틀리면 4자리 연결 번호(pair)를 준다.
//   2. 사용자가 OTTO 웹에서 그 번호를 허용하면 기기 토큰을 한 번 내려 준다(paired). DB(kv)에는 해시만.
//   3. 그 뒤 바이너리 프레임(녹음 시각 + PCM, stream.ts)을 받아 data/g2/<날짜>/ 에 그대로 쌓고, 끊긴 구간을 data/g2/log.jsonl 에 남긴다.
// 비밀값을 빌드에 넣지 않으려고 연결 번호 방식을 쓴다(.ehpk 는 Even 포털에 올라간다).
// 녹음이 2분 넘게 끊기면 웹 푸시로 알린다(g2.stream_lost).
import { dayBounds, localDay, localHm, localHms, ownerTimeZone, zonedMs } from "@otto/shared/tz";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { appendFileSync, createWriteStream, mkdirSync, readFileSync, renameSync, writeFileSync, type WriteStream } from "node:fs";
import type { IncomingMessage, Server } from "node:http";
import path from "node:path";
import type { Duplex } from "node:stream";
import { WebSocketServer, type RawData, type WebSocket } from "ws";
import type { ListenConversation, ListenSegment, ListenSong, ListenSuggestion, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { AudioRing } from "./rolling.ts";
import { Captions, toInt16, type Caption, type Engines } from "./captions.ts";
import { ConversationTracker } from "./conversations.ts";
import { RelevanceJudge } from "./relevance.ts";
import { INTERVAL_RANGE, SHOW_SEC_RANGE, showMsFor, type HintDraft, type HintScene, type HintSource, SuggestionJudge } from "./suggestions.ts";
import { calEvents } from "../calendar-pick.ts";
import { maskForAi } from "../talk-insights.ts";
import { MAX_TALK_CHARS as RECAP_TALK_CHARS, RECENT_MS as RECAP_RECENT_MS, RecapTeller, type RecapInput } from "./recap.ts";
import { glassPhrase, PHRASE_GLASS_MAX, PHRASE_SCENE, PHRASES_CONTEXT_MS, ReplyPhraseTeller } from "./reply-phrases.ts";
import { LiveNotesTeller, MAX_NEW_CHARS as NOTES_NEW_CHARS, type LiveNotes, type NotesInput } from "./live-notes.ts";
import { seedBook, VoiceBook, VoiceTracker } from "./voice-id.ts";
import type { VoiceEmbedder } from "./voiceprint.ts";
import { VoiceSamples } from "./voices.ts";
/** 지금 나오는 곡이 바뀌었나 보는 간격(음악이 끝나면 nowPlaying 이 1분 뒤 null — 그 뒤 이만큼 안에 지움) */
export const SONG_TICK_MS = 5_000;
import { NOW_SOUND_MS, SituationTeller, WINDOW_MS as SITUATION_WINDOW_MS, type SituationInput } from "./situation.ts";
import { GROUP_LABEL, groupOf, mergeMinutes, soundRuns, type SoundGroup, type SoundScene } from "./sound.ts";
import { ACC_MAX_M, distM, KEEP_MS as LOC_KEEP_MS, parseLoc, placeKey, stays, type LocPoint } from "./places.ts";
import type { KakaoLocal, PlaceName } from "./kakao.ts";
import { pluginShows } from "./schedule.ts";
import { OMI_GATE } from "./segmenter.ts";
import type { SonioxDraft, VadOptions } from "./sonioxline.ts";
import type { ShadowEvent } from "./vadshadow.ts";
import { AudioTally, Coverage, decodeFrame, pairCode, pcmMs, type Gap } from "./stream.ts";
import { Translations, type TranslateEngines, type Translation } from "./translations.ts";
import { hudKey, type Hud, type HudService } from "./hud.ts";
import { DEFAULT_LANGS, LISTEN_LANGS, normalizeLangs } from "./languages.ts";
import { hintKey, LiveFeed, type LiveCaption, type LiveHint, type LiveMemory } from "./live-feed.ts";
import { normalizeLayout, toLegacy, type G2Layout } from "@otto/shared/g2-layout";
import { language, t as tr } from "../i18n.ts";

/** 머문 곳 이름 붙이기 주기·한 번에 묻는 칸 수(칸 하나 = Kakao 15번) */
const NAME_EVERY_MS = 10 * 60_000;
const NAME_MAX = 10;
const DEVICES_KEY = "g2.devices";
/** 영어 자막 번역을 켰는가(기본 켬) */
const TRANSLATE_KEY = "g2.translate";
/** 회의록 쓰기 켬(11-17 사용자 「자동 감지 말고 사용자가 켜고 끌 수 있게」) — 값이 "on" 일 때만 쓴다(기본 끔) */
const LIVE_NOTES_KEY = "g2.liveNotes";
/** 안경에서 한 번 눌렀을 때 화면(위쪽 줄)이 보이는 초 */
const SCREEN_KEY = "g2.screenSec";
/** 위쪽 줄(대시보드) 늘 켜 두기(2026-10-27 사용자, 기본 끔) */
const ALWAYS_KEY = "g2.screenAlways";
/** 들릴 수 있는 언어(11-06, languages.ts — 쉼표로 이은 코드, 기본 한국어·영어) */
const LANGS_KEY = "g2.langs";
/** 기본 10초, 3~60초(2026-10-27 사용자: 0.2.x 의 5초는 너무 빨리 꺼진다 — 기본 10초, 설정에서 바꿈) */
export const SCREEN_SEC = 10;
export const SCREEN_SEC_RANGE = { min: 3, max: 60 } as const;
/** 플러그인 폰 화면 일정 칸에 보내는 수 */
const AGENDA_MAX = 20;
/** 글라스 화면 배치(OTTO 웹에서 고름) */
const LAYOUT_KEY = "g2.layout";
/** 사용자가 저장해 둔 배치(웹 설정 "내 배치") */
const SLOTS_KEY = "g2.layout.slots";
export const LAYOUT_SLOTS = 3;
export type LayoutSlot = { name: string; layout: G2Layout; savedAt: string } | null;
const PAIR_TTL_MS = 10 * 60_000;
const MAX_PENDING = 3;
/** 이만큼 다시 안 붙으면 "끊김" 알림 */
const LOST_AFTER_MS = 2 * 60_000;
/** 조각 시각이 이만큼 안쪽으로 어긋나면 이어진 소리로 본다(restamp) */
const JOIN_MS = 2000;
/** 소리 받기 합을 log.jsonl 에 남기는 간격(audio_min — stream.ts AudioTally) */
const TALLY_MS = 60_000;
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
/**
 * 웹 앱의 「폰 마이크로 듣기」(2026-11-14 사용자 「모모앱에서 g2 대신 폰마이크로 들을 수도 있는 기능」)가 쓰는 기기 ID.
 * 웹 앱이 브라우저 마이크 소리를 플러그인과 같은 규약(hello → 프레임)으로 /g2/stream 에 보낸다 — 받아쓰기·힌트·대화 정리는 안경과 같은 길.
 * 연결 번호 대신 웹 API(Access 로 사용자 확인)가 이 기기의 토큰을 내준다(webMicToken).
 */
export const WEB_MIC_ID = "web-phone-mic";
/** 웹 앱 폰 마이크가 소리를 보내는 경로 — 웹 리스너(같은 출처, Access 뒤)의 WebSocket. 이 길로는 WEB_MIC_ID 만 붙을 수 있다 */
export const WEB_MIC_PATH = "/api/g2/web-mic/stream";
/** Omi 웨어러블(O-56) 기기 ID·기본 이름 — 하나만 */
export const OMI_MIC_ID = "omi-wearable";
export const OMI_MIC_NAME = "Omi";

/**
 * 마이크 출처(O-25, 2026-12-10 사용자 「안경이든 어떤 기기든 마이크가 연결이 되면 그 이후 화면이나 기능은 동일」).
 * 기기 종류: glasses 안경 플러그인, phone 웹 브라우저 마이크(폰·맥 브라우저마다 따로), external 바깥 도구(otto-mic.mjs 등).
 * 연결된 마이크는 모두 붙어 있을 수 있고, 듣는 것(받아쓰기·대화·힌트·기록으로 가는 소리)은 한 번에 하나 — 「고른 마이크」.
 *   - 고르기: kv g2.mic.selected 에 기기 ID(그것만 듣는다 — 꺼져 있으면 아무것도 안 듣는다) 또는 없음(자동).
 *   - 자동: 소리를 보내는(ACTIVE_MS 안, 마이크 꺼짐 아님) 기기 가운데 가장 나중에 「켠」 것(claimAt). 같은 기기가 잠깐 끊겼다 다시 붙으면 앞 순서를 지킨다.
 *   - 고르지 않은 기기의 소리는 버린다(파일·받아쓰기 없음). 연결은 끊지 않는다 — 고르면 바로 그 소리를 듣는다.
 *   12-07 의 busy·takeover·replaced(4004 로 끊기)는 없앴다. 옛 클라이언트가 보내는 takeover 는 「이 기기를 고름」으로 받는다.
 */
export type MicKind = "glasses" | "phone" | "external";
/** 「지금 소리를 보내는 기기」: 마이크 꺼짐(stat micOn:false)이 아니고 마지막 소리 프레임(고르지 않은 것 포함)이 이 안쪽 */
export const ACTIVE_MS = 30_000;
/** 옛 규약(12-07): 다른 기기로 넘어가 닫힘. O-25 부터 core 는 보내지 않는다(클라이언트가 아직 알아듣는 값이라 남김) */
export const REPLACED_CODE = 4004;

/** hello 의 kind. 없으면(옛 플러그인·예제) 웹 마이크 ID 면 폰, build·shell 이 있거나 ID 가 g2-<16진> 이면 안경, 그 밖은 바깥 도구 */
export function micKind(m: Record<string, unknown>, deviceId: string): MicKind {
  if (m.kind === "glasses" || m.kind === "phone" || m.kind === "external") return m.kind;
  if (isWebMicId(deviceId)) return "phone";
  if ((m.build && typeof m.build === "object") || (m.shell && typeof m.shell === "object")) return "glasses";
  // 안경 플러그인의 기기 ID 는 g2-<임의 16진>(apps/g2 main.ts) — kind 를 적기 전에 짝 맺은 옛 줄을 목록에서 안경으로 보이게
  if (/^g2-[0-9a-f]{8,}$/.test(deviceId)) return "glasses";
  return "external";
}

/** Silero "판단만 기록" 하루 합(vadshadow.ts) */
export interface VadDay {
  /** Silero 가 말이라고 본 길이 */
  speechMs: number;
  /** Silero 로 여닫았다면 보냈을 길이 — sttMs 와 비교 */
  gateMs: number;
  /** Soniox 가 알아들은 말인데 Silero 로는 안 보냈을 곳: 길이·글자 수·번 */
  sileroMissMs: number;
  sileroMissChars: number;
  sileroMisses: number;
  /** Silero 는 말인데 소리 크기로는 안 보낸 곳 */
  energyMissMs: number;
}

interface DayStat {
  day: string;
  cov: Coverage;
  disconnects: number;
  sttMs?: number;
  vad?: VadDay;
}

export interface G2Device {
  id: string;
  tokenHash: string;
  createdAt: string;
  lastSeenAt: string | null;
  /** 기기 종류(2026-12-10~ 짝 맺을 때 적음 — 옛 줄은 없음, ID 로 짐작) */
  kind?: MicKind;
  /** 보이는 이름(hello name·웹이 준 브라우저 이름·사용자가 바꾼 이름) */
  name?: string;
}

/** 들은 것 화면의 마이크 한 줄(GET /api/g2/mics) */
export interface MicView {
  id: string;
  kind: MicKind;
  name: string;
  /** heard 듣는 중 · standby 붙어 있으나 고르지 않음 · quiet 붙어 있으나 소리 없음/마이크 꺼짐 · offline 끊김 · pending 허용 기다림 */
  state: "heard" | "standby" | "quiet" | "offline" | "pending";
  connected: boolean;
  /** 고른 마이크(자동이면 null 이 아니라 자동이 고른 것과 같다 — selection.pinned 로 가른다) */
  heard: boolean;
  /** 마지막으로 소리가 온 때(고르지 않아 버린 소리 포함) */
  lastSoundAt: string | null;
  lastSeenAt: string | null;
  connectedAt: string | null;
  battery: number | null;
  /** pending 일 때만: 기기에 뜬 4자리 번호 */
  code?: string;
  /** pending 일 때만: 요청 받은 때 */
  requestedAt?: string;
}

export interface MicSelection {
  /** 사용자가 고른 기기(없으면 자동) */
  pinned: string | null;
  /** 지금 듣는 기기(없으면 null) */
  heard: string | null;
}

/** 마이크 종류 낱말 */
export const MIC_KIND_LABEL: Record<MicKind, string> = {
  get glasses() {
    return tr("coreG2.micGlasses");
  },
  get phone() {
    return tr("coreG2.micBrowser");
  },
  get external() {
    return tr("coreG2.micExternal");
  },
};

/** 이름이 없는 기기의 이름 */
export function defaultMicName(kind: MicKind, deviceId: string): string {
  if (deviceId === WEB_MIC_ID) return tr("coreG2.micAppPhone");
  return kind === "glasses" ? tr("coreG2.micGlasses") : kind === "phone" ? tr("coreG2.micBrowserMic") : tr("coreG2.micExternalId", { id: deviceId.replace(/^(ext|theo)-/, "").slice(0, 4) });
}

/** hello·웹이 보낸 이름 다듬기(40자, 줄바꿈·제어 문자 없앰). 비면 null */
export function cleanMicName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return t || null;
}

/** 웹 브라우저 마이크 기기 ID: 옛 하나(WEB_MIC_ID) 또는 브라우저마다 web-<임의 글자> */
export const WEB_MIC_ID_RE = /^web-[A-Za-z0-9_-]{8,40}$/;
export const isWebMicId = (id: string) => id === WEB_MIC_ID || WEB_MIC_ID_RE.test(id);
const SELECTED_KEY = "g2.mic.selected";
/** 같은 기기의 연결 번호 요청 알림은 이 간격에 한 번(바깥 도구가 몇 분마다 다시 요청한다 — 2026-12-10 운영 log.jsonl) */
export const PAIR_NOTIFY_MS = 30 * 60_000;

/** 플러그인 빌드 버전(플러그인 vite.config.ts 가 넣음) */
export interface G2Build {
  version: string;
  sha: string;
  dirty: boolean;
  builtAt: string;
}

function parseBuild(v: unknown): G2Build | null {
  const b = v as Partial<G2Build> | null;
  if (!b || typeof b.version !== "string" || typeof b.sha !== "string" || typeof b.builtAt !== "string") return null;
  return { version: b.version.slice(0, 20), sha: b.sha.slice(0, 20), dirty: !!b.dirty, builtAt: b.builtAt.slice(0, 40) };
}

/** 껍데기(플러그인 0.4.0~ shell.ts) 정보 */
export interface G2Shell {
  build: G2Build;
  src: "remote" | "cache" | "bundled";
  waitMs: number;
  notes: string[];
}

export function parseShell(v: unknown): G2Shell | null {
  const o = v as Partial<G2Shell> | null;
  if (!o || typeof o !== "object") return null;
  const build = parseBuild(o.build);
  if (!build || (o.src !== "remote" && o.src !== "cache" && o.src !== "bundled")) return null;
  const waitMs = typeof o.waitMs === "number" && Number.isFinite(o.waitMs) ? Math.max(0, Math.round(o.waitMs)) : 0;
  const notes = Array.isArray(o.notes) ? o.notes.filter((x): x is string => typeof x === "string").slice(0, 6).map((x) => x.slice(0, 80)) : [];
  return { build, src: o.src, waitMs, notes };
}

/** 설치 안내에 쓰는 판: 껍데기가 있으면 껍데기(서버 판은 설치 없이 바뀐다), 없으면 플러그인 그대로 */
export const installedBuild = (build: G2Build | null, shell: G2Shell | null | undefined) => shell?.build ?? build;

/** 마지막으로 만든 설치 파일이 이 플러그인보다 새것인가 */
export const isNewer = (latest: G2Build | null, running: G2Build | null) =>
  !!latest && !!running && (latest.sha !== running.sha || latest.builtAt !== running.builtAt) && latest.builtAt > running.builtAt;

/** 플러그인이 10초마다 보내는 상태 */
export interface G2Stat {
  at: string;
  battery?: number;
  charging?: boolean;
  wearing?: boolean;
  micOn?: boolean;
  /** 플러그인이 아직 못 보내고 모아 둔 소리(ms) */
  bufferedMs?: number;
  /** 폰 → OTTO 올리기가 밀려 플러그인이 건너뛴 소리(ms, 이 연결에서 누적) */
  skippedMs?: number;
  /** 글라스↔폰 연결(SDK DeviceConnectType: connected·connecting·disconnected·connectionFailed·none) */
  glasses?: string;
  /** 글라스가 충전 케이스 안 */
  inCase?: boolean;
  /** 플러그인이 착용·케이스 때문에 마이크를 자동으로 끔(0.1.22~): case 케이스 안, off 벗음 */
  micHold?: "case" | "off";
  /** 벗거나 케이스에 넣으면 마이크 끄기 스위치(플러그인 폰 화면) */
  micAuto?: boolean;
  /** 플러그인이 SDK 에서 받은 소리(ms)·조각 수 — 플러그인을 켠 뒤 누적(OTTO 연결이 끊겨도 이어 셈). audio_min 의 phoneMs 로 */
  audioMs?: number;
  frames?: number;
  /** 폰 위치 받기 상태(0.2.5~ 플러그인 location.ts LocStatus + 보낸·모아 둔 수) — 웹 설정에서 디버깅용 */
  loc?: { start: string; fixes: number; empty: number; sent: number; buffered: number; lastFixAt: string | null; err: string | null };
}

interface Live {
  deviceId: string;
  kind: MicKind;
  ws: WebSocket;
  connectedAt: number;
  cov: Coverage;
  file: WriteStream | null;
  fileDay: string;
  /** 듣는 소리(고른 마이크)로 받은 마지막 프레임 */
  lastFrameAt: number | null;
  /** 마지막으로 소리 프레임이 온 때(고르지 않아 버린 것 포함) */
  signalAt: number | null;
  /** 자동 고르기의 차례: 이 기기를 「켠」 때(잠깐 끊겼다 다시 붙으면 앞 값) */
  claimAt: number;
  /** 이번에 소리를 보내기 시작한 시각(보내지 않다가 첫 프레임) */
  activeSince: number | null;
  /** 마이크가 꺼졌다(누름·벗음·케이스 안) 다시 켜졌다고 보고받은 시각 — 소리 없음은 이때부터 잰다 */
  micOnAt: number | null;
  stat: G2Stat | null;
  build: G2Build | null;
  /** 껍데기(0.4.0~): 설치한 껍데기 판·지금 판의 출처. 옛 플러그인은 없음 */
  shell: G2Shell | null;
  /** 연결은 살아 있는데 소리가 안 들어온다고 이미 알렸나(소리가 다시 오면 풀린다) */
  silentNotified: boolean;
  /** 다음 조각이 이어질 시각(앞 조각 시각 + 길이) — restamp */
  nextAt: number | null;
  /** 도착 간격이 0.5초 넘게 어긋난 조각 수(예전엔 이때마다 하던 말을 끊었다) */
  jitter: number;
}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
/** 시각 증명이 통하는 폭 */
export const PROOF_MS = 10 * 60_000;
const safeEq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const day = (ms: number) => localDay(ms); // 한국 날짜

/** 배치 메시지: layout2 는 v2(0.1.16~), layout 은 옛 플러그인이 읽는 예전 모양 */
const layoutMessage = (l: G2Layout) => ({ t: "layout", layout: toLegacy(l), layout2: l });

/** 원격 코드 시험 결과: 이름 12자·값 160자·12칸까지 */
export function probeFields(r: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(r).slice(0, 12)) {
    if (!/^[a-z]{1,12}$/.test(k)) continue;
    if (typeof v === "string") out[k] = v.slice(0, 160);
    else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
  }
  return out;
}

export class G2Service {
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly dir: string;
  private readonly now: () => number;
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
  private readonly pending = new Map<string, { deviceId: string; ws: WebSocket; at: number; build: G2Build | null; shell: G2Shell | null; kind: MicKind; name: string | null }>();
  /** busy 를 받고 대체(takeover)·취소(닫기)를 기다리는 연결 */
  /** 끊긴 기기의 자동 차례(claimAt)·끊긴 때 — 잠깐 끊겼다 다시 붙으면 차례를 지킨다 */
  private readonly lastClaim = new Map<string, { claimAt: number; droppedAt: number; quiet: boolean }>();
  /** 지금 듣는 기기(바뀌면 handoff) */
  private heard: string | null = null;
  /** 기기마다 마지막 연결 번호 알림 때 */
  private readonly pairNotified = new Map<string, number>();
  private readonly live = new Map<string, Live>();
  /** 기기별 마지막 연결이 끊긴 시각(다시 붙으면 지움) */
  private readonly lostTimers = new Map<string, NodeJS.Timeout>();
  /** 기기별 오늘(연결이 바뀌어도, core 를 다시 켜도 이어 셈 — data/g2/today.json): 받은 소리, 연결 끊김, 클라우드 받아쓰기로 보낸 소리(sttMs), Silero 비교 */
  private readonly today = new Map<string, DayStat>();
  /** 기기별 이번 1분 소리 받기 합(log.jsonl audio_min) */
  private readonly tallies = new Map<string, AudioTally>();
  /** 기기별 플러그인이 마지막으로 알린 누적 받은 소리(stat.audioMs·frames) — 다음 stat 과의 차이를 1분 합에 */
  private readonly phoneSeen = new Map<string, { ms: number; frames: number | null }>();
  private todayTimer: NodeJS.Timeout | undefined;
  /** 지금 상황 한 줄(g2/situation.ts) — 모델이 없거나 꺼 두면 null */
  private readonly situation: SituationTeller | null;
  /** 목소리 이름 붙이기 샘플(웹 G2 → 목소리, g2/voices.ts) */
  readonly voices: VoiceSamples;
  /** 목소리 장부·알아보기(O-63, voice-id.ts) — 모델이 없으면 tracker 없이 장부만 */
  readonly voiceBook: VoiceBook;
  private voiceModel: VoiceEmbedder | null = null;
  private voiceTracker: VoiceTracker | null = null;
  private voiceTimer: ReturnType<typeof setInterval> | undefined;
  private readonly voiceRings = new Map<string, AudioRing>();
  private readonly nowPlaying: ((deviceId: string) => { artist: string; title: string } | null) | null;
  private situationTimer: NodeJS.Timeout | undefined;
  private readonly recap: RecapTeller | null;
  private recapTimer: NodeJS.Timeout | undefined;
  private readonly notes: LiveNotesTeller | null;
  private readonly phrases: ReplyPhraseTeller | null;
  private notesTimer: NodeJS.Timeout | undefined;
  /** 지금 나오는 곡 보내기(11-05~): 기기마다 마지막으로 보낸 「가수 - 제목」(끝나면 빈 글) */
  private readonly songSent = new Map<string, string>();
  private songTimer: NodeJS.Timeout | undefined;
  /** 상시 청취 ③: 확정 문장을 대화로 묶는다(120초 조용하면 닫음) */
  private readonly conversations: ConversationTracker;
  private convTimer: NodeJS.Timeout | undefined;
  /** 상시 청취 ④: 닫힌 대화를 남길지 버릴지(규칙 → haiku → 실패하면 남김) */
  private readonly judge: RelevanceJudge;
  /** 실시간 비서 2단계: 확정 문장에서 약속·기한(규칙 → haiku) → 안경에 한 줄 카드 + 힌트 기록(나중에 점수) */
  readonly suggestions: SuggestionJudge;
  private suggestTimer: NodeJS.Timeout | undefined;
  private todayDirty = false;

  /** 마지막으로 만든 플러그인 설치 파일의 버전 파일(apps/g2/dist/version.json) */
  private readonly latestFile: string | undefined;
  /** 실시간 자막(받아쓰기 엔진이 있을 때만) */
  private readonly captions: Captions | null;
  /** 기기별 최근 확정 자막(OTTO 웹에 보임). ko: 영어 말의 번역 */
  /** 최근 확정 자막(웹 보기용) */
  private readonly recent = new Map<string, (Caption & { ko?: string })[]>();
  /** 영어 자막 번역(번역 엔진이 있을 때만) */
  private readonly translations: Translations | null;
  private readonly hud: HudService | null;
  private hudTimer: NodeJS.Timeout | undefined;
  private lastHud: Hud | null = null;
  private lastHudKey = "";
  private lastAgendaKey = "";

  private readonly soundsOf: () => SoundScene | null;
  private readonly ownsSounds: boolean;
  private get sounds(): SoundScene | null {
    return this.soundsOf();
  }
  /** 앱에서 안경 실시간 보기(GET /api/g2/live — live-feed.ts): 안경으로 보내는 자막·번역·힌트·요점·상황·곡을 웹에도 */
  readonly liveFeed: LiveFeed;
  private readonly kakao: KakaoLocal | null;
  private nameTimer: ReturnType<typeof setInterval> | undefined;
  private naming = false;
  constructor(deps: {
    repo: Repo;
    bus: EventBus;
    dataDir: string;
    latestBuildFile?: string;
    /** 받아쓰기 엔진(없으면 자막 없이 소리만 쌓는다) */
    engines?: Engines;
    /** 번역 엔진(없으면 번역 없이) */
    translate?: TranslateEngines;
    /** 글라스 HUD(날씨·일정·세션) */
    hud?: HudService;
    /** Silero 말소리 판별(없으면 소리 크기로만) */
    vad?: VadOptions;
    /** 모델에 한 번 묻기(대화 버릴지 판단·들은 제안) — 없으면 애매한 대화는 모두 남기고 제안은 만들지 않는다 */
    ask?: (system: string, prompt: string) => Promise<string>;
    /** 모델 지시에서 안경 주인을 부르는 이름(cfg.ownerName — OTTO_OWNER_NAME). 없으면 「사용자」 */
    ownerName?: string;
    /** 주인 신상 한두 문장(cfg.ownerProfile — OTTO_OWNER_PROFILE). 비면 지시에 넣지 않는다 */
    ownerProfile?: string;
    /** 머문 곳 이름(Kakao Local, g2/kakao.ts). 없으면 좌표만 */
    kakao?: KakaoLocal;
    /** 소리 상황 1단계 — 1분마다 소리 종류 요약(g2/sound.ts). 없으면 안 한다 */
    sounds?: SoundScene | (() => SoundScene | null);
    /** 새 힌트 장면 모듈(지난 이야기·찾아봄·요점 — research/2026-10-28-힌트-쓸모/계획.md) */
    hintSources?: readonly HintSource[];
    /** 「내 일」 혼잣말 물음을 사용자의 기록에서 찾아 답(궁금증 kind mine — suggestions.ts). 없으면 버림 */
    hintMine?: (deviceId: string, question: string, context: string) => Promise<string | null>;
    /** 힌트 판단 장면(없으면 운영값 — 궁금증 답만). 시험이 약속·기한을 켤 때 */
    hintScenes?: readonly HintScene[];
    /** 지금 상황 한 줄(안경 맨 아래 줄, 0.3.7~). 기본 켬(ask 가 있을 때). false 면 안 함 */
    situation?: boolean;
    /** 지금 대화 요점(안경 힌트 칸, 0.3.11~ — g2/recap.ts). 기본 켬(ask 가 있을 때). false 면 안 함 */
    recap?: boolean;
    /** 실시간 회의록·대화록(앱 실시간 보기, g2/live-notes.ts). 기본 켬(ask 가 있을 때). false 면 안 함 */
    liveNotes?: boolean;
    /** 실시간 기록을 물을 곳(없으면 ask) — main.ts 가 생각 없이 바로 답하는 호출을 준다 */
    notesAsk?: (system: string, prompt: string) => Promise<string>;
    /** 영어 답 표현(앱 실시간 보기, g2/reply-phrases.ts). 기본 켬(ask 가 있을 때). false 면 안 함 */
    replyPhrases?: boolean;
    /** 지금 나오는 곡(음악 찾기 SongFinder.nowPlaying) — 지금 상황 줄에 「가수 - 제목」 */
    nowPlaying?: (deviceId: string) => { artist: string; title: string } | null;
    now?: () => number;
    /** OTTO: false 면 타이머·이어 하기를 start() 를 부를 때까지 미룬다(모듈 background). 기본 켬(모모 시험 그대로) */
    start?: boolean;
  }) {
    // OTTO: 소리 분류는 asr 모듈 background 가 뒤늦게 만든다 — 함수로도 받는다(그때는 닫기도 asr 몫)
    const sounds = deps.sounds;
    this.soundsOf = typeof sounds === "function" ? sounds : () => sounds ?? null;
    this.ownsSounds = typeof sounds !== "function" && !!sounds;
    this.nowPlaying = deps.nowPlaying ?? null;
    this.kakao = deps.kakao ?? null;
    this.latestFile = deps.latestBuildFile;
    this.captions = deps.engines
      ? new Captions(deps.engines, (d, c) => this.caption(d, c), {
          // 클라우드 받아쓰기에 보낸 소리(연결 하나씩) — 요금·"보낸 시간 / 들은 시간" 비율
          usage: (d, ms, fillMs) => {
            // fillMs: 그중 끊긴 곳을 무음으로 채워 보낸 길이(sonioxline.ts KEEP_GAP_MS — 2026-10-29)
            this.log({ t: "stt", deviceId: d, provider: "soniox", ms, fillMs });
            const t = this.today.get(d);
            if (t) t.sttMs = (t.sttMs ?? 0) + ms;
            this.todayDirty = true;
          },
          log: (m) => console.log(`[otto-core] ${m}`),
          // Omi 는 소리가 작아 기준을 낮춘다(segmenter.ts OMI_GATE)
          gate: (d) => (d === OMI_MIC_ID ? OMI_GATE : undefined),
          ...(deps.vad ? { vad: deps.vad, shadow: (d: string, e: ShadowEvent) => this.shadow(d, e) } : {}),
          // Soniox 번역문(번역을 켠 연결) — 자막과 따로 온다
          translation: (d: string, t: SonioxDraft) => {
            if (this.translateOn()) this.translations?.soniox(d, t);
          },
        })
      : null;
    this.translations = deps.translate
      ? new Translations(deps.translate, (d, t) => this.translated(d, t), {
          // 코드 검사에서 떨어진 다듬기·대신 번역: 글은 남기지 않고 길이·까닭만(원문은 같은 자막 번호로 transcript 에)
          reject: (d, r) => this.log({ t: "translate_reject", deviceId: d, ...r }),
        })
      : null;
    this.hud = deps.hud ?? null;
    this.repo = deps.repo;
    this.bus = deps.bus;
    this.dir = path.join(deps.dataDir, "g2");
    this.voices = new VoiceSamples(deps.dataDir);
    this.voiceBook = new VoiceBook(deps.repo.db, deps.dataDir, () => this.now());
    this.now = deps.now ?? Date.now;
    this.liveFeed = new LiveFeed({ now: this.now });
    this.loadToday();
    this.situation =
      deps.ask && deps.situation !== false
        ? new SituationTeller({
            ask: deps.ask,
            input: (d) => this.situationInput(d),
            send: (d, l) => {
              const live = this.live.get(d);
              if (live) this.send(live.ws, { t: "situation", text: l.text, at: new Date(l.at).toISOString() });
              this.liveFeed.emit({ t: "situation", deviceId: d, text: l.text, at: new Date(l.at).toISOString() });
              this.log({ t: "situation", deviceId: d, chars: l.text.length });
            },
            now: this.now,
            log: (m) => console.log(`[otto-core] ${m}`),
          })
        : null;
    this.recap =
      deps.ask && deps.recap !== false
        ? new RecapTeller({
            ask: deps.ask,
            ...(deps.ownerName ? { ownerName: deps.ownerName } : {}),
            input: (d) => this.recapInput(d),
            send: (d, r) => {
              const live = this.live.get(d);
              if (live) this.send(live.ws, { t: "recap", lines: r.lines, at: new Date(r.at).toISOString() });
              this.liveFeed.emit({ t: "recap", deviceId: d, lines: r.lines, at: new Date(r.at).toISOString() });
              this.log({ t: "recap", deviceId: d, n: r.lines.length });
            },
            now: this.now,
            log: (m) => console.log(`[otto-core] ${m}`),
          })
        : null;
    this.notes =
      deps.ask && deps.liveNotes !== false
        ? new LiveNotesTeller({
            ask: deps.notesAsk ?? deps.ask,
            ...(deps.ownerName ? { ownerName: deps.ownerName } : {}),
            input: (d, since) => this.notesInput(d, since),
            send: (d, n) => {
              this.liveFeed.emit({ t: "notes", deviceId: d, notes: n });
              this.log({ t: "notes", deviceId: d, ...(n ? { conversation: n.conversationId, kind: n.kind, lines: n.lines, topics: n.topics.length, ended: n.ended } : { cleared: true }) });
            },
            now: this.now,
            log: (m) => console.log(`[otto-core] ${m}`),
          })
        : null;
    this.phrases =
      deps.ask && deps.replyPhrases !== false
        ? new ReplyPhraseTeller({
            ask: deps.ask,
            ...(deps.ownerName ? { ownerName: deps.ownerName } : {}),
            context: (seg) => {
              const from = Date.parse(seg.startAt) - PHRASES_CONTEXT_MS;
              return this.repo.listSegments(seg.conversationId).filter((x) => x.id < seg.id && Date.parse(x.startAt) >= from);
            },
            mask: maskForAi,
            send: (d, p) => {
              this.liveFeed.emit({ t: "phrases", deviceId: d, phrases: p });
              this.log({ t: "phrases", deviceId: d, ...(p ? { conversation: p.conversationId, count: p.phrases.length } : { cleared: true }) });
              // 안경에도(11-17 사용자): 물음에 바로 답해야 쓸모가 있다 — 빈도·카드 간격을 보지 않는다(같은 기기 15초에 한 번은 ReplyPhraseTeller 가 지킨다)
              if (p) this.sceneHint(d, PHRASE_SCENE, { title: glassPhrase(p), quote: p.question, rule: "p1", kind: "phrase", key: `seg:${p.segmentId}`, titleMax: PHRASE_GLASS_MAX }, { force: true });
            },
            now: this.now,
            log: (m) => console.log(`[otto-core] ${m}`),
          })
        : null;
    this.judge = new RelevanceJudge({
      repo: this.repo,
      ask: deps.ask ?? null,
      log: (m) => console.log(`[otto-core] ${m}`),
      onJudged: (j) => {
        this.log({ t: "conversation_judged", id: j.conversation.id, decision: j.decision, by: j.by });
        this.bus.publish("g2.conversation_judged", { id: j.conversation.id, decision: j.decision });
      },
    });
    this.conversations = new ConversationTracker(this.repo, (c) => {
      this.log({ t: "conversation_closed", deviceId: c.deviceId, id: c.id, from: c.startedAt, to: c.endedAt, segments: c.segments, chars: c.chars });
      this.bus.publish("g2.conversation_closed", { id: c.id, deviceId: c.deviceId });
      void this.judge.judge(c.id);
    });
    this.suggestions = new SuggestionJudge({
      repo: this.repo,
      ask: deps.ask ?? null,
      ...(deps.ownerName ? { ownerName: deps.ownerName } : {}),
      ...(deps.ownerProfile ? { ownerProfile: deps.ownerProfile } : {}),
      now: this.now,
      ...(deps.hintScenes ? { scenes: deps.hintScenes } : {}),
      ...(deps.hintSources ? { sources: deps.hintSources } : {}),
      ...(deps.hintMine ? { mine: deps.hintMine } : {}),
      log: (m) => console.log(`[otto-core] ${m}`),
      // 그 말을 들은 글라스에만. 안경엔 종류·제목·날짜만(인용·문맥은 안 보냄 — 궁금증 답은 제목이 답). 옛 플러그인은 모르는 메시지라 무시한다
      show: (s) => {
        const live = this.live.get(s.deviceId);
        if (!live) return false;
        // head: 안경 머리글(0.2.7~ 플러그인이 주제 줄로, 옛 것은 모르는 칸이라 버리고 장면 이름으로 — 새 장면은 「힌트」)
        const head = this.suggestions.headOf(s.scene);
        this.send(live.ws, { t: "hint", id: s.id, scene: s.scene, kind: s.kind, title: s.title, due: s.due, time: s.dueTime, showMs: showMsFor(this.suggestions.settings(), s), ...(head ? { head } : {}), detail: s.quote });
        return true;
      },
      // 기록엔 번호·종류·규칙·지연·안경 표시 결과만(글 없음)
      onSuggested: (s) => {
        this.log({ t: "suggestion", deviceId: s.deviceId, id: s.id, kind: s.kind, rule: s.rule, lagMs: s.lagMs, shown: s.shown });
        this.bus.publish("g2.suggestion", { id: s.id });
        this.liveFeed.emit({ t: "hint", deviceId: s.deviceId, h: this.liveHint(s), key: hintKey(s.scene, s.title) });
      },
      // 차례 기다리는 힌트도 앱 실시간 보기엔 바로(안경엔 15초 간격으로 차례대로)
      onQueued: (v, saidAt) => {
        const head = this.suggestions.headOf(v.scene);
        this.liveFeed.emit({
          t: "hint_wait",
          deviceId: v.deviceId,
          w: { key: hintKey(v.scene, v.title), scene: v.scene, ...(head ? { head } : {}), kind: v.kind, title: v.title, quote: v.quote, saidAt },
        });
      },
      onSkipped: (reason, rule) => this.log({ t: "suggestion_skipped", reason, rule }),
      // 일정 확인 힌트: HUD 가 5분마다 받아 둔 일정(메모리 — 기다리지 않음)
      ...(this.hud ? { calendar: () => this.hud!.calendar(this.now()) } : {}),
      // 새 장면(일정 확인)은 그릴 줄 아는 플러그인(0.1.25~)에만 — 옛 플러그인(0.1.24 까지)은 날짜를 두 번 쓰고 「누르면 담기」를 붙여 그린다.
      // 붙어 있지 않은 기기는 막지 않는다(기록만 「안경 연결 없음」). hello 에 빌드 정보가 없으면 옛 것으로 본다
      accepts: (deviceId, scene) => {
        const live = this.live.get(deviceId);
        return !live || pluginShows(scene, live.build?.version);
      },
    });
    // OTTO: 타이머·모델을 부르는 이어 하기는 start() 로 뗐다(모듈 background — OTTO_BACKGROUND=off 면 안 돎). 시험(모모 그대로)은 기본 켬
    if (deps.start !== false) this.start();
  }

  private started = false;

  /**
   * 뒤 작업 시작(OTTO U14b): 대화 닫기(10초)·오늘 합 저장(1분)·HUD(30초)·지금 상황·요점(1분)·회의록(5초)·곡(5초)·머문 곳 이름(10분)·
   * 힌트 기록 지우기(켤 때·한 시간), 꺼져 있는 동안 닫혔거나 판단하다 끊긴 대화 다시 판단. 모모는 생성자에서 했다.
   */
  start(): void {
    if (this.started) return;
    this.started = true;
    const every = (fn: () => void, ms: number) => {
      const t = setInterval(fn, ms);
      t.unref();
      return t;
    };
    if (this.kakao) this.nameTimer = every(() => void this.nameStays(), NAME_EVERY_MS);
    if (this.hud) this.hudTimer = every(() => void this.pushHud(), 30_000);
    this.todayTimer = every(() => this.saveToday(), 60_000);
    if (this.situation) this.situationTimer = every(() => void this.situation!.tick([...this.live.keys()]), 60_000);
    if (this.nowPlaying)
      this.songTimer = every(() => {
        for (const d of this.live.keys()) this.pushSong(d);
      }, SONG_TICK_MS);
    if (this.recap) this.recapTimer = every(() => void this.recap!.tick([...this.live.keys()]), 60_000);
    if (this.notes)
      // 붙어 있는 기기 + 방금 끊긴 기기(대화가 닫히면 마무리를 쓰게 — 기록이 있는 기기)
      this.notesTimer = every(() => {
        // 꺼 두었으면 묻지 않는다(쓰던 기록은 그대로 남는다 — 다시 켜면 그 뒤 말부터 잇는다)
        if (this.liveNotesOn()) void this.notes!.tick([...new Set([...this.live.keys(), ...this.notesDevices])]);
      }, 5_000);
    // 꺼져 있는 동안 닫혔거나 판단하다 끊긴 대화
    void this.judge.recover();
    // 지울 때가 된 힌트 기록(점수 없음 7일·점수 매김/담음 30일) — 켤 때와 한 시간마다
    this.sweepSuggestions();
    this.suggestTimer = every(() => this.sweepSuggestions(), 3600_000);
    this.convTimer = every(() => this.conversations.tick(this.now()), 10_000);
  }

  /** Silero 판단만 기록하는 모드의 결과를 오늘 합에 — 놓친 말은 글자째 기록(Silero 로 바꿔도 되는지 보려고) */
  private shadow(deviceId: string, e: ShadowEvent): void {
    const t = this.today.get(deviceId);
    if (!t) return;
    const v = (t.vad ??= { speechMs: 0, gateMs: 0, sileroMissMs: 0, sileroMissChars: 0, sileroMisses: 0, energyMissMs: 0 });
    if (e.kind === "region") {
      v.speechMs += e.ms;
      v.gateMs += e.gateMs;
    } else if (e.kind === "silero_miss") {
      v.sileroMissMs += e.ms;
      v.sileroMissChars += e.text.length;
      v.sileroMisses++;
      this.log({ t: "vad_silero_miss", deviceId, from: new Date(e.at).toISOString(), ms: Math.round(e.ms), text: e.text });
    } else {
      v.energyMissMs += e.ms;
      this.log({ t: "vad_energy_miss", deviceId, from: new Date(e.at).toISOString(), ms: Math.round(e.ms) });
    }
    this.todayDirty = true;
  }

  private todayFile(): string {
    return path.join(this.dir, "today.json");
  }

  /** core 를 다시 켜도 오늘 합이 이어지게 */
  private loadToday(): void {
    try {
      const saved = JSON.parse(readFileSync(this.todayFile(), "utf8")) as Record<string, Omit<DayStat, "cov"> & { cov: Partial<Coverage> }>;
      const d = day(this.now());
      for (const [id, t] of Object.entries(saved)) {
        if (t.day !== d) continue;
        this.today.set(id, { ...t, cov: Object.assign(new Coverage(), t.cov) });
      }
    } catch {
      // 처음이거나 깨짐 — 새로 센다
    }
  }

  private saveToday(): void {
    if (!this.todayDirty) return;
    this.todayDirty = false;
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const tmp = `${this.todayFile()}.tmp`;
      // 끊긴 구간 목록은 최근 것만(파일이 커지지 않게)
      const out = Object.fromEntries([...this.today].map(([id, t]) => [id, { ...t, cov: { ...t.cov, gaps: t.cov.gaps.slice(-50) } }]));
      writeFileSync(tmp, JSON.stringify(out), { mode: 0o600 });
      renameSync(tmp, this.todayFile());
    } catch (err) {
      console.warn(`[otto-core] g2 오늘 합 저장 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** machine 리스너의 /g2/stream 업그레이드를 받는다 */
  attach(server: Server): void {
    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (!this.upgradeMachine(req, socket, head)) socket.destroy();
    });
  }

  /** machine 리스너 업그레이드 중 /g2/stream 만 받는다. 내 경로가 아니면 false(OTTO modules/g2.ts 가 다른 모듈과 경로로 나눈다) */
  upgradeMachine(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (!req.url?.startsWith("/g2/stream")) return false;
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws));
    return true;
  }

  /**
   * 웹 리스너의 WEB_MIC_PATH 업그레이드를 받는다(웹 앱 폰 마이크). 웹 리스너에는 다른 WebSocket 이 없어 그 밖의 업그레이드는 끊는다.
   * 이 길로는 웹 마이크 기기만 — 토큰이 틀리면 연결 번호를 묻지 않고 닫는다(4001).
   */
  attachWeb(server: Server): void {
    server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      if (!this.upgradeWeb(req, socket, head)) socket.destroy();
    });
  }

  /** 웹 리스너 업그레이드 중 WEB_MIC_PATH 만 받는다. 내 경로가 아니면 false(웹 리스너에서 경로로 나누는 쪽 — main.ts, 받아쓰기 dictate.ts 와 함께) */
  upgradeWeb(req: IncomingMessage, socket: Duplex, head: Buffer): boolean {
    if (req.url?.split("?")[0] !== WEB_MIC_PATH) return false;
    this.wss.handleUpgrade(req, socket, head, (ws) => this.accept(ws, true));
    return true;
  }

  /** HUD 를 새로 모아 바뀌었으면 연결된 글라스 모두에. force: 막 붙은 연결에는 바뀌지 않았어도 */
  private async pushHud(ws?: WebSocket): Promise<void> {
    if (!this.hud) return;
    try {
      const h = await this.hud.refresh();
      const key = hudKey(h);
      this.lastHud = h;
      if (ws) this.send(ws, { t: "hud", ...h });
      else if (key !== this.lastHudKey) for (const l of this.live.values()) this.send(l.ws, { t: "hud", ...h });
      this.lastHudKey = key;
      this.pushAgenda(ws);
    } catch (e) {
      console.warn(`[otto-core] HUD 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  private closed = false;

  close(): void {
    this.closed = true;
    clearInterval(this.hudTimer);
    clearInterval(this.todayTimer);
    clearInterval(this.convTimer);
    clearInterval(this.suggestTimer);
    clearInterval(this.nameTimer);
    clearInterval(this.situationTimer);
    clearInterval(this.recapTimer);
    clearInterval(this.notesTimer);
    clearInterval(this.songTimer);
    this.suggestions.close();
    clearInterval(this.voiceTimer);
    this.voiceTracker?.close();
    this.voiceTracker = null;
    this.liveFeed.close();
    if (this.ownsSounds) this.sounds?.close();
    for (const d of [...this.tallies.keys()]) this.flushTally(d);
    this.saveToday();
    for (const l of this.live.values()) l.ws.close(1001, tr("coreG2.closeShutdown"));
    for (const t of this.lostTimers.values()) clearTimeout(t);
    this.wss.close();
  }

  // ── 웹(사용자)이 쓰는 것 ─────────────────────────────

  devices(): G2Device[] {
    try {
      return JSON.parse(this.repo.getKv(DEVICES_KEY) ?? "[]") as G2Device[];
    } catch {
      return [];
    }
  }

  private saveDevices(list: G2Device[]): void {
    this.repo.setKv(DEVICES_KEY, JSON.stringify(list));
  }

  /** 마지막으로 만든 설치 파일 버전(없으면 null) */
  latest(): G2Build | null {
    if (!this.latestFile) return null;
    try {
      return parseBuild(JSON.parse(readFileSync(this.latestFile, "utf8")));
    } catch {
      return null;
    }
  }

  private locationToday(): number {
    try {
      const day = localDay(this.now());
      const from = new Date(zonedMs(day)).toISOString();
      return this.repo.locations(from, new Date(Date.parse(from) + 86_400_000).toISOString()).length;
    } catch {
      return 0;
    }
  }

  private lastLocation() {
    try {
      const l = this.repo.lastLocation();
      return l ? { at: l.at, lat: l.lat, lon: l.lon, acc: l.acc } : null;
    } catch {
      return null;
    }
  }

  /** 그 한국 날짜(YYYY-MM-DD)의 소리 1분 요약과 이어진 토막 */
  soundDay(day: string) {
    const from = new Date(zonedMs(day)).toISOString();
    const to = new Date(Date.parse(from) + 86_400_000).toISOString();
    const minutes = mergeMinutes(this.repo.soundMinutes(from, to));
    const songs = this.repo.songs(from, to).map(({ at, artist, title, album, link }) => ({ at, artist, title, album, link }));
    return { day, on: !!this.sounds, minutes, runs: soundRuns(minutes), songs };
  }

  /**
   * 대화 정리에 붙일 그 시간의 둘레(2026-10-29 사용자 「상황인식」): 소리 분류 토막·자주 난 소리 라벨·머문 곳 이름·찾은 노래. 아무것도 없으면 null.
   * 받아 쓴 글은 넣지 않는다(정리 쪽이 따로 보낸다). 좌표는 보내지 않고 이름만.
   */
  surroundings(from: string, to: string): string | null {
    const f = Date.parse(from);
    const t = Date.parse(to);
    const hm = (ms: number) => localHm(ms);
    const lines: string[] = [];
    // 소리: 잡음·조용함을 뺀 토막(2분 이상, 없으면 1분짜리도), 10개까지 + 많이 난 라벨
    const minutes = mergeMinutes(this.repo.soundMinutes(new Date(f - 60_000).toISOString(), new Date(t + 60_000).toISOString()));
    const runs = soundRuns(minutes).filter((r) => r.main !== "noise");
    const shown = (runs.some((r) => r.minutes >= 2) ? runs.filter((r) => r.minutes >= 2) : runs).slice(0, 10);
    const label = (g: string) => GROUP_LABEL[g as SoundGroup] ?? g;
    if (shown.length) lines.push(`소리(1분마다 분류한 대표 소리, 잡음 뺌): ${shown.map((r) => `${hm(Date.parse(r.from))}~${hm(Date.parse(r.to))} ${label(r.main)}`).join(" · ")}`); // i18n-ignore — 모델 자료
    const counts = new Map<string, number>();
    for (const m of minutes) for (const [l, n] of m.top) if (groupOf(l) !== "noise") counts.set(l, (counts.get(l) ?? 0) + n);
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (top.length) lines.push(`자주 난 소리 라벨(3초 창 수): ${top.map(([l, n]) => `${l} ${n}`).join(", ")}`); // i18n-ignore — 모델 자료
    // 머문 곳: 그 시간과 겹치는 체류점(앞뒤로 넉넉히 읽어 묶는다), 이름이 붙은 것만
    const list = stays(this.repo.locations(new Date(f - 3 * 3600_000).toISOString(), new Date(t + 30 * 60_000).toISOString())).filter(
      (x) => Date.parse(x.to) >= f && Date.parse(x.from) <= t,
    );
    const names = this.repo.placeNames(list.map((x) => placeKey(x.lat, x.lon)));
    const places = list.flatMap((x) => {
      const raw = names.get(placeKey(x.lat, x.lon));
      if (!raw) return [];
      const n = JSON.parse(raw) as PlaceName;
      const name = [n.place ? `${n.place}${n.category ? `(${n.category})` : ""}` : null, n.region].filter(Boolean).join(" · ");
      return name ? [`${hm(Date.parse(x.from))}~${hm(Date.parse(x.to))} ${name} 근처`] : []; // i18n-ignore — 모델 자료
    });
    if (places.length) lines.push(`머문 곳(폰 위치 근처 장소, 가장 가까운 가게 이름일 뿐 실제로 그 안인지는 모름): ${places.join(" · ")}`); // i18n-ignore — 모델 자료
    const songs = this.repo.songs(new Date(f - 60_000).toISOString(), new Date(t + 60_000).toISOString());
    if (songs.length) lines.push(`들은 노래(노래 찾기): ${songs.map((x) => `${hm(Date.parse(x.at))} ${x.artist} — ${x.title}`).join(" · ")}`); // i18n-ignore — 모델 자료
    return lines.length ? lines.join("\n") : null;
  }

  /**
   * 지금 상황 한 줄의 자료(g2/situation.ts): 그 기기의 최근 10분 소리 분류·지금 있는 곳(동 이름·근처 가게·머묾/이동 중)·
   * 지금(곧) 일정·최근 5분 받아쓴 말(가림, 12줄·800자 안). 좌표는 넣지 않는다.
   */
  async situationInput(deviceId: string): Promise<SituationInput> {
    const now = this.now();
    const from = new Date(now - SITUATION_WINDOW_MS).toISOString();
    const to = new Date(now + 60_000).toISOString();
    const hm = (ms: number) => localHm(ms);
    // 소리
    const minutes = mergeMinutes(this.repo.soundMinutes(from, to).filter((m) => m.deviceId === deviceId));
    const counts = new Map<string, number>();
    for (const m of minutes) for (const [l, n] of m.top) if (groupOf(l) !== "noise") counts.set(l, (counts.get(l) ?? 0) + n);
    /** 분들 → 「말소리 6분 · 음악 3분」(잡음 뺌, 잡음뿐이면 「잡음·조용함뿐」, 없으면 null) */
    const soundText = (ms: typeof minutes) => {
      const by = new Map<string, number>();
      for (const m of ms) if (m.main !== "noise") by.set(m.main, (by.get(m.main) ?? 0) + 1);
      return by.size
        ? [...by.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([g, n]) => `${GROUP_LABEL[g as SoundGroup] ?? g} ${n}분`) // i18n-ignore — 모델 자료
            .join(" · ")
        : ms.length
          ? "잡음·조용함뿐" // i18n-ignore — 모델 자료
          : null;
    };
    const sounds = soundText(minutes);
    // 지금(최근 3분) — 10-30 사용자 「조용한 곳에 왔는데 계속 음악 듣는 중」
    const nowSounds = soundText(minutes.filter((m) => Date.parse(m.minuteAt) >= now - NOW_SOUND_MS - 60_000));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    // 지금 있는 곳(10-29 사용자 「현재 위치가 안 뜬다」 — 머문 곳이 아니어도 늘): 마지막 위치(10분 안)의 동 이름·근처 가게(이름 캐시, 없으면 Kakao 한 번),
    // 이어지는 머문 곳이면 몇 분째, 최근 10분에 300m 넘게 움직였으면 이동 중
    let place: string | null = null;
    let area: string | null = null;
    const pts = this.repo.locations(new Date(now - 3 * 3600_000).toISOString(), to).filter((p) => p.deviceId === deviceId);
    const recent = pts.filter((p) => Date.parse(p.at) >= now - SITUATION_WINDOW_MS && (p.acc === null || p.acc <= ACC_MAX_M));
    const last = recent.at(-1);
    if (last) {
      const n = await this.placeNameAt(last.lat, last.lon);
      area = n?.region ?? null;
      const near = n?.place ? `${n.place}${n.category ? `(${n.category})` : ""}` : null;
      const cur = stays(pts).filter((x) => now - Date.parse(x.to) <= SITUATION_WINDOW_MS).at(-1);
      const first = recent[0]!;
      const d = distM(first, last);
      const min = (Date.parse(last.at) - Date.parse(first.at)) / 60_000;
      const where = [area, near ? `근처 가게 ${near}` : null].filter(Boolean).join(", ") || "이름 모르는 곳"; // i18n-ignore — 모델 자료
      if (cur) place = `${where} — ${Math.round((Date.parse(cur.to) - Date.parse(cur.from)) / 60_000)}분째 머묾`; // i18n-ignore — 모델 자료
      else if (d >= 300 && min > 0) place = `${area ? `${area} 부근` : "어딘가"} 이동 중(최근 ${Math.round(min)}분에 ${(d / 1000).toFixed(1)}km, 시속 약 ${Math.round(d / 1000 / (min / 60))}km)`; // i18n-ignore — 모델 자료
      else place = where;
    }
    // 일정(노래는 모델에 주지 않고 코드가 줄에 붙인다 — situation.ts)
    const ev = calEvents(this.hud?.calendar(now)?.items ?? [], now)
      .filter((e) => !e.allDay && !e.ended && e.s <= now + 15 * 60_000)
      .sort((a, b) => a.s - b.s)[0];
    const event = ev ? `${ev.now ? "지금" : `${hm(ev.s)} 시작`} 「${ev.title}」${ev.e ? ` ~${hm(ev.e)}` : ""}` : null; // i18n-ignore — 모델 자료
    // 최근 5분 받아쓴 말
    const conv = this.repo.openConversation(deviceId);
    const since = new Date(now - 5 * 60_000).toISOString();
    let segs = conv ? this.repo.listSegments(conv.id).filter((x) => x.startAt >= since).slice(-12) : [];
    while (segs.length && segs.reduce((n, x) => n + x.text.length, 0) > 800) segs = segs.slice(1);
    return {
      place,
      sounds,
      nowSounds,
      // 노래는 상황 줄에서 뺐다(11-05 사용자 — 안경 오른쪽 아래 「♪ 가수 - 제목」으로, pushSong)
      song: null,
      area,
      labels: top.length ? top.map(([l, n]) => `${l} ${n}`).join(", ") : null,
      event,
      talk: segs.map((x) => `[${hm(Date.parse(x.startAt))}${x.speaker ? ` 사람${x.speaker}` : ""}] ${maskForAi(x.text)}`), // i18n-ignore — 모델 자료
      lastSegmentId: segs.at(-1)?.id ?? null,
    };
  }

  /** 지금 대화 요점 자료(g2/recap.ts): 그 기기의 열린 대화 중 최근 RECAP_RECENT_MS 문장(가림, RECAP_TALK_CHARS 자까지). 열린 대화가 없으면 null */
  recapInput(deviceId: string): RecapInput | null {
    const conv = this.repo.openConversation(deviceId);
    if (!conv) return null;
    const segs = this.repo.listSegments(conv.id);
    if (!segs.length) return null;
    const lastAt = Date.parse(segs.at(-1)!.endAt);
    const recent = segs.filter((x) => Date.parse(x.endAt) >= lastAt - RECAP_RECENT_MS);
    const hm = (ms: number) => localHm(ms);
    const talk: string[] = [];
    let chars = 0;
    for (let k = recent.length - 1; k >= 0; k--) {
      const x = recent[k]!;
      const line = `[${hm(Date.parse(x.startAt))}${x.speaker ? ` 사람${x.speaker}` : ""}] ${maskForAi(x.text)}`; // i18n-ignore — 모델 자료
      if (chars + line.length > RECAP_TALK_CHARS) break;
      talk.unshift(line);
      chars += line.length;
    }
    return { conversationId: conv.id, lines: segs.length, recentLines: recent.length, lastAt, lastSegmentId: segs.at(-1)!.id, talk };
  }

  /** 실시간 기록을 쓴 적 있는 기기(끊긴 뒤에도 대화가 닫힐 때 마무리를 쓰게) */
  private readonly notesDevices = new Set<string>();

  /** 지금 실시간 기록(없으면 null) — 화면 스냅숏 */
  liveNotes(deviceId: string): LiveNotes | null {
    return this.notes?.current(deviceId) ?? null;
  }

  /**
   * 실시간 기록 자료(g2/live-notes.ts): since 가 없으면 열린 대화의 처음부터, 있으면 그 대화의 그 문장 뒤 것만(가림, NOTES_NEW_CHARS 자까지 — 넘으면 최근 것).
   * since 의 대화가 이미 닫혔고 새 대화가 없으면 그 닫힌 대화의 남은 말(closed: true). 새 대화가 열렸으면 새 대화(처음부터 — 부른 쪽이 번호를 보고 다시 부른다).
   */
  notesInput(deviceId: string, since: { conversationId: number; segmentId: number } | null): NotesInput | null {
    const open = this.repo.openConversation(deviceId);
    const conv = open ?? (since ? this.repo.getConversation(since.conversationId) : null);
    if (!conv) return null;
    const segs = this.repo.listSegments(conv.id);
    if (!segs.length) return null;
    this.notesDevices.add(deviceId);
    const after = since && since.conversationId === conv.id ? segs.filter((x) => x.id > since.segmentId) : segs;
    const hm = (ms: number) => localHm(ms);
    const talk: string[] = [];
    let chars = 0;
    for (let k = after.length - 1; k >= 0; k--) {
      const x = after[k]!;
      const line = `[${hm(Date.parse(x.startAt))}${x.speaker ? ` 사람${x.speaker}` : ""}] ${maskForAi(x.text)}`; // i18n-ignore — 모델 자료
      if (chars + line.length > NOTES_NEW_CHARS) break;
      talk.unshift(line);
      chars += line.length;
    }
    return { conversationId: conv.id, startedAt: Date.parse(conv.startedAt), lines: segs.length, lastSegmentId: segs.at(-1)!.id, newLines: after.length, talk, closed: !open || open.id !== conv.id };
  }

  /** 그 자리 이름(약 50m 칸 캐시 — 없으면 Kakao 에 한 번 묻고 담는다). Kakao 가 없거나 실패하면 캐시만 */
  private async placeNameAt(lat: number, lon: number): Promise<PlaceName | null> {
    const k = placeKey(lat, lon);
    const raw = this.repo.placeNames([k]).get(k);
    if (raw) return JSON.parse(raw) as PlaceName;
    if (!this.kakao) return null;
    try {
      const n = await this.kakao.name(lat, lon);
      this.repo.setPlaceName(k, JSON.stringify(n), new Date(this.now()).toISOString());
      return n;
    } catch (e) {
      console.warn(`[otto-core] 지금 위치 이름 실패: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  /**
   * 음악 찾기(g2/song.ts)가 곡을 확정했을 때: 안경 오른쪽 아래에 바로(pushSong). 11-05 사용자 「노래 인식되면 하단 우측에」 → 가운데 힌트 카드
   * 「지금 노래는 「…」입니다」(10-29~)와 상황 줄 끝 「가수 - 제목」(10-30~)은 없앰(「둘 다 없앰」). 기록(listen_songs)은 song.ts 가 그대로 남긴다.
   */
  songFound(s: ListenSong): void {
    this.pushSong(s.deviceId);
  }

  /**
   * 지금 나오는 곡을 플러그인에 — 바뀌었을 때만 {t:"song", text:"가수 - 제목"}, 음악이 끝나면(nowPlaying 이 null — 마지막 음악 뒤 1분) 빈 글.
   * 붙을 때(ready, force — 있을 때만 보냄)·곡 확정 때·SONG_TICK_MS 마다 본다. 0.4.6 앞 플러그인은 모르는 메시지라 버린다.
   */
  private pushSong(deviceId: string, force = false): void {
    const live = this.live.get(deviceId);
    if (!live) return;
    const p = this.nowPlaying?.(deviceId) ?? null;
    const text = p ? `${p.artist} - ${p.title}`.replace(/\s+/g, " ").trim().slice(0, 80) : "";
    if (!force && (this.songSent.get(deviceId) ?? "") === text) return;
    this.songSent.set(deviceId, text);
    if (!force || text) this.send(live.ws, { t: "song", text });
    if (!force) this.log({ t: "song", deviceId, text });
    this.liveFeed.emit({ t: "song", deviceId, text });
  }

  /** OTTO 대화(안경 대화)의 답을 안경 힌트로 바로(머리글 「오토」, 빈도·카드 간격 안 봄 — g2/otto-bridge.ts) */
  ottoHint(deviceId: string, title: string, quote: string, key: string): void {
    this.suggestions.offer(deviceId, "otto", { title, quote, rule: "m1", kind: "answer", key }, new Date(this.now()).toISOString(), { force: true });
  }

  /**
   * 알림 입구(U29): 알림 엔진이 바로 보낸 알림의 HUD 한 줄(「오토야」 명령 결과)을 붙어 있는 안경마다 오토 힌트로(빈도·카드 간격 안 봄).
   * key 가 같으면 한 번만(힌트 장치의 key).
   */
  notice(text: string, key: string): void {
    for (const d of this.live.keys()) this.ottoHint(d, text, "", key);
  }

  /** 모델 사용 한도(11-05, main.ts onModelLimit): 기록에 남기고, 붙어 있는 안경마다 오토 힌트로 한 번 알린다(빈도·카드 간격 안 봄) */
  limitNotice(text: string, account: string, until: number): void {
    this.log({ t: "model_limit", account, until: new Date(until).toISOString(), text });
    for (const d of this.live.keys()) this.ottoHint(d, text, "", `limit:${account}:${until}`);
  }

  /** 문장 없이 시각·위치로 생기는 힌트(기한 다시 알림 g2/deadline.ts·떠날 때 g2/leave.ts): 지금 시각으로 공통 장치 offer. force 는 빈도·카드 간격 안 봄 */
  sceneHint(deviceId: string, scene: string, d: HintDraft, o: { force?: boolean } = {}): "ok" | "dup" | "limit" {
    return this.suggestions.offer(deviceId, scene, d, new Date(this.now()).toISOString(), o);
  }

  /** 지금 붙어 있는 기기 */
  liveDevices(): string[] {
    return [...this.live.keys()];
  }

  /** 영어 번역을 켰는가(번역 엔진이 없으면 늘 꺼짐) */
  translateOn(): boolean {
    return !!this.translations && this.repo.getKv(TRANSLATE_KEY) !== "off";
  }

  /** 회의록 쓰기를 켰는가(기능을 뺀 core 면 null — 화면이 스위치를 그리지 않는다) */
  liveNotesOn(): boolean | null {
    return this.notes ? this.repo.getKv(LIVE_NOTES_KEY) === "on" : null;
  }

  setLiveNotes(on: boolean, actor: string): void {
    this.repo.setKv(LIVE_NOTES_KEY, on ? "on" : "off");
    this.repo.audit(actor, "g2.live_notes", on ? "on" : "off", {});
    this.log({ t: "live_notes", on });
    this.changed();
  }

  setTranslate(on: boolean, actor: string): void {
    this.repo.setKv(TRANSLATE_KEY, on ? "on" : "off");
    this.repo.audit(actor, "g2.translate", on ? "on" : "off", {});
    this.changed();
  }

  /** 한 번 눌렀을 때 화면이 보이는 초(저장된 값이 이상하면 기본) */
  screenSec(): number {
    const n = Number(this.repo.getKv(SCREEN_KEY));
    return Number.isInteger(n) && n >= SCREEN_SEC_RANGE.min && n <= SCREEN_SEC_RANGE.max ? n : SCREEN_SEC;
  }

  setScreenSec(sec: number, actor: string): void {
    this.repo.setKv(SCREEN_KEY, String(sec));
    this.repo.audit(actor, "g2.screen_sec", String(sec), {});
    this.pushScreen();
  }

  /** 위쪽 줄 늘 켜 두기 */
  screenAlways(): boolean {
    return this.repo.getKv(ALWAYS_KEY) === "on";
  }

  setScreenAlways(on: boolean, actor: string): void {
    this.repo.setKv(ALWAYS_KEY, on ? "on" : "off");
    this.repo.audit(actor, "g2.screen_always", on ? "on" : "off", {});
    this.pushScreen();
  }

  /** 들릴 수 있는 언어 — Soniox language_hints(새 연결부터, 말소리마다 새 연결) */
  langs(): string[] {
    return normalizeLangs(this.repo.getKv(LANGS_KEY)) ?? [...DEFAULT_LANGS];
  }

  private screenMessage() {
    return { t: "screen", litSec: this.screenSec(), always: this.screenAlways() };
  }

  private pushScreen(): void {
    for (const l of this.live.values()) {
      this.send(l.ws, this.screenMessage());
      this.send(l.ws, this.settingsMessage());
    }
    this.changed();
  }

  /** 플러그인 설정 화면용(0.3.0~, research/2026-10-28-g2-앱-다시/계획.md) — 옛 플러그인은 모르는 메시지라 버린다 */
  private settingsMessage() {
    const h = this.suggestions.settings();
    return {
      t: "settings",
      screenSec: this.screenSec(),
      screenAlways: this.screenAlways(),
      hints: { glasses: h.glasses, intervalMin: h.intervalMin, showSec: h.showSec },
      // 0.5.0~ 플러그인: 들릴 수 있는 언어(고른 것·후보) — 옛 플러그인은 모르는 칸이라 버린다
      langs: this.langs(),
      langOptions: LISTEN_LANGS,
      // O-51 ②-2~ 플러그인: 폰 화면 시각을 주인 시간대로 — 옛 플러그인은 모르는 칸이라 버린다
      timeZone: ownerTimeZone(),
      // O-51 ②-2b~ 플러그인: 안경 화면 글을 주인 언어로(ko|en) — 옛 플러그인은 모르는 칸이라 버린다
      language: language(),
    };
  }

  /** 힌트 설정 바꾸기(웹 API·플러그인 settings.set) — 붙은 글라스에 바로 알림 */
  setHintSettings(v: unknown, actor: string) {
    const out = this.suggestions.setSettings(v, actor);
    for (const l of this.live.values()) this.send(l.ws, this.settingsMessage());
    this.changed();
    return out;
  }

  /** 플러그인 설정 화면에서 바꾼 칸만(범위 밖·모양이 틀린 값은 무시) */
  private settingsSet(deviceId: string, m: Record<string, unknown>): void {
    const actor = `g2:${deviceId}`;
    const sec = m.screenSec;
    if (typeof sec === "number" && Number.isInteger(sec) && sec >= SCREEN_SEC_RANGE.min && sec <= SCREEN_SEC_RANGE.max && sec !== this.screenSec()) {
      this.repo.setKv(SCREEN_KEY, String(sec));
      this.repo.audit(actor, "g2.screen_sec", String(sec), {});
    }
    if (typeof m.screenAlways === "boolean" && m.screenAlways !== this.screenAlways()) {
      this.repo.setKv(ALWAYS_KEY, m.screenAlways ? "on" : "off");
      this.repo.audit(actor, "g2.screen_always", m.screenAlways ? "on" : "off", {});
    }
    const langs = m.langs === undefined ? null : normalizeLangs(m.langs);
    if (langs && langs.join(",") !== this.langs().join(",")) {
      this.repo.setKv(LANGS_KEY, langs.join(","));
      this.repo.audit(actor, "g2.langs", langs.join(","), {});
    }
    const h = m.hints && typeof m.hints === "object" ? (m.hints as Record<string, unknown>) : null;
    const hint: Record<string, unknown> = {};
    if (typeof h?.glasses === "boolean") hint.glasses = h.glasses;
    if (typeof h?.intervalMin === "number" && Number.isInteger(h.intervalMin) && h.intervalMin >= INTERVAL_RANGE.min && h.intervalMin <= INTERVAL_RANGE.max) hint.intervalMin = h.intervalMin;
    if (typeof h?.showSec === "number" && Number.isInteger(h.showSec) && h.showSec >= SHOW_SEC_RANGE.min && h.showSec <= SHOW_SEC_RANGE.max) hint.showSec = h.showSec;
    if (Object.keys(hint).length) this.suggestions.setSettings(hint, actor);
    // 무엇이 바뀌었든(아무것도 안 바뀌어도) 지금 값을 screen·settings 둘 다 다시 보낸다 — 플러그인 화면이 core 값으로 맞춰지게
    this.pushScreen();
  }

  /** 오늘·내일(한국 날짜) 일정 — 플러그인 폰 화면 「일정」 칸 */
  private agendaMessage() {
    const now = this.now();
    const items = this.hud?.calendar(now)?.items ?? [];
    const today = localDay(now);
    const end = zonedMs(new Date(Date.parse(`${today}T00:00:00Z`) + 2 * 86_400_000).toISOString().slice(0, 10));
    const list = calEvents(items, now)
      .filter((e) => !e.ended && e.s < end)
      .sort((a, b) => a.s - b.s || a.e - b.e)
      .slice(0, AGENDA_MAX)
      .map((e) => ({ start: e.start, end: e.end, title: e.title, allDay: e.allDay }));
    return { t: "agenda", items: list };
  }

  private pushAgenda(ws?: WebSocket): void {
    const m = this.agendaMessage();
    const key = JSON.stringify(m.items);
    if (ws) this.send(ws, m);
    else if (key !== this.lastAgendaKey) for (const l of this.live.values()) this.send(l.ws, m);
    this.lastAgendaKey = key;
  }

  layout(): G2Layout {
    try {
      return normalizeLayout(JSON.parse(this.repo.getKv(LAYOUT_KEY) ?? "null"));
    } catch {
      return normalizeLayout(null);
    }
  }

  /** 배치를 바꾸면 붙어 있는 글라스에 바로 보낸다 */
  setLayout(v: unknown, actor: string): G2Layout {
    const l = normalizeLayout(v);
    this.repo.setKv(LAYOUT_KEY, JSON.stringify(l));
    this.repo.audit(actor, "g2.layout", "set", l);
    for (const live of this.live.values()) this.send(live.ws, layoutMessage(l));
    this.changed();
    return l;
  }

  layoutSlots(): LayoutSlot[] {
    let raw: unknown = null;
    try {
      raw = JSON.parse(this.repo.getKv(SLOTS_KEY) ?? "null");
    } catch {
      // 깨진 값은 비운다
    }
    const arr = Array.isArray(raw) ? raw : [];
    return Array.from({ length: LAYOUT_SLOTS }, (_, i) => {
      const s = arr[i] as { name?: unknown; layout?: unknown; savedAt?: unknown } | null | undefined;
      if (!s || typeof s !== "object") return null;
      return { name: typeof s.name === "string" && s.name.trim() ? s.name.trim().slice(0, 20) : tr("coreG2.layoutSlot", { n: i + 1 }), layout: normalizeLayout(s.layout), savedAt: typeof s.savedAt === "string" ? s.savedAt : "" };
    });
  }

  /** 내 배치 i 에 저장(layout 이 없으면 지금 배치) 또는 비우기(null) */
  setLayoutSlot(i: number, v: { name?: string; layout?: unknown } | null, actor: string): LayoutSlot[] {
    const slots = this.layoutSlots();
    if (!Number.isInteger(i) || i < 0 || i >= LAYOUT_SLOTS) return slots;
    slots[i] = v
      ? { name: (v.name ?? "").trim().slice(0, 20) || tr("coreG2.layoutSlot", { n: i + 1 }), layout: v.layout ? normalizeLayout(v.layout) : this.layout(), savedAt: new Date(this.now()).toISOString() }
      : null;
    this.repo.setKv(SLOTS_KEY, JSON.stringify(slots));
    this.repo.audit(actor, "g2.layout_slot", String(i), slots[i] ? { name: slots[i].name } : { cleared: true });
    this.changed();
    return slots;
  }

  status() {
    const now = this.now();
    const latest = this.latest();
    this.expirePending(now);
    this.syncHeard("look");
    return {
      latest,
      translate: { available: !!this.translations, on: this.translateOn() },
      screenSec: this.screenSec(),
      screenAlways: this.screenAlways(),
      langs: this.langs(),
      // 오늘(한국 날짜) 받은 위치 점 수 — 디버깅
      locationToday: this.locationToday(),
      // 마지막으로 받은 폰 위치(0.2.4~ 플러그인) — 위치가 잘 오는지(폰 잠금·백그라운드) 보려고
      location: this.lastLocation(),
      layout: this.layout(),
      layoutSlots: this.layoutSlots(),
      hud: this.lastHud,
      devices: this.devices().map(({ tokenHash: _t, ...d }) => ({ ...d, connected: this.live.has(d.id) })),
      pending: [...this.pending.entries()].map(([code, p]) => ({ code, deviceId: p.deviceId, kind: p.kind, name: p.name ?? defaultMicName(p.kind, p.deviceId), at: new Date(p.at).toISOString() })),
      live: [...this.live.values()].map((l) => {
        const t = this.today.get(l.deviceId);
        return {
          deviceId: l.deviceId,
          kind: l.kind,
          // 지금 소리를 보내는 기기(ACTIVE_MS — 고르지 않아 버린 소리 포함)
          active: this.isActive(l, now),
          // 지금 듣는 기기(고른 마이크) — 한 번에 하나
          heard: l.deviceId === this.heard,
          build: l.build,
          shell: l.shell,
          outdated: isNewer(latest, installedBuild(l.build, l.shell)),
          connectedAt: new Date(l.connectedAt).toISOString(),
          lastFrameAt: l.lastFrameAt ? new Date(l.lastFrameAt).toISOString() : null,
          audioMs: Math.round(l.cov.audioMs),
          jitter: l.jitter,
          percent: l.cov.percent(now),
          gaps: l.cov.gaps.slice(-20).map((g) => ({ from: new Date(g.from).toISOString(), ms: Math.round(g.ms) })),
          stat: l.stat,
          captions: (this.recent.get(l.deviceId) ?? []).slice(-30),
          today: t
            ? {
                audioMs: Math.round(t.cov.audioMs),
                percent: t.cov.percent(now),
                gapMs: Math.round(t.cov.gapMs),
                gaps: t.cov.gaps.length,
                disconnects: t.disconnects,
                // 클라우드 받아쓰기로 보낸 소리 — 받은 소리 대비 비율로 말소리만 보내고 있는지 본다
                sttMs: t.sttMs ?? 0,
                vad: t.vad ?? null,
              }
            : null,
        };
      }),
    };
  }

  /** 그날(한국 날짜) 대화 목록 — 최근 것 먼저. 미리보기로 첫 문장 */
  listConversations(d: string): (ListenConversation & { preview: string })[] {
    const from = new Date(zonedMs(d));
    if (Number.isNaN(from.getTime())) return [];
    const to = new Date(dayBounds(d)[1]);
    return this.repo.listConversations(from.toISOString(), to.toISOString()).map((c) => ({
      ...c,
      preview: (this.repo.listSegments(c.id)[0]?.text ?? "").slice(0, 80),
    }));
  }

  /** 사용자가 고른 남김/버림(모델 판단과 비교용). null 이면 지움 */
  labelConversation(id: number, label: "keep" | "discard" | null, actor: string): boolean {
    const ok = this.repo.setLabel(id, label, new Date(this.now()).toISOString());
    if (ok) this.repo.audit(actor, "g2.conversation_labeled", String(id), { label });
    return ok;
  }

  private acceptHint(deviceId: string, id: number): void {
    const ok = this.suggestions.accept(id, deviceId);
    this.log({ t: "hint_accept", deviceId, id, ok });
    if (ok) this.bus.publish("g2.suggestion", { id });
  }

  private locations(deviceId: string, raw: unknown[]): void {
    const now = this.now();
    const pts = raw
      .slice(0, 500)
      .map((p) => parseLoc(p, now))
      .filter((p): p is LocPoint => !!p);
    if (!pts.length) return;
    try {
      this.repo.addLocations(deviceId, pts);
      // 기록(log.jsonl)엔 수만 — 좌표는 DB 에만
      this.log({ t: "locs", deviceId, count: pts.length, dropped: Math.min(raw.length, 500) - pts.length });
    } catch (err) {
      console.warn(`[otto-core] 위치 저장 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** 그 한국 날짜의 위치 점 수와 머문 곳 */
  placeDay(day: string) {
    const from = new Date(zonedMs(day)).toISOString();
    const to = new Date(Date.parse(from) + 86_400_000).toISOString();
    const points = this.repo.locations(from, to);
    const list = stays(points);
    const names = this.repo.placeNames(list.map((s) => placeKey(s.lat, s.lon)));
    const named = list.map((s) => {
      const n = names.get(placeKey(s.lat, s.lon));
      return { ...s, name: n ? (JSON.parse(n) as PlaceName) : null };
    });
    return { day, points: points.length, naming: !!this.kakao, stays: named };
  }

  /**
   * 오늘·어제 머문 곳 중 이름이 없는 칸에 Kakao 이름을 붙인다(한 번에 NAME_MAX 칸, 겹쳐 돌지 않음). 시험·웹에서 바로 부를 수도 있다.
   * 실패하면 다음 차례에 다시(오류 글엔 상태 번호만 — 키는 안 나온다).
   */
  async nameStays(): Promise<number> {
    if (!this.kakao || this.naming) return 0;
    this.naming = true;
    let n = 0;
    try {
      const now = this.now();
      const from = new Date(now - 2 * 86_400_000).toISOString();
      const list = stays(this.repo.locations(from, new Date(now + 60_000).toISOString()));
      const keys = [...new Set(list.map((s) => placeKey(s.lat, s.lon)))];
      const have = this.repo.placeNames(keys);
      for (const s of list) {
        const k = placeKey(s.lat, s.lon);
        if (have.has(k) || n >= NAME_MAX) continue;
        const name = await this.kakao.name(s.lat, s.lon);
        this.repo.setPlaceName(k, JSON.stringify(name), new Date(this.now()).toISOString());
        have.set(k, "");
        n++;
      }
      if (n) this.log({ t: "place_named", count: n });
    } catch (err) {
      console.warn(`[otto-core] 머문 곳 이름 붙이기 실패: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.naming = false;
    }
    return n;
  }

  private sweepSuggestions(): void {
    try {
      const before = new Date(this.now() - LOC_KEEP_MS).toISOString();
      this.repo.deletePlaceNamesBefore(before);
      const gone = this.repo.deleteLocationsBefore(before);
      if (gone) this.log({ t: "locations_expired", count: gone });
    } catch (err) {
      console.warn(`[otto-core] 위치 지우기 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      const n = this.suggestions.sweep();
      if (n) this.log({ t: "suggestions_expired", count: n });
    } catch (err) {
      console.warn(`[otto-core] 들은 제안 지우기 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** 대화 하나와 그 문장들 */
  conversation(id: number): { conversation: ListenConversation; segments: ListenSegment[] } | null {
    const conversation = this.repo.getConversation(id);
    return conversation ? { conversation, segments: this.repo.listSegments(id) } : null;
  }

  /** 연결 번호 허용 → 기기 토큰을 그 연결로 내려 준다 */
  approve(code: string, actor: string): boolean {
    this.expirePending(this.now());
    const p = this.pending.get(code);
    if (!p) return false;
    this.pending.delete(code);
    const token = randomBytes(32).toString("base64url");
    const list = this.devices().filter((d) => d.id !== p.deviceId);
    list.push({ id: p.deviceId, tokenHash: hash(token), createdAt: new Date(this.now()).toISOString(), lastSeenAt: null, kind: p.kind, ...(p.name ? { name: p.name } : {}) });
    this.saveDevices(list);
    this.pairNotified.delete(p.deviceId);
    this.repo.audit(actor, "g2.device_paired", p.deviceId, { kind: p.kind });
    this.send(p.ws, { t: "paired", token });
    this.admit(p.ws, p.deviceId, p.build, p.shell, p.kind, false, p.name);
    return true;
  }

  /**
   * 웹 앱 폰 마이크용 기기 토큰을 새로 만든다(부를 때마다 바뀐다 — DB 에는 해시만). 이미 붙어 있는 연결은 그대로 두고,
   * 다른 곳에서 다시 켜면 앞 연결은 다음에 다시 붙을 때 토큰이 안 맞아 끝난다(웹 마이크는 한 곳에서만).
   */
  webMicToken(actor: string, o: { deviceId?: unknown; name?: unknown } = {}): { deviceId: string; token: string } {
    // O-25: 브라우저마다 따로(web-<임의 글자> — 웹이 localStorage 에 둔다). 안 주면 옛 하나(WEB_MIC_ID)
    const id = typeof o.deviceId === "string" && isWebMicId(o.deviceId) ? o.deviceId : WEB_MIC_ID;
    const name = cleanMicName(o.name);
    const token = randomBytes(32).toString("base64url");
    const list = this.devices();
    const prev = list.find((d) => d.id === id);
    const rest = list.filter((d) => d.id !== id);
    const keepName = prev?.name ?? name;
    rest.push({ id, tokenHash: hash(token), createdAt: prev?.createdAt ?? new Date(this.now()).toISOString(), lastSeenAt: prev?.lastSeenAt ?? null, kind: "phone", ...(keepName ? { name: keepName } : {}) });
    this.saveDevices(rest);
    this.repo.audit(actor, "g2.web_mic_token", id, {});
    this.changed();
    return { deviceId: id, token };
  }

  /**
   * Omi 웨어러블(O-56)용 기기 토큰을 새로 만든다(부를 때마다 바뀐다 — DB 에는 해시만). Omi 앱 Custom STT 의 머리 Authorization 에 넣는다.
   * 기기는 하나(OMI_MIC_ID), 종류는 바깥 도구(external), 이름 「Omi」(앱에서 바꿀 수 있다). 옛 토큰으로 붙은 연결은 다음에 다시 붙을 때 끝난다.
   */
  omiToken(actor: string): { deviceId: string; token: string } {
    const id = OMI_MIC_ID;
    const token = randomBytes(32).toString("base64url");
    const list = this.devices();
    const prev = list.find((d) => d.id === id);
    const rest = list.filter((d) => d.id !== id);
    rest.push({ id, tokenHash: hash(token), createdAt: prev?.createdAt ?? new Date(this.now()).toISOString(), lastSeenAt: prev?.lastSeenAt ?? null, kind: "external", name: prev?.name ?? OMI_MIC_NAME });
    this.saveDevices(rest);
    this.repo.audit(actor, "g2.omi_token", id, {});
    this.changed();
    return { deviceId: id, token };
  }

  /** WebSocket 꼴 연결(g2/omi.ts 다리)을 machine 길과 같게 들인다 — hello·소리 프레임 규약 그대로 */
  acceptVirtual(ws: WebSocket): void {
    this.accept(ws);
  }

  revoke(deviceId: string, actor: string): boolean {
    const list = this.devices();
    if (!list.some((d) => d.id === deviceId)) return false;
    this.saveDevices(list.filter((d) => d.id !== deviceId));
    if (this.pinned() === deviceId) this.repo.setKv(SELECTED_KEY, "");
    this.live.get(deviceId)?.ws.close(4001, tr("coreG2.closeUnpaired"));
    this.repo.audit(actor, "g2.device_revoked", deviceId, {});
    this.changed();
    return true;
  }

  // ── 플러그인 연결 ─────────────────────────────

  /** 페어링한 기기의 토큰이 맞나(machine /g2/app/* — 서버 판 내주기) */
  tokenOk(deviceId: string, token: string): boolean {
    if (!DEVICE_ID_RE.test(deviceId) || !token) return false;
    const dev = this.devices().find((d) => d.id === deviceId);
    return !!dev && safeEq(hash(token), dev.tokenHash);
  }

  /** 시각 증명(껍데기 0.4.1~): p = sha256(토큰해시 + ":" + ts), ts 가 지금 ±PROOF_MS 안 */
  proofOk(deviceId: string, ts: number, p: string): boolean {
    if (!DEVICE_ID_RE.test(deviceId) || !/^[0-9a-f]{64}$/.test(p) || Math.abs(this.now() - ts) > PROOF_MS) return false;
    const dev = this.devices().find((d) => d.id === deviceId);
    return !!dev && safeEq(hash(`${dev.tokenHash}:${ts}`), p);
  }

  /** web: 웹 리스너 길 — 웹 브라우저 마이크 ID(isWebMicId)와 웹 API 가 준 토큰만 받는다. 아니면 닫는다(연결 번호 없음) */
  private accept(ws: WebSocket, web = false): void {
    let deviceId: string | null = null;
    let authed = false;
    let build: G2Build | null = null;
    /** 일부러 멈춤(웹 앱 「멈추기」 — { t: "bye" }): 끊겨도 「녹음 끊김」 알림을 걸지 않는다 */
    let bye = false;
    const helloTimer = setTimeout(() => ws.close(4000, tr("coreG2.closeNoHello")), 10_000);
    ws.on("message", (data: RawData, isBinary: boolean) => {
      if (isBinary) {
        if (authed && deviceId) this.frame(deviceId, data as Buffer, ws);
        return;
      }
      let m: { t?: string; deviceId?: unknown; token?: unknown; [k: string]: unknown };
      try {
        m = JSON.parse(String(data));
      } catch {
        return;
      }
      if (m.t === "hello" && !deviceId) {
        clearTimeout(helloTimer);
        if (typeof m.deviceId !== "string" || !DEVICE_ID_RE.test(m.deviceId)) {
          ws.close(4000, tr("coreG2.closeBadId"));
          return;
        }
        if (web && (!isWebMicId(m.deviceId) || typeof m.token !== "string" || !this.tokenOk(m.deviceId, m.token))) {
          ws.close(4001, tr("coreG2.closeBadToken"));
          return;
        }
        deviceId = m.deviceId;
        build = parseBuild(m.build);
        const shell = parseShell(m.shell);
        // 웹 리스너 길은 브라우저 마이크뿐
        const kind: MicKind = web ? "phone" : micKind(m, deviceId);
        const name = cleanMicName(m.name);
        const dev = this.devices().find((d) => d.id === deviceId);
        // authed 는 ready 때(otto:ready) 켜진다
        if (dev && typeof m.token === "string" && safeEq(hash(m.token), dev.tokenHash)) this.admit(ws, deviceId, build, shell, kind, m.takeover === true, name);
        else this.askPair(ws, deviceId, build, shell, kind, name);
        return;
      }
      // 옛 규약의 「대체」(busy 뒤) — 이제는 「이 기기를 고름」
      if (m.t === "takeover") {
        if (authed && deviceId && this.pinned() !== null) this.select(deviceId, `g2:${deviceId}`);
        return;
      }
      if (m.t === "bye" && authed) bye = true;
      else if (m.t === "stat" && authed && deviceId) this.stat(deviceId, m);
      // 연결 확인: 플러그인이 왕복 시간을 재서 글라스에 연결 상태로 보여 준다
      else if (m.t === "ping" && authed && typeof m.n === "number") this.send(ws, { t: "pong", n: m.n });
      // Even 앱 플러그인 화면에서 바꾼 배치 — 저장하고 (보낸 기기 포함) 모두에게 돌려준다
      else if (m.t === "layout.set" && authed && deviceId && m.layout && typeof m.layout === "object") this.setLayout(m.layout, `g2:${deviceId}`);
      // 폰 위치(0.2.4~ — 끊긴 동안 모은 것도 한 번에, 한 번에 500개까지)
      else if (m.t === "locs" && authed && deviceId && Array.isArray(m.points)) this.locations(deviceId, m.points);
      // 안경에서 힌트 카드를 눌러 담음
      else if (m.t === "settings.set" && authed && deviceId) this.settingsSet(deviceId, m);
      else if (m.t === "hint.accept" && authed && deviceId && typeof m.id === "number") this.acceptHint(deviceId, m.id);
      // 0.3.14~ 플러그인은 누를 때 「쌓아 둔 힌트 꺼내기」를 보낸다 — 11-05 부터 쌓지 않고 줄 세워 차례로 띄우므로 받기만 한다
      else if (m.t === "stash.next") {
        /* 할 일 없음 */
      }
      // 원격 코드 시험 결과(플러그인 0.3.15 probe.ts) — 짧게 걸러 기록만
      else if (m.t === "probe" && authed && deviceId && m.r && typeof m.r === "object") this.log({ t: "probe", deviceId, r: probeFields(m.r as Record<string, unknown>) });
      // 0.3.11~ 힌트 글이 글라스에 닿은 때(플러그인 시계) — 보낸 때와 견줘 안경에 늦게 뜨는지 잰다(2026-10-30 사용자 「회의 때 힌트가 안 떴다」)
      else if (m.t === "hint.glass" && authed && deviceId && typeof m.id === "number") {
        const glassAt = typeof m.at === "number" ? new Date(m.at).toISOString() : null;
        this.log({ t: "hint_glass", deviceId, id: m.id, glassAt });
        this.liveFeed.emit({ t: "hint_glass", deviceId, id: m.id, at: glassAt });
      }
    });
    ws.on("close", () => {
      clearTimeout(helloTimer);
      // OTTO: close() 뒤 늦게 오는 닫힘은 DB·버스를 건드리지 않는다(core 가 DB 를 먼저 닫는다 — U09 hub 와 같은 함정)
      if (this.closed) return;
      for (const [code, p] of this.pending) if (p.ws === ws) this.pending.delete(code);
      if (deviceId && this.live.get(deviceId)?.ws === ws) this.dropped(deviceId, bye ? "멈춤" : "연결 끊김", bye); // i18n-ignore — 서버 기록
      this.changed();
    });
    ws.on("error", () => {});
    // approve() 가 ready 를 부르면 authed 도 켜야 한다
    ws.once("otto:ready", () => (authed = true));
  }

  private askPair(ws: WebSocket, deviceId: string, build: G2Build | null, shell: G2Shell | null, kind: MicKind, name: string | null = null): void {
    const now = this.now();
    this.expirePending(now);
    for (const [code, p] of this.pending) if (p.deviceId === deviceId) this.pending.delete(code);
    if (this.pending.size >= MAX_PENDING) {
      ws.close(4029, tr("coreG2.closeTooMany"));
      return;
    }
    let code = pairCode();
    while (this.pending.has(code)) code = pairCode();
    this.pending.set(code, { deviceId, ws, at: now, build, shell, kind, name });
    this.send(ws, { t: "pair", code });
    this.log({ t: "pair_requested", deviceId, kind });
    // 알림(푸시 「허용」 단추 — push/service.ts messageFor). 같은 기기가 몇 분마다 다시 요청해도 PAIR_NOTIFY_MS 에 한 번
    const last = this.pairNotified.get(deviceId);
    if (last === undefined || now - last >= PAIR_NOTIFY_MS) {
      this.pairNotified.set(deviceId, now);
      this.bus.publish("g2.pair_requested", { deviceId, code, kind, name: name ?? defaultMicName(kind, deviceId) });
    }
    this.changed();
  }

  /** 지금 소리를 보내는 기기인가(ACTIVE_MS — 고르지 않아 버린 소리 포함) */
  private isActive(l: Live, now = this.now()): boolean {
    return l.stat?.micOn !== false && l.signalAt !== null && now - l.signalAt < ACTIVE_MS;
  }

  /** 토큰이 맞은 연결을 들인다(O-25: 다른 기기가 듣는 중이어도 묻지 않고 ready — 듣는 것은 고르기가 정한다). claim: 이 기기를 고름(옛 takeover) */
  private admit(ws: WebSocket, deviceId: string, build: G2Build | null, shell: G2Shell | null, kind: MicKind, claim: boolean, name: string | null = null): void {
    if (!this.ready(ws, deviceId, build, shell, kind, name)) return;
    if (claim && this.pinned() !== null) this.select(deviceId, `g2:${deviceId}`);
  }

  // ── 마이크 고르기(O-25) ─────────────────────────────

  /** 사용자가 고른 기기(kv g2.mic.selected). 없으면 자동 */
  pinned(): string | null {
    const v = this.repo.getKv(SELECTED_KEY);
    return v && DEVICE_ID_RE.test(v) ? v : null;
  }

  /** 지금 들어야 할 기기: 고른 것이 있으면 그것(붙어 있을 때만), 없으면 소리를 보내는 기기 가운데 가장 나중에 켠 것 */
  private heardId(now = this.now()): string | null {
    const pin = this.pinned();
    if (pin) return this.live.has(pin) ? pin : null;
    let best: Live | null = null;
    for (const l of this.live.values()) {
      if (l.stat?.micOn === false) continue;
      const fresh = (l.signalAt !== null && now - l.signalAt < ACTIVE_MS) || now - l.connectedAt < ACTIVE_MS;
      if (!fresh) continue;
      // 같은 때면 나중에 붙은 것(Map 은 넣은 차례)
      if (!best || l.claimAt >= best.claimAt) best = l;
    }
    return best?.deviceId ?? null;
  }

  /**
   * 듣는 기기가 바뀌었으면 넘긴다: 앞 기기의 소리 파일·받아쓰기·소리 분류를 마무리(연결은 그대로), 두 기기에 { t: "mic", heard } 를 알리고
   * log.jsonl mic_switch. 지금 듣는 기기 ID 를 돌려준다.
   */
  private syncHeard(why: string): string | null {
    const next = this.heardId();
    const prev = this.heard;
    if (next === prev) return next;
    this.heard = next;
    const p = prev ? this.live.get(prev) : undefined;
    if (p) {
      p.file?.end();
      p.file = null;
      p.nextAt = null;
      this.captions?.flush(p.deviceId);
      this.sounds?.end(p.deviceId);
      this.send(p.ws, { t: "mic", heard: false, by: next ? (this.live.get(next)?.kind ?? null) : null });
    }
    const n = next ? this.live.get(next) : undefined;
    if (n) this.send(n.ws, { t: "mic", heard: true });
    this.log({ t: "mic_switch", from: prev, to: next, why, pinned: this.pinned() });
    this.changed();
    return next;
  }

  /** 마이크 고르기: id 면 그것만 듣는다, null 이면 자동. 짝 맺은 기기가 아니면 false */
  select(id: string | null, actor: string): boolean {
    if (id !== null && !this.devices().some((d) => d.id === id)) return false;
    this.repo.setKv(SELECTED_KEY, id ?? "");
    // 자동으로 돌아갈 때 이 기기가 계속 듣게 — 고른 기기를 자동 차례 맨 앞으로
    if (id) {
      const l = this.live.get(id);
      if (l) l.claimAt = this.now();
    }
    this.repo.audit(actor, "g2.mic_selected", id ?? "auto", {});
    this.syncHeard(id ? "select" : "auto");
    this.changed();
    return true;
  }

  /** 기기 종류(붙어 있으면 그 연결, 아니면 짝 맺을 때 적은 것, 없으면 ID 로 짐작) */
  kindOf(deviceId: string): MicKind {
    const l = this.live.get(deviceId);
    if (l) return l.kind;
    const d = this.devices().find((x) => x.id === deviceId);
    return d?.kind ?? micKind({}, deviceId);
  }

  /** 마이크 목록: 듣는 것 → 붙은 것 → 허용 기다림 → 끊긴 것(마지막 연결 최근 순) */
  mics(): { mics: MicView[]; selection: MicSelection } {
    const now = this.now();
    this.expirePending(now);
    const heard = this.syncHeard("look");
    const iso = (v: number | null) => (v ? new Date(v).toISOString() : null);
    const out: MicView[] = [];
    for (const d of this.devices()) {
      const l = this.live.get(d.id);
      const kind = l?.kind ?? d.kind ?? micKind({}, d.id);
      const state: MicView["state"] = !l ? "offline" : d.id === heard ? "heard" : this.isActive(l, now) ? "standby" : "quiet";
      out.push({
        id: d.id,
        kind,
        name: d.name ?? defaultMicName(kind, d.id),
        state,
        connected: !!l,
        heard: d.id === heard,
        lastSoundAt: iso(l?.signalAt ?? null) ?? (l ? null : d.lastSeenAt),
        lastSeenAt: d.lastSeenAt,
        connectedAt: iso(l?.connectedAt ?? null),
        battery: typeof l?.stat?.battery === "number" && l.stat.glasses !== "disconnected" ? l.stat.battery : null,
      });
    }
    for (const [code, p] of this.pending) {
      out.push({
        id: p.deviceId,
        kind: p.kind,
        name: p.name ?? defaultMicName(p.kind, p.deviceId),
        state: "pending",
        connected: false,
        heard: false,
        lastSoundAt: null,
        lastSeenAt: null,
        connectedAt: null,
        battery: null,
        code,
        requestedAt: new Date(p.at).toISOString(),
      });
    }
    const rank = { heard: 0, standby: 1, quiet: 2, pending: 3, offline: 4 } as const;
    out.sort((a, b) => rank[a.state] - rank[b.state] || (b.lastSeenAt ?? "").localeCompare(a.lastSeenAt ?? ""));
    return { mics: out, selection: { pinned: this.pinned(), heard } };
  }

  /** 마이크 이름 바꾸기(빈 이름이면 기본 이름으로). 짝 맺은 기기가 아니면 false */
  renameMic(id: string, name: unknown, actor: string): boolean {
    const list = this.devices();
    const d = list.find((x) => x.id === id);
    if (!d) return false;
    const n = cleanMicName(name);
    if (n) d.name = n;
    else delete d.name;
    this.saveDevices(list);
    this.repo.audit(actor, "g2.mic_renamed", id, {});
    this.changed();
    return true;
  }

  /** 그 기기의 지금 연결 번호 요청을 허용(알림의 「허용」 단추 — 번호는 다시 요청할 때마다 바뀐다). 없으면 false */
  approveDevice(deviceId: string, actor: string): boolean {
    this.expirePending(this.now());
    for (const [code, p] of this.pending) if (p.deviceId === deviceId) return this.approve(code, actor);
    return false;
  }

  /** false: 받지 않음(더 새 판이 붙어 있어 4009) */
  private ready(ws: WebSocket, deviceId: string, build: G2Build | null, shell: G2Shell | null, kind: MicKind, name: string | null = null): boolean {
    const prev = this.live.get(deviceId);
    // 같은 기기에서 플러그인 두 벌이 동시에 돌면(새 버전을 설치했는데 옛 버전이 뒤에 살아 있음) 서로 밀어내며 2~3초마다 끊겼다
    // (2026-10-19 실측). 더 새 버전이 이미 붙어 있으면 옛 버전을 받지 않는다.
    if (prev && prev.ws !== ws && isNewer(prev.build, build)) {
      this.send(ws, { t: "rejected", reason: tr("coreG2.rejectedNewer") });
      ws.close(4009, tr("coreG2.closeNewer"));
      return false;
    }
    ws.emit("otto:ready");
    if (prev && prev.ws !== ws) {
      prev.ws.close(4003, tr("coreG2.closeReplaced"));
      this.dropped(deviceId, "새 연결로 바뀜"); // i18n-ignore — 서버 기록(disconnected reason)
    }
    const lost = this.lostTimers.get(deviceId);
    if (lost) {
      clearTimeout(lost);
      this.lostTimers.delete(deviceId);
    }
    const now = this.now();
    // 자동 차례: 잠깐 끊겼다(일부러 멈춘 것 아님, LOST_AFTER_MS 안) 다시 붙은 기기는 앞 차례를 지킨다
    const lc = this.lastClaim.get(deviceId);
    const claimAt = prev ? prev.claimAt : lc && !lc.quiet && now - lc.droppedAt < LOST_AFTER_MS ? lc.claimAt : now;
    this.live.set(deviceId, {
      deviceId,
      kind,
      ws,
      connectedAt: now,
      cov: new Coverage(),
      file: null,
      fileDay: "",
      lastFrameAt: null,
      signalAt: null,
      claimAt,
      activeSince: null,
      micOnAt: null,
      stat: null,
      build,
      shell,
      silentNotified: false,
      nextAt: null,
      jitter: 0,
    });
    this.touch(deviceId, { kind, ...(name ? { name } : {}) });
    const latest = this.latest();
    this.send(ws, isNewer(latest, installedBuild(build, shell)) ? { t: "ready", newer: latest } : { t: "ready" });
    this.log({ t: "connected", deviceId, kind, build, ...(shell ? { shell } : {}) });
    this.send(ws, layoutMessage(this.layout()));
    // 0.2.2~ 플러그인이 쓴다(옛 플러그인은 모르는 메시지라 버린다)
    this.send(ws, this.screenMessage());
    // 0.3.0~ 폰 화면: 설정 시트 값, 오늘·내일 일정(옛 플러그인은 버린다)
    this.send(ws, this.settingsMessage());
    if (this.hud) this.pushAgenda(ws);
    if (this.lastHud) this.send(ws, { t: "hud", ...this.lastHud });
    void this.pushHud(ws);
    // 0.3.7~: 지금 상황 한 줄(20분 안 것만)
    const sit = this.situation?.current(deviceId);
    if (sit) this.send(ws, { t: "situation", text: sit.text, at: new Date(sit.at).toISOString() });
    // 0.4.6~ 지금 나오는 곡(있을 때만 — 새 연결이라 플러그인은 빈 상태)
    this.pushSong(deviceId, true);
    // 0.3.14~ 플러그인은 배터리 뒤에 쌓아 둔 힌트 수 「·N」을 띄운다 — 11-05 부터 쌓지 않으니 늘 0(앞서 받은 수를 지움)
    this.send(ws, { t: "stash", n: 0 });
    // 0.3.11~: 지금 대화 요점
    const rc = this.recap?.current(deviceId);
    if (rc?.lines.length) this.send(ws, { t: "recap", lines: rc.lines, at: new Date(rc.at).toISOString() });
    // 듣는 기기가 바뀌었나(자동이면 새로 켠 기기가 듣는다). 이 기기가 듣지 않으면 알려 둔다(클라이언트는 몰라도 된다 — 옛 것은 버린다)
    if (this.syncHeard("connected") !== deviceId) this.send(ws, { t: "mic", heard: false, by: this.heard ? (this.live.get(this.heard)?.kind ?? null) : null });
    this.changed();
    return true;
  }

  private frame(deviceId: string, buf: Buffer, ws?: WebSocket): void {
    const l = this.live.get(deviceId);
    const f = decodeFrame(buf);
    if (!l || !f || (ws && l.ws !== ws)) return;
    const now = this.now();
    if (!this.isActive(l, now)) l.activeSince = now;
    l.signalAt = now;
    if (l.silentNotified) {
      l.silentNotified = false;
      this.log({ t: "audio_back", deviceId });
    }
    // 고른 마이크(자동이면 자동이 고른 것)의 소리만 듣는다 — 나머지는 버린다(연결은 그대로)
    if (this.syncHeard("sound") !== deviceId) return;
    const len = pcmMs(f.pcm.length);
    // 어긋남: 플러그인이 찍은 시각 − 지금까지 받은 소리의 끝(restamp 앞) — 1분 합(audio_min).
    // restamp 의 nextAt 은 버려진 조각 자리로도 옮겨 가서, 받은 소리 끝(Coverage.end)을 기준으로 잰다
    const d = l.cov.end === null ? null : f.at - l.cov.end;
    f.at = this.restamp(l, f.at, len);
    const before = l.cov.audioMs;
    const r = l.cov.add({ at: f.at, bytes: f.pcm.length });
    this.tally(deviceId).frame(d, len, l.cov.audioMs - before, r);
    if (r === "dup") return;
    if (r) this.log({ t: "gap", deviceId, from: new Date(r.from).toISOString(), to: new Date(r.to).toISOString(), ms: Math.round(r.ms) });
    this.dayCov(deviceId, f.at).add({ at: f.at, bytes: f.pcm.length });
    this.todayDirty = true;
    l.lastFrameAt = this.now();
    this.write(l, f.at, f.pcm);
    const pcm = toInt16(f.pcm);
    if (this.voiceTracker) {
      let ring = this.voiceRings.get(deviceId);
      if (!ring) this.voiceRings.set(deviceId, (ring = new AudioRing()));
      ring.push(pcm, f.at);
    }
    this.captions?.push(deviceId, pcm, f.at);
    this.sounds?.push(deviceId, pcm, f.at);
  }

  /**
   * 조각 시각을 소리 길이대로 이어 붙인다. 플러그인은 조각이 폰에 닿은 때를 기준으로 시각을 매기는데(지금 - 길이),
   * 블루투스가 조각을 몰아 보내면 시각이 앞뒤로 흔들린다 → 겹치는 조각은 "이미 받음"으로 버려지고, Segmenter 는
   * 0.5초 넘게 어긋나면 하던 말을 끊었다(자막이 "대군", "장렬에" 처럼 토막 남, 2026-10-19). 2초 안쪽 어긋남은 이어진 소리로 본다.
   */
  private restamp(l: Live, at: number, ms: number): number {
    if (l.nextAt !== null) {
      const d = at - l.nextAt;
      if (Math.abs(d) <= JOIN_MS) {
        if (Math.abs(d) > 500) l.jitter++;
        at = l.nextAt;
      }
    }
    l.nextAt = at + ms;
    return at;
  }

  private stat(deviceId: string, m: Record<string, unknown>): void {
    const l = this.live.get(deviceId);
    if (!l) return;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
    const s: G2Stat = { at: new Date(this.now()).toISOString() };
    const battery = num(m.battery);
    if (battery !== undefined) s.battery = battery;
    for (const k of ["charging", "wearing", "micOn", "inCase", "micAuto"] as const) {
      const b = bool(m[k]);
      if (b !== undefined) s[k] = b;
    }
    const buffered = num(m.bufferedMs);
    if (buffered !== undefined) s.bufferedMs = Math.round(buffered);
    const skipped = num(m.skippedMs);
    if (skipped !== undefined) s.skippedMs = Math.round(skipped);
    if (typeof m.glasses === "string" && /^[A-Za-z]{1,20}$/.test(m.glasses)) s.glasses = m.glasses;
    if (m.micHold === "case" || m.micHold === "off") s.micHold = m.micHold;
    const phoneMs = num(m.audioMs);
    const phoneFrames = num(m.frames);
    if (phoneMs !== undefined && phoneMs >= 0) {
      s.audioMs = Math.round(phoneMs);
      if (phoneFrames !== undefined) s.frames = Math.round(phoneFrames);
      this.phoneAudio(deviceId, phoneMs, phoneFrames ?? null);
    }
    if (m.loc && typeof m.loc === "object") {
      const o = m.loc as Record<string, unknown>;
      const int = (v: unknown) => Math.max(0, Math.round(num(v) ?? 0));
      const fixAt = num(o.lastFixAt);
      s.loc = {
        start: typeof o.start === "string" && /^[a-z]{1,10}$/.test(o.start) ? o.start : "?",
        fixes: int(o.fixes),
        empty: int(o.empty),
        sent: int(o.sent),
        buffered: int(o.buffered),
        lastFixAt: fixAt ? new Date(fixAt).toISOString() : null,
        err: typeof o.err === "string" ? o.err.slice(0, 120) : null,
      };
    }
    const prev = l.stat;
    l.stat = s;
    if (prev?.micOn === false && s.micOn === true) l.micOnAt = this.now();
    // 마이크 켜짐·자동 끔이 바뀌면 적어 둔다(작업 #24: 마이크가 언제 켜져 있었는지 기록이 없어 배터리 소모를 못 나눴다).
    // 연결 뒤 첫 보고는 자동으로 꺼져 있을 때만(다시 붙을 때마다 "켜짐"을 적지 않게)
    if (s.micOn !== undefined && (prev ? prev.micOn !== s.micOn || prev.micHold !== s.micHold : s.micHold !== undefined))
      this.log({ t: "mic", deviceId, on: s.micOn, hold: s.micHold ?? null, wearing: s.wearing, inCase: s.inCase });
    // 배터리 기록은 바뀔 때만(시간당 소모 계산용). 글라스가 끊기면 Even 앱이 0 을 준다 — 연결됐을 때만 적는다
    if (s.battery !== undefined && s.battery !== prev?.battery && s.glasses !== "disconnected")
      this.log({ t: "battery", deviceId, battery: s.battery, charging: s.charging });
    // 올리기가 밀려 건너뛴 소리가 늘면 적어 둔다(폰 네트워크가 실시간을 못 따라감 — 0.1.13 부터)
    if (s.skippedMs && s.skippedMs > (prev?.skippedMs ?? 0)) this.log({ t: "skipped", deviceId, ms: s.skippedMs - (prev?.skippedMs ?? 0), total: s.skippedMs });
    // 글라스↔폰 연결이 바뀌면 적어 둔다(2026-10-19: 글라스가 끊겨 앱이 닫혔는데 이유를 알 수 없었다)
    if (s.glasses !== undefined && s.glasses !== prev?.glasses)
      this.log({ t: "glasses", deviceId, from: prev?.glasses ?? null, to: s.glasses, wearing: s.wearing, inCase: s.inCase });
    this.checkSilent(l);
    this.tally(deviceId);
    if (prev?.micOn !== s.micOn) this.syncHeard("mic");
    this.changed(30_000);
  }

  /**
   * 플러그인 누적 받은 소리 → 이번 1분 합에 증가분. 처음 본 기기(core 를 켠 뒤)는 기준만 잡는다.
   * 줄었으면 플러그인을 다시 켠 것 — 새 값 전부가 증가분.
   */
  private phoneAudio(deviceId: string, ms: number, frames: number | null): void {
    const prev = this.phoneSeen.get(deviceId);
    this.phoneSeen.set(deviceId, { ms, frames });
    if (!prev) return;
    const restarted = ms < prev.ms;
    const dMs = restarted ? ms : ms - prev.ms;
    const dFrames = frames === null ? null : restarted || prev.frames === null || frames < prev.frames ? frames : frames - prev.frames;
    this.tally(deviceId).phone(dMs, dFrames);
  }

  /** 이번 1분 합. TALLY_MS 가 지났으면 앞 것을 남기고 새로 */
  private tally(deviceId: string): AudioTally {
    const now = this.now();
    const t = this.tallies.get(deviceId);
    if (t && now - t.from < TALLY_MS) return t;
    if (t) this.flushTally(deviceId);
    const n = new AudioTally(now);
    this.tallies.set(deviceId, n);
    return n;
  }

  private flushTally(deviceId: string): void {
    const t = this.tallies.get(deviceId);
    this.tallies.delete(deviceId);
    if (t && !t.empty) this.log({ t: "audio_min", deviceId, ...t.line() });
  }

  /** 연결은 살아 있고 마이크도 켜져 있는데 2분 넘게 소리가 없으면 한 번 알린다(글라스가 폰과 끊긴 경우 등) */
  private checkSilent(l: Live): void {
    if (l.silentNotified || l.stat?.micOn === false) return;
    // 꺼 뒀다 다시 켠 직후엔 마지막 소리가 오래전이라도 켠 때부터 잰다(케이스 안 몇 시간 뒤 꺼내자마자 알리지 않게)
    const since = Math.max(l.signalAt ?? l.connectedAt, l.micOnAt ?? 0);
    if (this.now() - since < LOST_AFTER_MS) return;
    l.silentNotified = true;
    const glasses = l.stat?.glasses ?? null;
    this.log({ t: "silent", deviceId: l.deviceId, since: new Date(since).toISOString(), glasses });
    this.bus.publish("g2.stream_lost", { deviceId: l.deviceId, since: new Date(since).toISOString(), reason: "silent", glasses });
  }

  /** quiet: 일부러 멈춘 것 — 2분 뒤 「녹음 끊김」 알림을 걸지 않는다 */
  private dropped(deviceId: string, reason: string, quiet = false): void {
    const l = this.live.get(deviceId);
    if (!l) return;
    this.live.delete(deviceId);
    this.lastClaim.set(deviceId, { claimAt: l.claimAt, droppedAt: this.now(), quiet });
    if (this.heard === deviceId) this.heard = null;
    l.file?.end();
    this.captions?.flush(deviceId);
    this.liveFeed.dropped(deviceId);
    this.sounds?.end(deviceId);
    this.flushTally(deviceId);
    const t = this.today.get(deviceId);
    if (t) t.disconnects++;
    this.todayDirty = true;
    this.log({ t: "disconnected", deviceId, reason, audioMs: Math.round(l.cov.audioMs), percent: l.cov.percent(), jitter: l.jitter });
    this.touch(deviceId);
    // 듣던 기기가 빠지면 자동은 다음 기기로
    this.syncHeard("dropped");
    if (quiet) return;
    // 2분 안에 다시 안 붙으면 알림
    const timer = setTimeout(() => {
      this.lostTimers.delete(deviceId);
      // 다시 붙었거나 그 사이 해제한 기기면 알리지 않는다
      if (this.live.has(deviceId) || !this.devices().some((d) => d.id === deviceId)) return;
      this.log({ t: "lost", deviceId });
      this.bus.publish("g2.stream_lost", { deviceId, since: new Date(this.now() - LOST_AFTER_MS).toISOString() });
    }, LOST_AFTER_MS);
    timer.unref();
    this.lostTimers.set(deviceId, timer);
  }

  /** 자막 하나: 글라스로 바로 보내고, 확정이면 그날 받아쓰기 파일에 남기고 웹에 알린다 */
  private caption(deviceId: string, c: Caption): void {
    const l = this.live.get(deviceId);
    if (l) this.send(l.ws, { t: "caption", ...c });
    this.liveFeed.emit({ t: "caption", deviceId, c: liveCaption(c) });
    if (this.translateOn()) this.translations?.handle(deviceId, c);
    if (!c.final || !c.text) return;
    this.log({ t: "caption", deviceId, lagMs: c.lagMs, chars: c.text.length });
    try {
      const seg = this.conversations.add(deviceId, c);
      if (seg) {
        const ring = this.voiceRings.get(deviceId);
        if (ring && this.voiceTracker) this.voiceTracker.add(deviceId, seg, ring.extract(Date.parse(seg.startAt) - 100, Date.parse(seg.endAt) + 100));
        this.suggestions
          .handle(deviceId, seg, this.now())
          .catch((e: unknown) => console.warn(`[otto-core] 들은 제안 실패: ${e instanceof Error ? e.message : String(e)}`));
        this.phrases?.handle(deviceId, seg).catch((e: unknown) => console.warn(`[otto-core] 영어 답 표현 실패: ${e instanceof Error ? e.message : String(e)}`));
      }
    } catch (err) {
      console.warn(`[otto-core] 대화에 문장 넣기 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
    const list = this.recent.get(deviceId) ?? [];
    list.push(c);
    if (list.length > 100) list.splice(0, list.length - 100);
    this.recent.set(deviceId, list);
    try {
      const dir = path.join(this.dir, day(Date.parse(c.at)));
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      appendFileSync(
        path.join(dir, "transcript.jsonl"),
        `${JSON.stringify({
          deviceId,
          id: c.id,
          at: c.at,
          ...(c.endAt ? { endAt: c.endAt } : {}),
          text: c.text,
          ...(c.speaker ? { speaker: c.speaker } : {}),
          ...(c.stream !== undefined ? { stream: c.stream } : {}),
          ...(c.lang ? { lang: c.lang } : {}),
        })}\n`,
        { mode: 0o600 },
      );
    } catch (err) {
      console.warn(`[otto-core] g2 받아쓰기 기록 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
    this.bus.publish("g2.caption", { deviceId, at: c.at });
  }

  /** 번역 하나: 글라스로 바로, 마지막 번역(polished)이면 그 자막에 붙이고 받아쓰기 파일에도 */
  private translated(deviceId: string, t: Translation): void {
    const l = this.live.get(deviceId);
    if (l) this.send(l.ws, { t: "translation", ...t });
    this.liveFeed.emit({ t: "translation", deviceId, id: t.id, at: t.at, ko: t.ko, stage: t.stage });
    if (t.stage !== "polished") return;
    const item = this.recent.get(deviceId)?.findLast((c) => c.id === t.id && c.at === t.at);
    if (item) item.ko = t.ko;
    try {
      const dir = path.join(this.dir, day(Date.parse(t.at)));
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      appendFileSync(path.join(dir, "transcript.jsonl"), `${JSON.stringify({ deviceId, at: t.at, ko: t.ko })}\n`, { mode: 0o600 });
    } catch (err) {
      console.warn(`[otto-core] g2 번역 기록 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
    this.bus.publish("g2.caption", { deviceId, at: t.at });
  }

  /** 목소리 알아보기를 켠다(모델을 올린 뒤 — modules/g2.ts background) */
  startVoices(model: VoiceEmbedder): void {
    if (this.voiceTracker) return;
    this.voiceModel = model;
    this.voiceTracker = new VoiceTracker(this.voiceBook, model, {
      now: this.now,
      log: (m) => console.warn(`[otto-core] ${m}`),
    });
    let n = 0;
    this.voiceTimer = setInterval(() => {
      this.voiceTracker?.tick();
      if (++n % 1200 === 0) this.voiceBook.sweep();
    }, 3000);
    this.voiceTimer.unref();
    this.voiceBook.sweep();
    void this.seedVoices();
  }

  private seeding: Promise<void> = Promise.resolve();
  /** 이름표 붙인 조각으로 사람마다 목소리를 만든다(이름표가 바뀌었을 때만) */
  seedVoices(): Promise<void> {
    this.seeding = this.seeding
      .then(async () => {
        const n = this.voiceModel && (await seedBook(this.repo, this.voices, this.voiceBook, this.voiceModel, () => !!this.voiceTracker));
        if (n) console.log(`[otto-core] 목소리 ${n}명을 이름표 조각으로 준비`);
      })
      .catch((e: unknown) => console.warn(`[otto-core] 목소리 준비 실패: ${e instanceof Error ? e.message : String(e)}`));
    return this.seeding;
  }

  private dayCov(deviceId: string, at: number): Coverage {
    const d = day(at);
    let t = this.today.get(deviceId);
    if (!t || t.day !== d) {
      t = { day: d, cov: new Coverage(), disconnects: 0 };
      this.today.set(deviceId, t);
    }
    return t.cov;
  }

  private write(l: Live, at: number, pcm: Buffer): void {
    const d = day(at);
    if (!l.file || l.fileDay !== d) {
      l.file?.end();
      const dir = path.join(this.dir, d);
      mkdirSync(dir, { recursive: true, mode: 0o700 });
      const name = `${localHms(at).replace(/:/g, "")}-${l.deviceId.slice(0, 8)}.pcm`;
      l.file = createWriteStream(path.join(dir, name), { flags: "a", mode: 0o600 });
      l.fileDay = d;
      this.log({ t: "file", deviceId: l.deviceId, file: path.join(d, name), capturedAt: new Date(at).toISOString() });
    }
    l.file.write(pcm);
  }

  private touch(deviceId: string, patch: { kind?: MicKind; name?: string } = {}): void {
    const list = this.devices();
    const d = list.find((x) => x.id === deviceId);
    if (!d) return;
    d.lastSeenAt = new Date(this.now()).toISOString();
    if (patch.kind) d.kind = patch.kind;
    // 사용자가 바꾼 이름은 hello 이름이 덮지 않는다(이름이 없을 때만)
    if (patch.name && !d.name) d.name = patch.name;
    this.saveDevices(list);
  }

  private expirePending(now: number): void {
    for (const [code, p] of this.pending) {
      if (now - p.at > PAIR_TTL_MS) {
        this.pending.delete(code);
        p.ws.close(4008, tr("coreG2.closeCodeExpired"));
      }
    }
  }

  private log(e: Record<string, unknown>): void {
    try {
      mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      appendFileSync(path.join(this.dir, "log.jsonl"), `${JSON.stringify({ at: new Date(this.now()).toISOString(), ...e })}\n`, { mode: 0o600 });
    } catch (err) {
      console.warn(`[otto-core] g2 기록 실패: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** 힌트 기록 → 앱 실시간 보기 한 칸 */
  private liveHint(s: ListenSuggestion): LiveHint {
    const head = this.suggestions.headOf(s.scene);
    return {
      id: s.id,
      scene: s.scene,
      ...(head ? { head } : {}),
      kind: s.kind,
      title: s.title,
      quote: s.quote,
      due: s.due,
      dueTime: s.dueTime,
      saidAt: s.saidAt,
      createdAt: s.createdAt,
      shown: s.shown,
      shownAt: s.shownAt,
    };
  }

  /**
   * 앱 실시간 보기를 열 때 한 번(GET /api/g2/live 첫 「snapshot」): 지금 붙은 기기마다 상태 · 지금 대화의 확정 문장(열린 대화가 없으면
   * 최근 LIVE_RECENT_MS 안 확정 자막) · 그 대화 동안 나온 힌트 · 말하는 중 자막 · 요점·상황·곡 · 차례 기다리는 힌트.
   */
  liveSnapshot(): LiveSnapshot {
    this.syncHeard("look");
    const now = this.now();
    return { at: new Date(now).toISOString(), devices: [...this.live.values()].map((l) => this.liveDevice(l, now)) };
  }

  /** 상태만(몇 초마다 — 마이크·배터리·마지막 소리·연결) */
  liveStates(): LiveState[] {
    this.syncHeard("look");
    return [...this.live.values()].map((l) => this.liveState(l));
  }

  private liveState(l: Live): LiveState {
    const st = l.stat;
    return {
      deviceId: l.deviceId,
      kind: l.kind,
      heard: l.deviceId === this.heard,
      connectedAt: new Date(l.connectedAt).toISOString(),
      lastFrameAt: l.lastFrameAt ? new Date(l.lastFrameAt).toISOString() : null,
      micOn: st?.micOn ?? null,
      micHold: st?.micHold ?? null,
      battery: typeof st?.battery === "number" ? st.battery : null,
      glasses: st?.glasses ?? null,
      percent: l.cov.percent(this.now()),
      translate: this.translateOn(),
      liveNotes: this.liveNotesOn(),
    };
  }

  private liveDevice(l: Live, now: number): LiveDevice {
    const d = l.deviceId;
    const recent = this.recent.get(d) ?? [];
    const byAt = new Map(recent.map((c) => [c.at, c]));
    const conv = this.repo.openConversation(d);
    let captions: LiveCaption[];
    if (conv) {
      captions = this.repo
        .listSegments(conv.id)
        .slice(-LIVE_MAX_CAPTIONS)
        .map((g) => {
          const c = byAt.get(g.startAt);
          return {
            id: c ? c.id : -g.id,
            at: g.startAt,
            ...(g.endAt !== g.startAt ? { endAt: g.endAt } : {}),
            text: g.text,
            final: true,
            ...(g.speaker ? { speaker: g.speaker } : {}),
            ...(g.lang ? { lang: g.lang } : {}),
            ...(g.stream !== null ? { stream: g.stream } : {}),
            ...(c?.ko ? { ko: c.ko } : {}),
          };
        });
    } else captions = recent.filter((c) => now - Date.parse(c.at) <= LIVE_RECENT_MS).map((c) => ({ ...liveCaption(c), ...(c.ko ? { ko: c.ko } : {}) }));
    // 힌트: 이 대화 동안(없으면 최근 LIVE_RECENT_MS) 이 기기에 생긴 것, 오래된 것 먼저
    const since = conv ? Math.min(Date.parse(conv.startedAt), now - LIVE_RECENT_MS) : now - LIVE_RECENT_MS;
    const hints = this.repo
      .listSuggestions({ limit: 200 })
      .filter((s) => s.deviceId === d && Date.parse(s.createdAt) >= since)
      .reverse()
      .map((s) => this.liveHint(s));
    return {
      ...this.liveState(l),
      conversation: conv ? { id: conv.id, startedAt: conv.startedAt, endedAt: conv.endedAt } : null,
      captions,
      hints,
      ...this.liveFeed.remembered(d),
    };
  }

  private send(ws: WebSocket, m: unknown): void {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m));
  }

  private lastChanged = 0;
  /** 웹에 알림. minGapMs 를 주면 그 간격보다 자주는 알리지 않는다(상태 보고용) */
  private changed(minGapMs = 0): void {
    const now = this.now();
    if (minGapMs && now - this.lastChanged < minGapMs) return;
    this.lastChanged = now;
    this.bus.publish("g2.updated", {});
  }
}

export type { Gap };

/** 스냅숏에 넣는 지금 대화 확정 문장 수 상한(긴 회의 — 그 앞은 대화 상세에서) */
export const LIVE_MAX_CAPTIONS = 600;
/** 열린 대화가 없을 때(2분 조용하면 닫힘) 보여 줄 최근 자막·힌트 폭 */
export const LIVE_RECENT_MS = 10 * 60_000;

/** 자막 → 앱 실시간 보기 한 줄(지연 측정값 lagMs 는 뺀다) */
export function liveCaption(c: Caption): LiveCaption {
  return {
    id: c.id,
    at: c.at,
    ...(c.endAt ? { endAt: c.endAt } : {}),
    text: c.text,
    final: c.final,
    ...(c.speaker ? { speaker: c.speaker } : {}),
    ...(c.lang ? { lang: c.lang } : {}),
    ...(c.stream !== undefined ? { stream: c.stream } : {}),
  };
}

export interface LiveState {
  deviceId: string;
  /** 기기 종류(안경·폰 마이크·바깥 도구) */
  kind: MicKind;
  /** 지금 듣는 기기(고른 마이크) — O-25 */
  heard: boolean;
  connectedAt: string;
  lastFrameAt: string | null;
  micOn: boolean | null;
  micHold: "case" | "off" | null;
  battery: number | null;
  /** 글라스↔폰 연결(SDK 값) */
  glasses: string | null;
  /** 이 연결에서 받은 소리 비율(%, 아직 셀 것이 없으면 null) */
  percent: number | null;
  /** 외국어 번역 켬 */
  translate: boolean;
  /** 회의록 쓰기 켬(기능이 없으면 null) */
  liveNotes: boolean | null;
}

export interface LiveDevice extends LiveState, LiveMemory {
  conversation: { id: number; startedAt: string; endedAt: string } | null;
  captions: LiveCaption[];
  hints: LiveHint[];
}

export interface LiveSnapshot {
  at: string;
  devices: LiveDevice[];
}
