// 웹이 보는 터미널(term.*)의 relay 쪽(O-120, own-terminal.md §3 「웹이 부를 것」).
// 화면(viewId) 하나마다 지킴이에 연결 하나를 둔다. 내용은 지나가기만 한다 — 저장하지도 기록에 남기지도 않는다.
// OTTO 가 그 칸을 자동으로 조작하는 동안(PaneGate) 사람이 친 것은 버리고, 잠겼다고 알린다.
import { statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { TERMS_MAX, type CoreToRelay, type RelayToCore } from "@otto/shared";
import { encodeRelayTerm } from "@otto/shared/shell-wire";
import type { KeeperClient, KeeperView } from "./keeper-client.ts";
import type { KeeperTerminal } from "./keeper-terminal.ts";
import type { PaneGate } from "./pane-claude.ts";
import { t as tr } from "./i18n.ts";

export type TermMsg = Extract<CoreToRelay, { t: `term.${string}` }>;

const LIST_MS = 250;
const SCROLLBACK = 1000;
const te = new TextEncoder();

interface View {
  pane: string;
  view: boolean;
  cols: number;
  rows: number;
  link: KeeperView;
}

export interface TermHostDeps {
  client: Pick<KeeperClient, "openView" | "available">;
  term: Pick<KeeperTerminal, "terms" | "openTerm" | "closePane" | "setLabel">;
  gate: Pick<PaneGate, "locked" | "onLock">;
  send: (m: RelayToCore) => void;
  sendBinary: (b: Uint8Array<ArrayBuffer>) => void;
  /** core 가 term 을 아나 */
  ready: () => boolean;
  now: () => string;
  log: (m: string) => void;
}

/** 새 터미널의 폴더: ~ 를 풀고, 없는 폴더면 까닭을 담아 던진다(엉뚱한 곳에서 명령을 돌리지 않게) */
export function termDir(cwd: string | undefined): string {
  if (!cwd) return os.homedir();
  const dir = cwd === "~" || cwd.startsWith("~/") ? path.join(os.homedir(), cwd.slice(1)) : cwd;
  try {
    if (path.isAbsolute(dir) && statSync(dir).isDirectory()) return dir;
  } catch {
    // 아래에서 던진다
  }
  throw new Error(tr("relay.startNoFolder"));
}

export class TermHost {
  private readonly d: TermHostDeps;
  private readonly views = new Map<string, View>();
  private timer: NodeJS.Timeout | undefined;
  private lastList = "";

  constructor(d: TermHostDeps) {
    this.d = d;
    d.gate.onLock((pane) => {
      for (const [id, v] of this.views) if (v.pane === pane) this.state(id, v);
      this.changed();
    });
  }

  handle(m: TermMsg): void {
    switch (m.t) {
      case "term.attach":
        return this.attach(m);
      case "term.input": {
        const v = this.views.get(m.viewId);
        if (v && !this.d.gate.locked(v.pane)) v.link.input(m.data);
        return;
      }
      case "term.resize":
        return this.views.get(m.viewId)?.link.resize(m.cols, m.rows);
      case "term.flow":
        return this.views.get(m.viewId)?.link.pause(m.paused);
      case "term.detach":
        return this.drop(m.viewId);
      case "term.open":
        return void this.open(m);
      case "term.close":
        this.d.log(`터미널 끝내기 ${m.pane}`);
        return this.done(m.cmdId, this.d.term.closePane(m.pane));
      case "term.label":
        return this.done(m.cmdId, this.d.term.setLabel(m.pane, m.label));
    }
  }

  /** 목록이 바뀜 — 몰아서 한 번 보낸다 */
  changed(): void {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      this.sendList(true);
    }, LIST_MS);
  }

  /** onlyChanged: 앞에 보낸 것과 마지막 출력 시각만 다르면 보내지 않는다(살펴보기는 5초마다 돈다) */
  sendList(onlyChanged = false): void {
    if (!this.d.ready()) return;
    const available = this.d.client.available;
    const sessions = this.d.term.terms(this.d.gate.locked.bind(this.d.gate)).slice(-TERMS_MAX);
    const key = JSON.stringify([available, sessions.map((s) => ({ ...s, lastOutputAt: null }))]);
    if (onlyChanged && key === this.lastList) return;
    this.lastList = key;
    this.d.send({ t: "term.sessions", at: this.d.now(), available, sessions });
  }

  /** core 와 끊김: 볼 사람이 없다. 터미널은 지킴이에서 그대로 돈다 */
  detachAll(): void {
    for (const id of [...this.views.keys()]) this.drop(id);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.detachAll();
  }

  private done(cmdId: string, p: Promise<unknown>): void {
    p.then(
      () => this.d.send({ t: "prompt.result", cmdId, ok: true }),
      (e: unknown) => this.d.send({ t: "prompt.result", cmdId, ok: false, error: errText(e) }),
    );
  }

  private async open(m: Extract<TermMsg, { t: "term.open" }>): Promise<void> {
    this.d.log(`새 터미널${m.command ? " (직접 적은 명령)" : ""}`);
    try {
      const s = await this.d.term.openTerm({ cwd: termDir(m.cwd), command: m.command, label: m.label, key: m.key, cols: m.cols, rows: m.rows, meta: { ...(m.machine ? { machine: m.machine } : {}), ...(m.task ? { task: m.task } : {}) } });
      this.d.send({ t: "term.open.result", cmdId: m.cmdId, ok: true, pane: s.pane });
      this.sendList();
    } catch (e) {
      this.d.send({ t: "term.open.result", cmdId: m.cmdId, ok: false, error: errText(e) });
    }
  }

  private drop(viewId: string): void {
    const v = this.views.get(viewId);
    this.views.delete(viewId);
    v?.link.close();
  }

  private state(viewId: string, v: View): void {
    if (v.cols) this.d.send({ t: "term.state", viewId, view: v.view, cols: v.cols, rows: v.rows, locked: this.d.gate.locked(v.pane) });
  }

  private attach(m: Extract<TermMsg, { t: "term.attach" }>): void {
    this.drop(m.viewId);
    const { viewId, pane } = m;
    const mine = () => this.views.get(viewId) === v;
    const end = (reason: "ended" | "gone" | "lost", rest: { code?: number | null; signal?: string | null; closed?: true } = {}) => {
      if (!mine()) return;
      this.drop(viewId);
      this.d.send({ t: "term.closed", viewId, reason, ...rest });
    };
    const v: View = { pane, view: m.view, cols: 0, rows: 0, link: { input: () => {}, resize: () => {}, pause: () => {}, close: () => {} } };
    this.views.set(viewId, v);
    v.link = this.d.client.openView(
      pane,
      { cols: m.cols, rows: m.rows, view: m.view, scrollback: m.scrollback ?? SCROLLBACK },
      {
        size: (cols, rows) => {
          if (!mine()) return;
          v.cols = cols;
          v.rows = rows;
          this.state(viewId, v);
        },
        snapshot: (cols, rows, data) => {
          if (mine()) this.d.sendBinary(encodeRelayTerm(viewId, te.encode(data), { cols, rows }));
        },
        output: (data) => {
          if (mine()) this.d.sendBinary(encodeRelayTerm(viewId, data));
        },
        exited: (code, signal, closed) => end("ended", { code, signal: signal?.slice(0, 40) ?? null, ...(closed ? { closed } : {}) }),
        closed: (why) => end(why),
      },
    );
  }
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 400);
