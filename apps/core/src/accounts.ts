// 계정 전환(2026-11-01 사용자 「계정 2개, 한꺼번에 전환」, 11-03 claude-swap 으로 바꿈 — research/2026-11-03-계정-설정폴더/기준-swap.md).
// - 계정 목록: config/accounts.json(비밀값 없음 — 키체인 항목 이름만). 첫 계정이 기본.
//   실제 계정 id·메일은 커밋하지 않는 config/accounts.local.json 에 둔다(있으면 그것을 먼저 읽음 — resolveAccountsFile, C3-1).
// - 세션 계정: claude-swap(cswap)이 Claude Code 로그인을 바꿔 끼운다. 떠 있는 세션도 재시작 없이 따라온다(11-03 시험 1회). 인증을 대신하지 않으므로 cswap 이 망가져도 세션은 마지막 로그인으로 돈다.
// - 지금 계정: ~/.otto-relay/account 한 줄(cswap 이 성공했을 때만 바꿈). 터미널에서 cswap 으로 바꾸면 다음 읽기에 따라온다.
// - OTTO 자신(core 의 모델 호출)은 계정별 setup-token 을 childEnv 의 토큰 칸이 꺼낼 때마다 token() 으로 읽는다 — 세션 로그인이 망가져도 OTTO와 복구 카드는 산다.
// - 사용량(5시간·7일·크레딧)은 cswap list --json 하나로. 숫자는 cswap 캐시 규칙을 따른다(지금 계정 약 3~5분, 다른 계정 최대 약 10분).
// - 열쇠 값은 로그·API·화면에 내보내지 않는다. cswap 에 OTTO 토큰을 환경으로 넘기지 않는다.
import { execFile, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { Credits } from "./cc/credits.ts";
import { t } from "./i18n.ts";

export interface Account {
  id: string;
  email: string;
  /** 키체인 항목 이름(서비스) */
  keychain: string;
}

const ID_RE = /^[a-z0-9._-]{1,40}$/;
/** 「계정 바꾸기」 승인 카드 행동 */
export const ACCOUNT_SWITCH = "otto.account_switch";
/** kv: 7일이 차면 바꿀지 묻기(off 면 안 물음) · 이 주기에 이미 물었나(계정:7일 풀리는 때) */
export const ACCOUNT_SWITCH_ASK_KEY = "account.switch.ask";
export const ACCOUNT_SWITCH_ASKED_KEY = "account.switch.asked";
/** kv: 로그인 오류 카드를 이 시간에 이미 냈나(계정:시) */
export const ACCOUNT_RECOVERY_ASKED_KEY = "account.recovery.asked";

/** 커밋하지 않는 실제 계정 목록 파일 이름(.gitignore). 저장소의 accounts.json 은 자리표시자 */
export const LOCAL_ACCOUNTS_FILE = "accounts.local.json";

/** 계정 목록 파일 고르기: config 폴더에 accounts.local.json 이 있으면 그것, 없으면 accounts.json(자리표시자) */
export function resolveAccountsFile(configDir: string): string {
  const local = path.join(configDir, LOCAL_ACCOUNTS_FILE);
  return existsSync(local) ? local : path.join(configDir, "accounts.json");
}

export function loadAccounts(file: string): Account[] {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { accounts?: unknown };
    const list = Array.isArray(raw.accounts) ? raw.accounts : [];
    return list
      .map((a) => a as Partial<Account>)
      .filter((a): a is Account => typeof a.id === "string" && ID_RE.test(a.id) && typeof a.email === "string" && typeof a.keychain === "string")
      .map((a) => ({ id: a.id, email: a.email, keychain: a.keychain }));
  } catch {
    return [];
  }
}

export interface UsageWindow {
  percent: number;
  resetsAt: string | null;
}

export interface AccountUsage {
  session: UsageWindow | null;
  /** 사용량은 읽었는데 5시간 칸이 없음 — 5시간 제한이 없는 요금제(울트라, 11-07 사용자). session null 과 달리 「확인 안 됨」이 아니다 */
  noFiveHour?: boolean;
  weekly: UsageWindow | null;
  credits: Credits | null;
  at: string;
}

/** cswap list --json 한 줄 */
export interface SwapRow {
  email: string;
  active: boolean;
  /** usageStatus: ok · token_expired · relogin_required · keychain_unavailable · foreign_credential · no_credentials · unavailable … */
  status: string;
  usage: AccountUsage | null;
}

