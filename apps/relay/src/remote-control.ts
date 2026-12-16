// Remote Control 켜 두기(O-54): config.json 의 remoteControlProjects 에 든 프로젝트의 사람이 연 세션에서
// Remote Control 이 꺼져 있으면 `/remote-control` 을 쳐서 다시 켠다.
//  - 켜짐: ~/.claude/sessions/<pid>.json 의 bridgeSessionId(실측 2.1.346 — 켜면 값이 생기고 끊으면 null).
//    잠깐 끊긴 것은 Claude Code 가 스스로 다시 잇고, 오래(약 30분) 못 닿거나 거절되면 꺼진 채로 남는다(공식 문서) — 그때만 우리가 친다.
//  - 자동 실행(claude -p·SDK)은 entrypoint 가 sdk-* 라 빠진다. herdr 칸이 없는 세션도 칠 자리가 없어 빠진다.
//  - 일하는 중이어도 바로 켜지고 하던 일은 이어진다(실측). 입력칸에 쓰던 글이 있거나 다른 창이 떠 있으면 치지 않고 다음에 본다.
//  - 「claude.ai 구독이 필요」 로 거절되면 그 프로세스에는 더 치지 않는다(세션을 다시 띄울 때까지).
//  - 「조직 정책으로 막힘」 으로 거절되면 어느 세션에 쳐도 같다 → 모두 멈추고, 로그인 계정이 바뀌면 다시 켠다(2026-12-16 자동 계정 전환으로 실측).
//  - 이미 켜진 세션에 치면 「Disconnect this session」 이 든 창이 뜬다 → Esc 로 닫는다.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { inputEmpty, type HerdrPane } from "@otto/shared";

export interface RcSession {
  pid: number;
  sessionId: string;
  cwd: string;
  name: string;
  on: boolean;
}

export interface RcHerdr {
  list(): Promise<HerdrPane[]>;
  prompt(pane: string, text: string): Promise<void>;
  sendKeys(pane: string, keys: string[]): Promise<void>;
  readVisibleAnsi(pane: string): Promise<string>;
  readVisible(pane: string): Promise<string>;
}

const CHECK_MS = 10_000;
const WAIT_MS = 20_000;
/** 켜지지 않거나 금방 또 꺼지면 이만큼씩 쉬었다 다시(1·5·15·30분) */
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000];
/** 이만큼 켜져 있었으면 다음에 꺼졌을 때 곧바로 켠다 */
const STABLE_MS = 5 * 60_000;
/** 계정이 바뀐 지 이만큼 안이면 세션이 아직 옛 계정으로 답할 수 있다 — 정책 거절이어도 이만큼 뒤 한 번 더 본다 */
const SETTLE_MS = 10 * 60_000;

