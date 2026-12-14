// Claude 계정 모듈(U10): 계정 전환(claude-swap)·자동 전환·구독 한도 알림·구독 사용량 표본과 사용량·토큰 API.
// 모모 main.ts 의 「계정 전환 … 구독 사용량 한도 알림」·「안경 실시간 모델 호출과 사용 한도」 부분과 apps.ts 의 usage·tokens 경로를 모듈로 옮긴 것.
//
// - setup: AccountService·SubUsageStore 를 만들고 「계정 바꾸기」 승인 행동을 등록한다. 바깥(cswap·Keychain·타이머)은 건드리지 않는다.
//   cfg.claudeOauthToken 을 「지금 계정 열쇠」로 이어 붙인다(비서·cc 요약이 childEnv 로 부를 때마다 읽는다 — Keychain 은 계정마다 한 번).
// - routes.web: GET /usage·/accounts·…(api/usage.ts), GET /cc/tokens·/cc/sub-usage(api/tokens.ts).
// - background(OTTO_BACKGROUND 가 켜졌을 때만): 사용량 읽기 시작(첫 20초 뒤, 5분마다)·구독 표본 지우기·모델 한도 알림 연결.
//   계정 자동 전환·바꿀지 묻기·한도 푸시·로그인 복구 카드는 background 가 시작된 뒤에만 한다(끔이면 사용량을 읽어도 아무것도 바꾸지 않는다).
// - 시험 core(OTTO_SECRETS=memory)는 실제 Keychain·cswap·~/.otto-relay/account 를 건드리지 않는다:
//   계정 파일은 dataDir/account, Keychain 은 「있음」 가짜(값 없음 → 기본 열쇠), cswap 은 dataDir/fake-cswap(없으면 「미설치」).
// 세션이 멈춘 글(StopFailure)은 cc 모듈이 ctx.services 의 "accounts" 로 넘긴다(AccountsController.onStopFailure).
import { localHm, wallClock } from "@otto/shared/tz";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { autoMove, backWakeAt, fullWindows, loadAutoPolicy, type AutoPolicy } from "../account-auto.ts";
import { LIMIT_NOTIFIED_KEY, LimitNotices, limitHits, limitMessage } from "../account-limit.ts";
import {
  ACCOUNT_RECOVERY_ASKED_KEY,
  ACCOUNT_SWITCH,
  ACCOUNT_SWITCH_ASKED_KEY,
  ACCOUNT_SWITCH_ASK_KEY,
  AccountService,
  cswapCli,
  isLoginFailure,
  loadAccounts,
  recoverySuggestion,
  resolveAccountsFile,
  switchAskKey,
  switchSuggestion,
  type Keychain,
  type SwapCli,
} from "../accounts.ts";
import { isLimitText, limitResetAt, onModelLimit } from "../agent/ask.ts";
import { tokenRoutes } from "../api/tokens.ts";
import { usageRoutes } from "../api/usage.ts";
import { SubUsageStore } from "../cc/sub-usage.ts";
import { demoSwap, readDemoAccounts } from "../demo-accounts.ts";
import type { CoreCtx, OttoModule } from "../core.ts";
import { t } from "../i18n.ts";

/** 구독 표본 지우기: 처음 90초 뒤, 그 뒤 6시간마다(모모 main) */
export const SUB_SWEEP_FIRST_MS = 90_000;
export const SUB_SWEEP_MS = 6 * 3600_000;
/** 자동 전환이 실패한 뒤 이만큼은 다시 해 보지 않는다(cswap 이 계속 실패할 때 1분마다 되풀이하지 않게) */
export const AUTO_RETRY_MS = 10 * 60_000;

declare module "../core.ts" {
  interface ServiceMap {
    /** Claude 계정(지금 계정·안경 실시간 호출용 열쇠 realtimeToken·한도 표시) */
    accounts: AccountsController;
    /** 구독 사용량 표본·집계 */
    "cc.subUsage": SubUsageStore;
    /** 모델 한도 알림을 안경 화면에도(U11~ g2 모듈이 내준다 — 없으면 폰 알림·기록만) */
    "g2.limitNotice": (text: string, accountId: string, until: number) => void;
  }
}