const windowOf = (w: unknown): UsageWindow | null => {
  const x = w as { pct?: unknown; resetsAt?: unknown } | null | undefined;
  if (!x || typeof x.pct !== "number" || !Number.isFinite(x.pct)) return null;
  return { percent: Math.max(0, Math.min(100, x.pct)), resetsAt: typeof x.resetsAt === "string" ? x.resetsAt : null };
};
const minor = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) : null);

/** cswap list --json → 줄들(모양이 다르면 빈 목록). spend 는 달러 단위, Credits 는 센트 단위 */
export function swapRowsFrom(json: unknown, now: string): SwapRow[] {
  const list = (json as { accounts?: unknown } | null)?.accounts;
  if (!Array.isArray(list)) return [];
  return list.flatMap((r: { email?: unknown; active?: unknown; usageStatus?: unknown; usage?: unknown; usageFetchedAt?: unknown }) => {
    if (typeof r?.email !== "string") return [];
    const u = r.usage as { fiveHour?: unknown; sevenDay?: unknown; spend?: { used?: unknown; limit?: unknown; currency?: unknown } | null } | null | undefined;
    const at = typeof r.usageFetchedAt === "string" ? r.usageFetchedAt : now;
    const credits: Credits | null = u?.spend
      ? { enabled: true, usedMinor: minor(u.spend.used), limitMinor: minor(u.spend.limit), currency: typeof u.spend.currency === "string" ? u.spend.currency : null, at }
      : null;
    return [
      {
        email: r.email,
        active: r.active === true,
        status: typeof r.usageStatus === "string" ? r.usageStatus : "unavailable",
        usage: u ? { session: windowOf(u.fiveHour), ...(u.fiveHour === undefined || u.fiveHour === null ? { noFiveHour: true } : {}), weekly: windowOf(u.sevenDay), credits, at } : null,
      },
    ];
  });
}

/** 세션 로그인에 사람 손이 필요한 상태(그 밖의 상태 — 잠깐 만료·사용량 못 읽음 — 는 저절로 풀린다) */
const LOGIN_PROBLEMS: Record<string, string> = {
  get relogin_required() {
    return t("coreNotify.loginExpired");
  },
  get no_credentials() {
    return t("coreNotify.loginNone");
  },
  get keychain_unavailable() {
    return t("coreNotify.loginKeychain");
  },
  get foreign_credential() {
    return t("coreNotify.loginForeign");
  },
};

/** StopFailure 오류 글이 로그인 문제인가(요금 한도·서버 오류는 아니다) */
export function isLoginFailure(error: string | undefined): boolean {
  return !!error && /authentication_failed|not logged in|login expired|please run \/login|oauth token|invalid api key|apikeyhelper/i.test(error);
}

/** claude-swap 부르기(바꿀 수 있게 — 시험은 가짜) */
export interface SwapCli {
  list(): Promise<SwapRow[]>;
  /** 실패하면 사람이 읽을 이유로 throw */
  switchTo(email: string): Promise<void>;
  /** 지금 Claude Code 로그인을 등록·갱신(/login 뒤) */
  addCurrent(): Promise<void>;
}

const execFileP = promisify(execFile);

/** 실제 cswap. 환경은 필요한 칸만 넘긴다(OTTO 토큰이 끼지 않게) */
export function cswapCli(bin: string, env: NodeJS.ProcessEnv = process.env): SwapCli {
  const run = async (args: string[]): Promise<string> => {
    try {
      const { stdout } = await execFileP(bin, args, {
        timeout: 20_000,
        maxBuffer: 4 * 1024 * 1024,
        env: { PATH: env.PATH, HOME: env.HOME, USER: env.USER, LANG: env.LANG ?? "ko_KR.UTF-8", TMPDIR: env.TMPDIR, NO_COLOR: "1" },
      });
      return stdout;
    } catch (e) {
      const x = e as { code?: unknown; stdout?: unknown; stderr?: unknown; killed?: unknown };
      if (x.code === "ENOENT") throw new Error(t("coreNotify.swapMissing"));
      if (x.killed) throw new Error(t("coreNotify.swapTimeout"));
      let why = "";
      try {
        why = String((JSON.parse(String(x.stdout)) as { error?: { message?: unknown } }).error?.message ?? "");
      } catch {
        // JSON 이 아니면 사람이 읽는 글을 쓴다(토큰꼴은 가림)
        why = (String(x.stderr ?? "").trim() || String(x.stdout ?? "").trim()).replace(/sk-ant-[\w-]+/g, "***");
      }
      throw new Error(t("coreNotify.swapError", { why: why.slice(0, 200) || t("coreNotify.swapExitCode", { code: String(x.code) }) }));
    }
  };
  return {
    list: async () => swapRowsFrom(JSON.parse(await run(["list", "--json"])), new Date().toISOString()),
    switchTo: async (email) => {
      await run(["switch", email, "--json"]);
    },
    addCurrent: async () => {
      await run(["add"]);
    },
  };
}

