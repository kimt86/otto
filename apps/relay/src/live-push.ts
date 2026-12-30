// 진행 화면 밀어 주기(O-120): core 가 보고 있다고 한 칸(live.watch)의 화면이 바뀌면 풀어서 바로 보낸다.
// 지킴이 칸만 — herdr 는 화면이 바뀐 것을 알려 주지 않아 지금처럼 core 가 물어본다. 화면 원문은 보내지 않고 푼 값만.
import { isKeeperPane, keeperIdOf } from "@otto/shared/keeper";
import type { CoreToRelay, LiveState, RelayToCore } from "@otto/shared";
import type { LiveResult } from "./live.ts";

export type LiveWatch = Extract<CoreToRelay, { t: "live.watch" }>;
/** 화면이 계속 바뀌어도 이만큼에 한 번(첫 것은 바로) */
export const PUSH_MS = 150;

interface Watch {
  m: LiveWatch;
  until: number;
  last: string;
  at: number;
  timer: NodeJS.Timeout | undefined;
  busy: boolean;
  again: boolean;
}

export class LivePush {
  private readonly read: (m: LiveWatch) => Promise<LiveResult>;
  private readonly send: (m: RelayToCore) => void;
  private readonly now: () => number;
  private readonly watches = new Map<string, Watch>();

  constructor(read: (m: LiveWatch) => Promise<LiveResult>, send: (m: RelayToCore) => void, now: () => number = Date.now) {
    this.read = read;
    this.send = send;
    this.now = now;
  }

  watch(m: LiveWatch): void {
    const old = this.watches.get(m.pane);
    if (m.ttlMs === 0 || !isKeeperPane(m.pane)) {
      clearTimeout(old?.timer);
      this.watches.delete(m.pane);
      return;
    }
    if (old && old.m.sessionId === m.sessionId) {
      old.m = m;
      old.until = this.now() + m.ttlMs;
      return;
    }
    clearTimeout(old?.timer);
    const w: Watch = { m, until: this.now() + m.ttlMs, last: "", at: 0, timer: undefined, busy: false, again: false };
    this.watches.set(m.pane, w);
    this.kick(w);
  }

  /** 지킴이의 screen 소식(세션 id 또는 칸 이름) */
  screen(ref: string): void {
    for (const w of this.watches.values()) if (keeperIdOf(w.m.pane) === keeperIdOf(ref)) this.kick(w);
  }

  stop(): void {
    for (const w of this.watches.values()) clearTimeout(w.timer);
    this.watches.clear();
  }

  private kick(w: Watch): void {
    if (this.now() > w.until) {
      clearTimeout(w.timer);
      if (this.watches.get(w.m.pane) === w) this.watches.delete(w.m.pane);
      return;
    }
    if (w.busy) w.again = true;
    else w.timer ??= setTimeout(() => void this.run(w), Math.max(0, w.at + PUSH_MS - this.now()));
  }

  private async run(w: Watch): Promise<void> {
    w.timer = undefined;
    w.busy = true;
    w.at = this.now();
    const r = await this.read(w.m).catch((): LiveResult => ({ ok: false, error: "" }));
    w.busy = false;
    if (this.watches.get(w.m.pane) !== w) return;
    if (r.ok) this.push(w, r.live);
    if (w.again) {
      w.again = false;
      this.kick(w);
    }
  }

  private push(w: Watch, live: LiveState): void {
    const key = JSON.stringify(live);
    if (key === w.last) return;
    w.last = key;
    this.send({ t: "live.push", at: new Date(this.now()).toISOString(), pane: w.m.pane, sessionId: w.m.sessionId, live });
  }
}
