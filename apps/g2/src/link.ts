import { isLang, type Lang } from "@otto/shared/i18n";
import { isTimeZone } from "@otto/shared/tz";
import { mulawEncode } from "@otto/shared/mulaw";
import { t } from "./i18n.ts";
import type { Hint } from "./hint.ts";
// OTTO 서버와의 연결(WebSocket). 연결 번호로 짝을 맺고, 소리 조각을 녹음 시각과 함께 보낸다.
// 끊기면 다시 붙고(1초 → 30초까지 늘림), 그 사이 소리는 최대 3분까지 모아 뒀다가 다시 붙으면 보낸다.
// 프레임 모양은 core 의 g2/stream.ts 와 같다: [8바이트 float64 LE 녹음 시작 시각(ms)] + [PCM s16le 16kHz 모노].

export const BYTES_PER_MS = 32;
const MAX_BUFFER_MS = 3 * 60_000;

/** 플러그인 빌드 버전 */
/** 껍데기(shell.ts) 정보 — hello 에 실어 core 가 log.jsonl connected 에 남긴다 */
export interface G2Shell {
  build: G2Build;
  src: "remote" | "cache" | "bundled";
  waitMs: number;
  notes: string[];
}

export interface G2Build {
  version: string;
  sha: string;
  dirty: boolean;
  builtAt: string;
}

/**
 * ready: newer 가 있으면 OTTO에 더 새 설치 파일이 있다(다시 설치).
 * replaced: 다른 기기(폰 마이크·바깥 도구)로 넘어감(core 4004 — 소리를 보내는 기기는 한 번에 하나, 2026-12-07). 다시 붙지 않는다 — 앱을 다시 열면 가져온다.
 */
export type LinkState =
  | { kind: "connecting" }
  | { kind: "pair"; code: string }
  | { kind: "ready"; newer?: G2Build }
  | { kind: "down"; reason: string }
  | { kind: "replaced"; by: "glasses" | "phone" | "external" | null };

/** 다른 기기로 넘어가 닫힘(core REPLACED_CODE) */
export const REPLACED_CODE = 4004;

/** OTTO가 받아쓴 자막. 같은 말의 중간(final=false)·확정 자막은 같은 id */
export interface Caption {
  id: number;
  at: string;
  text: string;
  final: boolean;
  /** 말한 사람(Soniox 화자 번호 — 연결마다 새로 매김) */
  speaker?: string;
  /** Soniox 연결 번호 */
  stream?: number;
  /** 말 언어(Soniox — 확정 자막에 온다). 0.3.6~ 외국어 말에만 번역을 보이는 데 쓴다(screen.ts isForeign) */
  lang?: string;
}

/** 다듬은 문단(core g2/refine.ts): 확정 자막들(ids)을 Qwen3 로 다시 받아쓴 한 문단으로 바꿔 끼운다 */
export interface Revision {
  id: number;
  ids: number[];
  at: string;
  text: string;
}

/** 플러그인 설정(0.3.0~, core 가 붙을 때·바뀔 때 보낸다 — 값의 뜻·범위는 core kv 와 같다) */
export interface G2Settings {
  /** 한 번 눌렀을 때 위쪽 줄이 보이는 초(3~60) */
  screenSec: number;
  /** 위쪽 줄 늘 켜 두기 */
  screenAlways: boolean;
  hints: {
    /** 힌트를 안경에 띄우기 */
    glasses: boolean;
    /** n분에 하나(0 = 제한 없음, 0~60) */
    intervalMin: number;
    /** 힌트 보이는 초(3~60) */
    showSec: number;
  };
  /** 들릴 수 있는 언어(0.5.0~, core g2/languages.ts — Soniox 언어 힌트). 옛 core 는 안 보낸다 */
  langs?: string[];
  /** 고를 수 있는 언어 후보(core 가 정함) */
  langOptions?: { code: string; name: string }[];
  /** 주인 시간대(IANA, O-51 ②-2 core~). 옛 core 는 안 보낸다 → 플러그인은 기본 Asia/Seoul */
  timeZone?: string;
  /** 주인 언어(O-51 ②-2b core~). 옛 core 는 안 보낸다 → 플러그인은 저장해 둔 언어 또는 ko */
  language?: Lang;
}

