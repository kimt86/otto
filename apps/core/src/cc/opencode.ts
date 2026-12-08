// opencode 로 이어 하기(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md — 계약 OcState·권한 카드·DB v21).
// 이 맥의 Claude Code 세션 화면에서 opencode 모드를 켜고 첫 명령을 보내면: 그 세션 기록(마지막 압축 뒤)을 넘길 글로 만들어(opencode-handoff.ts)
// opencode serve(이 맥 하나, 127.0.0.1)에 새 세션(그 작업 폴더·설정 모델·안전 권한)을 만들고 synthetic 으로 넣은 뒤 명령을 보낸다.
// 다음 명령은 같은 opencode 세션으로(다시 옮기지 않음). 원래 Claude Code 세션에는 아무것도 보내지 않는다.
// 권한: 읽기 밖의 도구는 opencode 가 묻고(permission 요청) core 가 1.5초마다 살펴 승인 카드(cc.opencode_permission)로 올린다 —
// 허용 → reply once, 거절·기한 지남·모드 끄기 → reply reject. 바뀌면 bus cc.opencode_updated {host, sessionId}(웹이 GET 다시).
// opencode HTTP 는 2.2.5 실측(서버 스스로 「Experimental」 — 판이 바뀌면 깨질 수 있다). 서버 암호·OpenRouter 키는 응답·로그·DB 에 싣지 않는다.
import { readFileSync } from "node:fs";
import { redactSecrets } from "@otto/shared";
import type { ApprovalService } from "../approvals/service.ts";
import type { Approval, CcOpencode, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { ACTION_OC_PERMISSION, type CcService } from "./service.ts";
import { findTranscriptOrNull, handoffText, modelRef, readTurns, SAFE_PERMISSIONS } from "./opencode-handoff.ts";

/** opencode 권한 카드 행동 — 정책 auto 없음(hidden: policy.yaml 로 자동 허용 못 함, proposePending 으로만). 값은 service.ts(relay 끊김·재시작에 안 닫음) */
export { ACTION_OC_PERMISSION };
/** OcState 에 싣는 메시지 수(최근 것) */
export const OC_MESSAGES_MAX = 200;
/** 권한 요청·상태 살피기 간격 — 답이 끝난 뒤 5초 안에 화면에 뜨게(기준 O2) */
export const OC_POLL_MS = 1500;
/** 일하지 않는 opencode 세션은 이 횟수마다 한 번만 살핀다(바깥에서 바뀐 것) */
const SLOW_EVERY = 20;
/** 명령을 보낸 뒤 이 시간은 일하는 중이 아니어도 빠르게 살핀다(일 시작이 늦게 보일 수 있음) */
const HOT_MS = 15_000;
/** 권한 카드 기다림 — Claude Code 권한·질문 카드와 같게 7일(10-28 사용자 결정) */
export const OC_PERMISSION_TTL_MS = 7 * 24 * 3600_000;
/** opencode 서버 한 번 부르기 기다림 */
const CALL_TIMEOUT_MS = 10_000;
const MASK = "[가림]";

export interface OcTool {
  name: string;
  /** 명령·경로 한 줄(비밀값 가림, 200자) */
  line: string;
  status: "running" | "completed" | "error";
}
export interface OcMessage {
  id: string;
  role: "handoff" | "user" | "assistant";
  /** ISO */
  at: string;
  /** handoff 는 앞 300자, assistant 는 답 글(reasoning 제외) */
  text: string;
  tools?: OcTool[];
  cost?: number;
  /** assistant 답이 끝났나 */
  done?: boolean;
}
export interface OcState {
  /** 이 세션에 쓸 수 있나(core 설정·기록 파일) */
  available: boolean;
  reason?: string;
  on: boolean;
  model: string;
  ocSessionId: string | null;
  /** ready = 켰고 쉬는 중 */
  status: "off" | "ready" | "busy" | "permission" | "error";
  error?: string;
  /** 누적 $ */
  cost: number;
  handoff?: { turns: number; chars: number; at: string };
  /** 오래된 것부터, 최근 200개까지 */
  messages: OcMessage[];
}

/** 승인 카드 payload(웹은 host·sessionId 로 세션 대화창 카드 칸에 보인다) */
export interface OcPermissionPayload {
  host: string;
  sessionId: string;
  ocSessionId: string;
  permId: string;
  /** opencode 도구 이름(shell·edit·write …) */
  toolName: string;
  resources: string[];
  cwd: string | null;
}

export type OcResult<T = object> = ({ ok: true } & T) | { ok: false; error: string };
export type OcFetch = (url: string, init: RequestInit) => Promise<Response>;
export type OcActor = "me" | "core";

/** opencode 서버를 부르다 난 문제 — message 는 화면에 그대로 보일 한국어 한 줄 */
export class OcCallError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null = null) {
    super(message);
    this.status = status;
  }
}

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === "string" ? x : undefined);
const num = (x: unknown): number | undefined => (typeof x === "number" && Number.isFinite(x) ? x : undefined);
const oneLine = (s: string, n: number): string => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const iso = (ms: unknown): string => {
  const n = num(ms);
  return new Date(n ?? Date.now()).toISOString();
};
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** assistant·idle 의 오류 칸 → 한국어 한 줄. aborted(거절·멈춤)는 오류가 아니라 null */
export function modelErrorLine(e: unknown, model: string): string | null {
  if (!isObj(e)) return null;
  const type = str(e.type) ?? "";
  const message = str(e.message) ?? "";
  if (type === "aborted") return null;
  // 11-04 실측: 키가 없을 때도, 모델 이름이 틀렸을 때도 provider.no-route 「Model unavailable: …」 — 둘을 가르지 못한다
  if (type === "provider.no-route") return `모델을 쓸 수 없습니다${model ? `(${model})` : ""} — OpenRouter 키가 없거나 모델 이름이 틀렸습니다`;
  // 11-04 실측: 틀린 키는 provider.auth status 401 「User not found.」
  if (type === "provider.auth") return `OpenRouter 가 키를 받지 않습니다(${num(e.status) ?? "401"}) — 키체인 otto-openrouter 를 확인하세요`;
  return oneLine(`모델 오류${type ? `(${type})` : ""}: ${message || "까닭 없음"}`, 200);
}

