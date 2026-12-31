// ACP 세션 호스트(O-58): ACP 를 하는 에이전트(agents.ts 의 acp 칸 — agy `acp` 등)를 세션마다 프로세스 하나로 띄운다.
// herdr 탭이 아니라서 맥 터미널에는 보이지 않는다(대가 — decisions O-58). 대신 대화·승인·모델·모드가 Claude 세션과 같은 세션 화면에 나온다.
//
// 흐름(규약: agentclientprotocol.com — initialize · session/new · session/prompt · session/update · session/request_permission · session/cancel ·
//       session/load · session/set_mode · session/set_model · session/close):
//   - 새 세션: initialize(클라이언트 fs·terminal 은 false — 파일 읽기·터미널 요청을 받지 않는다) → session/new → (이름) → (첫 요청 session/prompt)
//   - session/update 는 AcpLog 가 대화 칸으로 바꾸고, 바뀐 칸은 120ms 마다 묶어 core 로(acp.items). 세션 값은 acp.session.
//   - session/request_permission 은 core 승인 카드로(acp.perm) — 답(acp.perm.answer)이 올 때까지 붙잡는다. core 가 끊겨도 놓지 않는다.
//   - core 가 끊겨도 프로세스는 남는다. 다시 붙으면 acp.sessions(전부)를 보내고, core 가 준 acp.sync(가진 판) 뒤의 칸만 보낸다.
//   - 프로세스는 relay 밖의 acp-hold.ts 가 쥔다(O-120). relay 가 다시 켜지면 거기 붙어 오간 줄을 처음부터 다시 읽고,
//     도는 턴·대화 칸·기다리는 승인을 그대로 잇는다. 승인의 reqId 는 프로세스와 요청 번호로 정해져 core 의 카드가 두 장이 되지 않는다.
//   - 붙을 것이 없으면(재부팅 등) 세션 목록 파일(<relay 폴더>/acp-sessions.json)에서 쉬는 세션으로 되살리고,
//     처음 명령이 올 때 session/load(없으면 session/resume)로 이어 띄운다(세션마다 프로세스를 미리 띄우지 않는다 — 기다리는 세션이 많아도 가볍게).
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  ACP_ITEMS_BATCH,
  acpArgs,
  agentSpec,
  AcpSessionId,
  type AcpMode,
  type AcpModel,
  type AcpOption,
  type AcpPerm,
  type AcpSessionInfo,
  type AcpState,
  type PromptImage,
  type RelayToCore,
} from "@otto/shared";
import { AcpClient, AcpRpcError, METHOD_NOT_FOUND, type RpcId, type RpcMessage } from "./acp-client.ts";
import type { HoldEntry } from "./acp-hold.ts";
import { AcpHolds, childLink, type AcpLink, type AcpSpawn } from "./acp-link.ts";
import { AcpLog, permWhat } from "./acp-items.ts";
import { readRemote, readRepoRoot } from "./git-branch.ts";
import { t as tr } from "./i18n.ts";

type Json = Record<string, unknown>;
const obj = (v: unknown): Json | undefined => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 묶어 보내는 간격 */
export const ACP_FLUSH_MS = 120;
/** 다시 붙은 뒤 core 의 acp.sync 를 기다리는 시간(넘으면 처음부터 보낸다) */
export const ACP_SYNC_WAIT_MS = 5000;
/** initialize·session/new·load 를 기다리는 시간 */
export const ACP_SETUP_MS = 60_000;

export class AcpError extends Error {}

/** 세션 목록 파일 한 줄 */
interface Saved {
  id: string;
  acpId: string;
  agent: string;
  cwd: string;
  name?: string;
  title?: string;
  startedAt: string;
  lastPrompt?: string | null;
  lastPromptAt?: string | null;
  lastMessage?: string | null;
  lastMessageAt?: string | null;
  modelId?: string | null;
  modeId?: string | null;
  models?: AcpModel[];
  modes?: AcpMode[];
  /** 이 세션의 에이전트를 쥔 acp-hold 의 열쇠 */
  hold?: string;
}

interface AgentCaps {
  load: boolean;
  resume: boolean;
  close: boolean;
}

interface HeldPerm {
  perm: AcpPerm;
  resolve: (outcome: Json) => void;
}

interface Sess {
  id: string;
  acpId: string;
  agent: string;
  cwd: string;
  /** git 맨 위 폴더(프로젝트 묶음) — 처음 볼 때 한 번 읽는다 */
  repoRoot?: string;
  /** repoRoot 의 다듬은 원격 주소(없으면 null) */
  remote?: string | null;
  name?: string;
  startedAt: string;
  client: AcpClient | null;
  hold: string | null;
  caps: AgentCaps;
  /** 이 relay 가 띄워 대화 칸을 가진 세션(쉬는 세션은 칸이 없다 — core 의 칸을 지우지 않게 칸을 보내지 않는다) */
  loaded: boolean;
  /** session/load 가 기록을 다시 흘리는 중(그동안 온 내 말 조각은 기록으로 받는다) */
  replaying: boolean;
  restoring: Promise<void> | null;
  log: AcpLog;
  state: AcpState;
  stateAt: string;
  models: AcpModel[];
  modelId: string | null;
  modes: AcpMode[];
  modeId: string | null;
  lastPrompt: string | null;
  lastPromptAt: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  error: string | null;
  turnStartedAt: string | null;
  lastTurn: AcpSessionInfo["lastTurn"];
  perms: Map<string, HeldPerm>;
  closing: boolean;
  /** core 에 보낸 칸 판(이 연결에서) — null 이면 core 가 무엇을 가졌는지 아직 모름(acp.sync 기다림) */
  sentEpoch: string | null;
  sentRev: number;
  awaitSync: boolean;
  infoDirty: boolean;
}