/** 바꾼 칸만 보내는 설정({t:"settings.set", ...}) */
export interface G2SettingsPatch {
  screenSec?: number;
  screenAlways?: boolean;
  hints?: Partial<G2Settings["hints"]>;
  langs?: string[];
}

/** 오늘·내일 일정 하나(core 가 한국 날짜로 골라 시작 순으로 보낸다). 종일이면 start·end 가 날짜(YYYY-MM-DD)일 수 있다 */
export interface AgendaItem {
  start: string;
  end: string | null;
  title: string;
  allDay: boolean;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** settings 메시지 읽기 — 칸이 하나라도 이상하면 null(옛·다른 모양은 버린다) */
export function parseSettings(m: { screenSec?: unknown; screenAlways?: unknown; hints?: unknown; langs?: unknown; langOptions?: unknown; timeZone?: unknown; language?: unknown }): G2Settings | null {
  const h = m.hints as { glasses?: unknown; intervalMin?: unknown; showSec?: unknown } | null | undefined;
  if (!num(m.screenSec) || typeof m.screenAlways !== "boolean" || !h || typeof h !== "object") return null;
  if (typeof h.glasses !== "boolean" || !num(h.intervalMin) || !num(h.showSec)) return null;
  const out: G2Settings = { screenSec: m.screenSec, screenAlways: m.screenAlways, hints: { glasses: h.glasses, intervalMin: h.intervalMin, showSec: h.showSec } };
  // 언어(0.5.0~): 둘 다 모양이 맞을 때만(아니면 그 칸만 없는 것 — 옛 core)
  const opts = Array.isArray(m.langOptions)
    ? (m.langOptions as { code?: unknown; name?: unknown }[])
        .filter((o) => o && typeof o.code === "string" && /^[a-z]{2,3}$/.test(o.code) && typeof o.name === "string")
        .slice(0, 40)
        .map((o) => ({ code: o.code as string, name: (o.name as string).slice(0, 20) }))
    : [];
  if (opts.length && Array.isArray(m.langs)) {
    out.langOptions = opts;
    out.langs = opts.map((o) => o.code).filter((c) => (m.langs as unknown[]).includes(c));
  }
  if (isTimeZone(m.timeZone)) out.timeZone = m.timeZone;
  if (isLang(m.language)) out.language = m.language;
  return out;
}

/** agenda 메시지 읽기 — 이상한 칸은 빼고 20개까지 */
export function parseAgenda(items: unknown): AgendaItem[] | null {
  if (!Array.isArray(items)) return null;
  const out: AgendaItem[] = [];
  for (const x of items as { start?: unknown; end?: unknown; title?: unknown; allDay?: unknown }[]) {
    if (!x || typeof x.start !== "string" || !x.start) continue;
    out.push({
      start: x.start,
      end: typeof x.end === "string" && x.end ? x.end : null,
      title: typeof x.title === "string" && x.title.trim() ? x.title.trim() : t("g2Hud.untitled"),
      allDay: x.allDay === true,
    });
    if (out.length >= 20) break;
  }
  return out;
}

/**
 * 외국어 자막의 한국어 번역(core g2/translations.ts — 자막과 같은 번호 id). stage: partial(말하는 중) → quick(문장 끝 바로) → polished(다듬은 것, 마지막).
 * 0.2.8~0.3.5 는 훅이 없어 버렸고, 0.3.6~ 자막 칸 안 「▷ 번역」으로 다시 쓴다(좌우 칸은 없음).
 */
export interface Translation {
  id: number;
  at: string;
  ko: string;
  stage: "partial" | "quick" | "polished";
}

export interface LinkHooks {
  state(s: LinkState): void;
  caption?(c: Caption): void;
  translation?(t: Translation): void;
  revision?(r: Revision): void;
  /** HUD 묶음(날씨·다음 일정·승인) — 모양은 hud.ts 의 Hud */
  hud?(h: unknown): void;
  /** 글라스 화면 배치(옛 플러그인용 — 0.2.0 은 안 쓴다, OTTO가 연결할 때마다 보낸다) */
  layout?(l: unknown): void;
  /** 실시간 비서 힌트 카드(core g2/suggestions.ts) */
  hint?(h: Hint): void;
  /** 한 번 눌렀을 때 화면 보이는 초(플러그인 설정 시트 — 연결할 때와 바꿀 때 온다) */
  screen?(litSec: unknown, always: unknown): void;
  /** 플러그인 설정(0.3.0~ — 옛 core 는 안 보낸다) */
  settings?(s: G2Settings): void;
  /** 오늘·내일 일정(0.3.0~ — 옛 core 는 안 보낸다) */
  agenda?(items: AgendaItem[]): void;
  /** 지금 상황 한 줄(0.3.7~ — core g2/situation.ts, 빈 글이면 지운다. 옛 core 는 안 보낸다) */
  situation?(text: string): void;
  /** 지금 대화 요점(0.3.11~ — core g2/recap.ts, 빈 목록이면 지운다. 옛 core 는 안 보낸다) */
  recap?(lines: string[]): void;
  /** 지금 나오는 곡 「가수 - 제목」(0.4.6~ — core 음악 찾기, 끝나면 빈 글. 옛 core 는 안 보낸다) */
  song?(text: string): void;
  /** 짝을 맺어 받은 기기 토큰(저장해 두고 다음부터 hello 에 실어 보낸다) */
  paired(token: string): void;
}

type WsLike = {
  readyState: number;
  /** 보냈는데 아직 네트워크로 못 나간 바이트(브라우저 WebSocket) */
  bufferedAmount?: number;
  binaryType: string;
  send(d: string | ArrayBufferLike | ArrayBufferView): void;
  close(code?: number): void;
  onopen: ((e: unknown) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: unknown) => void) | null;
};