export interface AccountsModuleOptions {
  /** 계정 목록 파일(기본 config/accounts.local.json, 없으면 config/accounts.json — resolveAccountsFile) */
  accountsFile?: string;
  /** cswap 부르기(시험이 가짜를 넣는다). 기본은 운영 ~/.local/bin/cswap(memory 면 dataDir/fake-cswap) */
  swap?: SwapCli;
  /** Keychain 읽기(시험용). memory 면 늘 「있음·값 없음」 가짜 */
  keychain?: Keychain;
  /** 지금 계정 파일(기본 ~/.otto-relay/account, memory 면 dataDir/account) */
  accountFile?: string;
  /** 시각(시험이 고정) */
  now?: () => number;
}

/** 「11/4(수) 23:00」(한국 시각) */
export function kstShort(iso: string): string {
  const d = wallClock(Date.parse(iso));
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${t("coreApi.weekdaysShort").split(",")[d.getUTCDay()]}) ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

const name = (email: string) => email.split("@")[0] ?? email;
const hhmm = (ms: number) => localHm(ms);

/** 계정 판단·알림 한 덩어리(모모 main.ts 의 함수들). 바깥으로 나가는 일(전환·푸시·카드)은 running 일 때만 */
export class AccountsController {
  readonly service: AccountService;
  readonly subUsage: SubUsageStore;
  readonly policy: AutoPolicy | null;
  private readonly ctx: CoreCtx;
  private readonly now: () => number;
  private readonly limitNotices: LimitNotices;
  private running = false;
  private autoBusy = false;
  private autoFailedAt = 0;
  private autoWake: NodeJS.Timeout | undefined;

  constructor(ctx: CoreCtx, o: { service: (c: AccountsController) => AccountService; policy: AutoPolicy | null; subUsage: SubUsageStore; now: () => number }) {
    this.ctx = ctx;
    this.now = o.now;
    this.policy = o.policy;
    this.subUsage = o.subUsage;
    this.service = o.service(this);
    this.limitNotices = new LimitNotices(
      () => ctx.repo.getKv(LIMIT_NOTIFIED_KEY) ?? null,
      (v) => ctx.repo.setKv(LIMIT_NOTIFIED_KEY, v),
    );
  }

  /** background 가 켜졌을 때만 true — 자동 전환·카드·푸시는 이때만 */
  setRunning(on: boolean): void {
    this.running = on;
    if (!on) clearTimeout(this.autoWake);
  }

  /** 지금 계정 바꾸기: cswap 이 성공하면 쉬는 대화 세션을 닫아 새 열쇠로 다시 열게. 실패하면 이유를 던진다(아무것도 안 바뀜) */
  async switchAccount(id: string, actor: "me" | "core"): Promise<void> {
    const { repo, log, services } = this.ctx;
    const from = this.service.currentId();
    try {
      await this.service.switchTo(id);
    } catch (e) {
      repo.audit(actor, "account.switch_failed", id, { from, to: id, message: e instanceof Error ? e.message : String(e) });
      throw e;
    }
    // 바꾼 뒤 같은 시간에 또 문제가 나면 다시 물을 수 있게
    repo.setKv(ACCOUNT_RECOVERY_ASKED_KEY, "");
    const agent = services.get("agent");
    const closed = agent?.ready ? agent.core().runtime.recycleIdle() : 0;
    repo.audit(actor, "account.switch", id, { from, to: id, recycled: closed });
    log(`계정 전환: ${from} → ${id}(OTTO 대화 세션 ${closed}개 다시 열기)`);
  }

  /** 사용량을 읽을 때마다(AccountService onUsage) */
  onUsage(): void {
    const { log } = this.ctx;
    // 구독 사용률 표본(cc/sub-usage.ts) — 계정마다 7일 사용률을 쌓아 날·프로젝트·세션별 % 를 낸다(DB 만)
    try {
      for (const v of this.service.views()) if (v.usage) this.subUsage.sample(v.id, v.usage.weekly, v.usage.at, v.current);
    } catch (e) {
      log(`구독 사용률 표본 실패: ${e instanceof Error ? e.message : String(e)}`);
    }
    if (!this.running) return;
    this.autoSwitchAccount();
    this.offerAccountSwitch();
    this.notifyUsageLimit();
    const cur = this.service.views().find((v) => v.current);
    if (cur?.problem) this.offerLoginRecovery(cur.problem);
  }

