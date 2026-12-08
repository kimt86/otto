// Aside 마스터(12-03 셋째 판 — 사용자 요청 「내가 명령한 작업을 알아서 각 프로필의 aside 에게 나눠서 명령」). 대화창 하나.
// 머리는 언제나 OpenRouter(사용자: 「항상 오픈라우터 api」). 키는 Aside 메뉴 전용 Keychain 항목 otto-aside-openrouter(OTTO 비서의 otto-openrouter 는 안 씀).
// 키 값은 응답·로그·DB·감사 로그에 싣지 않는다.
//
// 한 차례: 사용자 말 → OpenRouter chat/completions(도구 호출) → 도구(assign · follow_up · chat_status)를 TaskService 로 → 다시 모델 … (최대 MAX_STEPS).
// 맡긴 대화(source master)가 끝나면 모아 두었다가, 마스터가 맡긴 것 중 하는 중이 하나도 없을 때 「[자동 알림] 결과」로 한 차례 더 불러 보고하게 한다.
// 사용자 말 없이 이어지는 자동 차례는 AUTO_MAX 번까지(돌고 도는 것 막기).
// 시스템 글(12-03 사용자 「다 지우고 … 도구만 쥐어주고 그 도구 설명만 해」): 도구 설명과 프로필 목록만. 역할·일하는 법·지킬 것 규칙은 넣지 않는다.
// 코드 상한(MAX_STEPS · MAX_ASSIGN · AUTO_MAX)은 그대로.
import type { DatabaseSync } from "node:sqlite";
import type { AsideProfile } from "./aside-cli.ts";
import { TaskError, type AsideChat, type TaskService } from "./service.ts";

export const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";
export const MODEL_RE = /^[a-z0-9][a-z0-9._-]{0,63}\/[a-z0-9][a-z0-9._:-]{0,95}$/i;
/** 한 차례 안 모델 부르기 상한 */
export const MAX_STEPS = 8;
/** 한 차례에 새로 맡기는 상한 */
export const MAX_ASSIGN = 6;
/** 사용자 말 없이 이어지는 자동 차례 상한 */
export const AUTO_MAX = 3;
/** 마스터에 넘기는 지난 줄 수 */
const HISTORY = 60;
const ANSWER_MAX = 3000;

/** OpenRouter(OpenAI 꼴) 메시지 */
export interface LlmMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

export interface LlmReply {
  message: LlmMessage;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | undefined;
}

/** 모델 부르기(시험은 가짜로) */
export type Llm = (req: { key: string; model: string; messages: LlmMessage[]; tools: unknown[]; signal: AbortSignal }) => Promise<LlmReply>;

/** 화면에 보일 마스터 한 줄 */
export interface MasterLine {
  id: number;
  role: "me" | "master" | "tool" | "event";
  text: string;
  /** 도구 줄: 무엇을 했는지(맡김 카드) */
  card: { kind: "assign" | "follow_up" | "stop" | "status"; chatId: string | null; profile: string | null; task: string; ok: boolean } | null;
  createdAt: string;
}

export interface MasterDeps {
  db: DatabaseSync;
  tasks: TaskService;
  /** OpenRouter 키(없으면 undefined) */
  getKey: () => Promise<string | undefined>;
  llm?: Llm;
  publish: (type: string, data: unknown) => void;
  audit: (actor: string, action: string, target: string, detail: unknown) => void;
  log?: (m: string) => void;
  now?: () => Date;
  /** 자동 보고를 미루는 시간 */
  reportDelayMs?: number;
}

