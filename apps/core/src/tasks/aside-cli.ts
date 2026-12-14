// Aside CLI 부르기(맡긴 일 첫 판, 2026-12-03 — docs/routines/design.md 방향 B). 맥서버에 깔린 `aside`(기본 ~/.local/bin/aside)를 자식 프로세스로 부른다.
// core 는 LaunchAgent 로 돌아 PATH 가 다르므로 절대 경로(설정 OTTO_ASIDE_BIN)로 부른다. 시험은 AsideCli 를 가짜로 바꿔 끼운다.
//
// 대화 한 차례: `aside exec --json --timeout 5s -- <말>`(또는 `session resume <id> ... `)로 세션 id 만 빨리 받고(5초 안에 끝나면 답까지),
// 그 뒤는 `session inspect <id> --json` 을 몇 초마다 읽어 status 가 running 이 아니게 될 때 답(answer)·오류(error)를 가져온다.
// 자식 프로세스를 오래 붙잡지 않으니 core 가 다시 켜져도 Aside 쪽 세션은 그대로 돌고, core 는 하는 중인 대화를 다시 따라간다.
// (실측 12-03: --timeout 3s → exit 1, {"outcome":"timed_out","session":{"id"}} · inspect status running → idle, answer 는 마지막 답)
// 대본 실행: `aside repl --json --file <임시 파일>`(Aside 쪽 120초 제한) → {run:{content:[{type:"text",text}], error, elapsedMs}}, 오류면 exit 1.
// 권한은 Aside 기본(guard). --permission full-access 는 주지 않는다.
// 프로필(12-03 둘째 판): Aside 는 계정(u0·u1…)마다 브라우저 프로필이 있고 세션도 계정마다 따로다. 모든 명령에 `--account u<n>:<프로필 id>` 를 붙인다
// (없으면 Aside 기본 계정의 첫 프로필). 목록은 `account list --json`(계정·이메일·기본 계정) + 계정마다 `host profiles --account u<n> --json`(이름·연결).
import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { t as tr } from "../i18n.ts";

export interface AsideTurn {
  id: string;
  /** completed · timed_out(기다리기만 멈춤 — 세션은 계속 돎) · failed 등 */
  outcome: string;
  answer: string | null;
  error: string | null;
}

export interface AsideInspect {
  /** running · idle 등(Aside 가 주는 그대로) */
  status: string;
  answer: string | null;
  error: string | null;
  title: string | null;
}

export interface ReplResult {
  ok: boolean;
  output: string;
  error: string | null;
  ms: number;
}

export interface AsideProfile {
  /** `--account` 에 그대로 넘기는 값: u<계정 번호>:<프로필 id> */
  account: string;
  /** Aside 가 붙인 이름(예: 「첫째 (first01)」) */
  label: string;
  email: string | null;
  /** 브라우저 프로필이 열려 있는지(false 면 맡길 수 없음) */
  connected: boolean;
}

export interface AsideProfiles {
  profiles: AsideProfile[];
  /** `--account` 없이 부르면 쓰이는 프로필(Aside 기본 계정의 첫 프로필) */
  defaultAccount: string | null;
}