  /** 정책대로 지금 계정을 바꾼다(A 99% → C, A 풀림 → A, B 는 손으로만). A 가 아닌 계정을 쓰는 동안엔 A 가 풀리는 때에 다시 읽도록 깨워 둔다 */
  autoSwitchAccount(): void {
    const { repo, notify, log } = this.ctx;
    const policy = this.policy;
    if (!policy || this.autoBusy) return;
    const now = this.now();
    const views = this.service.views();
    const wake = backWakeAt(views, policy, now);
    clearTimeout(this.autoWake);
    if (wake !== null) {
      this.autoWake = setTimeout(() => void this.service.tick(), Math.min(wake - now + 2_000, 7 * 86_400_000));
      this.autoWake.unref();
    }
    const move = autoMove(views, policy, now);
    if (!move || now - this.autoFailedAt < AUTO_RETRY_MS) return;
    const from = views.find((v) => v.current);
    const a = views.find((v) => v.id === policy.primary);
    const to = views.find((v) => v.id === move.to);
    if (!from || !a || !to) return;
    const why = move.reason === "fallback" ? `${name(a.email)} ${a.usage ? fullWindows(a.usage) : ""}` : t("coreApi.acctFreed", { name: name(a.email) });
    this.autoBusy = true;
    this.switchAccount(move.to, "core")
      .then(() => {
        repo.audit("core", "account.auto_switch", move.to, { from: from.id, to: move.to, reason: move.reason, why, backAt: move.until && Number.isFinite(move.until) ? new Date(move.until).toISOString() : null });
        const body =
          move.reason === "fallback"
            ? `${t("coreApi.acctSwitched", { why, to: name(to.email) })}${move.until && Number.isFinite(move.until) ? t("coreApi.acctBackAt", { when: kstShort(new Date(move.until).toISOString()), name: name(a.email) }) : ""}`
            : t("coreApi.acctReturned", { name: name(a.email), from: name(from.email) });
        log(`계정 자동 전환: ${from.id} → ${move.to}(${why})`);
        void notify.notify({ kind: "my_turn", live: true, title: t("coreApi.acctAutoTitle"), body, url: "/#/settings", tag: "account-auto" }).catch(() => {});
      })
      .catch((e: unknown) => {
        this.autoFailedAt = this.now();
        const message = e instanceof Error ? e.message : String(e);
        log(`계정 자동 전환 실패: ${from.id} → ${move.to}: ${message}`);
        void notify.notify({ kind: "my_turn", live: true, title: t("coreApi.acctAutoFailTitle"), body: t("coreApi.acctAutoFailBody", { to: name(to.email), why, message: message.slice(0, 120) }), url: "/#/settings", tag: "account-auto" }).catch(() => {});
      })
      .finally(() => {
        this.autoBusy = false;
      });
  }