/** 키체인 읽기(바꿀 수 있게 — 시험은 가짜) */
export interface Keychain {
  /** 열쇠 값(없으면 null) */
  read(service: string): string | null;
  /** 항목이 있는지만(값은 안 읽음) */
  has(service: string): boolean;
}

export const macKeychain: Keychain = {
  read(service) {
    try {
      const v = execFileSync("/usr/bin/security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).trim();
      return v || null;
    } catch {
      return null;
    }
  },
  has(service) {
    try {
      execFileSync("/usr/bin/security", ["find-generic-password", "-s", service], { timeout: 5000, stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  },
};

export interface AccountView {
  id: string;
  email: string;
  /** 열쇠를 둔 키체인 항목 이름(값 아님 — 설정 화면의 명령에) */
  keychain: string;
  current: boolean;
  /** 키체인에 열쇠 항목이 있는지 */
  hasKey: boolean;
  /** claude-swap 에 세션 로그인이 등록돼 있는지 */
  registered: boolean;
  /** 세션 로그인에 사람 손이 필요하면 그 이유 */
  problem: string | null;
  /** 이 계정으로 바꿀 수 있나(등록돼 있고 문제 없음) */
  swapReady: boolean;
  usage: AccountUsage | null;
}

/** 세션이 로그인 오류로 멈춘 일(S6) — 지금 계정 이야기, 바꾸면 지운다 */
export interface LoginTrouble {
  accountId: string | null;
  reason: string;
  at: string;
}
/** 전환이 실패한 일(S1 — 카드로 승인했을 때도 화면에 이유가 남게), 성공하면 지운다 */
export interface SwitchFailure {
  to: string;
  message: string;
  at: string;
}
const TROUBLE_KEEP_MS = 30 * 60_000;

/**
 * 계정 목록 · 지금 계정 · 계정별 사용량. cswap list 는 평소 5분마다, 앱이 물을 때 1분 넘었으면 다시.
 * fallbackToken: 키체인에서 못 읽을 때 쓰는 열쇠(run-core.sh 가 넣은 CLAUDE_CODE_OAUTH_TOKEN — A).
 */
export class AccountService {
  readonly accounts: Account[];
  private readonly file: string;
  private readonly keychain: Keychain;
  private readonly fallbackToken: string | undefined;
  private readonly swap: SwapCli;
  private readonly onExternal: ((from: string | null, to: string) => void) | undefined;
  private readonly now: () => number;
  private readonly onUsage: (() => void) | undefined;
  private readonly tokens = new Map<string, string | null>();
  private hasKeyCache: { at: number; map: Map<string, boolean> } | null = null;
  private readonly rows = new Map<string, SwapRow>();
  /** 마지막 cswap list 가 실패했으면 그 이유 */
  private swapFailure: string | null = null;
  private trouble: LoginTrouble | null = null;
  private failure: SwitchFailure | null = null;
  /** 읽는 도중 전환이 끼면 그 읽기의 「지금 계정」은 옛 값이다 */
  private switchEpoch = 0;
  private switching: Promise<unknown> = Promise.resolve();
  private lastTry = 0;
  private inflight: Promise<void> | null = null;
  private timer: NodeJS.Timeout | undefined;
  private first: NodeJS.Timeout | undefined;

  constructor(o: {
    accounts: Account[];
    file: string;
    keychain?: Keychain;
    fallbackToken?: string | undefined;
    swap: SwapCli;
    now?: () => number;
    /** 터미널 등 바깥에서 cswap 으로 바꾼 것을 따라왔을 때 */
    onExternal?: (from: string | null, to: string) => void;
    /** 사용량을 다 읽은 뒤(바꿀지 묻기 판단) */
    onUsage?: () => void;
  }) {
    this.accounts = o.accounts;
    this.file = o.file;
    this.keychain = o.keychain ?? macKeychain;
    this.fallbackToken = o.fallbackToken;
    this.swap = o.swap;
    this.onExternal = o.onExternal;
    this.now = o.now ?? Date.now;
    this.onUsage = o.onUsage;
  }

  /** 지금 계정 id(파일이 없거나 모르는 이름이면 첫 계정) */
  currentId(): string | null {
    let v = "";
    try {
      v = readFileSync(this.file, "utf8").trim();
    } catch {
      // 없음 → 기본
    }
    return this.accounts.find((a) => a.id === v)?.id ?? this.accounts[0]?.id ?? null;
  }

  /**
   * 계정을 바꾼다: cswap 이 성공했을 때만 지금 계정 파일을 바꾼다. 실패하면 이유로 throw(아무것도 안 바뀜).
   * 전환은 한 번에 하나씩 — 겹치면 앞 전환이 끝난 뒤.
   */
  switchTo(id: string): Promise<void> {
    const a = this.accounts.find((x) => x.id === id);
    if (!a) return Promise.reject(new Error(t("coreNotify.unknownAccount", { id })));
    const run = this.switching.then(async () => {
      this.switchEpoch++;
      try {
        await this.swap.switchTo(a.email);
      } catch (e) {
        this.failure = { to: a.id, message: (e instanceof Error ? e.message : String(e)).slice(0, 300), at: new Date(this.now()).toISOString() };
        throw e;
      }
      this.switchEpoch++;
      this.setCurrent(a.id);
      this.trouble = null;
      this.failure = null;
      void this.tick();
    });
    this.switching = run.catch(() => undefined);
    return run;
  }

  /** 지금 Claude Code 로그인을 등록·갱신(사용자가 /login 한 뒤 앱에서) */
  async registerCurrent(): Promise<void> {
    await this.swap.addCurrent();
    this.trouble = null;
    await this.tick();
  }

  /** 세션이 로그인 오류로 멈춘 것을 기억한다 */
  noteLoginFailure(reason: string): void {
    this.trouble = { accountId: this.currentId(), reason: reason.slice(0, 300), at: new Date(this.now()).toISOString() };
  }

  loginTrouble(): LoginTrouble | null {
    if (this.trouble && this.now() - Date.parse(this.trouble.at) > TROUBLE_KEEP_MS) this.trouble = null;
    return this.trouble;
  }

  /** 마지막 전환이 실패했으면 그 이유(30분 동안) */
  switchFailure(): SwitchFailure | null {
    if (this.failure && this.now() - Date.parse(this.failure.at) > TROUBLE_KEEP_MS) this.failure = null;
    return this.failure;
  }

  /** 마지막 cswap list 가 실패했으면 그 이유 */
  swapError(): string | null {
    return this.swapFailure;
  }

  /** 지금 계정 파일을 바꾼다(통째로 바꿔 써 반쯤 쓴 줄을 읽지 않게). 모르는 id 면 false */
  setCurrent(id: string): boolean {
    if (!this.accounts.some((a) => a.id === id)) return false;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    writeFileSync(tmp, `${id}\n`, { mode: 0o644 });
    renameSync(tmp, this.file);
    return true;
  }

  /** OTTO(core)가 모델을 부를 때 쓸 지금 계정 열쇠. 계정마다 한 번 읽어 둔다(바꾸면 새 계정 것을 읽음). 못 읽으면 기본 열쇠 */
  token(): string | undefined {
    const id = this.currentId();
    const a = this.accounts.find((x) => x.id === id);
    if (!a) return this.fallbackToken;
    return this.tokenOf(a) ?? this.fallbackToken;
  }

  private tokenOf(a: Account): string | undefined {
    if (!this.tokens.has(a.id)) this.tokens.set(a.id, this.keychain.read(a.keychain));
    return this.tokens.get(a.id) ?? undefined;
  }

  // ── 사용 한도(11-05 사용자 「한도면 다른 계정으로 힌트 호출」) ──
  // OTTO 모델 호출이 한도 글을 받으면 그 계정을 until 까지 「한도」로 적는다(agent/ask.ts onModelLimit → main.ts).
  // 안경 실시간 호출(힌트·요점·번역 다듬기)만 realtimeToken() 으로 한도 아닌 다른 계정 열쇠를 쓴다 — 세션 로그인·지금 계정은 바꾸지 않는다.
  private readonly limits = new Map<string, { until: number; text: string }>();

  /** 이 열쇠가 어느 계정 것인가(읽어 둔 열쇠만 — 키체인을 새로 읽지 않음) */
  accountOfToken(token: string | undefined): string | null {
    if (!token) return null;
    for (const [id, t] of this.tokens) if (t && t === token) return id;
    return token === this.fallbackToken ? (this.accounts[0]?.id ?? null) : null;
  }

  /** 한도로 적기. 새로 한도가 됐으면 true(이미 같은 때까지 한도면 false) */
  markLimited(id: string, until: number, text: string): boolean {
    const prev = this.limits.get(id);
    const fresh = !prev || prev.until <= this.now();
    this.limits.set(id, { until: Math.max(until, prev && !fresh ? prev.until : 0), text: text.slice(0, 160) });
    return fresh;
  }

  /** 지금 한도인 계정과 풀리는 때 */
  limitedUntil(id: string): number | null {
    const l = this.limits.get(id);
    if (!l) return null;
    if (l.until <= this.now()) {
      this.limits.delete(id);
      return null;
    }
    return l.until;
  }

  /** 안경 실시간 호출이 쓸 계정: 지금 계정이 한도면 한도 아니고 열쇠가 있는 다른 계정, 없으면 지금 계정 */
  realtimeAccount(): string | null {
    const cur = this.currentId();
    if (!cur || this.limitedUntil(cur) === null) return cur;
    const alt = this.accounts.find((a) => a.id !== cur && this.limitedUntil(a.id) === null && !!this.tokenOf(a));
    return alt?.id ?? cur;
  }

  /** 안경 실시간 호출이 쓸 열쇠(realtimeAccount 의 것) */
  realtimeToken(): string | undefined {
    const id = this.realtimeAccount();
    const a = this.accounts.find((x) => x.id === id);
    if (!a || id === this.currentId()) return this.token();
    return this.tokenOf(a) ?? this.token();
  }

  /** 키체인 항목을 다시 볼 때(설정 화면 「다시 확인」) */
  forgetTokens(): void {
    this.tokens.clear();
    this.hasKeyCache = null;
  }

  /** 키체인 항목이 있는지(값은 안 읽음) — 1분 동안 기억 */
  private hasKey(a: Account): boolean {
    if (!this.hasKeyCache || this.now() - this.hasKeyCache.at > 60_000) this.hasKeyCache = { at: this.now(), map: new Map() };
    const m = this.hasKeyCache.map;
    if (!m.has(a.id)) m.set(a.id, this.keychain.has(a.keychain));
    return m.get(a.id)!;
  }

  views(): AccountView[] {
    const cur = this.currentId();
    return this.accounts.map((a) => {
      const row = this.rows.get(a.id);
      const problem = row ? (LOGIN_PROBLEMS[row.status] ?? null) : null;
      return {
        id: a.id,
        email: a.email,
        keychain: a.keychain,
        current: a.id === cur,
        hasKey: this.hasKey(a),
        registered: !!row,
        problem,
        swapReady: !!row && problem === null,
        usage: row?.usage ?? null,
      };
    });
  }

  usageOf(id: string): AccountUsage | null {
    return this.rows.get(id)?.usage ?? null;
  }

  /**
   * 앱이 물을 때(1분마다): 마지막 시도가 freshMs 넘었으면 다시 읽고, 끝나기를 waitMs 까지 기다려 이번 응답에 새 값을 준다.
   * (뒤에서만 읽으면 응답이 한 주기 늦고 읽기 간격이 60~120초로 벌어진다 — 측정 M1 C3)
   */
  async refreshIfStale(freshMs = 45_000, waitMs = 20_000): Promise<void> {
    const run = this.inflight ?? (this.now() - this.lastTry >= freshMs ? this.tick() : null);
    if (!run) return;
    let t: NodeJS.Timeout | undefined;
    await Promise.race([run, new Promise<void>((r) => (t = setTimeout(r, waitMs)))]);
    clearTimeout(t);
  }

  /** cswap list 를 한 번 읽는다. 못 읽으면 값을 지워 「확인 안 됨」으로(앱은 그대로 돈다). 바깥에서 바꾼 지금 계정도 여기서 따라온다 */
  tick(): Promise<void> {
    if (this.inflight) return this.inflight;
    this.lastTry = this.now();
    const epoch = this.switchEpoch;
    this.inflight = (async () => {
      try {
        const rows = await this.swap.list();
        this.swapFailure = null;
        this.rows.clear();
        for (const a of this.accounts) {
          const r = rows.find((x) => x.email.toLowerCase() === a.email.toLowerCase());
          if (r) this.rows.set(a.id, r);
        }
        const active = this.accounts.find((a) => this.rows.get(a.id)?.active);
        // 문제가 난 뒤에 지금 계정 사용량을 멀쩡히 읽었으면 로그인이 풀린 것이다
        const activeRow = active && this.rows.get(active.id);
        if (this.trouble && activeRow?.status === "ok" && activeRow.usage && Date.parse(activeRow.usage.at) > Date.parse(this.trouble.at)) this.trouble = null;
        const from = this.currentId();
        if (active && active.id !== from && epoch === this.switchEpoch && this.setCurrent(active.id)) {
          this.trouble = null;
          this.onExternal?.(from, active.id);
        }
      } catch (e) {
        this.rows.clear();
        this.swapFailure = e instanceof Error ? e.message : String(e);
        console.warn(`[otto-core] 계정 사용량 읽기 실패: ${this.swapFailure}`);
      } finally {
        this.inflight = null;
      }
      try {
        this.onUsage?.();
      } catch (e) {
        console.warn(`[otto-core] 계정 바꾸기 판단 실패: ${e instanceof Error ? e.message : String(e)}`);
      }
    })();
    return this.inflight;
  }

  /**
   * 평소 읽기: 마지막 읽기가 everyMs 넘었을 때만(10초마다 봄). 앱이 1분마다 묻는 동안엔 끼어들지 않아 간격이 벌어지지 않는다
   * (5분마다 무조건 읽으면 앱의 다음 묻기가 「방금 읽음」으로 건너뛰어 간격이 80~100초 — 측정 M1·M2 C3)
   */
  start(firstDelayMs = 20_000, everyMs = 5 * 60_000): void {
    this.first = setTimeout(() => void this.tick(), firstDelayMs);
    this.first.unref();
    this.timer = setInterval(() => {
      if (this.lastTry && !this.inflight && this.now() - this.lastTry >= everyMs) void this.tick();
    }, 10_000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    // 첫 읽기 타이머도 치운다 — 안 치우면 stop 뒤 20초 안에 cswap 을 한 번 더 부른다(G1-7)
    if (this.first) clearTimeout(this.first);
    this.timer = undefined;
    this.first = undefined;
  }
}

/**
 * 「이 주기엔 한 번만 묻기」의 열쇠: 계정 + 7일이 풀리는 때를 시간 단위로 반올림.
 * /usage 의 resets_at 은 읽을 때마다 1초 안에서 흔들린다(…14:00:00.2186 ↔ …13:59:59.9383 — 운영 11-02 배포 때 카드가 겹쳐 생김)
 */
export function switchAskKey(id: string, resetsAt: string | null | undefined): string {
  const t = resetsAt ? Date.parse(resetsAt) : NaN;
  return `${id}:${Number.isFinite(t) ? new Date(Math.round(t / 3_600_000) * 3_600_000).toISOString() : ""}`;
}

/** 지금 계정의 7일이 다 찼고 다른 계정이 100% 아래면 바꿀 계정 id(C4). 아니면 null */
export function switchSuggestion(views: Pick<AccountView, "id" | "current" | "swapReady" | "usage">[]): string | null {
  const cur = views.find((v) => v.current);
  if (!cur || (cur.usage?.weekly?.percent ?? 0) < 100) return null;
  const other = views.find((v) => !v.current && v.swapReady && v.usage?.weekly && v.usage.weekly.percent < 100);
  return other?.id ?? null;
}

/** 지금 계정 로그인이 문제일 때 옮겨 갈 계정 id(S6). 7일이 다 찬 계정은 뒤로 — 그래도 없으면 다 찬 계정이라도(크레딧으로 돈다) */
export function recoverySuggestion(views: Pick<AccountView, "id" | "current" | "swapReady" | "usage">[]): string | null {
  const others = views.filter((v) => !v.current && v.swapReady);
  return (others.find((v) => (v.usage?.weekly?.percent ?? 0) < 100) ?? others[0])?.id ?? null;
}