export interface AcpHostDeps {
  /** relay 폴더(세션 목록 파일을 둔다) */
  dir: string;
  /** core 로 보내기(붙어 있지 않으면 false) */
  send: (m: RelayToCore) => boolean;
  /** core 가 acp 를 아는가(welcome caps acp) */
  ready: () => boolean;
  /** 에이전트 실행 파일 절대 경로(못 찾으면 null) */
  binOf: (agent: string) => string | null;
  home: string;
  version: string;
  /** 시험용 — 자식 프로세스로 띄운다(기본은 relay 밖) */
  spawn?: AcpSpawn;
  now?: () => string;
  log?: (m: string) => void;
  /** 시험용 — 기본 ACP_FLUSH_MS */
  flushMs?: number;
}

const UUID = (v: string) => AcpSessionId.safeParse(v).success;

/** session/new·load 답 → 모델·모드(models·modes 가 없으면 configOptions 의 model·mode 고르기) */
export function modelsModesOf(r: unknown): { models: AcpModel[]; modelId: string | null; modes: AcpMode[]; modeId: string | null } {
  const o = obj(r) ?? {};
  const mm = obj(o.models);
  let models: AcpModel[] = Array.isArray(mm?.availableModels)
    ? mm.availableModels
        .map(obj)
        .filter((m): m is Json => !!m && typeof m.modelId === "string")
        .map((m) => ({ id: m.modelId as string, name: cut(str(m.name) ?? (m.modelId as string), 120) }))
    : [];
  let modelId = str(mm?.currentModelId) ?? null;
  const md = obj(o.modes);
  let modes: AcpMode[] = Array.isArray(md?.availableModes)
    ? md.availableModes
        .map(obj)
        .filter((m): m is Json => !!m && typeof m.id === "string")
        .map((m) => ({ id: m.id as string, name: cut(str(m.name) ?? (m.id as string), 120), ...(str(m.description) ? { description: cut(str(m.description)!, 400) } : {}) }))
    : [];
  let modeId = str(md?.currentModeId) ?? null;
  const opts = Array.isArray(o.configOptions) ? o.configOptions.map(obj).filter((x): x is Json => !!x) : [];
  const sel = (cat: string) => opts.find((x) => x.category === cat && x.type === "select");
  const choices = (x: Json) => (Array.isArray(x.options) ? x.options.map(obj).filter((c): c is Json => !!c && typeof c.value === "string") : []);
  if (!models.length) {
    const m = sel("model");
    if (m) {
      models = choices(m).map((c) => ({ id: c.value as string, name: cut(str(c.name) ?? (c.value as string), 120) }));
      modelId = str(m.currentValue) ?? null;
    }
  }
  if (!modes.length) {
    const m = sel("mode");
    if (m) {
      modes = choices(m).map((c) => ({ id: c.value as string, name: cut(str(c.name) ?? (c.value as string), 120), ...(str(c.description) ? { description: cut(str(c.description)!, 400) } : {}) }));
      modeId = str(m.currentValue) ?? null;
    }
  }
  return { models: models.slice(0, 80), modelId, modes: modes.slice(0, 20), modeId };
}

/** initialize 답 → 되살리기·닫기를 아는가 */
export function capsOf(r: unknown): AgentCaps {
  const a = obj(obj(r)?.agentCapabilities) ?? {};
  const sc = obj(a.sessionCapabilities) ?? {};
  return { load: a.loadSession === true || !!sc.load, resume: !!sc.resume, close: !!sc.close };
}

/** 승인 요청의 id. 같은 프로세스의 같은 요청이면 relay 가 바뀌어도 같다 */
const reqIdOf = (tag: string, id: RpcId) => `acp-${createHash("sha256").update(`${tag}:${typeof id}:${id}`).digest("hex").slice(0, 18)}`;

/** 로그인이 필요하다는 오류인가(ACP auth_required -32000, 글로 「auth」) */
const authError = (e: unknown) => (e instanceof AcpRpcError && e.code === -32000) || /auth|login|sign.?in/i.test(errText(e));

export class AcpHost {
  private readonly d: AcpHostDeps;
  private readonly sessions = new Map<string, Sess>();
  private readonly byAcp = new Map<string, Sess>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private syncTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly holds: AcpHolds;
  /** 앞 relay 가 두고 간 에이전트에 다 붙었나. 그 전에는 core 에 목록을 보내지 않는다(기다리는 승인이 없는 줄 알고 카드를 닫는다) */
  readonly settled: Promise<void>;
  private ready_ = false;
  private readonly now: () => string;
  private readonly log: (m: string) => void;