/** ~/Projects/<이름>(아래 폴더·<이름>-wt-… worktree 포함) 이 목록에 드는가 */
export function inProjects(cwd: string, home: string, projects: readonly string[]): boolean {
  const root = `${path.join(home, "Projects")}/`;
  if (!cwd.startsWith(root)) return false;
  const top = cwd.slice(root.length).split("/")[0]!;
  return projects.some((p) => top === p || top.startsWith(`${p}-wt-`));
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** 사람이 연(entrypoint cli) 살아 있는 세션 */
export function readSessions(dir: string, isAlive: (pid: number) => boolean = alive): RcSession[] {
  let files: string[];
  try {
    files = readdirSync(dir).filter((f) => /^\d+\.json$/.test(f));
  } catch {
    return [];
  }
  return files.flatMap((f) => {
    try {
      const d = JSON.parse(readFileSync(path.join(dir, f), "utf8")) as Record<string, unknown>;
      if (d.kind !== "interactive" || d.entrypoint !== "cli" || typeof d.pid !== "number" || typeof d.sessionId !== "string" || typeof d.cwd !== "string" || !isAlive(d.pid)) return [];
      return [{ pid: d.pid, sessionId: d.sessionId, cwd: d.cwd, name: typeof d.name === "string" ? d.name : d.sessionId.slice(0, 8), on: typeof d.bridgeSessionId === "string" && d.bridgeSessionId !== "" }];
    } catch {
      return []; // 쓰는 중이면 다음에
    }
  });
}

/** 이미 켜진 세션에 쳤을 때의 창 */
const isPanel = (screen: string) => /Disconnect this session/.test(screen) && /esc to close/i.test(screen);

/**
 * 화면에 보이는 로그인 거절 수 — 치기 전보다 늘었으면 이번에 거절된 것이고, 그 프로세스에서는 다시 쳐도 같다(실측 2.1.322, 오래 띄워 둔 세션).
 * 수로 보는 까닭: 다시 띄운 세션의 화면에는 지난 거절 줄이 그대로 남아 있다.
 */
export const refusals = (screen: string): number => screen.match(/\/remote-control requires a claude\.ai subscription/g)?.length ?? 0;

/** 화면에 보이는 조직 정책 거절 수(실측 2.1.346). 좁은 칸에서는 줄이 바뀌므로 빈칸을 느슨하게 본다 */
export const policyRefusals = (screen: string): number => screen.match(/Remote\s+Control\s+is\s+disabled\s+by\s+your\s+organization['’]s\s+policy/g)?.length ?? 0;

/** 지금 로그인한 계정·조직의 열쇠(~/.claude.json). 같은지 보는 데만 쓰고 적지 않는다. 못 읽으면 null */
export function readAccountKey(file: string): string | null {
  try {
    const a = (JSON.parse(readFileSync(file, "utf8")) as { oauthAccount?: { accountUuid?: unknown; organizationUuid?: unknown } }).oauthAccount;
    return typeof a?.accountUuid === "string" ? `${a.accountUuid}/${typeof a.organizationUuid === "string" ? a.organizationUuid : ""}` : null;
  } catch {
    return null; // 쓰는 중이면 다음에
  }
}

export interface RcDeps {
  herdr: RcHerdr;
  projects: readonly string[];
  home: string;
  sessions: () => RcSession[];
  /** 로그인 계정 열쇠(모르면 null) */
  account: () => string | null;
  log: (m: string) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class RemoteControlKeeper {
  private readonly d: RcDeps;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly state = new Map<number, { tries: number; next: number; onSince: number | null; waiting: string | null }>();
  private timer: NodeJS.Timeout | undefined;
  private busy = false;
  private account: string | null = null;
  private accountSince = -Infinity;
  /** 조직 정책으로 막힘 — 이때까지 아무 세션에도 치지 않는다(계정이 바뀌면 풀림) */
  private blockedUntil = -Infinity;

  constructor(d: RcDeps) {
    this.d = d;
    this.now = d.now ?? Date.now;
    this.sleep = d.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  start(): void {
    if (!this.d.projects.length) return;
    this.d.log(`Remote Control 켜 두기: ${this.d.projects.join(", ")}`);
    this.timer = setInterval(() => void this.check(), CHECK_MS);
    void this.check();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async check(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      this.watchAccount();
      const all = this.d.sessions().filter((s) => inProjects(s.cwd, this.d.home, this.d.projects));
      const pids = new Set(all.map((s) => s.pid));
      for (const pid of this.state.keys()) if (!pids.has(pid)) this.state.delete(pid);
      const off: RcSession[] = [];
      for (const s of all) {
        const st = this.state.get(s.pid) ?? { tries: 0, next: 0, onSince: null, waiting: null };
        this.state.set(s.pid, st);
        if (s.on) {
          st.onSince ??= this.now();
          if (this.now() - st.onSince >= STABLE_MS) st.tries = 0;
          continue;
        }
        if (st.onSince !== null) {
          this.d.log(`Remote Control 꺼짐: ${s.name}`);
          st.onSince = null;
        }
        if (this.now() >= st.next) off.push(s);
      }
      if (!off.length || this.now() < this.blockedUntil) return;
      const panes = await this.d.herdr.list();
      for (const s of off) {
        const pane = panes.find((p) => p.sessionId === s.sessionId)?.pane;
        if (pane) await this.turnOn(s, pane);
        if (this.now() < this.blockedUntil) return;
      }
    } catch (e) {
      this.d.log(`Remote Control 확인 실패: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy = false;
    }
  }

  private watchAccount(): void {
    const account = this.d.account();
    if (account === null || account === this.account) return;
    if (this.account !== null) {
      this.accountSince = this.now();
      if (this.blockedUntil > this.now()) this.d.log("Remote Control: 로그인 계정이 바뀜 — 다시 켜 봄");
      this.blockedUntil = -Infinity;
      for (const st of this.state.values()) Object.assign(st, { tries: 0, next: 0 });
    }
    this.account = account;
  }

  private async turnOn(s: RcSession, pane: string): Promise<void> {
    const st = this.state.get(s.pid)!;
    if (!inputEmpty(await this.d.herdr.readVisibleAnsi(pane))) {
      // 같은 까닭은 한 번만 적는다
      if (!st.waiting) this.d.log(`Remote Control 기다림: ${s.name} — 입력칸에 글이 있거나 다른 창이 떠 있음`);
      st.waiting = "input";
      return;
    }
    st.waiting = null;
    st.next = this.now() + BACKOFF_MS[Math.min(st.tries, BACKOFF_MS.length - 1)]!;
    st.tries++;
    const first = await this.d.herdr.readVisible(pane);
    const before = refusals(first);
    const beforePolicy = policyRefusals(first);
    await this.d.herdr.prompt(pane, "/remote-control");
    const isOn = () => this.d.sessions().some((x) => x.pid === s.pid && x.on);
    const end = this.now() + WAIT_MS;
    while (this.now() < end) {
      await this.sleep(1000);
      // 그사이 스스로 이어졌으면 창이 뜬다 — 닫는다
      const screen = await this.d.herdr.readVisible(pane);
      if (isPanel(screen)) await this.d.herdr.sendKeys(pane, ["esc"]);
      if (isOn()) {
        st.onSince = this.now();
        this.d.log(`Remote Control 켬: ${s.name}`);
        return;
      }
      if (policyRefusals(screen) > beforePolicy) {
        const settling = this.now() - this.accountSince < SETTLE_MS;
        this.blockedUntil = settling ? this.now() + SETTLE_MS : Infinity;
        st.next = 0;
        this.d.log(`Remote Control 막힘: 지금 계정의 조직 정책 — 모든 세션에서 멈춤(${settling ? "10분 뒤 한 번 더 봄" : "계정이 바뀌면 다시 켬"})`);
        return;
      }
      if (refusals(screen) > before) {
        // pid 가 바뀌면(세션을 다시 띄우면) 새로 본다
        st.next = Infinity;
        this.d.log(`Remote Control 멈춤: ${s.name} — 이 세션은 로그인을 다시 읽어야 함(세션을 다시 띄우면 켜짐)`);
        return;
      }
    }
    this.d.log(`Remote Control 못 켬: ${s.name} (${st.tries}번째) — ${Math.round((st.next - this.now()) / 60_000)}분 뒤 다시`);
  }
}
