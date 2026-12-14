// MCP 실시간 버퍼(2026-12-07): 테오(MCP 클라이언트)는 SSE 를 계속 받지 못하니 커서로 긴 폴링한다(live_wait).
//   - g2.liveFeed 를 구독해 확정 자막·번역(quick·polished)·회의록 갱신을 번호 붙여 최근 KEEP_MS(개수 MAX_ITEMS)까지 둔다.
//   - 말하는 중(partial) 자막·번역은 번호 없이 기기마다 마지막 것만(speaking). 힌트·요점·상황·곡·영어 답 표현은 받지 않는다(열지 않는 범위).
//   - live-feed 는 구독자가 있을 때만 흐른다 — 도구를 부를 때마다 touch(), 마지막 부름 뒤 IDLE_MS 가 지나면 구독을 풀고 버퍼를 비운다
//     (평소 비용을 늘리지 않게). 풀린 동안의 일은 버퍼에 없으므로 그때의 커서는 「다시 시작」으로 알린다(epoch 가 바뀜).
//   - 커서 = "<epoch>.<번호>". core 가 다시 켜지거나 구독이 풀렸다 다시 걸리면 epoch 가 바뀐다.
import { t as tr } from "../i18n.ts";
import type { LiveEvent, LiveFeed } from "../g2/live-feed.ts";
import type { LiveNotes } from "../g2/live-notes.ts";

export const KEEP_MS = 10 * 60_000;
export const MAX_ITEMS = 2000;
export const IDLE_MS = 5 * 60_000;
export const MAX_WAITERS = 8;

export type McpItem =
  | { seq: number; t: "caption"; deviceId: string; id: number; at: string; endAt?: string; text: string; speaker?: string; lang?: string; translation?: string }
  | { seq: number; t: "translation"; deviceId: string; id: number; at: string; translation: string; stage: string }
  | { seq: number; t: "notes"; deviceId: string; notes: LiveNotes | null };

export interface Speaking {
  deviceId: string;
  id: number;
  at: string;
  text: string;
  speaker?: string;
  lang?: string;
  translation?: string;
}

export interface ReadResult {
  cursor: string;
  /** 준 커서가 이 버퍼에서 이어지지 않음(밀려남·다시 시작·모르는 커서) — 지금 버퍼에 있는 것부터 준다 */
  reset: null | "expired" | "restarted" | "invalid";
  items: McpItem[];
}

type Timer = unknown;

export class McpLiveBuffer {
  private readonly feed: Pick<LiveFeed, "subscribe">;
  private readonly now: () => number;
  private readonly setTimer: (fn: () => void, ms: number) => Timer;
  private readonly clearTimer: (t: Timer) => void;
  private readonly onRelease: () => void;
  private items: (McpItem & { ms: number })[] = [];
  private seq = 0;
  private epoch: string;
  private epochN = 0;
  private unsub: (() => void) | null = null;
  private lastUse = 0;
  private idleTimer: Timer | null = null;
  private readonly speaking = new Map<string, Speaking>();
  private readonly waiters = new Set<() => void>();

  constructor(o: {
    feed: Pick<LiveFeed, "subscribe">;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => Timer;
    clearTimer?: (t: Timer) => void;
    /** 구독을 풀 때(감사 로그 모아 둔 것 내보내기 등) */
    onRelease?: () => void;
  }) {
    this.feed = o.feed;
    this.now = o.now ?? Date.now;
    this.setTimer =
      o.setTimer ??
      ((fn, ms) => {
        const t = setTimeout(fn, ms);
        t.unref();
        return t;
      });
    this.clearTimer = o.clearTimer ?? ((t) => clearTimeout(t as NodeJS.Timeout));
    this.onRelease = o.onRelease ?? (() => {});
    this.epoch = this.newEpoch();
  }

  get subscribed(): boolean {
    return !!this.unsub;
  }

  get lastUseAt(): number | null {
    return this.lastUse || null;
  }

  get waiting(): number {
    return this.waiters.size;
  }

  /** 도구를 부를 때마다: 구독을 걸고(없으면) 풀 시각을 미룬다 */
  touch(): void {
    this.lastUse = this.now();
    if (!this.unsub) {
      this.epoch = this.newEpoch();
      this.items = [];
      this.unsub = this.feed.subscribe((e) => this.take(e));
    }
    this.armIdle(IDLE_MS);
  }

  /** 지금 끝 커서(이 뒤에 오는 것부터 읽게) */
  head(): string {
    return `${this.epoch}.${this.seq}`;
  }

  /** 기기마다 말하는 중 자막(마지막 것) */
  speakingNow(): Speaking[] {
    return [...this.speaking.values()];
  }