  constructor(d: AcpHostDeps) {
    this.d = d;
    this.now = d.now ?? (() => new Date().toISOString());
    this.log = d.log ?? (() => {});
    this.holds = new AcpHolds(d.dir);
    const held = this.loadSaved();
    this.ready_ = !held.length && !this.holds.keys().length;
    this.settled = this.ready_
      ? Promise.resolve()
      : this.adoptAll(held).finally(() => {
          this.ready_ = true;
          this.save();
        });
  }

  private get file(): string {
    return path.join(this.d.dir, "acp-sessions.json");
  }

  // ── 세션 목록 파일 ──
  private loadSaved(): Sess[] {
    let list: Saved[] = [];
    try {
      list = JSON.parse(readFileSync(this.file, "utf8")) as Saved[];
    } catch {
      return [];
    }
    if (!Array.isArray(list)) return [];
    for (const v of list) {
      if (!v || !UUID(v.id) || typeof v.acpId !== "string" || !acpArgs(v.agent) || typeof v.cwd !== "string" || !v.cwd.startsWith("/")) continue;
      const s = this.blank(v.id, v.acpId, v.agent, v.cwd, v.startedAt ?? this.now());
      if (v.name) s.name = v.name;
      if (v.title) s.log.meta.title = v.title;
      s.lastPrompt = v.lastPrompt ?? null;
      s.lastPromptAt = v.lastPromptAt ?? null;
      s.lastMessage = v.lastMessage ?? null;
      s.lastMessageAt = v.lastMessageAt ?? null;
      s.models = Array.isArray(v.models) ? v.models : [];
      s.modelId = v.modelId ?? null;
      s.modes = Array.isArray(v.modes) ? v.modes : [];
      s.modeId = v.modeId ?? null;
      s.state = s.lastPromptAt ? "done" : "ready";
      if (typeof v.hold === "string" && /^[0-9a-f]{12}$/.test(v.hold)) s.hold = v.hold;
      this.add(s);
    }
    if (this.sessions.size) this.log(`ACP 세션 ${this.sessions.size}개를 목록에서 읽음`);
    return [...this.sessions.values()].filter((s) => s.hold);
  }