/** `session list --json` 한 줄(12-03 실측: id · title · trigger{type,source} · status · incognito · ephemeral · createdAt · updatedAt) */
export interface AsideSessionInfo {
  id: string;
  title: string | null;
  status: string;
  /** cli(OTTO·터미널) · app 등 — Aside 가 주는 그대로 */
  source: string | null;
  incognito: boolean;
  ephemeral: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

/** `session list --json` → 세션들(순수). 꼴이 다르면 null */
export function parseSessions(j: unknown): AsideSessionInfo[] | null {
  const o = j as { sessions?: unknown } | null;
  if (!o || !Array.isArray(o.sessions)) return null;
  const str = (v: unknown) => (typeof v === "string" && v ? v : null);
  return (o.sessions as Record<string, unknown>[])
    .filter((x) => typeof x?.id === "string" && /^[A-Za-z0-9_-]{4,64}$/.test(x.id))
    .map((x) => ({
      id: x.id as string,
      title: str(x.title),
      status: str(x.status) ?? "unknown",
      source: str((x.trigger as { source?: unknown } | undefined)?.source),
      incognito: x.incognito === true,
      ephemeral: x.ephemeral === true,
      createdAt: str(x.createdAt),
      updatedAt: str(x.updatedAt),
    }));
}

/** `--account` 값 꼴(계정 번호 + 프로필 uuid) */
export const ACCOUNT_RE = /^u\d{1,3}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** account 가 null 이면 Aside 기본 계정 */
export type Account = string | null;

export interface AsideCli {
  /** 새 세션을 띄우고 waitSec 초만 기다린다 */
  exec(prompt: string, waitSec: number, account?: Account): Promise<AsideTurn>;
  /** 세션에 이어 말하고 waitSec 초만 기다린다 */
  resume(id: string, prompt: string, waitSec: number, account?: Account): Promise<AsideTurn>;
  inspect(id: string, account?: Account): Promise<AsideInspect>;
  steer(id: string, prompt: string, account?: Account): Promise<void>;
  stop(id: string, account?: Account): Promise<void>;
  archive(id: string, account?: Account): Promise<void>;
  repl(file: string, account?: Account): Promise<ReplResult>;
  /** 계정·브라우저 프로필 목록 */
  profiles(): Promise<AsideProfiles>;
  /** 그 계정의 세션 목록(보관한 것은 빠짐) */
  sessions(account: Account): Promise<AsideSessionInfo[]>;
  /** 돌고 있는 자식 프로세스를 모두 끈다(core 종료) */
  killAll(): void;
}

interface RunOut {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

/** 출력 상한(자) — 대본이 끝없이 찍어도 core 메모리를 지킨다 */
export const OUTPUT_MAX = 64_000;

const clip = (s: string, n = OUTPUT_MAX) => (s.length > n ? `${s.slice(0, n)}${tr("coreWork.workAsideMore", { n: (s.length - n).toLocaleString("en-US") })}` : s);

/** CLI 오류 글 한 줄(비밀값이 없는 Aside 자체 글만 — 그래도 짧게) */
const oneLine = (s: string) => s.trim().split("\n").filter(Boolean).slice(-3).join(" · ").slice(0, 300);

export class RealAsideCli implements AsideCli {
  private readonly children = new Set<ChildProcess>();
  private readonly bin: string;
  /** 짧은 명령(inspect·steer·stop·archive) 상한 */
  private readonly shortMs: number;
  /** 대본 실행 상한(Aside 쪽 120초 + 여유) */
  private readonly replMs: number;

  constructor(opts: { bin: string; shortMs?: number; replMs?: number }) {
    this.bin = opts.bin;
    this.shortMs = opts.shortMs ?? 30_000;
    this.replMs = opts.replMs ?? 150_000;
  }

  private run(args: string[], timeoutMs: number): Promise<RunOut> {
    return new Promise((resolve, reject) => {
      const env = { ...process.env, PATH: [path.dirname(this.bin), process.env.PATH ?? "", "/usr/bin", "/bin"].filter(Boolean).join(":") };
      const child = spawn(this.bin, args, { env, stdio: ["ignore", "pipe", "pipe"] });
      this.children.add(child);
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      child.stdout!.setEncoding("utf8").on("data", (d: string) => {
        if (stdout.length < OUTPUT_MAX * 2) stdout += d;
      });
      child.stderr!.setEncoding("utf8").on("data", (d: string) => {
        if (stderr.length < OUTPUT_MAX) stderr += d;
      });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        setTimeout(() => child.kill("SIGKILL"), 3000).unref();
      }, timeoutMs);
      child.on("error", (e) => {
        clearTimeout(timer);
        this.children.delete(child);
        reject(e);
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        this.children.delete(child);
        resolve({ code, stdout, stderr, timedOut });
      });
    });
  }

  private async turn(args: string[], waitSec: number): Promise<AsideTurn> {
    const r = await this.run(args, (waitSec + 60) * 1000);
    const j = parseJson(r.stdout) as { session?: { id?: unknown }; outcome?: unknown; answer?: unknown; error?: unknown } | null;
    const id = j?.session?.id;
    if (typeof id !== "string" || !id) throw new Error(tr("coreWork.workAsideOpenFailed", { timedOut: r.timedOut ? tr("coreWork.workAsideTimedOut") : "", detail: oneLine(r.stderr || r.stdout) || `exit ${r.code}` }));
    return {
      id,
      outcome: typeof j!.outcome === "string" ? j!.outcome : "unknown",
      answer: typeof j!.answer === "string" ? j!.answer : null,
      error: typeof j!.error === "string" ? j!.error : null,
    };
  }

