// 앱에서 안경 실시간 보기(2026-11-12 사용자 「g2가 켜져 있고 음성이 들어오고 있을 때 모모앱에서도 실시간으로 힌트를 보고 인식되는 자막도 보는 화면」).
// 안경으로 보내는 자막·번역·힌트·요점·상황·곡을 웹(GET /api/g2/live SSE — api/g2.ts)에도 낸다.
//   - 웹이 그 화면을 열어 둔 동안만 흐른다(구독자가 없으면 내보내지 않는다 — 기억만 한다).
//   - 말하는 중인 자막·번역(partial)은 기기마다 THROTTLE_MS 에 한 번, 마지막 것만. 확정 자막·다른 것은 바로.
//   - 말하는 중 자막·요점·상황·곡·차례 기다리는 힌트는 기억해 두어 화면을 열자마자 보여 준다(service.ts liveSnapshot).
// 전역 이벤트 버스(events/bus.ts)는 DB 에 적고 모든 화면에 가므로, 1초에 여러 번 오는 자막은 여기로 따로 보낸다.
import type { HintShown } from "../db/repo.ts";

/** 말하는 중 자막·번역을 내보내는 가장 짧은 간격(기기마다) */
import type { LiveNotes } from "./live-notes.ts";
import type { ReplyPhrases } from "./reply-phrases.ts";
export const THROTTLE_MS = 250;
/** 차례 기다리는 힌트를 잊는 시간(그 사이 기록되지 않으면 — 보통은 15초 안팎에 기록된다) */
export const WAIT_FORGET_MS = 10 * 60_000;

export interface LiveCaption {
  /** 같은 말 덩어리의 중간·확정 자막은 같은 번호. 기억에 없던 옛 문장은 음수(-문장 번호) */
  id: number;
  at: string;
  endAt?: string;
  text: string;
  final: boolean;
  speaker?: string;
  lang?: string;
  stream?: number;
  /** 번역(외국어일 때) */
  ko?: string;
}

export interface LiveHint {
  id: number;
  scene: string;
  /** 안경 머리글(궁금증 답·일정 확인 등). 모르면 없음 */
  head?: string;
  kind: string;
  title: string;
  /** 근거 한 문장(받아쓴 글 그대로) */
  quote: string;
  due: string | null;
  dueTime: string | null;
  saidAt: string;
  createdAt: string;
  shown: HintShown | null;
  shownAt: string | null;
}

/** 안경 카드 간격(15초) 때문에 차례를 기다리는 힌트 — 기록되면 같은 key 의 hint 가 온다 */
export interface LiveWait {
  key: string;
  scene: string;
  head?: string;
  kind: string;
  title: string;
  quote: string;
  saidAt: string;
}

export type LiveEvent =
  | { t: "caption"; deviceId: string; c: LiveCaption }
  | { t: "translation"; deviceId: string; id: number; at: string; ko: string; stage: string }
  | { t: "hint"; deviceId: string; h: LiveHint; key: string }
  | { t: "hint_wait"; deviceId: string; w: LiveWait }
  | { t: "hint_glass"; deviceId: string; id: number; at: string | null }
  | { t: "recap"; deviceId: string; lines: string[]; at: string }
  /** 실시간 회의록·대화록(2026-11-16, g2/live-notes.ts) — null 이면 지난 기록을 지움(새 대화) */
  | { t: "notes"; deviceId: string; notes: LiveNotes | null }
  /** 영어 답 표현(2026-11-17, g2/reply-phrases.ts) — null 이면 지난 것을 지움(새 대화) */
  | { t: "phrases"; deviceId: string; phrases: ReplyPhrases | null }
  | { t: "situation"; deviceId: string; text: string; at: string }
  | { t: "song"; deviceId: string; text: string };

/** 기기마다 기억해 두는 것(화면을 열 때 스냅숏에) */
export interface LiveMemory {
  interim: LiveCaption | null;
  /** 말하는 중 번역(partial) — interim 과 같은 id 일 때만 쓸모 */
  interimKo: { id: number; ko: string } | null;
  recap: { lines: string[]; at: string } | null;
  notes: LiveNotes | null;
  phrases: ReplyPhrases | null;
  situation: { text: string; at: string } | null;
  song: string;
  waits: LiveWait[];
}

type Listener = (e: LiveEvent) => void;

/** 힌트 같음 열쇠: 장면 + 띄어쓰기·문장부호를 뺀 제목(suggestions.ts 의 겹침 판단과 같은 방식) */
export function hintKey(scene: string, title: string): string {
  return `${scene}|${title.normalize("NFKC").replace(/[\s.,!?~…。！？、'"“”‘’·-]+/g, "").toLowerCase()}`;
}

export class LiveFeed {
  private readonly listeners = new Set<Listener>();
  private readonly memory = new Map<string, LiveMemory & { waitAt: Map<string, number> }>();
  /** 기기·종류(caption|translation)마다 미뤄 둔 마지막 것과 마지막으로 보낸 때 */
  private readonly held = new Map<string, LiveEvent>();
  private readonly lastOut = new Map<string, number>();
  private readonly timers = new Map<string, unknown>();
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (t: unknown) => void;