const TOOLS = [
  {
    type: "function",
    function: {
      name: "assign",
      description: "프로필 하나의 Aside 에 새 세션을 열고 task 를 명령으로 보낸다. 바로 돌아오고 세션은 뒤에서 돈다. 돌려준 chat_id 로 그 세션을 가리킨다. 이 도구로 연 세션이 모두 끝나면 결과가 [자동 알림] 메시지로 온다.",
      parameters: {
        type: "object",
        properties: {
          profile: { type: "string", description: "프로필 아이디(시스템 글의 프로필 목록 중 하나)" },
          task: { type: "string", description: "그 세션에 보낼 명령" },
        },
        required: ["profile", "task"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "follow_up",
      description: "끝난 세션에 이어서 명령을 보낸다(같은 프로필·같은 세션).",
      parameters: { type: "object", properties: { chat_id: { type: "string" }, text: { type: "string" } }, required: ["chat_id", "text"] },
    },
  },
  {
    type: "function",
    function: {
      name: "chat_status",
      description: "세션들의 상태(하는 중·끝남·실패 등)와 마지막 답을 본다. chat_ids 를 비우면 assign 으로 연 최근 하루 세션 전부.",
      parameters: { type: "object", properties: { chat_ids: { type: "array", items: { type: "string" } } } },
    },
  },
];

/** 프로필 아이디: 구글 계정 이메일 @ 앞(웹 profileName 과 같은 규칙), 없으면 Aside 이름 괄호 속, 그것도 없으면 계정 값 */
export function profileId(p: AsideProfile): string {
  return p.email?.split("@")[0]?.trim() || p.label.match(/\(([^()]+)\)\s*$/)?.[1]?.trim() || p.account;
}

/** 프로필 고르기: 아이디(대소문자 무시) 또는 account 값. 아이디가 겹치면 첫 열린 것 */
export function findProfile(list: AsideProfile[], want: string): AsideProfile | null {
  const w = want.trim().replace(/^@/, "").toLowerCase();
  const hits = list.filter((p) => p.account === want.trim() || profileId(p).toLowerCase() === w || (p.email ?? "").toLowerCase() === w);
  return hits.find((p) => p.connected) ?? hits[0] ?? null;
}

export function systemPrompt(profiles: AsideProfile[], running: Map<string, number>): string {
  const lines = profiles.map((p) => `- ${profileId(p)}${p.connected ? "" : " (닫힘 — assign 불가)"}${running.get(p.account) ? `, 하는 중인 세션 ${running.get(p.account)}개` : ""}`);
  return [
    "도구:",
    "- assign(profile, task): 프로필 하나의 Aside 에 새 세션을 열고 task 를 명령으로 보낸다. 바로 돌아오고 세션은 뒤에서 돈다. 돌려준 chat_id 로 그 세션을 가리킨다. 이 도구로 연 세션이 모두 끝나면 결과가 [자동 알림] 메시지로 온다.",
    "- follow_up(chat_id, text): 끝난 세션에 이어서 명령을 보낸다(같은 프로필·같은 세션).",
    "- chat_status(chat_ids?): 세션들의 상태(하는 중·끝남·실패 등)와 마지막 답을 본다. 비우면 assign 으로 연 최근 하루 세션 전부.",
    "",
    "프로필(assign 의 profile 값):",
    ...lines,
  ].join("\n");
}

/** OpenRouter chat/completions */
export const openRouterLlm: Llm = async ({ key, model, messages, tools, signal }) => {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json", "x-title": "OTTO Aside master" },
    body: JSON.stringify({ model, messages, tools, tool_choice: "auto", max_tokens: 4000 }),
    signal,
  });
  const text = await res.text();
  let j: { choices?: { message?: LlmMessage }[]; usage?: LlmReply["usage"]; error?: { message?: string } } | null = null;
  try {
    j = JSON.parse(text);
  } catch {
    /* 아래에서 */
  }
  if (!res.ok || !j?.choices?.[0]?.message) {
    const why = j?.error?.message ?? text.slice(0, 200);
    throw new Error(`OpenRouter ${res.status}: ${why.replace(/sk-or-[A-Za-z0-9_-]+/g, "[키 가림]")}`);
  }
  return { message: j.choices[0].message, usage: j.usage };
};