  /** 커서 뒤의 것. 커서가 없으면 아무것도 없이 지금 끝 커서 */
  read(cursor: string | null | undefined, max = 500): ReadResult {
    this.prune();
    if (!cursor) return { cursor: this.head(), reset: null, items: [] };
    const m = /^([a-z0-9]+)\.(\d+)$/.exec(cursor);
    let after: number;
    let reset: ReadResult["reset"] = null;
    if (!m) {
      reset = "invalid";
      after = (this.items[0]?.seq ?? this.seq + 1) - 1;
    } else if (m[1] !== this.epoch) {
      reset = "restarted";
      after = (this.items[0]?.seq ?? this.seq + 1) - 1;
    } else {
      after = Number(m[2]);
      if (after > this.seq) {
        reset = "invalid";
        after = this.seq;
      } else {
        const first = this.items[0]?.seq ?? this.seq + 1;
        if (after < first - 1) {
          reset = "expired";
          after = first - 1;
        }
      }
    }
    const items = this.items.filter((i) => i.seq > after).slice(0, max);
    const last = items.at(-1)?.seq ?? after;
    return { cursor: `${this.epoch}.${last}`, reset, items: items.map(({ ms: _ms, ...i }) => i as McpItem) };
  }

  /** 커서 뒤에 새것이 오거나 ms 가 지나거나 signal 이 끊길 때까지 기다렸다 read */
  async wait(cursor: string | null | undefined, ms: number, signal?: AbortSignal): Promise<ReadResult & { timedOut: boolean }> {
    const startCursor = cursor || this.head();
    const first = this.read(startCursor);
    if (first.items.length || first.reset) return { ...first, timedOut: false };
    if (signal?.aborted) return { ...first, timedOut: true };
    if (this.waiters.size >= MAX_WAITERS) throw new Error(tr("coreAgent.mcpWaiters", { max: MAX_WAITERS }));
    const got = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (v: boolean) => {
        if (done) return;
        done = true;
        this.waiters.delete(wake);
        this.clearTimer(t);
        signal?.removeEventListener("abort", abort);
        resolve(v);
      };
      const wake = () => finish(true);
      const abort = () => finish(false);
      const t = this.setTimer(() => finish(false), ms);
      this.waiters.add(wake);
      signal?.addEventListener("abort", abort);
    });
    const r = this.read(startCursor);
    return { ...r, timedOut: !got && !r.items.length };
  }

  /** 구독을 풀고 비운다(시험·끄기) */
  release(): void {
    if (this.idleTimer !== null) this.clearTimer(this.idleTimer);
    this.idleTimer = null;
    if (!this.unsub) return;
    this.unsub();
    this.unsub = null;
    this.items = [];
    this.speaking.clear();
    this.epoch = this.newEpoch();
    for (const w of [...this.waiters]) w();
    this.onRelease();
  }

  private armIdle(ms: number): void {
    if (this.idleTimer !== null) this.clearTimer(this.idleTimer);
    this.idleTimer = this.setTimer(() => {
      this.idleTimer = null;
      const left = this.lastUse + IDLE_MS - this.now();
      // 기다리는 요청이 있으면 아직 쓰는 중
      if (left > 0 || this.waiters.size) return this.armIdle(Math.max(left, 1000));
      this.release();
    }, ms);
  }

  private newEpoch(): string {
    this.epochN++;
    return `${this.now().toString(36)}${this.epochN.toString(36)}`;
  }

  private take(e: LiveEvent): void {
    const ms = this.now();
    if (e.t === "caption") {
      const c = e.c;
      if (!c.final) {
        const prev = this.speaking.get(e.deviceId);
        this.speaking.set(e.deviceId, {
          deviceId: e.deviceId,
          id: c.id,
          at: c.at,
          text: c.text,
          ...(c.speaker ? { speaker: c.speaker } : {}),
          ...(c.lang ? { lang: c.lang } : {}),
          ...(prev?.id === c.id && prev.translation ? { translation: prev.translation } : {}),
        });
        return;
      }
      if (this.speaking.get(e.deviceId)?.id === c.id) this.speaking.delete(e.deviceId);
      if (!c.text.trim()) return;
      this.push({
        seq: 0,
        ms,
        t: "caption",
        deviceId: e.deviceId,
        id: c.id,
        at: c.at,
        ...(c.endAt ? { endAt: c.endAt } : {}),
        text: c.text,
        ...(c.speaker ? { speaker: c.speaker } : {}),
        ...(c.lang ? { lang: c.lang } : {}),
        ...(c.ko ? { translation: c.ko } : {}),
      });
      return;
    }
    if (e.t === "translation") {
      if (e.stage === "partial") {
        const s = this.speaking.get(e.deviceId);
        if (s && s.id === e.id) s.translation = e.ko;
        return;
      }
      // 버퍼에 있는 그 자막에도 붙여 둔다(live_wait 가 같은 응답에서 합쳐 보이게)
      const cap = this.items.findLast((i) => i.t === "caption" && i.deviceId === e.deviceId && i.id === e.id && i.at === e.at);
      if (cap && cap.t === "caption") cap.translation = e.ko;
      this.push({ seq: 0, ms, t: "translation", deviceId: e.deviceId, id: e.id, at: e.at, translation: e.ko, stage: e.stage });
      return;
    }
    if (e.t === "notes") this.push({ seq: 0, ms, t: "notes", deviceId: e.deviceId, notes: e.notes });
  }

  private push(i: McpItem & { ms: number }): void {
    i.seq = ++this.seq;
    this.items.push(i);
    this.prune();
    for (const w of [...this.waiters]) w();
  }

  private prune(): void {
    const cut = this.now() - KEEP_MS;
    let n = 0;
    while (n < this.items.length && (this.items[n]!.ms < cut || this.items.length - n > MAX_ITEMS)) n++;
    if (n) this.items.splice(0, n);
  }
}