/**
 * 프레임 v2: ["G2U1"] + [8바이트 녹음 시각] + [μ-law, 샘플당 1바이트] — PCM 의 절반 크기(core g2/stream.ts 가 되살린다).
 * 폰 → OTTO 올리기가 16bit 그대로(256kbps)를 못 따라가 소리가 밀렸다(2026-10-19, 10초에 7.6초분만 도착).
 */
export function encodeFrame(at: number, pcm: Uint8Array): Uint8Array {
  const u = mulawEncode(pcm);
  const out = new Uint8Array(4 + 8 + u.length);
  out.set(MAGIC, 0);
  new DataView(out.buffer).setFloat64(4, at, true);
  out.set(u, 12);
  return out;
}
const MAGIC = new TextEncoder().encode("G2U1");
/** 보내는 중인데 아직 못 나간 게 이만큼(μ-law 3초분) 넘으면 새 소리는 건너뛴다 — 수십 초씩 밀리는 것보다 낫다 */
const LIVE_BACKLOG_BYTES = 3 * 16_000;

export class MomoLink {
  private ws: WsLike | null = null;
  private ready = false;
  private queue: { f: Uint8Array; ms: number }[] = [];
  private queuedMs = 0;
  private retryMs = 1000;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  /** 버퍼가 넘쳐 버린 소리(ms) — 기록용 */
  droppedMs = 0;
  /** core 가 replaced 로 알린 대체한 기기 종류 */
  private replacedBy: "glasses" | "phone" | "external" | null = null;

  private readonly url: string;
  private readonly deviceId: string;
  private token: string | null;
  private readonly hooks: LinkHooks;
  private readonly makeWs: (url: string) => WsLike;

  private readonly build: G2Build | undefined;
  /** 껍데기(0.4.0~): 껍데기 판·지금 도는 판의 출처(remote·cache·bundled)·서버를 기다린 시간·거쳐 간 것 */
  private readonly shell: G2Shell | undefined;

  constructor(
    url: string,
    deviceId: string,
    token: string | null,
    hooks: LinkHooks,
    makeWs: (url: string) => WsLike = (u) => new WebSocket(u) as unknown as WsLike,
    build?: G2Build,
    shell?: G2Shell,
  ) {
    this.build = build;
    this.shell = shell;
    this.url = url;
    this.deviceId = deviceId;
    this.token = token;
    this.hooks = hooks;
    this.makeWs = makeWs;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close(1000);
  }

  /** 끊긴 것 같으면 바로 다시 붙는다(앱이 앞으로 나왔을 때 등) */
  nudge(): void {
    if (this.stopped || (this.ws && this.ws.readyState <= 1)) return;
    // 4003 으로 멈춘 뒤 이 화면이 다시 앞으로 나옴 → 다시 붙는다
    if (this.timer) clearTimeout(this.timer);
    this.retryMs = 1000;
    this.connect();
  }

  get bufferedMs(): number {
    return this.queuedMs;
  }