  private save(): void {
    const list: Saved[] = [...this.sessions.values()]
      .filter((s) => s.state !== "ended")
      .map((s) => ({
        id: s.id,
        acpId: s.acpId,
        agent: s.agent,
        cwd: s.cwd,
        ...(s.name ? { name: s.name } : {}),
        ...(s.log.meta.title ? { title: s.log.meta.title } : {}),
        startedAt: s.startedAt,
        lastPrompt: s.lastPrompt,
        lastPromptAt: s.lastPromptAt,
        lastMessage: s.lastMessage,
        lastMessageAt: s.lastMessageAt,
        modelId: s.modelId,
        modeId: s.modeId,
        models: s.models,
        modes: s.modes,
        ...(s.hold ? { hold: s.hold } : {}),
      }));
    try {
      mkdirSync(this.d.dir, { recursive: true });
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(list, null, 1), { mode: 0o600 });
      renameSync(tmp, this.file);
    } catch (e) {
      this.log(`ACP 세션 목록 저장 실패: ${errText(e)}`);
    }
  }

  private blank(id: string, acpId: string, agent: string, cwd: string, startedAt: string): Sess {
    return {
      id,
      acpId,
      agent,
      cwd,
      startedAt,
      client: null,
      hold: null,
      caps: { load: false, resume: false, close: false },
      loaded: false,
      replaying: false,
      restoring: null,
      log: new AcpLog(),
      state: "ready",
      stateAt: startedAt,
      models: [],
      modelId: null,
      modes: [],
      modeId: null,
      lastPrompt: null,
      lastPromptAt: null,
      lastMessage: null,
      lastMessageAt: null,
      error: null,
      turnStartedAt: null,
      lastTurn: null,
      perms: new Map(),
      closing: false,
      sentEpoch: null,
      sentRev: 0,
      awaitSync: false,
      infoDirty: true,
    };
  }

  private add(s: Sess): void {
    const top = readRepoRoot(s.cwd);
    if (top) {
      s.repoRoot = top;
      s.remote = readRemote(top);
    }
    this.sessions.set(s.id, s);
    this.byAcp.set(s.acpId, s);
  }

  // ── core 로 ──
  info(s: Sess): AcpSessionInfo {
    return {
      sessionId: s.id,
      agent: s.agent,
      cwd: s.cwd,
      ...(s.repoRoot ? { repoRoot: s.repoRoot, remote: s.remote ?? null } : {}),
      ...(s.name ? { name: s.name } : {}),
      ...(s.log.meta.title ? { title: cut(s.log.meta.title, 300) } : {}),
      state: s.state,
      stateAt: s.stateAt,
      startedAt: s.startedAt,
      running: !!s.client?.alive,
      models: s.models,
      modelId: s.modelId,
      modes: s.modes,
      modeId: s.log.meta.modeId ?? s.modeId,
      commands: s.log.meta.commands ?? [],
      ...(s.log.meta.usage ? { usage: s.log.meta.usage } : {}),
      lastPrompt: s.lastPrompt && cut(s.lastPrompt, 2000),
      lastPromptAt: s.lastPromptAt,
      lastMessage: s.lastMessage && cut(s.lastMessage, 2000),
      lastMessageAt: s.lastMessageAt,
      error: s.error && cut(s.error, 500),
      turnStartedAt: s.turnStartedAt,
      activity: s.log.activity && cut(s.log.activity, 200),
      lastTurn: s.lastTurn,
      epoch: s.log.epoch,
      rev: s.log.rev,
    };
  }

  /** core 가 (다시) 붙음: 세션 전부와 기다리는 승인 전부. core 가 acp.sync 로 가진 판을 알려 오면 그 뒤만 보낸다 */
  onReady(): void {
    if (!this.d.ready()) return;
    if (!this.ready_) return void this.settled.then(() => this.onReady());
    for (const s of this.sessions.values()) {
      s.sentEpoch = null;
      s.sentRev = 0;
      s.awaitSync = s.loaded;
      s.infoDirty = false;
    }
    const perms = [...this.sessions.values()].flatMap((s) => [...s.perms.values()].map((p) => p.perm));
    this.d.send({ t: "acp.sessions", at: this.now(), sessions: [...this.sessions.values()].filter((s) => s.state !== "ended").map((s) => this.info(s)), perms });
    // 끝난 세션은 다 알렸으니 버린다
    for (const s of [...this.sessions.values()]) if (s.state === "ended") this.forget(s);
    clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      for (const s of this.sessions.values()) s.awaitSync = false;
      this.schedule();
    }, ACP_SYNC_WAIT_MS);
    this.syncTimer.unref?.();
  }

  /** core 가 가진 칸 판 */
  sync(sessionId: string, epoch: string | null, rev: number): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    s.awaitSync = false;
    if (epoch && epoch === s.log.epoch) {
      s.sentEpoch = epoch;
      s.sentRev = Math.min(rev, s.log.rev);
    } else {
      s.sentEpoch = null;
      s.sentRev = 0;
    }
    this.schedule();
  }

  private touch(s: Sess): void {
    s.infoDirty = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, this.d.flushMs ?? ACP_FLUSH_MS);
    this.timer.unref?.();
  }

  /** 바뀐 세션 값·칸을 보낸다(core 가 acp 를 모르면 아무것도 안 함) */
  flush(): void {
    if (!this.d.ready() || !this.ready_) return;
    for (const s of [...this.sessions.values()]) {
      if (s.infoDirty) {
        if (this.d.send({ t: "acp.session", at: this.now(), session: this.info(s) })) s.infoDirty = false;
      }
      if (s.loaded && !s.awaitSync) {
        const reset = s.sentEpoch !== s.log.epoch;
        const items = s.log.since(reset ? 0 : s.sentRev);
        if (reset || items.length) {
          let first = true;
          for (let i = 0; i < Math.max(1, items.length); i += ACP_ITEMS_BATCH) {
            const part = items.slice(i, i + ACP_ITEMS_BATCH);
            const rev = part.length ? Math.max(...part.map((x) => x.rev)) : s.log.rev;
            if (!this.d.send({ t: "acp.items", sessionId: s.id, epoch: s.log.epoch, reset: reset && first, rev, items: part })) return;
            first = false;
            s.sentEpoch = s.log.epoch;
            s.sentRev = Math.max(s.sentRev, rev);
          }
        }
      }
      if (s.state === "ended" && !s.infoDirty) this.forget(s);
    }
  }

  private forget(s: Sess): void {
    this.sessions.delete(s.id);
    this.byAcp.delete(s.acpId);
  }

  private setState(s: Sess, state: AcpState, at = this.now()): void {
    if (s.state === state) return;
    s.state = state;
    s.stateAt = at;
    this.touch(s);
  }

  // ── 에이전트 프로세스 ──
  private open(s: Sess): AcpClient {
    const bin = this.d.binOf(s.agent);
    const args = acpArgs(s.agent);
    if (!bin || !args) throw new AcpError(tr("relay.acpNoBin", { agent: agentSpec(s.agent)?.name ?? s.agent }));
    if (!existsSync(s.cwd) || !statSync(s.cwd).isDirectory()) throw new AcpError(tr("relay.acpNoFolder", { cwd: s.cwd }));
    const { key, link } = this.d.spawn ? { key: null, link: childLink(this.d.spawn(bin, args, s.cwd)) } : this.holds.open(bin, args, s.cwd);
    s.hold = key;
    const client = this.client(s, link).start();
    this.log(`ACP ${s.agent} 띄움 pid ${client.pid ?? "?"} ${s.cwd}`);
    return client;
  }

  private client(s: Sess, link: AcpLink): AcpClient {
    const tag = s.hold ?? randomBytes(6).toString("hex");
    const client: AcpClient = new AcpClient(link, {
      onNotification: (method, params) => this.onNotification(method, params),
      onRequest: (method, params, id) => this.onRequest(method, params, reqIdOf(tag, id)),
      onExit: (reason) => this.onExit(s, client, reason),
    });
    s.client = client;
    return client;
  }

  // ── 앞 relay 가 두고 간 에이전트 ──
  private async adoptAll(list: Sess[]): Promise<void> {
    const mine = new Set(list.map((s) => s.hold));
    await Promise.all([
      ...list.map(async (s) => {
        try {
          await this.adopt(s);
        } catch (e) {
          this.log(`ACP 잇기 실패 ${s.id.slice(0, 8)}: ${errText(e)}`);
          s.client?.kill();
          this.rest(s);
        }
      }),
      // 세션이 되기 전에 relay 가 죽어 임자가 없는 것
      ...this.holds.keys().filter((k) => !mine.has(k)).map(async (k) => (await this.holds.attach(k))?.link.kill()),
    ]);
  }

  private rest(s: Sess): void {
    s.client = null;
    s.hold = null;
    s.loaded = false;
    s.turnStartedAt = null;
    s.state = s.lastPromptAt ? "done" : "ready";
    s.log.reset();
  }

  private async adopt(s: Sess): Promise<void> {
    const past = await this.holds.attach(s.hold!);
    if (!past) return this.rest(s);
    const client = this.client(s, past.link);
    const r = this.replay(s, past.entries);
    // 띄우다 만 것과, 앞이 버려져 그릴 수 없는데 도는 턴도 없는 것은 끝내고 쉬는 세션으로 — 다음 명령 때 session/load 로 다시 부른다
    if (r.setup || (past.over && !r.turn)) {
      past.link.kill();
      return this.rest(s);
    }
    s.loaded = !past.over;
    this.log(`ACP 이어 붙음 ${s.id.slice(0, 8)} — 칸 ${s.log.size}개${r.turn ? " · 턴 도는 중" : ""}${r.asks.length ? ` · 승인 ${r.asks.length}개` : ""}`);
    if (r.exit !== null) {
      this.onExit(s, client, r.exit);
      past.link.kill();
      return;
    }
    client.start(r.lastId);
    if (r.turn) this.awaitTurn(s, client, client.await(r.turn.id), r.turn.at, past.over);
    for (const q of r.asks) void client.answer(q.id!, q.method!, q.params);
  }

  /** 오간 줄로 대화 칸·턴·기다리는 승인을 다시 만든다. 모델·모드·이름은 목록 파일에 있다 */
  private replay(s: Sess, entries: HoldEntry[]): { turn: { id: RpcId; at: string } | null; asks: RpcMessage[]; setup: boolean; exit: string | null; lastId: number } {
    const calls = new Map<RpcId, { method: string; at: string }>();
    const asks = new Map<RpcId, RpcMessage>();
    let exit: string | null = null;
    let lastId = 0;
    s.log.reset();
    for (const e of entries) {
      if (e.d === "x") {
        exit = e.l;
        continue;
      }
      let m: RpcMessage;
      try {
        m = JSON.parse(e.l) as RpcMessage;
      } catch {
        continue;
      }
      const p = obj(m.params) ?? {};
      const id = m.id ?? null;
      if (e.d === "i") {
        if (m.method === "session/cancel") s.log.cancelRunning(e.at, tr("relay.acpCancelled"));
        if (id === null) continue;
        if (!m.method) {
          asks.delete(id);
          continue;
        }
        calls.set(id, { method: m.method, at: e.at });
        if (typeof id === "number") lastId = Math.max(lastId, id);
        if (m.method === "session/load") {
          s.log.reset();
          s.replaying = true;
        } else if (m.method === "session/prompt") {
          const blocks = (Array.isArray(p.prompt) ? p.prompt : []).map(obj).filter((b): b is Json => !!b);
          const text = blocks.map((b) => (b.type === "text" ? (str(b.text) ?? "") : "")).join("");
          s.log.addUser(text, blocks.filter((b) => b.type === "image").map((b) => ({ mime: str(b.mimeType) ?? "image/png" })), e.at);
          s.lastPrompt = text;
          s.lastPromptAt = s.turnStartedAt = s.stateAt = e.at;
          s.error = null;
          s.state = "working";
        }
      } else if (m.method && id !== null) {
        asks.set(id, m);
        const tool = obj(p.toolCall);
        if (tool && typeof tool.toolCallId === "string") s.log.permTool(tool, e.at);
      } else if (m.method) this.update(s, m.method, m.params, e.at);
      else if (id !== null) {
        const c = calls.get(id);
        calls.delete(id);
        if (c?.method === "initialize") s.caps = capsOf(m.result);
        else if (c?.method === "session/load") s.replaying = false;
        else if (c?.method === "session/prompt") {
          if (m.error) this.turnFailed(s, new AcpRpcError(m.error), e.at);
          else this.turnDone(s, m.result, c.at, e.at);
        }
      }
    }
    s.replaying = false;
    const open = [...calls].map(([id, c]) => ({ id, ...c }));
    return { turn: open.find((c) => c.method === "session/prompt") ?? null, asks: [...asks.values()], setup: open.some((c) => /^(initialize|session\/(new|load|resume))$/.test(c.method)), exit, lastId };
  }

  private async initialize(client: AcpClient): Promise<AgentCaps> {
    const r = await client.request(
      "initialize",
      { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false }, clientInfo: { name: "otto-relay", version: this.d.version } },
      ACP_SETUP_MS,
    );
    return capsOf(r);
  }

  private onExit(s: Sess, client: AcpClient, reason: string): void {
    if (s.client !== client) return;
    s.client = null;
    s.hold = null;
    this.log(`ACP ${s.agent} 끝남 ${s.id.slice(0, 8)}: ${reason}`);
    for (const [reqId, p] of s.perms) {
      p.resolve({ outcome: "cancelled" });
      this.d.send({ t: "acp.perm.closed", reqId, reason: "ended" });
    }
    s.perms.clear();
    if (s.closing) return;
    if (s.state === "working" || s.state === "waiting") {
      s.error = tr("relay.acpExited", { reason: cut(reason, 300) });
      s.turnStartedAt = null;
      s.log.cancelRunning(this.now(), s.error);
      this.setState(s, "error");
    }
    this.touch(s);
  }

  private onNotification(method: string, params: unknown): void {
    if (method !== "session/update") return;
    const p = obj(params);
    const s = p ? this.byAcp.get(String(p.sessionId)) : undefined;
    if (!s || !this.update(s, method, params, this.now())) return;
    if (obj(p!.update)?.sessionUpdate === "session_info_update") this.save();
    this.touch(s);
  }

  /** 알림 하나를 대화 칸·세션 값에. 바뀐 것이 있으면 true */
  private update(s: Sess, method: string, params: unknown, at: string): boolean {
    if (method !== "session/update") return false;
    const u = obj(obj(params)?.update);
    // 살아 있는 턴의 내 말은 relay 가 이미 넣었다 — 에이전트가 되울려도 두 번 넣지 않는다
    if (u?.sessionUpdate === "user_message_chunk" && !s.replaying) return false;
    if (s.log.apply(u, at) === false) return false;
    // 마지막 답 글(lastMessage)은 턴이 끝날 때 한 번 — 조각마다 바꾸면 core 가 목록을 조각마다 다시 알린다
    if (u?.sessionUpdate === "current_mode_update" && s.log.meta.modeId) s.modeId = s.log.meta.modeId;
    return true;
  }

  private async onRequest(method: string, params: unknown, reqId: string): Promise<unknown> {
    if (method !== "session/request_permission") throw new AcpRpcError({ code: METHOD_NOT_FOUND, message: `${method} not supported` });
    const p = obj(params) ?? {};
    const s = this.byAcp.get(String(p.sessionId));
    if (!s) return { outcome: { outcome: "cancelled" } };
    const toolCall = obj(p.toolCall) ?? {};
    const options: AcpOption[] = (Array.isArray(p.options) ? p.options : [])
      .map(obj)
      .filter((o): o is Json => !!o && typeof o.optionId === "string" && ["allow_once", "allow_always", "reject_once", "reject_always"].includes(String(o.kind)))
      .slice(0, 8)
      .map((o) => ({ optionId: o.optionId as string, name: cut(str(o.name) ?? (o.optionId as string), 120), kind: o.kind as AcpOption["kind"] }));
    if (!options.length) return { outcome: { outcome: "cancelled" } };
    const at = this.now();
    if (typeof toolCall.toolCallId === "string") s.log.permTool(toolCall, at);
    const perm: AcpPerm = {
      reqId,
      sessionId: s.id,
      at,
      title: cut(str(toolCall.title) ?? str(toolCall.name) ?? "", 300),
      tool: cut(str(toolCall.kind) ?? str(toolCall.name) ?? "tool", 100),
      what: cut(permWhat(toolCall), 4000),
      options,
    };
    this.setState(s, "waiting");
    this.log(`ACP 승인 요청 ${s.id.slice(0, 8)} ${perm.tool}`);
    return new Promise((resolve) => {
      s.perms.set(perm.reqId, { perm, resolve: (outcome) => resolve({ outcome }) });
      this.flush();
      this.d.send({ t: "acp.perm", perm });
    });
  }

  /** 쉬는 세션 되살리기(session/load — 기록을 다시 흘림, 없으면 session/resume) */
  private ensure(s: Sess): Promise<void> {
    if (s.state === "ended") return Promise.reject(new AcpError(tr("relay.acpEnded")));
    if (s.client?.alive) return Promise.resolve();
    if (s.restoring) return s.restoring;
    s.restoring = (async () => {
      const client = this.open(s);
      try {
        s.caps = await this.initialize(client);
        const params = { sessionId: s.acpId, cwd: s.cwd, mcpServers: [] };
        let r: unknown;
        if (s.caps.load) {
          s.log.reset();
          s.replaying = true;
          try {
            r = await client.request("session/load", params, ACP_SETUP_MS);
          } finally {
            s.replaying = false;
          }
        } else if (s.caps.resume) r = await client.request("session/resume", params, ACP_SETUP_MS);
        else throw new AcpError(tr("relay.acpCantRestore", { agent: agentSpec(s.agent)?.name ?? s.agent }));
        const mm = modelsModesOf(r);
        if (mm.models.length) [s.models, s.modelId] = [mm.models, mm.modelId];
        if (mm.modes.length) [s.modes, s.modeId] = [mm.modes, mm.modeId];
        s.loaded = true;
        s.error = null;
        if (s.state === "error" || s.state === "working" || s.state === "waiting") this.setState(s, s.lastPromptAt ? "done" : "ready");
        this.save();
        this.touch(s);
        this.log(`ACP 세션 되살림 ${s.id.slice(0, 8)} — 칸 ${s.log.size}개`);
      } catch (e) {
        client.kill();
        s.client = null;
        throw e instanceof AcpError ? e : new AcpError(tr("relay.acpRestoreFailed", { error: cut(errText(e), 300) }));
      }
    })().finally(() => {
      s.restoring = null;
    });
    return s.restoring;
  }

  private need(sessionId: string): Sess {
    const s = this.sessions.get(sessionId);
    if (!s) throw new AcpError(tr("relay.acpUnknownSession"));
    return s;
  }

  // ── core 명령 ──
  /** 새 세션. 이름·첫 요청이 있으면 이어서. 답은 띄운 세션 id(첫 요청을 못 보냈으면 note) */
  async start(o: { agent: string; cwd: string; prompt?: string | undefined; name?: string | undefined }): Promise<{ sessionId: string; note?: string }> {
    const spec = agentSpec(o.agent);
    if (!spec || !spec.acp) throw new AcpError(tr("relay.acpNotAcp", { agent: spec?.name ?? o.agent }));
    const cwd = o.cwd === "~" ? this.d.home : o.cwd.startsWith("~/") ? path.join(this.d.home, o.cwd.slice(2)) : o.cwd;
    const at = this.now();
    // id 는 session/new 답을 받은 뒤 정한다 — 그 전에는 임시 칸
    const s = this.blank(randomUUID(), `pending-${randomBytes(6).toString("hex")}`, spec.id, cwd, at);
    if (o.name) s.name = o.name;
    const client = this.open(s);
    try {
      s.caps = await this.initialize(client);
      const r = await client.request("session/new", { cwd, mcpServers: [] }, ACP_SETUP_MS);
      const acpId = str(obj(r)?.sessionId);
      if (!acpId) throw new Error("session/new: no sessionId");
      s.acpId = acpId;
      if (UUID(acpId)) s.id = acpId;
      const mm = modelsModesOf(r);
      [s.models, s.modelId, s.modes, s.modeId] = [mm.models, mm.modelId, mm.modes, mm.modeId];
    } catch (e) {
      client.kill();
      if (e instanceof AcpError) throw e;
      if (authError(e)) throw new AcpError(tr("relay.acpNeedsLogin", { agent: spec.name }));
      throw new AcpError(tr("relay.acpStartFailed", { agent: spec.name, error: cut(errText(e), 300) }));
    }
    s.loaded = true;
    s.sentEpoch = null;
    s.awaitSync = false;
    this.add(s);
    this.save();
    this.touch(s);
    this.log(`ACP 새 세션 ${s.id.slice(0, 8)} ${spec.id} ${cwd}`);
    if (o.prompt) {
      try {
        await this.prompt(s.id, o.prompt, []);
      } catch (e) {
        return { sessionId: s.id, note: tr("relay.acpFirstPromptFailed", { error: cut(errText(e), 200) }) };
      }
    }
    return { sessionId: s.id };
  }

  /** 글·사진 보내기 — 턴이 끝나기를 기다리지 않는다(진행은 acp.session·acp.items 로) */
  async prompt(sessionId: string, text: string, images: PromptImage[]): Promise<void> {
    const s = this.need(sessionId);
    await this.ensure(s);
    if (s.state === "working" || s.state === "waiting") throw new AcpError(tr("relay.acpBusy"));
    const at = this.now();
    s.log.addUser(text, images, at);
    s.lastPrompt = text;
    s.lastPromptAt = at;
    s.error = null;
    s.turnStartedAt = at;
    this.setState(s, "working");
    this.save();
    const prompt: Json[] = [...images.map((i) => ({ type: "image", mimeType: i.mime, data: i.data })), ...(text ? [{ type: "text", text }] : [])];
    const client = s.client!;
    this.awaitTurn(s, client, client.request("session/prompt", { sessionId: s.acpId, prompt }, 0), at);
  }

  /** 턴이 끝나기를 기다린다. reload: 대화 칸이 없으니 끝나면 에이전트를 다시 띄워 기록을 받는다 */
  private awaitTurn(s: Sess, client: AcpClient, turn: Promise<unknown>, startedAt: string, reload = false): void {
    const after = () => {
      this.save();
      this.touch(s);
      if (!reload || s.client !== client) return;
      client.kill();
      s.client = null;
      this.ensure(s).catch((e: unknown) => this.log(`ACP 다시 부르기 실패 ${s.id.slice(0, 8)}: ${errText(e)}`));
    };
    turn.then(
      (r) => {
        this.turnDone(s, r, startedAt, this.now());
        after();
      },
      (e: unknown) => {
        if (s.client !== client && !client.alive) return; // 프로세스 끝남은 onExit 가 맡는다
        this.turnFailed(s, e, this.now());
        after();
      },
    );
  }

  private turnDone(s: Sess, r: unknown, startedAt: string, end: string): void {
    const stopReason = str(obj(r)?.stopReason) ?? "end_turn";
    s.lastTurn = { durationSec: Math.max(0, Math.round((Date.parse(end) - Date.parse(startedAt)) / 1000)), at: end, stopReason: cut(stopReason, 40) };
    s.turnStartedAt = null;
    if (stopReason === "cancelled") s.log.cancelRunning(end, tr("relay.acpCancelled"));
    else if (stopReason !== "end_turn") s.log.addNotice(tr("relay.acpStop", { reason: stopReason }), end);
    s.log.activity = null;
    if (s.log.lastMessage && s.log.lastMessage !== s.lastMessage) {
      s.lastMessage = s.log.lastMessage;
      s.lastMessageAt = end;
    }
    this.setState(s, "done", end);
  }

  private turnFailed(s: Sess, e: unknown, end: string): void {
    s.turnStartedAt = null;
    s.error = tr("relay.acpPromptFailed", { error: cut(errText(e), 300) });
    s.log.cancelRunning(end, s.error);
    s.log.addNotice(s.error, end);
    this.setState(s, "error", end);
  }

  /** 멈추기: session/cancel + 기다리던 승인은 cancelled 로 */
  cancel(sessionId: string): void {
    const s = this.need(sessionId);
    if (!s.client?.alive) return;
    s.client.notify("session/cancel", { sessionId: s.acpId });
    for (const [reqId, p] of s.perms) {
      p.resolve({ outcome: "cancelled" });
      this.d.send({ t: "acp.perm.closed", reqId, reason: "cancelled" });
    }
    s.perms.clear();
    s.log.cancelRunning(this.now(), tr("relay.acpCancelled"));
    if (s.state === "waiting") this.setState(s, "working");
    this.touch(s);
  }

  /** 승인 답(null 이면 cancelled) */
  answer(reqId: string, optionId: string | null): void {
    for (const s of this.sessions.values()) {
      const p = s.perms.get(reqId);
      if (!p) continue;
      s.perms.delete(reqId);
      if (optionId !== null && !p.perm.options.some((o) => o.optionId === optionId)) throw new AcpError(tr("relay.acpPermGone"));
      p.resolve(optionId === null ? { outcome: "cancelled" } : { outcome: "selected", optionId });
      this.d.send({ t: "acp.perm.closed", reqId, reason: "answered" });
      if (s.state === "waiting" && s.perms.size === 0) this.setState(s, "working");
      return;
    }
    throw new AcpError(tr("relay.acpPermGone"));
  }

  /** 모델·모드·이름 */
  async set(sessionId: string, o: { modelId?: string | undefined; modeId?: string | undefined; name?: string | undefined }): Promise<void> {
    const s = this.need(sessionId);
    if (o.name) {
      s.name = o.name;
      this.save();
      this.touch(s);
    }
    if (!o.modelId && !o.modeId) return;
    await this.ensure(s);
    const client = s.client!;
    if (o.modelId) {
      try {
        await client.request("session/set_model", { sessionId: s.acpId, modelId: o.modelId }, 30_000);
      } catch (e) {
        // set_model 을 모르는 에이전트는 설정 고르기(category model)로
        if (!(e instanceof AcpRpcError && e.code === METHOD_NOT_FOUND)) throw new AcpError(tr("relay.acpModelFailed", { error: cut(errText(e), 300) }));
        try {
          await client.request("session/set_config_option", { sessionId: s.acpId, configId: "model", value: o.modelId }, 30_000);
        } catch (e2) {
          throw new AcpError(tr("relay.acpModelFailed", { error: cut(errText(e2), 300) }));
        }
      }
      s.modelId = o.modelId;
    }
    if (o.modeId) {
      try {
        await client.request("session/set_mode", { sessionId: s.acpId, modeId: o.modeId }, 30_000);
      } catch (e) {
        throw new AcpError(tr("relay.acpModeFailed", { error: cut(errText(e), 300) }));
      }
      s.modeId = o.modeId;
      s.log.meta.modeId = o.modeId;
    }
    this.save();
    this.touch(s);
  }

  /** 세션 닫기 */
  async close(sessionId: string): Promise<void> {
    const s = this.need(sessionId);
    s.closing = true;
    const client = s.client;
    if (client?.alive) {
      if (s.caps.close) await client.request("session/close", { sessionId: s.acpId }, 5000).catch(() => undefined);
      client.kill();
    }
    for (const [reqId, p] of s.perms) {
      p.resolve({ outcome: "cancelled" });
      this.d.send({ t: "acp.perm.closed", reqId, reason: "ended" });
    }
    s.perms.clear();
    s.client = null;
    s.turnStartedAt = null;
    this.setState(s, "ended");
    this.save();
    this.flush();
    this.log(`ACP 세션 닫음 ${s.id.slice(0, 8)}`);
  }

  /** relay 를 끌 때 — 에이전트에서 손만 뗀다. 다음 relay 가 잇는다 */
  stopAll(): void {
    clearTimeout(this.timer);
    clearTimeout(this.syncTimer);
    for (const s of this.sessions.values()) {
      s.closing = true;
      s.client?.detach();
    }
  }

  /** 시험·기록용 */
  list(): AcpSessionInfo[] {
    return [...this.sessions.values()].map((s) => this.info(s));
  }
}