const TOOL_KEYS = ["command", "path", "filePath", "file_path", "pattern", "url", "query", "description", "prompt"] as const;
function toolLine(input: unknown): string {
  if (typeof input === "string") return input;
  if (!isObj(input)) return "";
  for (const k of TOOL_KEYS) {
    const v = str(input[k]);
    if (v) return v;
  }
  return JSON.stringify(input);
}
function toolStatus(s: unknown): OcTool["status"] {
  const v = isObj(s) ? str(s.status) : undefined;
  return v === "completed" ? "completed" : v === "error" ? "error" : "running";
}

/** opencode 메시지(오래된 것부터) → OcMessage. synthetic 중 넘길 글만 handoff, idle·shell·system 등은 뺀다 */
export function toOcMessages(data: readonly unknown[], scrub: (s: string) => string, model = ""): OcMessage[] {
  const out: OcMessage[] = [];
  for (const m of data) {
    if (!isObj(m)) continue;
    const id = str(m.id) ?? "";
    const time = isObj(m.time) ? m.time : {};
    const at = iso(time.created);
    if (m.type === "synthetic") {
      if (isObj(m.metadata) && m.metadata.kind === HANDOFF_KIND) out.push({ id, role: "handoff", at, text: scrub(cut(str(m.text) ?? "", 300)) });
    } else if (m.type === "user") {
      out.push({ id, role: "user", at, text: scrub(str(m.text) ?? "") });
    } else if (m.type === "assistant") {
      const content = Array.isArray(m.content) ? (m.content as unknown[]) : [];
      const texts: string[] = [];
      const tools: OcTool[] = [];
      for (const c of content) {
        if (!isObj(c)) continue;
        if (c.type === "text" && str(c.text)?.trim()) texts.push(str(c.text)!.trim());
        else if (c.type === "tool") {
          const st = isObj(c.state) ? c.state : {};
          tools.push({ name: str(c.name) ?? "?", line: oneLine(scrub(toolLine(st.input)), 200), status: toolStatus(st) });
        }
      }
      let text = texts.join("\n\n");
      const err = modelErrorLine(m.error, model);
      if (!text && err) text = `(오류) ${err}`;
      const cost = num(m.cost);
      out.push({ id, role: "assistant", at, text: scrub(text), ...(tools.length ? { tools } : {}), ...(cost !== undefined ? { cost } : {}), done: num(time.completed) !== undefined });
    }
  }
  return out;
}