type Row = Record<string, unknown>;
/** 목록 한 줄용: 마크다운 기호를 빼고 한 줄로 */
export const plain = (md: string) =>
  md
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:[-*+]|\d+\.|#{1,6}|>)\s+/gm, "")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class MasterService {
  private readonly db: DatabaseSync;
  private readonly tasks: TaskService;
  private readonly d: Required<Omit<MasterDeps, "db" | "tasks">>;
  private abort: AbortController | null = null;
  private turnP: Promise<void> | null = null;
  /** 끝났는데 아직 보고하지 않은 맡긴 대화 */
  private readonly pending = new Set<string>();
  private autoRun = 0;
  private reportTimer: NodeJS.Timeout | null = null;
  private closed = false;

  constructor(deps: MasterDeps) {
    this.db = deps.db;
    this.tasks = deps.tasks;
    this.d = {
      getKey: deps.getKey,
      llm: deps.llm ?? openRouterLlm,
      publish: deps.publish,
      audit: deps.audit,
      log: deps.log ?? (() => {}),
      now: deps.now ?? (() => new Date()),
      reportDelayMs: deps.reportDelayMs ?? 3000,
    };
    this.tasks.onChatFinished((c) => this.childFinished(c));
  }

  get running(): boolean {
    return this.turnP !== null;
  }

  model(): string {
    const r = this.db.prepare("SELECT value FROM aside_kv WHERE key = 'master.model'").get() as { value: string } | undefined;
    return r?.value ?? DEFAULT_MODEL;
  }

  setModel(model: string): void {
    const m = model.trim();
    if (!MODEL_RE.test(m)) throw new TaskError(400, "모델 이름 꼴이 아닙니다 — 예: anthropic/claude-sonnet-5.5");
    this.db.prepare("INSERT INTO aside_kv (key, value) VALUES ('master.model', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(m);
    this.d.audit("me", "aside.master.model", "master", { model: m });
    this.changed();
  }

  async keyReady(): Promise<boolean> {
    return !!(await this.d.getKey().catch(() => undefined));
  }

  private iso(): string {
    return this.d.now().toISOString();
  }

  private changed(): void {
    this.d.publish("tasks.master", { running: this.running });
  }

  private add(role: MasterLine["role"], text: string, data: unknown = null): number {
    const r = this.db
      .prepare("INSERT INTO aside_master_messages (role, text, data, created_at) VALUES (?, ?, ?, ?)")
      .run(role, text, data === null ? null : JSON.stringify(data), this.iso());
    return Number(r.lastInsertRowid);
  }

  /** 화면용 줄(마지막 「새로 시작」 뒤도 앞도 모두 — 새로 시작은 event 줄로 보인다) */
  lines(limit = 300): MasterLine[] {
    const rows = (this.db.prepare("SELECT * FROM (SELECT * FROM aside_master_messages ORDER BY id DESC LIMIT ?) ORDER BY id").all(limit) as Row[]).map((r) => {
      const data = r.data ? (JSON.parse(String(r.data)) as Record<string, unknown>) : null;
      // 도구를 부르는 마스터 줄의 글은 숨긴다 — 맡기기 전에 「맡겼습니다」를 먼저 써서 뒤 보고와 겹친다(12-03 실측, DeepSeek V4.1 Flash). 한 일은 맡김 카드로 보인다
      const calling = r.role === "master" && ((data?.message as LlmMessage | undefined)?.tool_calls?.length ?? 0) > 0;
      return {
        id: Number(r.id),
        role: r.role as MasterLine["role"],
        text: calling ? "" : String(r.text),
        card: (data?.card as MasterLine["card"]) ?? null,
        createdAt: String(r.created_at),
      };
    });
    // 글 없는 마스터 줄(도구만 부른 것 · 도구를 부르며 쓴 글)은 화면에서 뺀다
    return rows.filter((l) => l.role !== "master" || l.text.trim());
  }

  /** 목록 머리용: 하는 중 · 마지막 마스터 글 */
  summary(): { running: boolean; last: string | null; at: string | null } {
    const r = this.db.prepare("SELECT text, created_at FROM aside_master_messages WHERE role IN ('master', 'me') AND text != '' AND (data IS NULL OR data NOT LIKE '%\"tool_calls\"%') ORDER BY id DESC LIMIT 1").get() as
      | { text: string; created_at: string }
      | undefined;
    return { running: this.running, last: r ? plain(r.text).slice(0, 120) : null, at: r?.created_at ?? null };
  }

  /** 사용자 말 */
  say(text: string): void {
    const t = text.trim();
    if (!t) throw new TaskError(400, "말이 비었습니다");
    if (this.closed) throw new TaskError(409, "마스터를 쓸 수 없습니다");
    if (this.running) throw new TaskError(409, "마스터가 아직 생각하는 중입니다 — 끝나면 보내거나 멈추세요");
    this.add("me", t);
    this.autoRun = 0;
    this.d.audit("me", "aside.master.say", "master", { chars: t.length });
    this.start();
  }

  /** 새로 시작: 앞 대화를 모델에 넘기지 않는다(화면엔 남음) */
  reset(): void {
    if (this.running) throw new TaskError(409, "마스터가 생각하는 중입니다 — 멈춘 뒤에");
    this.add("event", "새로 시작", { reset: true });
    this.pending.clear();
    this.changed();
  }

  stop(): void {
    this.abort?.abort();
  }

  private start(): void {
    this.turnP = this.turn().finally(() => {
      this.turnP = null;
      this.abort = null;
      this.changed();
      this.maybeReport();
    });
    this.changed();
  }

  /** 모델에 넘길 지난 줄(마지막 새로 시작 뒤, 최근 HISTORY 줄, 짝 없는 도구 줄은 뺌) */
  private history(): LlmMessage[] {
    const last = this.db.prepare("SELECT MAX(id) AS id FROM aside_master_messages WHERE role = 'event' AND data LIKE '%\"reset\":true%'").get() as { id: number | null };
    const rows = (
      this.db.prepare("SELECT * FROM (SELECT * FROM aside_master_messages WHERE id > ? ORDER BY id DESC LIMIT ?) ORDER BY id").all(last.id ?? 0, HISTORY) as Row[]
    ).map((r) => ({ role: String(r.role), text: String(r.text), data: r.data ? (JSON.parse(String(r.data)) as Record<string, unknown>) : null }));
    const out: LlmMessage[] = [];
    const callIds = new Set<string>();
    for (const r of rows) {
      if (r.role === "me") out.push({ role: "user", content: r.text });
      else if (r.role === "event") {
        // 자동 알림만 모델에 간다(멈춤·새로 시작 표시는 화면용)
        if (typeof r.data?.prompt === "string") out.push({ role: "user", content: r.data.prompt });
      } else if (r.role === "master") {
        const m = (r.data?.message as LlmMessage | undefined) ?? { role: "assistant", content: r.text };
        for (const c of m.tool_calls ?? []) callIds.add(c.id);
        out.push({ role: "assistant", content: m.content ?? "", ...(m.tool_calls?.length ? { tool_calls: m.tool_calls } : {}) });
      } else if (r.role === "tool") {
        const id = String(r.data?.toolCallId ?? "");
        if (callIds.has(id)) out.push({ role: "tool", tool_call_id: id, content: String(r.data?.result ?? r.text) });
      }
    }
    // 앞이 잘려 짝 없는 assistant(tool_calls 뒤 도구 결과가 모자람)는 tool_calls 를 지운다
    for (let i = 0; i < out.length; i++) {
      const m = out[i]!;
      if (m.role !== "assistant" || !m.tool_calls) continue;
      const got = new Set(out.slice(i + 1).filter((x) => x.role === "tool").map((x) => x.tool_call_id));
      if (m.tool_calls.some((c) => !got.has(c.id))) delete m.tool_calls;
    }
    while (out[0]?.role === "tool") out.shift();
    return out;
  }

  private async turn(): Promise<void> {
    const ac = new AbortController();
    this.abort = ac;
    const key = await this.d.getKey().catch(() => undefined);
    if (!key) {
      this.add("master", "OpenRouter 키가 없습니다. 맥서버 Keychain 에 otto-aside-openrouter 항목을 넣어 주세요.");
      return;
    }
    const model = this.model();
    let assigned = 0;
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const prof = await this.tasks.profiles().catch(() => null);
        const running = new Map<string, number>();
        for (const c of this.tasks.listChats(500).filter((x) => x.status === "running")) if (c.account) running.set(c.account, (running.get(c.account) ?? 0) + 1);
        const messages: LlmMessage[] = [{ role: "system", content: systemPrompt(prof?.profiles ?? [], running) }, ...this.history()];
        const t0 = Date.now();
        const r = await this.d.llm({ key, model, messages, tools: TOOLS, signal: ac.signal });
        this.d.audit("master", "aside.master.llm", "master", { model, ms: Date.now() - t0, in: r.usage?.prompt_tokens ?? null, out: r.usage?.completion_tokens ?? null });
        const m = r.message;
        const calls = (m.tool_calls ?? []).filter((c) => c?.type === "function" && c.function?.name);
        this.add("master", (m.content ?? "").trim(), { message: { role: "assistant", content: m.content ?? "", ...(calls.length ? { tool_calls: calls } : {}) } });
        this.changed();
        if (!calls.length) return;
        for (const c of calls) {
          if (ac.signal.aborted) break;
          let args: Record<string, unknown> = {};
          try {
            args = JSON.parse(c.function.arguments || "{}") as Record<string, unknown>;
          } catch {
            /* 빈 인자로 — 도구가 까닭을 돌려준다 */
          }
          const out = await this.tool(c.function.name, args, prof?.profiles ?? [], { left: () => assigned < MAX_ASSIGN, use: () => void assigned++ });
          this.add("tool", out.text, { toolCallId: c.id, result: JSON.stringify(out.result), card: out.card });
          this.changed();
        }
        if (ac.signal.aborted) break;
      }
      if (ac.signal.aborted) this.add("event", "멈췄습니다");
      else this.add("master", `한 번에 ${MAX_STEPS}단계를 넘겨 여기서 멈춥니다. 이어서 시키면 계속합니다.`);
    } catch (e) {
      if (ac.signal.aborted) this.add("event", "멈췄습니다");
      else {
        this.d.log(`마스터 실패: ${msg(e)}`);
        this.add("master", `마스터가 답하지 못했습니다: ${msg(e).slice(0, 300)}`);
      }
    }
  }

  private async tool(
    name: string,
    a: Record<string, unknown>,
    profiles: AsideProfile[],
    budget: { left: () => boolean; use: () => void },
  ): Promise<{ text: string; result: unknown; card: MasterLine["card"] }> {
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const fail = (kind: NonNullable<MasterLine["card"]>["kind"], why: string, task = "", profile: string | null = null, chatId: string | null = null) => ({
      text: why,
      result: { ok: false, error: why },
      card: { kind, chatId, profile, task, ok: false },
    });
    try {
      if (name === "assign") {
        const task = str(a.task).trim();
        const p = findProfile(profiles, str(a.profile));
        if (!task) return fail("assign", "할 일이 비었습니다");
        if (!p) return fail("assign", `모르는 프로필: ${str(a.profile)}`, task);
        if (!budget.left()) return fail("assign", `한 번에 ${MAX_ASSIGN}개까지만 맡깁니다`, task, profileId(p));
        const c = this.tasks.start(task, p.account, { source: "master" });
        budget.use();
        return { text: `${profileId(p)} 에게 맡김`, result: { ok: true, chat_id: c.id, profile: profileId(p) }, card: { kind: "assign", chatId: c.id, profile: profileId(p), task, ok: true } };
      }
      if (name === "follow_up") {
        const id = str(a.chat_id);
        const text = str(a.text).trim();
        const c = this.tasks.chat(id);
        const pid = c ? this.pid(profiles, c) : null;
        if (!c) return fail("follow_up", "대화를 찾을 수 없습니다", text);
        if (!budget.left()) return fail("follow_up", `한 번에 ${MAX_ASSIGN}개까지만 맡깁니다`, text, pid, id);
        this.tasks.say(id, text, { actor: "master" });
        budget.use();
        return { text: `${pid ?? "?"} 에게 이어 말함`, result: { ok: true, chat_id: id }, card: { kind: "follow_up", chatId: id, profile: pid, task: text, ok: true } };
      }
      if (name === "chat_status") {
        const ids = Array.isArray(a.chat_ids) ? (a.chat_ids as unknown[]).filter((x): x is string => typeof x === "string") : [];
        const since = new Date(this.d.now().getTime() - 24 * 3600_000).toISOString();
        const chats = ids.length ? ids.map((x) => this.tasks.chat(x)).filter((x): x is AsideChat => !!x) : this.tasks.listChats(500).filter((c) => c.source === "master" && c.updatedAt >= since);
        const result = chats.map((c) => this.report(profiles, c));
        return { text: `상태 ${result.length}개 봄`, result, card: null };
      }
      return { text: `모르는 도구: ${name}`, result: { ok: false, error: `모르는 도구: ${name}` }, card: null };
    } catch (e) {
      const why = e instanceof TaskError ? e.message : `실패: ${msg(e)}`;
      return fail(name === "follow_up" ? "follow_up" : "assign", why, str(a.task) || str(a.text));
    }
  }

  private pid(profiles: AsideProfile[], c: AsideChat): string | null {
    const p = profiles.find((x) => x.account === c.account);
    return p ? profileId(p) : null;
  }

  private report(profiles: AsideProfile[], c: AsideChat) {
    const last = this.tasks
      .messages(c.id)
      .filter((m) => m.role === "aside")
      .at(-1);
    return {
      chat_id: c.id,
      profile: this.pid(profiles, c),
      title: c.title,
      status: c.status,
      answer: last?.kind === "answer" ? last.text.slice(0, ANSWER_MAX) : null,
      error: c.error,
      progress: c.progress,
    };
  }

  // ── 자동 보고 ──

  private childFinished(c: AsideChat): void {
    if (c.source !== "master" || this.closed) return;
    this.pending.add(c.id);
    this.maybeReport();
  }

  /** 마스터가 맡긴 것 중 하는 중이 없고 마스터도 쉬고 있으면 모아서 한 번 보고 */
  private maybeReport(): void {
    if (this.closed || this.running || this.pending.size === 0) return;
    if (this.tasks.listChats(500).some((c) => c.source === "master" && c.status === "running")) return;
    if (this.autoRun >= AUTO_MAX) return;
    if (this.reportTimer) clearTimeout(this.reportTimer);
    this.reportTimer = setTimeout(() => {
      this.reportTimer = null;
      if (this.running || this.pending.size === 0 || this.closed) return;
      void this.tasks
        .profiles()
        .catch(() => null)
        .then((prof) => {
          if (this.running || this.pending.size === 0 || this.closed) return;
          const ids = [...this.pending];
          this.pending.clear();
          const rows = ids
            .map((id) => this.tasks.chat(id))
            .filter((x): x is AsideChat => !!x)
            .map((c) => this.report(prof?.profiles ?? [], c));
          this.add("event", `맡긴 일 ${rows.length}개가 끝나 결과를 모읍니다`, {
            results: rows.length,
            prompt: `[자동 알림] 맡긴 일 ${rows.length}개가 끝났습니다.\n${JSON.stringify(rows)}`,
          });
          this.autoRun++;
          this.start();
        });
    }, this.d.reportDelayMs);
    this.reportTimer.unref?.();
  }

  close(): void {
    this.closed = true;
    this.abort?.abort();
    if (this.reportTimer) clearTimeout(this.reportTimer);
  }
}
