// 칸 ↔ Claude Code 짝(O-120): 그 칸의 앞 프로세스 가운데 ~/.claude/sessions/<pid>.json 의 주인이 있으면 그 세션이다.
// hook 이 실어 오는 칸 이름은 환경 변수라 물려받을 수 있다(백그라운드 세션이 남의 칸을 싣는다 — session-kind.ts). 앞 프로세스는 물려받지 못한다.
// 그리고 「이 칸에 글을 쳐도 되나」: Claude 가 끝난 칸에는 셸이 남는다. 거기에 친 글은 명령으로 실행된다 — 치기 직전마다 앞 프로세스를 다시 본다.
import { isKeeperPane } from "@otto/shared/keeper";
import type { ClaudeProcess, SessionStates } from "./session-states.ts";
import { t as tr } from "./i18n.ts";

/** none: Claude 가 없음 · other: 다른 세션이 돌고 있음 · unknown: 확인하지 못함 */
export class PaneRefused extends Error {
  readonly why: "none" | "other" | "unknown";
  constructor(message: string, why: "none" | "other" | "unknown" = "none") {
    super(message);
    this.why = why;
  }
}

export interface PaneProcs {
  paneProcesses(pane: string): Promise<{ shellPid: number | null; foreground: number[]; names?: string[] }>;
}

/** 앞 프로세스들에서 사람이 연 Claude */
export const claudeAmong = (pids: readonly number[], states: Pick<SessionStates, "process">): ClaudeProcess | null => {
  for (const pid of pids) {
    const p = states.process(pid);
    if (p?.terminal) return p;
  }
  return null;
};

/**
 * 칸마다의 문. run 안에서만 세션에 친다: 앞에서 도는 것이 그 세션의 Claude 인지 보고, 끝날 때까지 그 칸을 「OTTO 가 조작 중」으로 둔다.
 * herdr 칸은 상태 파일로 못 알아볼 수 있어(옛 Claude Code) 셸만 남은 것과 다른 세션인 것만 거절하고, 나머지는 지금처럼 herdr 가 안 것을 믿는다.
 */
export class PaneGate {
  private readonly procs: PaneProcs;
  private readonly states: Pick<SessionStates, "process" | "scan">;
  private readonly held = new Map<string, number>();
  private readonly blocked = new Set<string>();
  private readonly listeners = new Set<(pane: string, locked: boolean) => void>();

  constructor(procs: PaneProcs, states: Pick<SessionStates, "process" | "scan">) {
    this.procs = procs;
    this.states = states;
  }

  locked(pane: string): boolean {
    return this.held.has(pane);
  }

  onLock(cb: (pane: string, locked: boolean) => void): void {
    this.listeners.add(cb);
  }

  /** 자동 조작을 시작한다. 돌려준 함수로 푼다(겹치면 마지막 것이 풀 때 풀린다) */
  hold(pane: string): () => void {
    const n = this.held.get(pane) ?? 0;
    this.held.set(pane, n + 1);
    if (n === 0) for (const l of this.listeners) l(pane, true);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const left = (this.held.get(pane) ?? 1) - 1;
      if (left > 0) return void this.held.set(pane, left);
      this.held.delete(pane);
      for (const l of this.listeners) l(pane, false);
    };
  }

  /** 세션을 옮기는 동안: 사람 입력뿐 아니라 OTTO 의 다른 조작도 이 칸에 치지 못한다. 돌려준 함수로 푼다 */
  block(pane: string): () => void {
    const release = this.hold(pane);
    this.blocked.add(pane);
    return () => {
      this.blocked.delete(pane);
      release();
    };
  }

  async check(pane: string, sessionId?: string): Promise<void> {
    if (this.blocked.has(pane)) throw new PaneRefused(tr("relay.gateMoving"), "unknown");
    const strict = isKeeperPane(pane);
    let p: Awaited<ReturnType<PaneProcs["paneProcesses"]>>;
    try {
      p = await this.procs.paneProcesses(pane);
    } catch (e) {
      if (!strict) return;
      throw new PaneRefused(tr("relay.gateUnknown", { error: e instanceof Error ? e.message : String(e) }), "unknown");
    }
    let claude = claudeAmong(p.foreground, this.states);
    if (!claude) {
      // 막 떴거나 /clear 로 바뀐 것을 감시가 아직 못 읽었을 수 있다
      this.states.scan();
      claude = claudeAmong(p.foreground, this.states);
    }
    if (claude) {
      if (sessionId && claude.sessionId !== sessionId) throw new PaneRefused(tr("relay.gateOtherSession"), "other");
      return;
    }
    if (strict || (p.shellPid !== null && p.foreground.length > 0 && p.foreground.every((pid) => pid === p.shellPid))) throw new PaneRefused(tr("relay.gateNoClaude"));
  }

  async run<T>(pane: string, sessionId: string | undefined, fn: () => Promise<T>): Promise<T> {
    const release = this.hold(pane);
    try {
      await this.check(pane, sessionId);
      return await fn();
    } finally {
      release();
    }
  }
}