  /** 지금 계정의 7일이 다 찼고 다른 계정이 남아 있으면 바꿀지 묻는 카드 — 같은 주기엔 한 번만, 설정에서 끌 수 있다 */
  offerAccountSwitch(): void {
    const { repo, approvals, log } = this.ctx;
    if (repo.getKv(ACCOUNT_SWITCH_ASK_KEY) === "off") return;
    const views = this.service.views();
    const to = switchSuggestion(views);
    // 자동 전환이 맡는 경우엔 묻지 않는다: 바꾸는 중이거나 지금 바꿀 것이 있으면, 또는 제안이 A 면(풀리면 자동으로 돌아간다).
    // A·C 가 다 막혀 자동으로 할 것이 없을 때만 다른 계정(B) 카드 — B 는 손으로만
    if (this.policy && (this.autoBusy || autoMove(views, this.policy, this.now()) || to === this.policy.primary)) return;
    const cur = views.find((v) => v.current);
    const target = views.find((v) => v.id === to);
    if (!to || !cur || !target) return;
    const key = switchAskKey(cur.id, cur.usage?.weekly?.resetsAt);
    if (repo.getKv(ACCOUNT_SWITCH_ASKED_KEY) === key) return;
    // 같은 카드가 아직 기다리고 있으면 또 내지 않는다
    if (repo.listApprovals({ status: "pending", limit: 200 }).some((a) => a.action === ACCOUNT_SWITCH)) return;
    repo.setKv(ACCOUNT_SWITCH_ASKED_KEY, key);
    const left = target.usage?.weekly ? `${Math.round(target.usage.weekly.percent)}%` : "?";
    const resets = cur.usage?.weekly?.resetsAt ? kstShort(cur.usage.weekly.resetsAt) : null;
    void approvals
      .propose({
        source: "agent",
        threadId: null,
        action: ACCOUNT_SWITCH,
        payload: { from: cur.id, to },
        summary: t("coreApi.acctSwitchSummary", { target: name(target.email), cur: name(cur.email) }),
        detail: t("coreApi.acctSwitchDetail", { cur: cur.email, resets: resets ? t("coreApi.acctResetsAt", { when: resets }) : "", target: target.email, left }),
      })
      .catch((e: unknown) => log(`계정 바꾸기 카드 실패: ${e instanceof Error ? e.message : String(e)}`));
  }

  private sendLimitPush(m: { title: string; body: string }): void {
    void this.ctx.notify.notify({ kind: "my_turn", live: true, ...m, url: "/#/workshop/usage", tag: "usage-limit" }).catch((e: unknown) => this.ctx.log(`구독 한도 푸시 실패: ${e instanceof Error ? e.message : String(e)}`));
  }

  /** 지금 계정의 5시간·7일이 한도(100%)에 닿았으면 푸시 — 같은 주기엔 한 번만. 한도에 닿은 상태면 true(이미 알렸어도) */
  notifyUsageLimit(): boolean {
    const { repo, log } = this.ctx;
    const views = this.service.views();
    const cur = views.find((v) => v.current);
    if (!cur) return false;
    const now = this.now();
    const all = limitHits(cur, now);
    const hits = this.limitNotices.fresh(all);
    if (!hits.length) return all.length > 0;
    this.limitNotices.mark(hits.map((h) => h.key));
    const m = limitMessage(cur, hits, views.filter((v) => !v.current), now);
    log(`구독 한도: ${cur.id} ${hits.map((h) => `${h.label} ${Math.round(h.percent)}%`).join(" · ")}`);
    repo.audit("core", "account.limit", cur.id, { windows: hits.map((h) => ({ window: h.window, percent: h.percent, resetsAt: h.resetsAt })) });
    this.sendLimitPush(m);
    return true;
  }

  /** 세션이 한도 글로 멈췄을 때: 사용량을 바로 다시 읽어 알리고, 숫자가 아직 100% 가 아니면 그 글로 알린다(계정마다 한 시간에 한 번) */
  async notifyLimitStop(error: string): Promise<void> {
    const { repo, log } = this.ctx;
    await this.service.refreshIfStale(0).catch(() => {});
    if (this.notifyUsageLimit()) return;
    const cur = this.service.views().find((v) => v.current);
    if (!cur) return;
    const key = `${cur.id}:stop:${new Date(this.now()).toISOString().slice(0, 13)}`;
    if (!this.limitNotices.fresh([{ key }]).length) return;
    this.limitNotices.mark([key]);
    const text = error.replace(/\s+/g, " ").trim().slice(0, 140);
    log(`구독 한도(세션 멈춤): ${cur.id} — ${text}`);
    repo.audit("core", "account.limit", cur.id, { stop: text });
    this.sendLimitPush({ title: t("coreApi.acctLimitTitle"), body: t("coreApi.acctLimitStopBody", { name: name(cur.email), text }) });
  }

