// core 서버 틀(U03): 바탕 서비스(DB·이벤트 버스·비밀 저장소·정책·승인·푸시)를 만들고, 모듈 등록 목록을 돌려 세 리스너에 경로를 붙인다.
// 모모 main.ts(1,040줄)는 서비스 30여 개를 한 파일에서 만들었다. OTTO 는 뒤 단위가 제 모듈 파일을 만들고 modules/index.ts 목록에
// 한 줄만 더한다(단위 사이 충돌을 줄임 — docs/migration.md §7 머리).
//
// 안전 스위치(docs/open-items.md 「뒤 작업 끔 스위치」):
//  - OTTO_BACKGROUND=off: 어떤 모듈의 background 도 부르지 않는다(계정 자동 전환·영상 감시·스케줄러·whisper/qwen·소리 분류·Aside 등).
//  - OTTO_SECRETS=memory: Keychain 구현을 만들지도 부르지도 않는다(메모리 비밀 저장소).
//  - 바인드 주소는 127.0.0.1 만. Access 끔(OTTO_ACCESS=off)은 바인드 127.0.0.1 + 시험 모드(OTTO_TEST_MODE=1)일 때만.
import { mkdirSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { serve, type ServerType } from "@hono/node-server";
import type { Hono, MiddlewareHandler } from "hono";
import type { JWTVerifyGetKey } from "jose";
import type { SecretStore } from "@otto/connector-google";
import { createMachineApp, createRelayApp, createWebApp } from "./apps.ts";
import { ApprovalService } from "./approvals/service.ts";
import { accessGuard, accessIdentity, createAccessVerifier, type Identify } from "./auth/access.ts";
import { BuiltinAuth, ensureSetupCode, LoginLimiter } from "./auth/builtin.ts";
import { authRoutes, builtinGuard, builtinIdentity } from "./auth/routes.ts";
import { dbPath, loadConfig, type Config } from "./config.ts";
import { openDb } from "./db/db.ts";
import { Repo } from "./db/repo.ts";
import { EventBus } from "./events/bus.ts";
import { MemorySecrets } from "./memory-secrets.ts";
import { PolicyFile } from "./policy/policy.ts";
import { NotificationEngine } from "./notify/engine.ts";
import { PushService, type Sender } from "./push/service.ts";
import { KeychainSecrets } from "./secrets/keychain.ts";
import { AppSecrets } from "./owner/app-secrets.ts";
import { OwnerSettings } from "./owner/settings.ts";
import { screenFrameSource, validTailnet } from "./remote/service.ts";

/**
 * 모듈끼리 나누는 서비스 이름표. 각 단위가 제 모듈 파일에서 늘린다:
 *   declare module "../core.ts" { interface ServiceMap { "google.approvals": GoogleApprovalPort } }
 */
export interface ServiceMap {}

export class Services {
  private readonly m = new Map<string, unknown>();
  provide<K extends keyof ServiceMap>(name: K, value: ServiceMap[K]): void {
    // i18n-ignore — 내부 불변식(로그)
    if (this.m.has(name as string)) throw new Error(`서비스 중복 등록: ${String(name)}`);
    this.m.set(name as string, value);
  }
  get<K extends keyof ServiceMap>(name: K): ServiceMap[K] | undefined {
    return this.m.get(name as string) as ServiceMap[K] | undefined;
  }
}

/** 모듈이 받는 바탕 */
export interface CoreCtx {
  cfg: Config;
  repo: Repo;
  bus: EventBus;
  secrets: SecretStore;
  policy: PolicyFile;
  approvals: ApprovalService;
  push: PushService;
  /** 알림 엔진(U30) — 모든 알림은 이것만 거쳐 푸시한다(push.notify 를 직접 부르지 않는다) */
  notify: NotificationEngine;
  /** 시계(시험이 고정) — 알림 엔진·리듬 스케줄러가 쓴다 */
  now: () => number;
  services: Services;
  log: (m: string) => void;
  /** 요청한 사람(Access 계정, 끔이면 "local", 못 믿으면 null) — /api 밖 경로(열쇠 보기 /v/)가 스스로 확인할 때 */
  identify: Identify;
  /** 주인 설정(이름·언어·시간대 — O-51 ②-1). 켤 때 cfg 에 넣어 두었다 */
  owner: OwnerSettings;
  /** 앱에서 넣는 열쇠(Soniox·Claude 토큰 — 값은 돌려주지 않음) */
  appSecrets: AppSecrets;
  /** 자체 로그인(auth=builtin 일 때만, 아니면 null) */
  auth: BuiltinAuth | null;
}

export interface CoreServers {
  web: Server;
  machine: Server;
  relay: Server;
}

/** 뒤 작업이 돌려주는 끄기 함수 */
export type Stop = () => void | Promise<void>;

/**
 * 모듈 하나. 차례: setup(모두) → routes(모두) → 리스너 열기 → attach(모두) → background(OTTO_BACKGROUND 가 켜졌을 때만).
 * setup 에서는 바깥(네트워크·하위 프로세스·타이머)을 건드리지 않는다 — 그런 일은 background 에 둔다.
 */
export interface OttoModule {
  name: string;
  /** 서비스 만들기·승인 행동 등록·ctx.services.provide. 바깥을 건드리지 않는다 */
  setup?(ctx: CoreCtx): void | Promise<void>;
  routes?: {
    /** web 리스너 /api 아래(Access 뒤). 경로는 /api 를 뺀 것 */
    web?(ctx: CoreCtx): Hono;
    /** machine 리스너 / 아래(Access 없음 — 경로마다 토큰). /api/* 는 붙지 않는다 */
    machine?(ctx: CoreCtx): Hono;
    /** relay 리스너 / 아래(루프백 전용) */
    relay?(ctx: CoreCtx): Hono;
  };
  /** 리스너가 열린 뒤 WebSocket upgrade 같은 것을 붙인다(뒤 작업 스위치와 상관없음) */
  attach?(servers: CoreServers, ctx: CoreCtx): void;
  /** 타이머·감시·하위 프로세스. OTTO_BACKGROUND=off 면 부르지 않는다 */
  background?(ctx: CoreCtx): void | Stop | Promise<void | Stop>;
  /** 끌 때 */
  close?(): void | Promise<void>;
}

export interface CoreOptions {
  env?: NodeJS.ProcessEnv;
  modules?: OttoModule[];
  /** Keychain 구현 만들기. OTTO_SECRETS=memory 면 부르지 않는다(시험이 가짜로 기록) */
  keychain?: () => SecretStore;
  /** Access 공개 열쇠(시험용). 없으면 Cloudflare 에서 받는다 */
  accessKeys?: JWTVerifyGetKey;
  /** 푸시 보내기(시험용) */
  pushSender?: Sender;
  /** 시계(시험용). 없으면 Date.now */
  now?: () => number;
  log?: (m: string) => void;
}

export interface Core {
  cfg: Config;
  ctx: CoreCtx;
  web: Hono;
  machine: Hono;
  relay: Hono;
  modules: OttoModule[];
}

export interface RunningCore extends Core {
  servers: CoreServers;
  ports: { web: number; machine: number; relay: number };
  stop(): Promise<void>;
}

export const LOOPBACK = "127.0.0.1";

/** 시작 전 안전 검사. 어기면 던진다(core 가 뜨지 않음) */
export function checkStartup(cfg: Config): void {
  // i18n-ignore — 운영 설정 오류(로그)
  if (cfg.bindHost !== LOOPBACK) throw new Error(`바인드 주소는 ${LOOPBACK} 만 받는다(바깥 노출은 cloudflared 만): ${cfg.bindHost}`);
  if ((cfg.access.mode === "off" || cfg.auth.mode === "off") && !(cfg.bindHost === LOOPBACK && cfg.testMode)) {
    // i18n-ignore — 운영 설정 오류(로그)
    throw new Error("OTTO_ACCESS=off 는 바인드 127.0.0.1 + 시험 모드(OTTO_TEST_MODE=1)에서만 받는다");
  }
}

/** 비밀 저장소 고르기. memory 면 keychain 만들기를 부르지 않는다 */
export function createSecrets(cfg: Pick<Config, "secrets">, keychain: () => SecretStore = () => new KeychainSecrets()): SecretStore {
  return cfg.secrets === "memory" ? new MemorySecrets() : keychain();
}

const defaultLog = (m: string) => console.log(`[otto-core] ${new Date().toISOString()} ${m}`);

/** 바탕 서비스와 세 앱(Hono)을 만든다. 리스너는 열지 않는다(시험은 app.request 로) */
export async function buildCore(o: CoreOptions = {}): Promise<Core> {
  const env = o.env ?? process.env;
  const cfg = loadConfig(env);
  checkStartup(cfg);
  const log = o.log ?? defaultLog;
  mkdirSync(cfg.dataDir, { recursive: true });
  const repo = new Repo(openDb(dbPath(cfg)));
  const bus = new EventBus(repo);
  const secrets = createSecrets(cfg, o.keychain);
  // 주인 설정(kv owner.settings — 없으면 env·기본, 운영은 지금 그대로)과 앱에서 넣은 열쇠를 모듈보다 먼저 cfg 에 넣는다(O-51 ②-1)
  const owner = new OwnerSettings(repo, cfg, env);
  owner.apply();
  const appSecrets = new AppSecrets({ repo, secrets, cfg, env });
  await appSecrets.load();
  const policy = new PolicyFile(cfg.policyFile);
  const approvals = new ApprovalService({ repo, bus, policy });
  const push = new PushService({ repo, secrets, subject: cfg.publicWebUrl, ...(o.pushSender ? { send: o.pushSender } : {}) });
  const now = o.now ?? Date.now;
  const notify = new NotificationEngine({ repo, push, now, log });
  // Access 검증기는 /api 문지기와 identify(누가 받았나 — 파일 탭 열쇠 발급 감사)가 함께 쓴다. 자체 로그인(builtin)은 세션 표로
  const verifier = cfg.auth.mode === "access" ? createAccessVerifier(cfg.access, o.accessKeys) : undefined;
  const auth = cfg.auth.mode === "builtin" ? new BuiltinAuth({ db: repo.db, now }) : null;
  const limiter = auth ? new LoginLimiter({ now }) : undefined;
  if (auth && !auth.hasOwner()) {
    // 주인 만들기 코드는 데이터 폴더의 파일에만(바깥 주소로 연 사람용). 로그에는 경로만 — 코드 값은 남기지 않는다
    const { file } = ensureSetupCode(cfg.dataDir);
    log(`자체 로그인: 아직 주인이 없다 — 이 맥의 http://localhost:${cfg.webPort} 에서 만들거나, 바깥 주소면 ${file} 의 설정 코드를 넣는다`);
  }
  const identify = auth ? builtinIdentity(auth) : accessIdentity(cfg.auth.mode === "access" ? "enforce" : "off", verifier);
  const ctx: CoreCtx = { cfg, repo, bus, secrets, policy, approvals, push, notify, now, services: new Services(), log, identify, owner, appSecrets, auth };
  const modules = o.modules ?? [];
  const names = new Set<string>();
  for (const m of modules) {
    // i18n-ignore — 내부 불변식(로그)
    if (names.has(m.name)) throw new Error(`모듈 이름 중복: ${m.name}`);
    names.add(m.name);
  }

  for (const m of modules) await m.setup?.(ctx);
  // 바탕 이어 하기: 실행 도중 끊긴 승인은 실패로, 만료된 것은 만료로(모모 main.ts 그대로)
  // 이벤트 → 알림은 알림 엔진이 받는다(승인 요청·안경 끊김·세션 끝남은 live, OTTO 보고는 정책대로 — U30)
  notify.attach(bus);
  approvals.recover();
  if (policy.current() && policy.error) log(`⚠ 정책 파일 오류 — 기본값 사용: ${policy.error}`);

  let guard: MiddlewareHandler;
  if (auth) guard = builtinGuard(auth);
  else if (cfg.auth.mode === "access") guard = accessGuard("enforce", verifier);
  else {
    guard = accessGuard("off");
    log("⚠ OTTO_ACCESS=off — 시험 전용(터널 경유 요청은 403)");
  }

  const web = createWebApp({
    guard,
    api: [
      authRoutes({
        cfg,
        owner,
        ...(auth && limiter ? { auth, limiter } : {}),
        setupCode: () => (auth && !auth.hasOwner() ? ensureSetupCode(cfg.dataDir).code : null),
        audit: (action, detail) => repo.audit("user", action, "auth", detail),
        log,
        now,
      }),
      ...modules.flatMap((m) => (m.routes?.web ? [m.routes.web(ctx)] : [])),
    ],
    webDistDir: cfg.webDistDir,
    // 파일 탭 열쇠 보기(machine 리스너) 출처 — 끔(시험)이면 루프백 machine 포트
    viewOrigins: cfg.access.mode === "enforce" ? [cfg.publicMachineUrl] : [`http://127.0.0.1:${cfg.machinePort}`, `http://localhost:${cfg.machinePort}`],
    frameOrigins: screenFrameSource(validTailnet(cfg.remote.tailnet ?? undefined)),
    status: () => ({ pendingApprovals: repo.countPending(), background: cfg.background, modules: modules.map((m) => m.name) }),
    allowedOrigins: [cfg.publicWebUrl],
    allowLocalOrigins: cfg.access.mode === "off",
    // 자체 로그인을 이 맥 http://localhost 로 쓸 때 — 그 요청의 Host 와 같은 local Origin 만(다른 local 포트의 사이트는 막힘)
    allowSelfLocalOrigin: cfg.auth.mode === "builtin",
  });
  const machine = createMachineApp({ routes: modules.flatMap((m) => (m.routes?.machine ? [m.routes.machine(ctx)] : [])) });
  const relay = createRelayApp({ routes: modules.flatMap((m) => (m.routes?.relay ? [m.routes.relay(ctx)] : [])) });
  return { cfg, ctx, web, machine, relay, modules };
}

function listen(app: Hono, host: string, port: number): Promise<ServerType> {
  return new Promise((resolve, reject) => {
    const s = serve({ fetch: app.fetch, hostname: host, port }, () => resolve(s));
    s.once("error", reject);
  });
}

/** 바탕을 만들고 세 리스너를 127.0.0.1 에 연 뒤, 뒤 작업을 (켜졌으면) 시작한다 */
export async function startCore(o: CoreOptions = {}): Promise<RunningCore> {
  const core = await buildCore(o);
  const { cfg, ctx } = core;
  const opened: ServerType[] = [];
  try {
    for (const [app, port] of [[core.web, cfg.webPort], [core.machine, cfg.machinePort], [core.relay, cfg.relayPort]] as const) opened.push(await listen(app, cfg.bindHost, port));
  } catch (e) {
    for (const s of opened) s.close();
    ctx.repo.db.close();
    throw e;
  }
  const servers: CoreServers = { web: opened[0] as Server, machine: opened[1] as Server, relay: opened[2] as Server };
  const portOf = (s: Server) => (s.address() as AddressInfo).port;
  const ports = { web: portOf(servers.web), machine: portOf(servers.machine), relay: portOf(servers.relay) };
  ctx.log(`web http://${cfg.bindHost}:${ports.web} · machine http://${cfg.bindHost}:${ports.machine} · relay http://${cfg.bindHost}:${ports.relay}`);

  for (const m of core.modules) m.attach?.(servers, ctx);

  const stops: Stop[] = [];
  if (cfg.background) {
    for (const m of core.modules) {
      if (!m.background) continue;
      const stop = await m.background(ctx);
      if (stop) stops.push(stop);
    }
  } else ctx.log("OTTO_BACKGROUND=off — 뒤 작업(스케줄러·감시·하위 프로세스)을 켜지 않음");

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    for (const s of stops.reverse()) await s();
    for (const m of [...core.modules].reverse()) await m.close?.();
    await Promise.all(Object.values(servers).map((s) => new Promise<void>((r) => s.close(() => r()))));
    ctx.repo.db.close();
  };
  return { ...core, servers, ports, stop };
}