  /** 소리 조각 하나. at: 이 조각의 녹음 시작 시각 */
  /** 올리기가 밀려 건너뛴 소리(ms) — 연결은 살아 있는데 폰 → OTTO가 실시간을 못 따라갈 때 */
  skippedMs = 0;

  pushPcm(pcm: Uint8Array, at: number): void {
    const ms = pcm.length / BYTES_PER_MS;
    const f = encodeFrame(at, pcm);
    if (this.ready && this.ws?.readyState === 1 && this.queue.length === 0) {
      if ((this.ws.bufferedAmount ?? 0) > LIVE_BACKLOG_BYTES) {
        this.skippedMs += ms;
        return;
      }
      this.ws.send(f);
      return;
    }
    this.queue.push({ f, ms });
    this.queuedMs += ms;
    while (this.queuedMs > MAX_BUFFER_MS && this.queue.length) {
      const old = this.queue.shift()!;
      this.queuedMs -= old.ms;
      this.droppedMs += old.ms;
    }
  }

  /** 연결 확인: 왕복 시간(ms)과 마지막 답 시각 */
  rttMs: number | null = null;
  lastPongAt: number | null = null;

  /** 왕복 시간 재기(10초마다 부른다) */
  ping(now = Date.now()): void {
    this.sendJson({ t: "ping", n: now });
  }

  sendJson(m: unknown): void {
    if (this.ready && this.ws?.readyState === 1) this.ws.send(JSON.stringify(m));
  }