  /** 세션 로그인에 문제가 생기면 다른 계정으로 바꿀지 묻는 카드 — 같은 시간엔 한 번만. 옮겨 갈 계정이 없으면 설정 › 계정·머리줄에 원인만 보인다 */
  offerLoginRecovery(reason: string): void {
    const { repo, approvals, log } = this.ctx;
    this.service.noteLoginFailure(reason);
    const views = this.service.views();
    const cur = views.find((v) => v.current);
    const target = views.find((v) => v.id === recoverySuggestion(views));
    if (!cur || !target) return;
    const key = `${cur.id}:${new Date(this.now()).toISOString().slice(0, 13)}`;
    if (repo.getKv(ACCOUNT_RECOVERY_ASKED_KEY) === key) return;
    if (repo.listApprovals({ status: "pending", limit: 200 }).some((a) => a.action === ACCOUNT_SWITCH)) return;
    repo.setKv(ACCOUNT_RECOVERY_ASKED_KEY, key);
    void approvals
      .propose({
        source: "agent",
        threadId: null,
        action: ACCOUNT_SWITCH,
        payload: { from: cur.id, to: target.id },
        summary: t("coreApi.acctLoginSummary", { target: name(target.email), cur: name(cur.email) }),
        detail: t("coreApi.acctLoginDetail", { cur: cur.email, reason: reason.slice(0, 200), target: target.email }),
      })
      .catch((e: unknown) => log(`로그인 문제 카드 실패: ${e instanceof Error ? e.message : String(e)}`));
  }

  /** cc 모듈이 StopFailure 글을 넘긴다: 로그인 문제면 복구 카드, 한도 글이면 한도 알림. 뒤 작업이 꺼져 있으면 아무것도 안 한다 */
  onStopFailure(error: string): void {
    if (!this.running) return;
    if (isLoginFailure(error)) this.offerLoginRecovery(error);
    else if (isLimitText(error)) void this.notifyLimitStop(error);
  }

  /** 모델 호출이 한도 글을 받았을 때(agent/ask.ts onModelLimit): 그 계정을 풀리는 때까지 「한도」로 적고 폰·안경에 알린다 */
  onModelLimit(text: string, token: string | undefined): void {
    const { repo, notify, services, log } = this.ctx;
    const svc = this.service;
    const now = this.now();
    const id = svc.accountOfToken(token) ?? svc.currentId();
    if (!id) return;
    const until = limitResetAt(text, now);
    if (!svc.markLimited(id, until, text)) return;
    const alt = svc.realtimeAccount();
    const fallback = alt && alt !== id && svc.limitedUntil(alt) === null ? alt : null;
    const what = fallback ? t("coreApi.acctHintsFallback", { name: fallback }) : t("coreApi.acctHintsStopped");
    log(`모델 한도: ${id}(${hhmm(until)}까지) — ${what} · ${text.replace(/\s+/g, " ").slice(0, 120)}`);
    repo.audit("core", "model.limit", id, { until: new Date(until).toISOString(), fallback, text: text.slice(0, 160) });
    void notify.notify({ kind: "my_turn", live: true, title: t("coreApi.modelLimitTitle"), body: t("coreApi.modelLimitBody", { id, when: hhmm(until), what }), url: "/#/settings/usage", tag: "model-limit" }).catch((e: unknown) => log(`한도 푸시 실패: ${e instanceof Error ? e.message : String(e)}`));
    try {
      services.get("g2.limitNotice")?.(fallback ? t("coreApi.g2LimitFallback", { name: fallback }) : t("coreApi.g2LimitPaused", { when: hhmm(until) }), id, until);
    } catch {
      /* 안경 쪽이 아직 없음 — 폰 알림·기록만 */
    }
  }
}

/** 시험 core(memory)는 가짜 경로, 운영은 실제 경로 */
export function accountPaths(cfg: Pick<CoreCtx["cfg"], "secrets" | "dataDir">, home: string = os.homedir()): { accountFile: string; cswap: string; fake: boolean } {
  const fake = cfg.secrets === "memory";
  return {
    fake,
    accountFile: fake ? path.join(cfg.dataDir, "account") : path.join(home, ".otto-relay", "account"),
    cswap: fake ? path.join(cfg.dataDir, "fake-cswap") : path.join(home, ".local", "bin", "cswap"),
  };
}