  constructor(o: { now?: () => number; setTimer?: (fn: () => void, ms: number) => unknown; clearTimer?: (t: unknown) => void } = {}) {
    this.now = o.now ?? Date.now;
    this.setTimer =
      o.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        t.unref();
        return t;
      });
    this.clearTimer = o.clearTimer ?? ((t) => clearTimeout(t as NodeJS.Timeout));
  }

  /** 듣는 화면 수 */
  get size(): number {
    return this.listeners.size;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
      if (!this.listeners.size) this.dropHeld();
    };
  }

  /** 기억해 둔 것(차례 기다리는 힌트는 오래된 것을 잊고) */
  remembered(deviceId: string): LiveMemory {
    const m = this.mem(deviceId);
    this.forgetWaits(m);
    return { interim: m.interim, interimKo: m.interimKo, recap: m.recap, notes: m.notes, phrases: m.phrases, situation: m.situation, song: m.song, waits: [...m.waits] };
  }

  /** 연결이 끊김: 말하는 중 자막은 더 이어지지 않는다 */
  dropped(deviceId: string): void {
    const m = this.memory.get(deviceId);
    if (m) {
      m.interim = null;
      m.interimKo = null;
    }
  }

  emit(e: LiveEvent): void {
    this.remember(e);
    if (!this.listeners.size) return;
    const slot = this.slotOf(e);
    if (slot) return this.hold(slot, e);
    // 확정 자막이면 미뤄 둔 그 기기의 말하는 중 자막은 버린다(확정이 대신한다 — 늦게 덮어쓰지 않게)
    if (e.t === "caption") this.unhold(`${e.deviceId}|caption`);
    this.out(e);
  }

  close(): void {
    this.dropHeld();
    this.listeners.clear();
  }

  private mem(deviceId: string) {
    let m = this.memory.get(deviceId);
    if (!m) {
      m = { interim: null, interimKo: null, recap: null, notes: null, phrases: null, situation: null, song: "", waits: [], waitAt: new Map() };
      this.memory.set(deviceId, m);
    }
    return m;
  }

  private remember(e: LiveEvent): void {
    const m = this.mem(e.deviceId);
    switch (e.t) {
      case "caption":
        if (!e.c.final) m.interim = e.c;
        else if (!m.interim || m.interim.id === e.c.id) {
          m.interim = null;
          m.interimKo = null;
        }
        break;
      case "translation":
        if (e.stage === "partial") m.interimKo = { id: e.id, ko: e.ko };
        break;
      case "recap":
        m.recap = { lines: e.lines, at: e.at };
        break;
      case "notes":
        m.notes = e.notes;
        break;
      case "phrases":
        m.phrases = e.phrases;
        break;
      case "situation":
        m.situation = { text: e.text, at: e.at };
        break;
      case "song":
        m.song = e.text;
        break;
      case "hint_wait":
        if (!m.waits.some((w) => w.key === e.w.key)) {
          m.waits.push(e.w);
          m.waitAt.set(e.w.key, this.now());
        }
        break;
      case "hint":
        m.waits = m.waits.filter((w) => w.key !== e.key);
        m.waitAt.delete(e.key);
        break;
      default:
        break;
    }
  }

  private forgetWaits(m: LiveMemory & { waitAt: Map<string, number> }): void {
    const now = this.now();
    m.waits = m.waits.filter((w) => {
      const keep = now - (m.waitAt.get(w.key) ?? now) < WAIT_FORGET_MS;
      if (!keep) m.waitAt.delete(w.key);
      return keep;
    });
  }

  private slotOf(e: LiveEvent): string | null {
    if (e.t === "caption" && !e.c.final) return `${e.deviceId}|caption`;
    if (e.t === "translation" && e.stage === "partial") return `${e.deviceId}|translation`;
    return null;
  }

  private hold(slot: string, e: LiveEvent): void {
    const wait = (this.lastOut.get(slot) ?? -Infinity) + THROTTLE_MS - this.now();
    if (wait <= 0 && !this.timers.has(slot)) {
      this.lastOut.set(slot, this.now());
      return this.out(e);
    }
    this.held.set(slot, e);
    if (this.timers.has(slot)) return;
    this.timers.set(
      slot,
      this.setTimer(
        () => {
          this.timers.delete(slot);
          const last = this.held.get(slot);
          this.held.delete(slot);
          if (!last || !this.listeners.size) return;
          this.lastOut.set(slot, this.now());
          this.out(last);
        },
        Math.max(0, wait),
      ),
    );
  }

  private unhold(slot: string): void {
    this.held.delete(slot);
    const t = this.timers.get(slot);
    if (t !== undefined) this.clearTimer(t);
    this.timers.delete(slot);
  }

  private dropHeld(): void {
    for (const slot of [...this.timers.keys()]) this.unhold(slot);
    this.held.clear();
  }

  private out(e: LiveEvent): void {
    for (const l of this.listeners) {
      try {
        l(e);
      } catch {
        /* 한 화면이 실패해도 나머지는 받는다 */
      }
    }
  }
}