  private connect(): void {
    this.hooks.state({ kind: "connecting" });
    const ws = this.makeWs(this.url);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.ready = false;
    this.replacedBy = null;
    ws.onopen = () =>
      ws.send(
        // kind: 안경 — core 는 안경 소리가 오기 시작하면 다른 기기를 멈추고 안경으로(최우선)
        JSON.stringify({ t: "hello", deviceId: this.deviceId, kind: "glasses", ...(this.token ? { token: this.token } : {}), ...(this.build ? { build: this.build } : {}), ...(this.shell ? { shell: this.shell } : {}) }),
      );
    ws.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      let m: {
        t?: string;
        n?: number;
        layout?: unknown;
        layout2?: unknown;
        ids?: unknown;
        code?: string;
        token?: string;
        newer?: G2Build;
        id?: number;
        at?: string;
        text?: string;
        final?: boolean;
        speaker?: unknown;
        stream?: unknown;
        lang?: unknown;
        ko?: string;
        stage?: Translation["stage"];
        scene?: unknown;
        kind?: unknown;
        title?: unknown;
        due?: unknown;
        time?: unknown;
        showMs?: unknown;
        litSec?: unknown;
        always?: unknown;
        head?: unknown;
        detail?: unknown;
        screenSec?: unknown;
        screenAlways?: unknown;
        hints?: unknown;
        items?: unknown;
        lines?: unknown;
        by?: unknown;
      };
      try {
        m = JSON.parse(e.data);
      } catch {
        return;
      }
      if (m.t === "pong" && typeof m.n === "number") {
        const now = Date.now();
        this.rttMs = Math.max(0, Math.round(now - m.n));
        this.lastPongAt = now;
      } else if (m.t === "layout") this.hooks.layout?.(m.layout2 ?? m.layout); // layout2: v2 배치(0.1.16~), layout: 옛 플러그인용
      else if (m.t === "revision" && typeof m.id === "number" && typeof m.text === "string" && Array.isArray(m.ids))
        this.hooks.revision?.({ id: m.id, ids: m.ids.filter((x): x is number => typeof x === "number"), at: m.at ?? "", text: m.text });
      else if (m.t === "hud") this.hooks.hud?.(m);
      else if (m.t === "screen") this.hooks.screen?.(m.litSec, m.always);
      else if (m.t === "translation" && typeof m.id === "number" && typeof m.ko === "string" && (m.stage === "partial" || m.stage === "quick" || m.stage === "polished"))
        this.hooks.translation?.({ id: m.id, at: m.at ?? "", ko: m.ko, stage: m.stage });
      else if (m.t === "caption" && typeof m.id === "number" && typeof m.text === "string")
        this.hooks.caption?.({
          id: m.id,
          at: m.at ?? "",
          text: m.text,
          final: !!m.final,
          ...(typeof m.speaker === "string" ? { speaker: m.speaker } : {}),
          ...(typeof m.stream === "number" ? { stream: m.stream } : {}),
          ...(typeof m.lang === "string" && m.lang ? { lang: m.lang } : {}),
        });
      else if (m.t === "hint" && typeof m.id === "number" && typeof m.title === "string" && m.title)
        this.hooks.hint?.({
          id: m.id,
          scene: typeof m.scene === "string" ? m.scene : "",
          kind: typeof m.kind === "string" ? m.kind : "",
          title: m.title,
          due: typeof m.due === "string" ? m.due : null,
          time: typeof m.time === "string" ? m.time : null,
          ...(typeof m.showMs === "number" ? { showMs: m.showMs } : {}),
          // 0.2.7~: core 가 정한 머리글(새 장면도 플러그인을 고치지 않고 그린다)
          ...(typeof m.head === "string" && m.head.trim() ? { head: m.head.trim().slice(0, 20) } : {}),
          // 0.3.0~: 근거·출처(폰 화면용 — 안경엔 안 쓴다)
          ...(typeof m.detail === "string" && m.detail.trim() ? { detail: m.detail.trim().slice(0, 2000) } : {}),
        });
      else if (m.t === "settings") {
        const st = parseSettings(m);
        if (st) this.hooks.settings?.(st);
      } else if (m.t === "agenda") {
        const items = parseAgenda(m.items);
        if (items) this.hooks.agenda?.(items);
      } else if (m.t === "situation" && typeof m.text === "string") this.hooks.situation?.(m.text.replace(/\s+/g, " ").trim().slice(0, 60));
      else if (m.t === "song" && typeof m.text === "string") this.hooks.song?.(m.text.replace(/\s+/g, " ").trim().slice(0, 80));
      // 「stash」(0.3.14~0.4.4 쌓아 둔 힌트 수)는 0.4.5 에 없앰 — core(hint-queue)는 n:0 만 보내고 받아서 버린다
      else if (m.t === "recap" && Array.isArray(m.lines))
        this.hooks.recap?.(
          (m.lines as unknown[])
            .filter((x): x is string => typeof x === "string")
            .map((x) => x.replace(/\s+/g, " ").trim().slice(0, 40))
            .filter(Boolean)
            .slice(0, 3),
        );
      else if (m.t === "pair" && m.code) this.hooks.state({ kind: "pair", code: m.code });
      else if (m.t === "replaced") this.replacedBy = m.by === "glasses" || m.by === "phone" || m.by === "external" ? m.by : null;
      else if (m.t === "paired" && m.token) {
        this.token = m.token;
        this.hooks.paired(m.token);
      } else if (m.t === "ready") {
        this.ready = true;
        this.retryMs = 1000;
        this.flush();
        // 모아 둔 소리를 먼저 보내고 연결 확인
        this.lastPongAt = Date.now();
        this.ping();
        this.hooks.state(m.newer ? { kind: "ready", newer: m.newer } : { kind: "ready" });
      }
    };
    ws.onerror = () => {};
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      this.ready = false;
      this.ws = null;
      // 다른 기기로 넘어감(4004): 다시 붙지 않는다 — 다시 붙으면 폰 마이크·바깥 도구와 서로 빼앗는다. 앱을 다시 열면(새 연결) 가져온다
      if (e.code === REPLACED_CODE) {
        this.stopped = true;
        this.hooks.state({ kind: "replaced", by: this.replacedBy });
        return;
      }
      this.hooks.state({ kind: "down", reason: e.reason || t("g2Hud.linkDown", { code: e.code }) });
      if (e.code === 4001) this.token = null; // 해제된 기기: 다시 연결 번호부터
      // 다른 화면(같은 기기의 다른 플러그인)이 연결을 가져감(4003)·더 새 버전이 붙어 있음(4009): 서로 밀어내지 않게 스스로 다시 붙지 않는다.
      // 이 화면을 다시 앞으로 꺼내면(nudge) 그때 다시 붙는다(4003). 옛 버전(4009)은 다시 붙지 않는다.
      if (e.code === 4009) this.stopped = true;
      if (this.stopped || e.code === 4003) return;
      this.timer = setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 30_000);
    };
  }

  private flush(): void {
    const ws = this.ws;
    while (ws && ws.readyState === 1 && this.queue.length) {
      const q = this.queue.shift()!;
      this.queuedMs -= q.ms;
      ws.send(q.f);
    }
  }
}
