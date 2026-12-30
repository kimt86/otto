// OTTO 전용 셸(shell.*)을 지킴이 세션으로(O-120). 옛 core·웹이 부르는 약속은 그대로 두고 뒤만 바꾼다 — relay 를 다시 켜도 셸이 산다.
//   - shellId 는 지킴이 세션의 meta.shellId 와 create key 로 이어진다.
//   - 지킴이 세션은 쉰다고 끝내지 않는다. 지킴이가 없을 때만 relay 가 직접 띄운다(shell.ts, 지금까지처럼 30분 뒤 끝).
import type { CoreToRelay } from "@otto/shared";
import type { KeeperClient, KeeperView } from "./keeper-client.ts";
import type { KeeperTerminal } from "./keeper-terminal.ts";
import { startDir, type ShellHost, type ShellInfo } from "./shell.ts";
import { t as tr } from "./i18n.ts";

export type ShellMsg = Extract<CoreToRelay, { t: `shell.${string}` }>;

export interface ShellBytesSink {
  output(shellId: string, data: Uint8Array, replay: boolean): void;
  exit(shellId: string, code: number | null, reason: string): void;
}

const RETRY_MS = 1_000;
const te = new TextEncoder();
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

interface Open {
  pane: string;
  cols: number;
  rows: number;
  view: KeeperView | null;
  retry: NodeJS.Timeout | undefined;
}

export class KeeperShells {
  private readonly client: Pick<KeeperClient, "openView" | "sessions" | "available">;
  private readonly term: Pick<KeeperTerminal, "openTerm" | "closePane">;
  private readonly sink: ShellBytesSink;
  private readonly open_ = new Map<string, Open>();

  constructor(client: Pick<KeeperClient, "openView" | "sessions" | "available">, term: Pick<KeeperTerminal, "openTerm" | "closePane">, sink: ShellBytesSink) {
    this.client = client;
    this.term = term;
    this.sink = sink;
  }

  private find(shellId: string) {
    return this.client.sessions().find((s) => s.meta.shellId === shellId && !s.exited);
  }

  has(shellId: string): boolean {
    return this.open_.has(shellId) || !!this.find(shellId);
  }

  list(): ShellInfo[] {
    return this.client
      .sessions()
      .filter((s) => typeof s.meta.shellId === "string" && !s.exited)
      .map((s) => ({ shellId: String(s.meta.shellId), startedAt: new Date(s.startedAt).toISOString(), attached: this.open_.has(String(s.meta.shellId)), cols: s.cols, rows: s.rows }));
  }

  async open(shellId: string, cols: number, rows: number, cwd?: string): Promise<void> {
    this.detach(shellId);
    const size = { cols: clamp(cols, 10, 500), rows: clamp(rows, 4, 200) };
    const o: Open = { pane: "", ...size, view: null, retry: undefined };
    this.open_.set(shellId, o);
    try {
      o.pane = this.find(shellId)?.pane ?? (await this.term.openTerm({ cwd: startDir(cwd), key: `shell:${shellId}`, meta: { shellId }, ...size })).pane;
    } catch (e) {
      if (this.open_.get(shellId) === o) this.open_.delete(shellId);
      this.sink.exit(shellId, null, tr("relay.shellStartFailed", { error: e instanceof Error ? e.message : String(e) }));
      return;
    }
    if (this.open_.get(shellId) === o) this.attach(shellId, o);
  }

  private attach(shellId: string, o: Open): void {
    const mine = () => this.open_.get(shellId) === o;
    const end = (code: number | null, reason: string) => {
      if (!mine()) return;
      this.detach(shellId);
      this.sink.exit(shellId, code, reason);
    };
    o.view = this.client.openView(
      o.pane,
      { cols: o.cols, rows: o.rows, view: false },
      {
        size: () => {},
        // 스냅숏은 「화면을 지우고 이걸로 다시 그린다」 — 지금 약속의 replay 와 같은 뜻
        snapshot: (_c, _r, data) => {
          if (mine()) this.sink.output(shellId, te.encode(data), true);
        },
        output: (data) => {
          if (mine()) this.sink.output(shellId, data, false);
        },
        exited: (code, signal) => end(code, signal ? tr("relay.shellEndedSignal", { signal }) : tr("relay.shellEndedCode", { code: code ?? "?" })),
        closed: (why) => {
          if (why === "gone") return end(null, tr("relay.keeperGone"));
          if (!mine()) return;
          o.view = null;
          o.retry = setTimeout(() => {
            if (mine()) this.attach(shellId, o);
          }, RETRY_MS);
        },
      },
    );
  }

  input(shellId: string, data: string): void {
    this.open_.get(shellId)?.view?.input(data);
  }
  resize(shellId: string, cols: number, rows: number): void {
    const o = this.open_.get(shellId);
    if (!o) return;
    o.cols = clamp(cols, 10, 500);
    o.rows = clamp(rows, 4, 200);
    o.view?.resize(o.cols, o.rows);
  }
  flow(shellId: string, paused: boolean): void {
    this.open_.get(shellId)?.view?.pause(paused);
  }
  detach(shellId: string): void {
    const o = this.open_.get(shellId);
    this.open_.delete(shellId);
    clearTimeout(o?.retry);
    o?.view?.close();
  }
  detachAll(): void {
    for (const id of [...this.open_.keys()]) this.detach(id);
  }
  kill(shellId: string): void {
    const pane = this.find(shellId)?.pane ?? this.open_.get(shellId)?.pane;
    this.detach(shellId);
    if (pane) void this.term.closePane(pane).catch(() => {});
    this.sink.exit(shellId, null, tr("relay.shellKilledFromWeb"));
  }
}

/** shell.* 하나 처리. 이미 연 셸은 연 곳으로, 새 셸은 지킴이가 있으면 지킴이로 */
export function handleShell(m: ShellMsg, local: ShellHost, keeper: KeeperShells | null, canOpen: () => boolean, reply: (cmdId: string, shells: ShellInfo[]) => void): void {
  if (m.t === "shell.list") return reply(m.cmdId, [...local.list(), ...(keeper?.list() ?? [])]);
  const here = local.list().some((s) => s.shellId === m.shellId);
  const to = keeper && !here && (keeper.has(m.shellId) || (m.t === "shell.open" && canOpen())) ? keeper : local;
  switch (m.t) {
    case "shell.open":
      return void to.open(m.shellId, m.cols, m.rows, m.cwd);
    case "shell.input":
      return void to.input(m.shellId, m.data);
    case "shell.resize":
      return to.resize(m.shellId, m.cols, m.rows);
    case "shell.detach":
      return to.detach(m.shellId);
    case "shell.flow":
      return to.flow(m.shellId, m.paused);
    case "shell.kill":
      return to.kill(m.shellId);
  }
}