/** 넘길 글 synthetic 의 metadata.kind */
export const HANDOFF_KIND = "claude-code-handoff";

interface Watch {
  host: string;
  sessionId: string;
  ocSessionId: string;
  hotUntil: number;
  sig: string;
}

export interface OpencodeDeps {
  repo: Repo;
  bus: EventBus;
  approvals: ApprovalService;
  cc: Pick<CcService, "session" | "displayName">;
  /** opencode serve 주소(http://127.0.0.1:4096). null 이면 기능 꺼짐(OTTO_OPENCODE_URL=off) */
  url: string | null;
  /** 서버 암호(사용자 opencode). 없으면 null — 부를 때마다 묻는다(키체인을 나중에 채워도 됨) */
  password: () => string | null;
  /** 새로 켤 때의 모델(provider/model) */
  model: string;
  /** Claude Code 기록 폴더(~/.claude/projects) */
  projectsRoot: string;
  fetchImpl?: OcFetch;
  /** 살피기 간격. 0 이면 타이머 없음(시험은 tick() 을 직접) */
  pollMs?: number;
}

export class OpencodeService {
  private readonly repo: Repo;
  private readonly bus: EventBus;
  private readonly approvals: ApprovalService;
  private readonly cc: OpencodeDeps["cc"];
  private readonly url: string | null;
  private readonly password: () => string | null;
  private readonly model: string;
  private readonly projectsRoot: string;
  private readonly fetchImpl: OcFetch;
  private readonly pollMs: number;
  private readonly watches = new Map<string, Watch>();
  /** 세션마다 보내기를 줄 세운다(첫 명령이 겹쳐 opencode 세션이 둘 생기지 않게) */
  private readonly locks = new Map<string, Promise<unknown>>();
  /** reject 를 이미 보낸 권한 요청 */
  private readonly rejected = new Set<string>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private ticking = false;
  private tickN = 0;

  constructor(deps: OpencodeDeps) {
    this.repo = deps.repo;
    this.bus = deps.bus;
    this.approvals = deps.approvals;
    this.cc = deps.cc;
    this.url = deps.url ? deps.url.replace(/\/+$/, "") : null;
    this.password = deps.password;
    this.model = deps.model;
    this.projectsRoot = deps.projectsRoot;
    this.fetchImpl = deps.fetchImpl ?? ((u, i) => fetch(u, i));
    this.pollMs = deps.pollMs ?? OC_POLL_MS;

    this.approvals.register({
      id: ACTION_OC_PERMISSION,
      kind: "write",
      label: "opencode 권한 허용",
      hidden: true,
      execute: async (payload) => {
        const p = payload as OcPermissionPayload;
        const r = await this.reply(p, "once", "허용");
        if (!r.ok) throw new OcCallError(r.error);
        return { text: "opencode 에 허용을 전달했습니다" };
      },
      onDeny: async (a) => {
        await this.reply(a.payload as OcPermissionPayload, "reject", "거절");
      },
    });
  }