  exec(prompt: string, waitSec: number, account?: Account): Promise<AsideTurn> {
    return this.turn(["exec", "--json", "--timeout", `${waitSec}s`, ...acct(account), "--", prompt], waitSec);
  }

  resume(id: string, prompt: string, waitSec: number, account?: Account): Promise<AsideTurn> {
    return this.turn(["session", "resume", id, "--json", "--timeout", `${waitSec}s`, ...acct(account), "--", prompt], waitSec);
  }

  async inspect(id: string, account?: Account): Promise<AsideInspect> {
    const r = await this.run(["session", "inspect", id, "--json", ...acct(account)], this.shortMs);
    const j = parseJson(r.stdout) as { session?: { status?: unknown; title?: unknown }; answer?: unknown; error?: unknown } | null;
    if (!j?.session) throw new Error(tr("coreWork.workAsideReadFailed", { detail: oneLine(r.stderr || r.stdout) || `exit ${r.code}` }));
    return {
      status: typeof j.session.status === "string" ? j.session.status : "unknown",
      answer: typeof j.answer === "string" ? j.answer : null,
      error: typeof j.error === "string" ? j.error : null,
      title: typeof j.session.title === "string" ? j.session.title : null,
    };
  }

  private async simple(args: string[], what: string): Promise<void> {
    const r = await this.run(args, this.shortMs);
    if (r.code !== 0) throw new Error(tr("coreWork.workAsideActionFailed", { what, detail: oneLine(r.stderr || r.stdout) || `exit ${r.code}` }));
  }

  steer(id: string, prompt: string, account?: Account): Promise<void> {
    return this.simple(["session", "steer", id, ...acct(account), "--", prompt], tr("coreWork.workAsideSteer"));
  }

  stop(id: string, account?: Account): Promise<void> {
    return this.simple(["session", "stop", id, ...acct(account)], tr("coreWork.workAsideStop"));
  }

  archive(id: string, account?: Account): Promise<void> {
    return this.simple(["session", "archive", id, ...acct(account)], tr("coreWork.workAsideArchive"));
  }

  async repl(file: string, account?: Account): Promise<ReplResult> {
    const t0 = Date.now();
    const r = await this.run(["repl", "--json", ...acct(account), "--file", file], this.replMs);
    return replResult(r, Date.now() - t0);
  }

  async sessions(account: Account): Promise<AsideSessionInfo[]> {
    const r = await this.run(["session", "list", "--json", ...acct(account)], this.shortMs);
    const list = parseSessions(parseJson(r.stdout));
    if (!list) throw new Error(tr("coreWork.workAsideListFailed", { detail: oneLine(r.stderr || r.stdout) || `exit ${r.code}` }));
    return list;
  }

  async profiles(): Promise<AsideProfiles> {
    const r = await this.run(["account", "list", "--json"], this.shortMs);
    const accounts = parseAccounts(parseJson(r.stdout));
    if (!accounts) throw new Error(tr("coreWork.workAsideAccountsFailed", { detail: oneLine(r.stderr || r.stdout) || `exit ${r.code}` }));
    const per = await Promise.all(
      accounts.list.map(async (a) => {
        const h = await this.run(["host", "profiles", "--account", `u${a.id}`, "--json"], this.shortMs).catch(() => null);
        return { a, hosts: h ? parseHostProfiles(parseJson(h.stdout)) : [] };
      }),
    );
    return profilesOf(accounts, per);
  }

  killAll(): void {
    for (const c of this.children) c.kill("SIGTERM");
    this.children.clear();
  }

  /** 지금 돌고 있는 자식 프로세스 수(시험·상태용) */
  get running(): number {
    return this.children.size;
  }
}

const acct = (a: Account | undefined): string[] => (a ? ["--account", a] : []);

