// 전역 실시간 이벤트(SSE /api/events) 연결과 그 상태(머리줄 연결 점 — 설계서 §5.0.4).
// 상태: connecting(처음 붙는 중) → open(실시간 연결됨) → reconnecting(끊겨 다시 붙는 중).
// EventSource 는 네트워크가 끊기면 스스로 다시 붙지만, 서버가 오류 코드(모모 재시작 중 Cloudflare 502·530 등)로 답하면
// 영영 닫힌다(readyState CLOSED). 그때는 여기서 간격을 늘려 가며 새로 연다. 다시 붙으면 onReopen(놓친 것 다시 읽기).
import { t } from "./i18n.ts";

export type ConnState = "connecting" | "open" | "reconnecting";
/**
 * replay: 이어 받기 번호 없이 처음 연 연결에서 서버가 「다시 보내기 끝(ready)」을 알리기 전에 온 지난 이벤트.
 * 화면 데이터는 그대로 고치되 토스트는 띄우지 않는다(S3 측정: 새로 열자마자 지난 「세션이 끝났습니다」가 떴다).
 */
export interface EventInfo {
  replay: boolean;
}
export type EventHandlers = Record<string, (ev: MessageEvent, info: EventInfo) => void>;
/** core·미리보기가 지난 이벤트를 다 보낸 뒤 보내는 표시(id = 지금 마지막 번호 — 다음 연결이 since 로 이어 받는다) */
export const READY_EVENT = "ready";
/** ready 를 안 보내는 서버(고치기 전 core)면 열린 뒤 이만큼 지나면 지난 이벤트 다시 보내기가 끝났다고 본다 */
export const READY_WAIT = 1500;

/** EventSource 와 같은 모양(시험에서 가짜를 넣는다) */
export interface SourceLike {
  readonly readyState: number;
  onopen: ((ev: Event) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null;
  addEventListener(type: string, listener: (ev: MessageEvent) => void): void;
  close(): void;
}

export interface ConnOptions {
  /** 끊겼다 다시 붙었을 때(놓친 이벤트가 있을 수 있으니 목록을 다시 읽는다) */
  onReopen?: () => void;
  make?: (url: string) => SourceLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

/** 닫힌 뒤 다시 열기까지 기다림(ms) — 횟수마다, 끝 값은 계속 */
export const RETRY_DELAYS = [1000, 2000, 5000, 10_000, 20_000];
const CLOSED = 2;

export class EventsConnection {
  private es: SourceLike | null = null;
  private timer: unknown;
  private tries = 0;
  private opened = false;
  /** 마지막으로 받은 이벤트 번호 — 새로 열 때 ?since= 로 넘겨 그 뒤 것을 다시 받는다(core api/events.ts) */
  private lastId = "";
  private stopped = false;
  private state: ConnState = "connecting";
  /** 지금 연결이 처음 연결(since 없음)이고 아직 ready 를 못 받았나 */
  private replaying = false;
  private readyTimer: unknown;
  private listeners = new Set<() => void>();

  private readonly url: string;
  private readonly handlers: EventHandlers;
  private readonly o: ConnOptions;

  constructor(url: string, handlers: EventHandlers, o: ConnOptions = {}) {
    this.url = url;
    this.handlers = handlers;
    this.o = o;
  }

  private clear(t: unknown) {
    if (t === undefined) return;
    if (this.o.clearTimer) this.o.clearTimer(t);
    else clearTimeout(t as Parameters<typeof clearTimeout>[0]);
  }

  getState = (): ConnState => this.state;
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(s: ConnState) {
    if (s === this.state) return;
    this.state = s;
    for (const l of this.listeners) l();
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    this.clear(this.timer);
    this.timer = undefined;
    this.clear(this.readyTimer);
    this.readyTimer = undefined;
    this.es?.close();
    this.es = null;
  }

  /** 앱이 다시 앞으로 나왔을 때 등: 끊겨 있으면 기다리지 않고 바로 다시 연다 */
  nudge(): void {
    if (this.stopped || this.state === "open") return;
    if (this.es && this.es.readyState !== CLOSED) return;
    this.clear(this.timer);
    this.timer = undefined;
    this.open();
  }

  private open() {
    const url = this.lastId ? `${this.url}${this.url.includes("?") ? "&" : "?"}since=${encodeURIComponent(this.lastId)}` : this.url;
    const es = (this.o.make ?? ((u: string) => new EventSource(u) as unknown as SourceLike))(url);
    this.es = es;
    // 이어 받기 번호가 있으면 서버가 다시 보내는 것은 끊긴 사이에 놓친 것(알려도 됨), 없으면 지난 일
    this.replaying = !this.lastId;
    this.clear(this.readyTimer);
    this.readyTimer = undefined;
    es.addEventListener(READY_EVENT, (ev) => {
      if (this.es !== es) return;
      if (ev.lastEventId) this.lastId = ev.lastEventId;
      this.replaying = false;
      this.clear(this.readyTimer);
      this.readyTimer = undefined;
    });
    for (const [type, fn] of Object.entries(this.handlers))
      es.addEventListener(type, (ev) => {
        if (ev.lastEventId) this.lastId = ev.lastEventId;
        fn(ev, { replay: this.es === es && this.replaying });
      });
    es.onopen = () => {
      if (this.es !== es) return;
      const again = this.opened;
      this.opened = true;
      this.tries = 0;
      this.set("open");
      if (again) this.o.onReopen?.();
      if (this.replaying && this.readyTimer === undefined)
        this.readyTimer = (this.o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms)))(() => {
          this.readyTimer = undefined;
          if (this.es === es) this.replaying = false;
        }, READY_WAIT);
    };
    es.onerror = () => {
      if (this.es !== es || this.stopped) return;
      this.set(this.opened ? "reconnecting" : "connecting");
      if (es.readyState !== CLOSED) return; // 브라우저가 스스로 다시 붙는 중
      es.close();
      const wait = RETRY_DELAYS[Math.min(this.tries, RETRY_DELAYS.length - 1)]!;
      this.tries++;
      this.timer = (this.o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms)))(() => {
        this.timer = undefined;
        if (!this.stopped) this.open();
      }, wait);
    };
  }
}

// ── 앱 전체에 하나(머리줄 점이 읽는다) ──
let current: EventsConnection | null = null;
const holders = new Set<() => void>();
const notify = () => {
  for (const l of holders) l();
};
let unsub: (() => void) | null = null;

/** App 이 연결을 만들면 여기에 걸어 둔다(점·다른 화면이 상태를 읽게) */
export function setGlobalConnection(c: EventsConnection | null): void {
  unsub?.();
  unsub = null;
  current = c;
  if (c) {
    const u = c.subscribe(notify);
    unsub = () => void u();
  }
  notify();
}
export const connState = (): ConnState => current?.getState() ?? "connecting";
export const subscribeConn = (l: () => void) => {
  holders.add(l);
  return () => void holders.delete(l);
};

export const CONN_LABEL: Record<ConnState, string> = { get connecting() { return t("shell.connLong"); }, get open() { return t("shell.connLive"); }, get reconnecting() { return t("shell.connRetry"); } };
/** 좁은 제목 줄 안(폰 세션 머리)에 보이는 짧은 글 — 이름은 CONN_LABEL 그대로(화면 읽기·툴팁) */
export const CONN_SHORT: Record<ConnState, string> = { get connecting() { return t("shell.connShortConnecting"); }, open: "", get reconnecting() { return t("shell.connShortLost"); } };