  /** 켠 세션(opencode 세션 있는 것) 살피기를 시작 — core 시작 때 */
  start(): void {
    if (!this.url) return;
    for (const r of this.repo.listCcOpencodeEnabled()) if (r.ocSessionId) this.watch(r.host, r.sessionId, r.ocSessionId, false);
    if (this.pollMs > 0 && !this.timer) {
      this.timer = setInterval(() => void this.tick(), this.pollMs);
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** 이 세션의 명령·멈추기를 opencode 로 보낼까(기능이 켜졌고 그 세션이 opencode 모드) */
  enabled(host: string, sessionId: string): boolean {
    return this.url !== null && this.repo.getCcOpencode(host, sessionId)?.enabled === true;
  }

  // ── 상태 ─────────────────────────────

  private availability(sessionId: string, row: CcOpencode | undefined): { available: true } | { available: false; reason: string } {
    if (!this.url) return { available: false, reason: "opencode 기능이 꺼져 있습니다(OTTO_OPENCODE_URL=off)" };
    if (row?.ocSessionId) return { available: true };
    if (findTranscriptOrNull(sessionId, this.projectsRoot) === null) return { available: false, reason: "이 맥의 세션이 아닙니다" };
    return { available: true };
  }

  /** 세션 화면이 읽는 OcState. 켰으면 opencode 서버에서 메시지·상태·권한을 읽는다(실패하면 status error·까닭 한 줄) */
  async state(host: string, sessionId: string): Promise<OcState> {
    const row = this.repo.getCcOpencode(host, sessionId);
    const av = this.availability(sessionId, row);
    const on = av.available && row?.enabled === true;
    const handoffRow = row && row.handoffTurns !== null && row.handoffChars !== null ? { turns: row.handoffTurns, chars: row.handoffChars } : null;
    const base: OcState = {
      available: av.available,
      ...(av.available ? {} : { reason: av.reason }),
      on,
      model: row?.model ?? this.model,
      ocSessionId: row?.ocSessionId ?? null,
      status: "off",
      cost: 0,
      ...(handoffRow ? { handoff: { ...handoffRow, at: row!.updatedAt } } : {}),
      messages: [],
    };
    if (!on) return base;
    try {
      const active = await this.activeIds();
      if (!row!.ocSessionId) return { ...base, status: "ready" };
      const ocId = row!.ocSessionId;
      const [sess, msgs, perms] = await Promise.all([
        this.call("GET", `/api/session/${ocId}`),
        this.call("GET", `/api/session/${ocId}/message?order=desc&limit=${OC_MESSAGES_MAX}`),
        this.permissions(ocId),
      ]);
      const raw = (isObj(msgs) && Array.isArray(msgs.data) ? (msgs.data as unknown[]) : []).slice().reverse();
      const messages = toOcMessages(raw, (s) => this.scrub(s), row!.model);
      const sessCost = isObj(sess) && isObj(sess.data) ? num(sess.data.cost) : undefined;
      const cost = sessCost ?? messages.reduce((n, m) => n + (m.cost ?? 0), 0);
      let handoffAt: string | undefined = messages.find((m) => m.role === "handoff")?.at;
      if (handoffRow && !handoffAt) handoffAt = await this.handoffAt(ocId);
      const failed = lastFailure(raw, row!.model);
      const status: OcState["status"] = perms.length ? "permission" : active.has(ocId) ? "busy" : failed ? "error" : "ready";
      return {
        ...base,
        status,
        ...(status === "error" && failed ? { error: failed } : {}),
        cost,
        ...(handoffRow ? { handoff: { ...handoffRow, at: handoffAt ?? row!.updatedAt } } : {}),
        messages,
      };
    } catch (e) {
      return { ...base, status: "error", error: this.errorLine(e) };
    }
  }

  /** 넘길 글이 들어간 때(메시지 목록 200개 밖으로 밀렸을 때) */
  private async handoffAt(ocId: string): Promise<string | undefined> {
    try {
      const r = await this.call("GET", `/api/session/${ocId}/message?order=asc&limit=1&type=synthetic`);
      const m = isObj(r) && Array.isArray(r.data) ? (r.data as unknown[])[0] : undefined;
      return isObj(m) && isObj(m.time) ? iso(m.time.created) : undefined;
    } catch {
      return undefined;
    }
  }

  // ── 켜기·끄기 ─────────────────────────────

  /** opencode 모드 켜기/끄기. 켜기는 옮기지 않는다(첫 명령 때). 끄면 기다리는 권한 요청을 거절하고 카드를 닫는다. 감사 로그 cc.opencode.on/off */
  async setOn(host: string, sessionId: string, on: boolean, actor: OcActor = "me"): Promise<OcResult<{ state: OcState }>> {
    const before = this.repo.getCcOpencode(host, sessionId);
    if (on) {
      const av = this.availability(sessionId, before);
      if (!av.available) return { ok: false, error: av.reason };
      const row = this.repo.setCcOpencodeEnabled(host, sessionId, true, this.model);
      this.repo.audit(actor, "cc.opencode.on", `${host}/${sessionId}`, { model: row.model, ocSessionId: row.ocSessionId });
      if (row.ocSessionId) this.watch(host, sessionId, row.ocSessionId, true);
    } else if (before) {
      this.repo.setCcOpencodeEnabled(host, sessionId, false, before.model);
      const rejected = await this.rejectPending(host, sessionId, "opencode 모드를 끔");
      this.repo.audit(actor, "cc.opencode.off", `${host}/${sessionId}`, { ocSessionId: before.ocSessionId, rejected });
      this.watches.delete(`${host}/${sessionId}`);
    }
    this.changed(host, sessionId);
    return { ok: true, state: await this.state(host, sessionId) };
  }

  /** 이 세션의 기다리는 opencode 권한 카드를 닫고 reject 를 보낸다 → 거절한 수 */
  private async rejectPending(host: string, sessionId: string, why: string): Promise<number> {
    let n = 0;
    for (const a of this.pendingCards(host, sessionId)) {
      if (!this.approvals.close(a.id, "withdrawn", "core", why)) continue;
      const r = await this.reply(a.payload as OcPermissionPayload, "reject", why);
      if (r.ok) n++;
    }
    return n;
  }

  private pendingCards(host: string, sessionId: string, ocSessionId?: string): Approval[] {
    return this.repo.listPendingCc(host).filter((a) => {
      if (a.action !== ACTION_OC_PERMISSION) return false;
      const p = a.payload as Partial<OcPermissionPayload>;
      return p.sessionId === sessionId && (ocSessionId === undefined || p.ocSessionId === ocSessionId);
    });
  }

  // ── 명령 보내기 ─────────────────────────────

  /**
   * opencode 모드 세션에 명령을 보낸다. opencode 세션이 없으면 만들고(작업 폴더·모델·안전 권한) 넘길 글을 synthetic 으로 넣은 뒤 prompt.
   * 사진·파일은 이번 범위 밖(글만). 감사 로그 cc.opencode.prompt(실패 cc.opencode.prompt_failed), 처음 옮길 때 cc.opencode.handoff.
   */
  sendPrompt(host: string, sessionId: string, text: string, actor: OcActor, attached: { images: number; files: number } = { images: 0, files: 0 }): Promise<OcResult> {
    return this.serial(`${host}/${sessionId}`, () => this.sendPromptNow(host, sessionId, text, actor, attached));
  }

  private async sendPromptNow(host: string, sessionId: string, text: string, actor: OcActor, attached: { images: number; files: number }): Promise<OcResult> {
    const target = `${host}/${sessionId}`;
    const fail = (error: string): OcResult => {
      this.repo.audit(actor, "cc.opencode.prompt_failed", target, { text: cut(text, 500), ...(attached.images ? { images: attached.images } : {}), ...(attached.files ? { files: attached.files } : {}), error });
      return { ok: false, error };
    };
    if (attached.images || attached.files) return fail("opencode 모드에서는 글만 보냅니다");
    if (!text.trim()) return fail("보낼 내용이 없습니다");
    const row = this.repo.getCcOpencode(host, sessionId);
    if (!this.url || !row?.enabled) return fail("opencode 모드가 아닙니다");
    let ocId = row.ocSessionId;
    let handoff: { turns: number; chars: number } | null = null;
    try {
      if (!ocId) {
        const file = findTranscriptOrNull(sessionId, this.projectsRoot);
        if (!file) return fail("이 맥의 세션이 아닙니다");
        const t = readTurns(readFileSync(file, "utf8").split("\n"));
        const s = this.cc.session(host, sessionId);
        const cwd = t.cwd ?? s?.cwd ?? null;
        const label = s ? this.cc.displayName(s) : sessionId.slice(0, 8);
        let model: { providerID: string; id: string };
        try {
          model = modelRef(row.model);
        } catch (e) {
          return fail(e instanceof Error ? e.message : String(e));
        }
        const created = await this.call("POST", "/api/session", {
          title: cut(`${label} 이어서(Claude Code)`, 120),
          model,
          ...(cwd ? { location: { directory: cwd } } : {}),
          metadata: { from: "claude-code", host, claudeSessionId: sessionId },
          permissions: SAFE_PERMISSIONS,
        });
        const id = isObj(created) && isObj(created.data) ? str(created.data.id) : undefined;
        if (!id) return fail("opencode 세션을 만들지 못했습니다(세션 ID 없음)");
        const body = t.turns.length ? handoffText(t, sessionId) : "";
        if (body) await this.call("POST", `/api/session/${id}/synthetic`, { text: body, resume: false, metadata: { kind: HANDOFF_KIND } });
        handoff = { turns: t.turns.length, chars: body.length };
        this.repo.setCcOpencodeSession(host, sessionId, { ocSessionId: id, model: row.model, ...handoff });
        this.repo.audit(actor, "cc.opencode.handoff", target, { ocSessionId: id, model: row.model, cwd, ...handoff });
        ocId = id;
      }
      await this.call("POST", `/api/session/${ocId}/prompt`, { text });
    } catch (e) {
      return fail(this.errorLine(e));
    }
    this.repo.audit(actor, "cc.opencode.prompt", target, { ocSessionId: ocId, text: cut(text, 2000), ...(handoff ? { handoff } : {}) });
    this.watch(host, sessionId, ocId, true);
    this.changed(host, sessionId);
    return { ok: true };
  }

  /** 하던 일 멈추기(opencode interrupt). 감사 로그 cc.opencode.interrupt(실패 cc.opencode.interrupt_failed) */
  async interrupt(host: string, sessionId: string, actor: OcActor): Promise<OcResult> {
    const target = `${host}/${sessionId}`;
    const fail = (error: string): OcResult => {
      this.repo.audit(actor, "cc.opencode.interrupt_failed", target, { error });
      return { ok: false, error };
    };
    const row = this.repo.getCcOpencode(host, sessionId);
    if (!this.url || !row?.enabled) return fail("opencode 모드가 아닙니다");
    if (!row.ocSessionId) return fail("아직 opencode 에 보낸 명령이 없습니다");
    let interrupted: boolean | undefined;
    try {
      const r = await this.call("POST", `/api/session/${row.ocSessionId}/interrupt`, {});
      interrupted = isObj(r) && typeof r.interrupted === "boolean" ? r.interrupted : undefined;
    } catch (e) {
      return fail(this.errorLine(e));
    }
    this.repo.audit(actor, "cc.opencode.interrupt", target, { ocSessionId: row.ocSessionId, ...(interrupted !== undefined ? { interrupted } : {}) });
    this.watch(host, sessionId, row.ocSessionId, true);
    this.changed(host, sessionId);
    return { ok: true };
  }

  // ── 권한 요청 살피기 ─────────────────────────────

  private watch(host: string, sessionId: string, ocSessionId: string, hot: boolean): void {
    const key = `${host}/${sessionId}`;
    const w = this.watches.get(key);
    const hotUntil = hot ? Date.now() + HOT_MS : 0;
    if (w && w.ocSessionId === ocSessionId) w.hotUntil = Math.max(w.hotUntil, hotUntil);
    else this.watches.set(key, { host, sessionId, ocSessionId, hotUntil, sig: "" });
  }

  /** 한 번 살피기: 일하는 중(·막 보냄·카드 기다림)인 opencode 세션의 권한 요청 → 카드, 바뀌면 cc.opencode_updated */
  async tick(): Promise<void> {
    if (this.ticking || !this.url || this.watches.size === 0) return;
    this.ticking = true;
    const n = this.tickN++;
    try {
      let active: Set<string>;
      try {
        active = await this.activeIds();
      } catch (e) {
        const sig = `err:${this.errorLine(e)}`;
        for (const w of this.watches.values()) this.mark(w, sig);
        return;
      }
      const now = Date.now();
      for (const w of [...this.watches.values()]) {
        const busy = active.has(w.ocSessionId);
        const cards = this.pendingCards(w.host, w.sessionId, w.ocSessionId);
        if (!busy && w.hotUntil < now && cards.length === 0 && n % SLOW_EVERY !== 0 && w.sig !== "") continue;
        try {
          const [sess, perms] = await Promise.all([this.call("GET", `/api/session/${w.ocSessionId}`), this.permissions(w.ocSessionId)]);
          const data = isObj(sess) && isObj(sess.data) ? sess.data : {};
          const time = isObj(data.time) ? data.time : {};
          const cwd = isObj(data.location) ? (str(data.location.directory) ?? null) : null;
          await this.handlePermissions(w, perms, cards, cwd);
          this.mark(w, `${busy}|${num(time.updated) ?? ""}|${num(data.cost) ?? ""}|${perms.map((p) => p.id).join(",")}`);
        } catch (e) {
          this.mark(w, `err:${this.errorLine(e)}`);
        }
      }
    } finally {
      this.ticking = false;
    }
  }

  private mark(w: Watch, sig: string): void {
    if (w.sig === sig) return;
    w.sig = sig;
    this.changed(w.host, w.sessionId);
  }

  private async handlePermissions(w: Watch, perms: OcPerm[], cards: Approval[], cwd: string | null): Promise<void> {
    const ids = new Set(perms.map((p) => p.id));
    // opencode 쪽에서 먼저 정해진 것(다른 화면에서 답함) — 카드를 닫는다
    for (const a of cards) {
      const p = a.payload as OcPermissionPayload;
      if (!ids.has(p.permId)) this.approvals.close(a.id, "withdrawn", "core", "opencode 쪽에서 이미 정해짐");
    }
    for (const perm of perms) {
      const card = this.repo.latestApprovalByPermId(ACTION_OC_PERMISSION, perm.id);
      if (!card || (card.status === "approved" && card.execStatus === "failed")) {
        this.propose(w, perm, cwd);
        continue;
      }
      if (this.rejected.has(perm.id)) continue;
      // 기한 지남·닫힘 → 거절. 거절했는데 아직 남음(onDeny 가 못 보냄) → 다시 거절(결정 5초 뒤부터)
      const stale = card.decidedAt !== null && Date.now() - Date.parse(card.decidedAt) > 5_000;
      if (card.status === "expired" || card.status === "withdrawn" || (card.status === "denied" && stale)) {
        await this.reply(card.payload as OcPermissionPayload, "reject", card.status === "expired" ? "기한 지남" : card.status === "denied" ? "거절(다시 보냄)" : "카드 닫힘");
      }
    }
  }

  private propose(w: Watch, perm: OcPerm, cwd: string | null): void {
    const s = this.cc.session(w.host, w.sessionId);
    const label = s ? this.cc.displayName(s) : w.sessionId.slice(0, 8);
    const folder = cwd ?? s?.cwd ?? null;
    const what = perm.resources.join("\n");
    const patch = perm.patch ? ["", "바꿀 내용:", cut(perm.patch, 1500)] : [];
    const payload: OcPermissionPayload = { host: w.host, sessionId: w.sessionId, ocSessionId: w.ocSessionId, permId: perm.id, toolName: perm.action, resources: perm.resources, cwd: folder };
    this.approvals.proposePending(
      {
        source: "cc",
        threadId: null,
        action: ACTION_OC_PERMISSION,
        summary: cut(`opencode 권한 · ${label}: ${perm.action} ${oneLine(perm.resources.join(" "), 200)}`, 120),
        detail: this.scrubPassword(
          [`호스트: ${w.host}`, `세션: ${label}`, `폴더: ${folder ?? "-"}`, `opencode 세션: ${w.ocSessionId}`, `도구: ${perm.action}`, "", what, ...patch].join("\n"),
        ),
        payload,
      },
      OC_PERMISSION_TTL_MS,
      "opencode",
    );
  }

  /** 권한 요청에 답한다. 감사 로그 cc.opencode.permission_reply */
  private async reply(p: OcPermissionPayload, decision: "once" | "reject", why: string): Promise<OcResult> {
    if (decision === "reject") this.rejected.add(p.permId);
    let error: string | undefined;
    try {
      await this.call("POST", `/api/session/${p.ocSessionId}/permission/${p.permId}/reply`, { decision });
    } catch (e) {
      error = this.errorLine(e);
      if (decision === "reject") this.rejected.delete(p.permId);
    }
    this.repo.audit("core", "cc.opencode.permission_reply", `${p.host}/${p.sessionId}`, { ocSessionId: p.ocSessionId, permId: p.permId, tool: p.toolName, decision, why, ...(error ? { error } : {}) });
    const w = this.watches.get(`${p.host}/${p.sessionId}`);
    if (w) w.hotUntil = Math.max(w.hotUntil, Date.now() + HOT_MS);
    this.changed(p.host, p.sessionId);
    return error ? { ok: false, error } : { ok: true };
  }

  // ── opencode 서버 부르기 ─────────────────────────────

  private async activeIds(): Promise<Set<string>> {
    const r = await this.call("GET", "/api/session/active");
    return new Set(isObj(r) && isObj(r.data) ? Object.keys(r.data) : []);
  }

  private async permissions(ocId: string): Promise<OcPerm[]> {
    const r = await this.call("GET", `/api/session/${ocId}/permission`);
    const list = isObj(r) && Array.isArray(r.data) ? (r.data as unknown[]) : [];
    const out: OcPerm[] = [];
    for (const x of list) {
      if (!isObj(x) || !str(x.id)) continue;
      const files = isObj(x.metadata) && Array.isArray(x.metadata.files) ? (x.metadata.files as unknown[]) : [];
      const patch = files.map((f) => (isObj(f) ? (str(f.patch) ?? "") : "")).filter(Boolean).join("\n");
      out.push({
        id: str(x.id)!,
        action: str(x.action) ?? "?",
        resources: Array.isArray(x.resources) ? (x.resources as unknown[]).filter((v): v is string => typeof v === "string") : [],
        ...(patch ? { patch } : {}),
      });
    }
    return out;
  }

  private async call(method: "GET" | "POST", p: string, body?: unknown): Promise<unknown> {
    if (!this.url) throw new OcCallError("opencode 기능이 꺼져 있습니다(OTTO_OPENCODE_URL=off)");
    const pw = this.password();
    if (!pw) throw new OcCallError("opencode 서버 암호가 없습니다(키체인 otto-opencode-server)");
    let r: Response;
    try {
      r = await this.fetchImpl(`${this.url}${p}`, {
        method,
        headers: { authorization: `Basic ${Buffer.from(`opencode:${pw}`).toString("base64")}`, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
      });
    } catch (e) {
      const name = e instanceof Error ? e.name : "";
      if (name === "TimeoutError" || name === "AbortError") throw new OcCallError(`opencode 서버가 답하지 않습니다(${CALL_TIMEOUT_MS / 1000}초)`);
      throw new OcCallError(`opencode 서버가 꺼져 있습니다(${this.where()})`);
    }
    const t = await r.text().catch(() => "");
    if (r.status === 401) throw new OcCallError("opencode 서버 암호가 맞지 않습니다(401)", 401);
    if (!r.ok) {
      let why = "";
      try {
        const j: unknown = JSON.parse(t);
        if (isObj(j)) why = str(j.message) ?? str(j._tag) ?? "";
      } catch {
        why = t;
      }
      throw new OcCallError(oneLine(`opencode 서버 오류 ${r.status}${why ? `: ${this.scrub(why)}` : ""}`, 200), r.status);
    }
    if (!t) return null;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      return null;
    }
  }

  private where(): string {
    try {
      return new URL(this.url ?? "").host;
    } catch {
      return this.url ?? "";
    }
  }

  private errorLine(e: unknown): string {
    return this.scrub(e instanceof OcCallError ? e.message : `opencode 부르기 실패: ${e instanceof Error ? e.message : String(e)}`);
  }

  /** 밖으로 나가는 글: 흔한 비밀값 모양 + 서버 암호 그대로를 가린다 */
  private scrub(s: string): string {
    return this.scrubPassword(redactSecrets(s));
  }

  private scrubPassword(s: string): string {
    const pw = this.password();
    return pw && pw.length >= 6 ? s.split(pw).join(MASK) : s;
  }

  private changed(host: string, sessionId: string): void {
    this.bus.publish("cc.opencode_updated", { host, sessionId });
  }

  private async serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const settled = next.catch(() => undefined);
    this.locks.set(key, settled);
    try {
      return await next;
    } finally {
      if (this.locks.get(key) === settled) this.locks.delete(key);
    }
  }
}

interface OcPerm {
  id: string;
  action: string;
  resources: string[];
  patch?: string;
}

/** 마지막 차례가 실패로 끝났으면 그 까닭 한 줄(그 뒤에 새 명령이 있으면 null). 새것부터 본다 */
function lastFailure(raw: readonly unknown[], model: string): string | null {
  for (let i = raw.length - 1; i >= 0; i--) {
    const m = raw[i];
    if (!isObj(m)) continue;
    if (m.type === "user") return null;
    if (m.type === "idle") return m.outcome === "failed" ? (modelErrorLine(m.error, model) ?? "opencode 가 일을 끝내지 못했습니다") : null;
  }
  return null;
}