interface RawAccount {
  id: number;
  email: string | null;
  /** profileBindings 의 프로필 id(차례대로) */
  profileIds: string[];
}

/** `account list --json` → 계정들(순수). 꼴이 다르면 null */
export function parseAccounts(j: unknown): { current: number | null; list: RawAccount[] } | null {
  const o = j as { currentAccountId?: unknown; accounts?: unknown } | null;
  if (!o || !Array.isArray(o.accounts)) return null;
  const list: RawAccount[] = [];
  for (const a of o.accounts as Record<string, unknown>[]) {
    if (typeof a?.id !== "number" || !Number.isInteger(a.id) || a.id < 0) continue;
    const binds = Array.isArray(a.profileBindings) ? (a.profileBindings as Record<string, unknown>[]) : [];
    list.push({
      id: a.id,
      email: typeof a.email === "string" ? a.email : null,
      profileIds: binds.map((b) => b?.profileId).filter((x): x is string => typeof x === "string"),
    });
  }
  return { current: typeof o.currentAccountId === "number" ? o.currentAccountId : null, list };
}

/** `host profiles --json` → 프로필들(순수) */
export function parseHostProfiles(j: unknown): { profileId: string; label: string; connected: boolean }[] {
  const o = j as { profiles?: unknown } | null;
  if (!o || !Array.isArray(o.profiles)) return [];
  return (o.profiles as Record<string, unknown>[])
    .filter((p) => typeof p?.profileId === "string")
    .map((p) => ({ profileId: p.profileId as string, label: typeof p.label === "string" ? p.label : "", connected: p.connected === true }));
}

/** 계정 + 계정별 프로필 → 목록(순수). 계정 차례 · 프로필 차례 그대로. 기본은 기본 계정의 첫 프로필 */
export function profilesOf(
  accounts: { current: number | null; list: RawAccount[] },
  per: { a: RawAccount; hosts: { profileId: string; label: string; connected: boolean }[] }[],
): AsideProfiles {
  const profiles: AsideProfile[] = [];
  let defaultAccount: string | null = null;
  for (const { a, hosts } of per) {
    const ids = hosts.length ? hosts.map((h) => h.profileId) : a.profileIds;
    ids.forEach((pid, i) => {
      const account = `u${a.id}:${pid}`;
      if (!ACCOUNT_RE.test(account)) return;
      const h = hosts.find((x) => x.profileId === pid);
      profiles.push({ account, label: h?.label || a.email || `u${a.id}`, email: a.email, connected: h?.connected ?? false });
      if (a.id === accounts.current && i === 0) defaultAccount = account;
    });
  }
  return { profiles, defaultAccount };
}

function parseJson(s: string): unknown {
  const t = s.trim();
  if (!t) return null;
  try {
    return JSON.parse(t);
  } catch {
    // 앞에 다른 줄이 섞였으면 마지막 줄만
    try {
      return JSON.parse(t.split("\n").at(-1)!);
    } catch {
      return null;
    }
  }
}

/** repl --json 출력 → 결과(순수). JSON 이 아니면 글 그대로 */
export function replResult(r: RunOut, measuredMs: number): ReplResult {
  if (r.timedOut) return { ok: false, output: clip(r.stdout + r.stderr), error: tr("coreWork.workAsideTimeLimit"), ms: measuredMs };
  const j = parseJson(r.stdout) as { run?: { content?: { type?: string; text?: string }[]; error?: unknown; elapsedMs?: unknown } } | null;
  if (j?.run) {
    const text = (j.run.content ?? [])
      .filter((c) => c.type === "text" && typeof c.text === "string")
      .map((c) => c.text!)
      .join("\n");
    const error = typeof j.run.error === "string" && j.run.error ? clip(j.run.error, 4000) : null;
    return { ok: r.code === 0 && !error, output: clip(text), error, ms: typeof j.run.elapsedMs === "number" ? j.run.elapsedMs : measuredMs };
  }
  const out = (r.stdout + (r.stderr ? `\n${r.stderr}` : "")).trim();
  return { ok: r.code === 0, output: clip(out), error: r.code === 0 ? null : oneLine(r.stderr || r.stdout) || `exit ${r.code}`, ms: measuredMs };
}