export function createAccountsModule(o: AccountsModuleOptions = {}): OttoModule {
  let ctl: AccountsController | null = null;
  return {
    name: "accounts",
    setup(ctx) {
      const { cfg, repo, approvals, services } = ctx;
      const now = o.now ?? Date.now;
      const paths = accountPaths(cfg);
      // 미리 보기 가짜 데이터 폴더면(demo-accounts.json — scripts/preview/build.ts) claude-swap 대신 그 파일로 사용량을 답한다
      const demo = o.swap ? null : readDemoAccounts(cfg.dataDir);
      // 계정 목록: 옵션 → OTTO_ACCOUNTS_FILE(core env, 없으면 process.env — 시험 test-setup 이 자리표시자로 가둠) → (미리 보기면 자리표시자, 가짜 사용량이 acct-a… 로 짜여 있음) → accounts.local.json → accounts.json
      const configDir = path.resolve(import.meta.dirname, "../../../../config");
      const file = o.accountsFile ?? cfg.accountsFile ?? (process.env.OTTO_ACCOUNTS_FILE?.trim() || null) ?? (demo ? path.join(configDir, "accounts.json") : resolveAccountsFile(configDir));
      const list = loadAccounts(file);
      const policy = loadAutoPolicy(file, list.map((a) => a.id));
      const subUsage = new SubUsageStore(repo);
      ctl = new AccountsController(ctx, {
        policy,
        subUsage,
        now,
        service: (c) =>
          new AccountService({
            accounts: list,
            file: o.accountFile ?? paths.accountFile,
            ...(o.keychain ? { keychain: o.keychain } : paths.fake ? { keychain: { read: () => null, has: () => true } } : {}),
            fallbackToken: cfg.claudeOauthToken,
            swap: o.swap ?? (demo ? demoSwap(demo, list, now) : cswapCli(paths.cswap)),
            now,
            onExternal: (from, to) => {
              const agent = services.get("agent");
              const closed = agent?.ready ? agent.core().runtime.recycleIdle() : 0;
              repo.audit("core", "account.sync", to, { from, to, recycled: closed });
              ctx.log(`바깥에서 바꾼 계정을 따라감: ${from} → ${to}`);
            },
            onUsage: () => c.onUsage(),
          }),
      });
      // 비서·요약이 모델을 부를 때마다 지금 계정 열쇠를 읽는다
      const svc = ctl.service;
      Object.defineProperty(cfg, "claudeOauthToken", { get: () => svc.token(), enumerable: true, configurable: true });
      approvals.register({
        id: ACCOUNT_SWITCH,
        kind: "write",
        get label() {
          return t("coreApi.acctSwitchLabel");
        },
        alwaysAsk: true,
        execute: async (payload) => {
          const to = String((payload as { to?: unknown } | null)?.to ?? "");
          await ctl!.switchAccount(to, "me");
          return { text: t("coreApi.acctSwitchDone", { to }) };
        },
      });
      services.provide("accounts", ctl);
      services.provide("cc.subUsage", subUsage);
    },
    routes: {
      web(ctx) {
        const c = ctl!;
        const cc = ctx.services.get("cc");
        const tokens = ctx.services.get("cc.tokens");
        const app = new Hono();
        if (cc) app.route("/", usageRoutes(cc, { service: c.service, switchTo: (id) => c.switchAccount(id, "me"), repo: ctx.repo }));
        if (tokens) app.route("/", tokenRoutes(tokens, c.subUsage));
        return app;
      },
    },
    background(ctx) {
      const c = ctl!;
      c.setRunning(true);
      c.service.start();
      // 모델 호출이 한도 글을 받으면 그 계정을 한도로 적고 알린다(전역 한 곳)
      onModelLimit((text, token) => c.onModelLimit(text, token));
      const sweep = () => {
        try {
          c.subUsage.sweep();
        } catch (e) {
          ctx.log(`구독 표본 지우기 실패: ${e instanceof Error ? e.message : String(e)}`);
        }
      };
      const first = setTimeout(sweep, SUB_SWEEP_FIRST_MS);
      const every = setInterval(sweep, SUB_SWEEP_MS);
      first.unref();
      every.unref();
      return () => {
        c.setRunning(false);
        c.service.stop();
        onModelLimit(null);
        clearTimeout(first);
        clearInterval(every);
      };
    },
    close() {
      ctl?.setRunning(false);
      ctl?.service.stop();
    },
  };
}

export const accountsModule = createAccountsModule();
