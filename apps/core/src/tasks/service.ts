// 맡긴 일(U34 — 모모 apps/core/src/tasks/service.ts 를 옮김. 모모 첫 판 2026-12-03, 모모 docs/routines/design.md 방향 B): Aside 대화와 저장한 대본.
// OTTO 에서 더한 것(O-19 작업실·프로젝트): 대화마다 프로젝트(aside_chats.project_id — 느슨한 참조, 없으면 「그 밖」).
//   맡길 때 프로젝트를 고르거나(projectId) OTTO 권함(suggest.ts 낱말 겹침)을 화면이 보인다. 대본은 만든 대화의 프로젝트를 따른다.
//   프로젝트 방 띠·보고판 「그 밖」 줄은 byProject·others·othersLine 으로 읽는다.
// 이번 판은 사람이 앱에서 누르는 것만 — 대화 시작·이어 말하기·끼어들기·멈추기·대본 실행. 예약·반복 실행(일정 엔진)·승인 카드·비서 도구는 다음 판.
// 사용자가 직접 누르는 실행이라 승인 카드는 없다(NOTES 10-16). 대신 모든 exec·resume·steer·stop·repl 을 감사 로그에 남긴다 —
// 말·대본 글은 개인정보가 섞일 수 있어 길이만 적는다.
//
// 한 차례 흐름: start/say → (백그라운드) cli.exec/resume 을 waitSec 초만 기다림 → 끝났으면 바로 답, 아니면 pollMs 마다 inspect →
// status 가 running 이 아니면 답·오류를 메시지로. 하는 동안 inspect 의 answer 가 바뀌면 progress(중간 글)로 보인다.
// 바뀔 때마다 이벤트 tasks.updated {chatId, status} · tasks.script_updated {scriptId} 를 낸다(웹이 다시 읽음).
// core 가 다시 켜지면(recover) 하는 중이던 대화는 Aside 세션 id 로 다시 따라가고, 하는 중이던 대본 실행은 실패로 닫는다.
// 프로필(12-03 둘째 판): 대화·대본마다 Aside 계정·프로필(account = u<n>:<프로필 id>)을 적고, 그 대화의 모든 CLI 호출에 넘긴다(세션은 계정마다 따로).
// account 가 빈 옛 줄(첫 판)은 프로필 목록을 처음 읽을 때 그때의 기본 프로필로 채운다(첫 판은 --account 없이 = 기본 계정으로 돌았다).
// 놓친 대화 가져오기(12-03 셋째 판, sync): 열린 프로필마다 `session list --json` 을 읽어 OTTO 에 없는 세션은 대화로 들이고(source aside),
//   있는 세션은 Aside 쪽 updatedAt 이 바뀌었고 기록의 내 말이 OTTO 보다 많을 때(=맥서버에서 직접 이어 말함) 기록 파일로 말을 다시 짓는다.
//   1분마다 + 목록을 읽을 때(15초에 한 번까지) + 「새로 읽기」. 시크릿·일회용(ephemeral) 세션은 들이지 않는다.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { t as tr } from "../i18n.ts";
import { ACCOUNT_RE, type AsideCli, type AsideInspect, type AsideProfiles, type AsideSessionInfo } from "./aside-cli.ts";
import { errandFacts, resultLine, settle, type Errand } from "./errand.ts";
import type { AsideRoutine, RoutineRead } from "./routines.ts";
import { suggestTaskProjects, type TaskProjectPick } from "./suggest.ts";
import { mergeTranscript, readTranscript, type TranscriptMessage } from "./transcript.ts";

export type ChatStatus = "running" | "done" | "failed" | "stopped";
/** otto OTTO 에서 맡김(모모에서 이어받은 줄의 'momo', 마스터를 뺀 O-33 전의 'master' 도 otto 로 읽음) · aside 맥서버 Aside 에서 직접 한 대화(가져옴) */
export type ChatSource = "otto" | "aside";
export type MessageKind = "say" | "steer" | "answer" | "error" | "stopped";

export interface AsideChat {
  id: string;
  asideId: string | null;
  /** Aside 계정·프로필(u<n>:<프로필 id>). null 은 Aside 기본 */
  account: string | null;
  source: ChatSource;
  title: string;
  status: ChatStatus;
  error: string | null;
  /** 하는 중일 때 Aside 의 중간 글(마지막 한 토막) */
  progress: string | null;
  /** 묶인 프로젝트(projects.id — 느슨한 참조). null 은 「그 밖」 */
  projectId: string | null;
  /** 이번 차례를 시작한 때 */
  turnAt: string | null;
  /** 고정한 때(O-45). null 은 고정 안 함 */
  pinnedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 심부름 화면이 보는 루틴(O-45) */
export type RoutineView = Omit<AsideRoutine, "parentSession" | "last"> & { last: { at: string; running: boolean; result: string | null } | null; chatId: string | null };

export interface AsideMessage {
  id: number;
  chatId: string;
  role: "me" | "aside";
  kind: MessageKind;
  text: string;
  createdAt: string;
}

export interface ScriptRun {
  id: number;
  scriptId: number;
  status: "running" | "ok" | "failed";
  output: string;
  error: string | null;
  ms: number | null;
  startedAt: string;
  endedAt: string | null;
}

export interface AsideScript {
  id: number;
  name: string;
  code: string;
  chatId: string | null;
  /** 돌릴 Aside 계정·프로필. null 은 Aside 기본 */
  account: string | null;
  /** 묶인 프로젝트(만든 대화의 것). null 은 「그 밖」 */
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
  lastRun: ScriptRun | null;
}

/** 말 한 번 상한(자) */
export const TEXT_MAX = 8000;
/** 대본 글 상한(자) */
export const CODE_MAX = 100_000;
export const NAME_MAX = 80;

/** API 가 상태 코드와 함께 돌려줄 오류 */
/**
 * Aside 가 세션을 지웠을 때 대화에 남기는 오류(12-04): 「저장 안 함」(ephemeral) 세션은 끝나고 15~20분 뒤 Aside 가 지운다
 * (데몬 로그 「Purged … ephemeral session(s)」). 그 뒤 resume·inspect 는 「Session not found」. 웹은 이 글로 시작하면 입력칸 대신 「새로 맡기기」를 보인다.
 */
export const ASIDE_GONE = "Aside 가 이 세션을 지웠습니다"; // i18n-ignore — 표지 글(DB 에 남고 core·웹이 startsWith 로 맞춰 봄)
const GONE_TEXT = `${ASIDE_GONE}. 이어서 말할 수 없으니 새로 맡겨 주세요.`; // i18n-ignore — 표지 글(DB 에 남고 core·웹이 startsWith 로 맞춰 봄)
export const isSessionGone = (e: string | null | undefined): boolean => !!e && /session not found/i.test(e);

export class TaskError extends Error {
  readonly status: 400 | 404 | 409;
  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.status = status;
  }
}

/** 프로필 목록 캐시 시간 */
const PROFILES_TTL = 60_000;
/** 목록을 읽을 때 가져오기 최소 간격 */
const SYNC_MIN_MS = 15_000;

export interface SyncResult {
  added: number;
  updated: number;
  failed: number;
}

/** 하는 중으로 보는 Aside 세션 상태(그 밖은 차례가 끝난 것) */
const BUSY = new Set(["running", "starting", "queued", "busy", "streaming", "thinking"]);

/** 첫 말 → 대화 제목(Aside 가 제목을 주면 바꾼다) */
export const titleOf = (text: string) => {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 40 ? `${one.slice(0, 39)}…` : one;
};

type Row = Record<string, unknown>;
/** DB source → ChatSource. 모모 이어받은 줄과 v26 기본값은 'momo', O-33 전 마스터가 맡긴 줄은 'master' — 둘 다 otto 로 읽는다(표의 값은 그대로) */
const sourceOf = (v: unknown): ChatSource => (v === "aside" ? v : "otto");
const s = (v: unknown) => (v === null || v === undefined ? null : String(v));

/** 「확인함」 표시 열쇠(aside_kv) */
const seenKey = (chatId: string) => `errand.seen.${chatId}`;
const chatOf = (r: Row): AsideChat => ({
  id: String(r.id),
  asideId: s(r.aside_id),
  account: s(r.account),
  source: sourceOf(r.source),
  title: String(r.title),
  status: r.status as ChatStatus,
  error: s(r.error),
  progress: s(r.progress),
  projectId: s(r.project_id),
  turnAt: s(r.turn_at),
  pinnedAt: s(r.pinned_at),
  createdAt: String(r.created_at),
  updatedAt: String(r.updated_at),
});
const msgOf = (r: Row): AsideMessage => ({
  id: Number(r.id),
  chatId: String(r.chat_id),
  role: r.role as "me" | "aside",
  kind: r.kind as MessageKind,
  text: String(r.text),
  createdAt: String(r.created_at),
});
const runOf = (r: Row): ScriptRun => ({
  id: Number(r.id),
  scriptId: Number(r.script_id),
  status: r.status as ScriptRun["status"],
  output: String(r.output ?? ""),
  error: s(r.error),
  ms: r.ms === null || r.ms === undefined ? null : Number(r.ms),
  startedAt: String(r.started_at),
  endedAt: s(r.ended_at),
});

export interface TaskDeps {
  db: DatabaseSync;
  /** null 이면 Aside 가 없음(목록·대본 보기만 — 실행은 409 와 까닭. 웹은 503 을 「서버에 닿지 않음」으로 읽는다) */
  cli: AsideCli | null;
  /** cli 가 null 일 때 409 에 실을 까닭(기본: 맥서버에 Aside CLI 가 없음). OTTO_BACKGROUND=off 면 뒤 작업이 꺼졌다는 말 */
  unavailable?: string;
  publish: (type: string, data: unknown) => void;
  audit: (actor: string, action: string, target: string, detail: unknown) => void;
  log?: (m: string) => void;
  /** exec/resume 을 기다리는 초(그 뒤는 inspect 로 따라감) */
  waitSec?: number;
  /** inspect 간격 */
  pollMs?: number;
  /** 한 차례 상한 — 넘으면 멈추고 실패 */
  turnMaxMs?: number;
  /** 동시에 하는 중일 수 있는 대화 수 */
  maxRunning?: number;
  /** 동시에 도는 대본 수 */
  maxRepl?: number;
  /** 대본 임시 파일 폴더 */
  tmpDir?: string;
  /** Aside 기록 파일(~/.aside/u/…)을 찾을 집 폴더 */
  home?: string;
  /** Aside 루틴 읽기(O-45, 프로필 목록 → 루틴). 없으면 루틴 없음 — 시험·뒤 작업 끔에서 실제 ~/.aside 를 열지 않는다 */
  readRoutines?: (accounts: string[]) => RoutineRead;
  /** 가져오기 간격(0 이면 저절로 안 함 — 시험) */
  syncEveryMs?: number;
  now?: () => Date;
}

export class TaskService {
  private readonly db: DatabaseSync;
  private readonly cli: AsideCli | null;
  private readonly d: Required<Omit<TaskDeps, "db" | "cli" | "log" | "unavailable">> & { log: (m: string) => void; unavailable: string };
  private readonly timers = new Map<string, NodeJS.Timeout>();
  /** 멈추기를 누른 대화(세션 id 를 아직 모르면 받자마자 멈춘다) */
  private readonly stopWanted = new Set<string>();
  /** exec/resume 을 부르는 중인 대화 */
  private readonly starting = new Set<string>();
  private replRunning = 0;
  private closed = false;
  /** 프로필 목록 캐시(PROFILES_TTL) */
  private prof: { at: number; v: AsideProfiles } | null = null;
  private profLoading: Promise<AsideProfiles> | null = null;
  private syncing: Promise<SyncResult> | null = null;
  /** 켜진 뒤 기록과 한 번 맞춰 본 대화 — 때가 그대로여도 빠진 말이 있으면 되살린다 */
  private readonly compared = new Set<string>();
  /** 기록을 못 읽었다고 이미 남긴 프로필(1분마다 되풀이하지 않게) */
  private readonly transcriptDown = new Set<string>();
  private lastSync = 0;
  private readonly runResults = new Map<string, { updatedAt: number; result: string | null }>();
  private syncTimer: NodeJS.Timeout | null = null;
  private finishedHooks: ((c: AsideChat) => void)[] = [];
  /** 끝나도 심부름 알림을 내지 않을 대화(O-60 — OTTO 가 공유 링크를 읽으려 맡긴 것: 답은 OTTO 대화가 알린다). 메모리에만 */
  private readonly quietChats = new Set<string>();

  constructor(deps: TaskDeps) {
    this.db = deps.db;
    this.cli = deps.cli;
    this.d = {
      publish: deps.publish,
      audit: deps.audit,
      log: deps.log ?? (() => {}),
      unavailable: deps.unavailable ?? tr("coreWork.workTaskUnavailableDefault"),
      waitSec: deps.waitSec ?? 5,
      pollMs: deps.pollMs ?? 3000,
      turnMaxMs: deps.turnMaxMs ?? 30 * 60_000,
      maxRunning: deps.maxRunning ?? 4,
      maxRepl: deps.maxRepl ?? 2,
      tmpDir: deps.tmpDir ?? path.join(os.tmpdir(), "otto-aside"),
      home: deps.home ?? os.homedir(),
      readRoutines: deps.readRoutines ?? (() => ({ routines: [], failed: [] })),
      syncEveryMs: deps.syncEveryMs ?? 60_000,
      now: deps.now ?? (() => new Date()),
    };
  }

  get available(): boolean {
    return this.cli !== null;
  }

  private iso(): string {
    return this.d.now().toISOString();
  }

  // ── 읽기 ─────────────────────────────

  listChats(limit = 200): AsideChat[] {
    return (this.db.prepare("SELECT * FROM aside_chats ORDER BY updated_at DESC LIMIT ?").all(limit) as Row[]).map(chatOf);
  }

  /** 심부름 화면 목록(O-45): 프로필마다 최근 per 개 + 고정·하는 중은 모두 — 바쁜 프로필이 조용한 프로필 것을 밀어내지 않게 */
  homeErrands(per = 100): Errand[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY account ORDER BY updated_at DESC) AS n FROM aside_chats) WHERE n <= ? OR pinned_at IS NOT NULL OR status = 'running' ORDER BY updated_at DESC",
      )
      .all(per) as Row[];
    return this.withFacts(rows.map(chatOf));
  }

  // ── 이름 · 고정(O-45) ─────────────

  /** 이름 바꾸기(OTTO 안에서만 — Aside CLI 에 세션 이름 명령이 없다). 뒤에 Aside 가 제목을 주어도 덮지 않는다 */
  rename(chatId: string, title: string, actor = "me"): Errand {
    if (!this.chat(chatId)) throw new TaskError(404, tr("coreWork.workTaskChatNotFound"));
    const t = title.replace(/\s+/g, " ").trim();
    if (!t) throw new TaskError(400, tr("coreWork.workTaskNameEmpty"));
    if (t.length > NAME_MAX) throw new TaskError(400, tr("coreWork.workTaskNameTooLong", { max: NAME_MAX }));
    // updated_at 은 그대로 — 차례·「확인함」(updatedAt 에 묶임)이 흔들리지 않게
    this.db.prepare("UPDATE aside_chats SET title = ?, title_mine = 1 WHERE id = ?").run(t, chatId);
    this.d.audit(actor, "aside.rename", chatId, { chars: t.length });
    this.changed(chatId);
    return this.errand(chatId)!;
  }

  /** 고정 · 고정 풀기 */
  pin(chatId: string, on: boolean, actor = "me"): Errand {
    const c = this.chat(chatId);
    if (!c) throw new TaskError(404, tr("coreWork.workTaskChatNotFound"));
    if (!!c.pinnedAt !== on) {
      this.db.prepare("UPDATE aside_chats SET pinned_at = ? WHERE id = ?").run(on ? this.iso() : null, chatId);
      this.d.audit(actor, on ? "aside.pin" : "aside.unpin", chatId, {});
      this.changed(chatId);
    }
    return this.errand(chatId)!;
  }

  // ── 루틴(O-45) ─────────────

  /** 프로필마다 만들어 둔 Aside 루틴. chatId 는 루틴을 만든 대화가 OTTO 에 있으면 그 id */
  async routines(): Promise<{ routines: RoutineView[]; failed: string[] }> {
    const cli = this.cli;
    if (!cli || this.closed) return { routines: [], failed: [] };
    const p = await this.profiles();
    const r = this.d.readRoutines(p.profiles.map((x) => x.account));
    const find = this.db.prepare("SELECT id FROM aside_chats WHERE aside_id = ? ORDER BY created_at LIMIT 1");
    const routines = await Promise.all(
      r.routines.map(async ({ parentSession, last, ...x }) => ({
        ...x,
        last: last ? { at: last.at, running: last.running, result: last.running ? null : await this.runResult(cli, last.session, last.updatedAt, x.account) } : null,
        chatId: parentSession ? s((find.get(parentSession) as Row | undefined)?.id) : null,
      })),
    );
    return { failed: r.failed, routines };
  }

  /** 루틴 실행 하나의 결과 한 줄(실패면 까닭). 세션이 바뀌지 않았으면 다시 묻지 않는다. 못 읽으면 null(다음에 다시) */
  private async runResult(cli: AsideCli, session: string, updatedAt: number, account: string): Promise<string | null> {
    const hit = this.runResults.get(session);
    if (hit?.updatedAt === updatedAt) return hit.result;
    try {
      const x = await cli.inspect(session, account);
      const result = resultLine(x.answer) ?? resultLine(x.error);
      this.runResults.set(session, { updatedAt, result });
      return result;
    } catch (e) {
      this.d.log(`루틴 실행 ${session} 결과를 못 읽음: ${msg(e)}`);
      return null;
    }
  }

  // ── 심부름(O-31) ─────────────

  /** 대화에 심부름 사실(묶음 · 까닭 · 물음 줄 · 한 줄 결과)을 붙인다 — 대화마다 마지막 말과 마지막 Aside 답을 한 번에 읽는다 */
  withFacts(chats: AsideChat[]): Errand[] {
    if (!chats.length) return [];
    const ids = chats.map((c) => c.id);
    const marks = ids.map(() => "?").join(",");
    const lastRows = this.db
      .prepare(
        `SELECT m.chat_id, m.role, m.kind FROM aside_messages m JOIN (SELECT chat_id, MAX(id) AS id FROM aside_messages WHERE chat_id IN (${marks}) GROUP BY chat_id) x ON x.id = m.id`,
      )
      .all(...ids) as { chat_id: string; role: string; kind: string }[];
    const ansRows = this.db
      .prepare(
        `SELECT m.chat_id, m.text FROM aside_messages m JOIN (SELECT chat_id, MAX(id) AS id FROM aside_messages WHERE kind = 'answer' AND chat_id IN (${marks}) GROUP BY chat_id) x ON x.id = m.id`,
      )
      .all(...ids) as { chat_id: string; text: string }[];
    const last = new Map(lastRows.map((r) => [r.chat_id, { role: r.role as "me" | "aside", kind: r.kind as MessageKind }]));
    const ans = new Map(ansRows.map((r) => [r.chat_id, String(r.text)]));
    const seenRows = this.db.prepare(`SELECT key, value FROM aside_kv WHERE key IN (${marks})`).all(...ids.map(seenKey)) as { key: string; value: string }[];
    const seen = new Map(seenRows.map((r) => [r.key, r.value]));
    const now = this.d.now().getTime();
    return chats.map((c) => ({ ...c, ...settle(errandFacts(c, last.get(c.id) ?? null, ans.get(c.id) ?? null), { seen: seen.get(seenKey(c.id)) === c.updatedAt, updatedAt: c.updatedAt, now }) }));
  }

  /** 「확인함」: 확인 필요 심부름을 끝남 묶음으로(지금 updatedAt 에 묶음 — 새로 움직이면 다시 확인 필요가 될 수 있다) */
  errandSeen(id: string, actor = "me"): Errand {
    const c = this.chat(id);
    if (!c) throw new TaskError(404, tr("coreWork.workTaskChatNotFound"));
    this.db.prepare("INSERT INTO aside_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(seenKey(id), c.updatedAt);
    this.d.audit(actor, "aside.seen", id, {});
    this.d.publish("tasks.updated", { chatId: id, status: c.status });
    return this.errand(id)!;
  }

  /** 심부름 목록(최근 순) */
  errands(limit = 200): Errand[] {
    return this.withFacts(this.listChats(limit));
  }

  /** 심부름 하나 */
  errand(id: string): Errand | null {
    const c = this.chat(id);
    return c ? this.withFacts([c])[0]! : null;
  }

  /** 심부름 수: 확인 필요 · 하는 중(자리 줄 숫자·목차 단 한 줄) */
  errandCounts(): { check: number; running: number } {
    const recent = this.errands(200);
    return { check: recent.filter((e) => e.state === "check").length, running: recent.filter((e) => e.state === "running").length };
  }

  // ── 프로젝트 묶기(U34, O-19) ─────────────

  /** 프로젝트 방 띠: 그 프로젝트의 맡긴 일(하는 중 먼저, 그다음 최근 순) */
  byProject(projectId: string, limit = 50): AsideChat[] {
    return (
      this.db
        .prepare("SELECT * FROM aside_chats WHERE project_id = ? ORDER BY status = 'running' DESC, updated_at DESC LIMIT ?")
        .all(projectId, limit) as Row[]
    ).map(chatOf);
  }

  /** 「그 밖」: 프로젝트에 묶이지 않은 맡긴 일(하는 중 먼저, 그다음 최근 순). 묶인 프로젝트가 지워졌으면(느슨한 참조) 여기에 든다 */
  others(limit = 50): AsideChat[] {
    return (
      this.db
        .prepare(
          "SELECT c.* FROM aside_chats c LEFT JOIN projects p ON p.id = c.project_id WHERE c.project_id IS NULL OR p.id IS NULL ORDER BY c.status = 'running' DESC, c.updated_at DESC LIMIT ?",
        )
        .all(limit) as Row[]
    ).map(chatOf);
  }

  /**
   * 보고판 「그 밖」 한 줄에 쓸 수: 묶이지 않은 맡긴 일 중 하는 중·실패 수와 최근 것 하나.
   * since(ISO) 를 주면 그 뒤에 움직인 것만 센다(보고판은 24시간).
   */
  othersLine(since?: string): { total: number; running: number; failed: number; latest: AsideChat | null } {
    const list = this.others(500).filter((c) => !since || c.updatedAt >= since || c.status === "running");
    return {
      total: list.length,
      running: list.filter((c) => c.status === "running").length,
      failed: list.filter((c) => c.status === "failed").length,
      latest: list[0] ?? null,
    };
  }

  /** 프로젝트별 하는 중인 맡긴 일 수(보고판 프로젝트 줄 표시) */
  runningByProject(): Map<string, number> {
    const rows = this.db.prepare("SELECT project_id, COUNT(*) AS n FROM aside_chats WHERE status = 'running' AND project_id IS NOT NULL GROUP BY project_id").all() as {
      project_id: string;
      n: number;
    }[];
    return new Map(rows.map((r) => [r.project_id, Number(r.n)]));
  }

  /** OTTO 권함: 맡길 말에 맞는 프로젝트(낱말 겹침, 많은 순 3개) */
  suggestProjects(text: string): TaskProjectPick[] {
    return suggestTaskProjects(this.db, text);
  }

  /** 프로젝트가 있는지(맡기기·옮기기 전 확인) */
  private checkProject(projectId: string | null | undefined): string | null {
    if (projectId === null || projectId === undefined || projectId === "") return null;
    const r = this.db.prepare("SELECT id, archived_at FROM projects WHERE id = ?").get(projectId) as { id: string; archived_at: string | null } | undefined;
    if (!r) throw new TaskError(400, tr("coreWork.workTaskUnknownProject"));
    return r.id;
  }

  /** 대화를 다른 프로젝트로 옮기기(null 은 「그 밖」). 대화에서 만든 대본도 같이 옮긴다 */
  setProject(chatId: string, projectId: string | null, actor = "me"): AsideChat {
    const c = this.chat(chatId);
    if (!c) throw new TaskError(404, tr("coreWork.workTaskChatNotFound"));
    const pid = this.checkProject(projectId);
    this.db.prepare("UPDATE aside_chats SET project_id = ? WHERE id = ?").run(pid, chatId);
    this.db.prepare("UPDATE aside_scripts SET project_id = ? WHERE chat_id = ?").run(pid, chatId);
    this.d.audit(actor, "aside.project", chatId, { projectId: pid, from: c.projectId });
    this.changed(chatId);
    return this.chat(chatId)!;
  }

  chat(id: string): AsideChat | null {
    const r = this.db.prepare("SELECT * FROM aside_chats WHERE id = ?").get(id) as Row | undefined;
    return r ? chatOf(r) : null;
  }

  messages(chatId: string): AsideMessage[] {
    return (this.db.prepare("SELECT * FROM aside_messages WHERE chat_id = ? ORDER BY id").all(chatId) as Row[]).map(msgOf);
  }

  listScripts(): AsideScript[] {
    const rows = this.db.prepare("SELECT * FROM aside_scripts ORDER BY updated_at DESC").all() as Row[];
    return rows.map((r) => this.scriptOf(r));
  }

  script(id: number): AsideScript | null {
    const r = this.db.prepare("SELECT * FROM aside_scripts WHERE id = ?").get(id) as Row | undefined;
    return r ? this.scriptOf(r) : null;
  }

  runs(scriptId: number, limit = 20): ScriptRun[] {
    return (this.db.prepare("SELECT * FROM aside_script_runs WHERE script_id = ? ORDER BY id DESC LIMIT ?").all(scriptId, limit) as Row[]).map(runOf);
  }

  private scriptOf(r: Row): AsideScript {
    const last = this.db.prepare("SELECT * FROM aside_script_runs WHERE script_id = ? ORDER BY id DESC LIMIT 1").get(Number(r.id)) as Row | undefined;
    return {
      id: Number(r.id),
      name: String(r.name),
      code: String(r.code),
      chatId: s(r.chat_id),
      account: s(r.account),
      projectId: s(r.project_id),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      lastRun: last ? runOf(last) : null,
    };
  }

  // ── 프로필 ───────────────────────────

  /** Aside 계정·프로필 목록(1분 캐시, fresh 면 새로). 처음 읽으면 account 가 빈 옛 대화·대본을 기본 프로필로 채운다 */
  async profiles(fresh = false): Promise<AsideProfiles> {
    const cli = this.need();
    if (!fresh && this.prof && this.d.now().getTime() - this.prof.at < PROFILES_TTL) return this.prof.v;
    this.profLoading ??= cli.profiles().finally(() => {
      this.profLoading = null;
    });
    const v = await this.profLoading;
    this.prof = { at: this.d.now().getTime(), v };
    if (v.defaultAccount) {
      const a = this.db.prepare("UPDATE aside_chats SET account = ? WHERE account IS NULL").run(v.defaultAccount).changes;
      const b = this.db.prepare("UPDATE aside_scripts SET account = ? WHERE account IS NULL").run(v.defaultAccount).changes;
      if (a || b) this.d.log(`프로필 없던 대화 ${a}개·대본 ${b}개를 기본 프로필로 채움`);
    }
    return v;
  }

  /** 맡기기 전 프로필 확인: 꼴 · 목록에 있는지 · 열려 있는지 */
  private checkAccount(account: string | null | undefined): string | null {
    if (account === null || account === undefined) return null;
    if (!ACCOUNT_RE.test(account)) throw new TaskError(400, tr("coreWork.workTaskBadProfile"));
    const p = this.prof?.v.profiles.find((x) => x.account === account);
    if (!p) throw new TaskError(400, tr("coreWork.workTaskUnknownProfile"));
    if (!p.connected) throw new TaskError(409, tr("coreWork.workTaskProfileClosed", { label: p.label }));
    return account;
  }

  // ── 대화 ─────────────────────────────

  private need(): AsideCli {
    if (!this.cli || this.closed) throw new TaskError(409, tr("coreWork.workTaskAsideUnavailable", { why: this.d.unavailable }));
    return this.cli;
  }

  private runningCount(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM aside_chats WHERE status = 'running'").get() as { n: number }).n;
  }

  private addMessage(chatId: string, role: "me" | "aside", kind: MessageKind, text: string): void {
    const at = this.iso();
    this.db.prepare("INSERT INTO aside_messages (chat_id, role, kind, text, created_at) VALUES (?, ?, ?, ?, ?)").run(chatId, role, kind, text, at);
    this.db.prepare("UPDATE aside_chats SET updated_at = ? WHERE id = ?").run(at, chatId);
  }

  private changed(chatId: string): void {
    const c = this.chat(chatId);
    this.d.publish("tasks.updated", { chatId, status: c?.status ?? null });
  }

  /** 새로 맡기기: 대화를 만들고 Aside 세션을 띄운다(답은 백그라운드로). account 는 profiles() 로 읽은 목록 안의 것만 */
  start(text: string, account?: string | null, opts: { projectId?: string | null } = {}): AsideChat {
    const cli = this.need();
    const t = text.trim();
    if (!t) throw new TaskError(400, tr("coreWork.workTaskTextEmpty"));
    const acc = this.checkAccount(account) ?? this.prof?.v.defaultAccount ?? null;
    const pid = this.checkProject(opts.projectId);
    if (this.runningCount() >= this.d.maxRunning) throw new TaskError(409, tr("coreWork.workTaskTooManyStart", { count: this.d.maxRunning }));
    const id = randomUUID();
    const at = this.iso();
    this.db
      .prepare(
        "INSERT INTO aside_chats (id, aside_id, account, source, title, status, project_id, turn_at, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, 'running', ?, ?, ?, ?)",
      )
      .run(id, acc, "otto", titleOf(t), pid, at, at, at);
    this.addMessage(id, "me", "say", t);
    this.d.audit("me", "aside.exec", id, { chars: t.length, account: acc, projectId: pid });
    this.changed(id);
    void this.turn(cli, id, t, null, acc);
    return this.chat(id)!;
  }

  /** 끝난 대화에 이어 말하기(Aside session resume) */
  say(chatId: string, text: string): AsideChat {
    const cli = this.need();
    const c = this.chat(chatId);
    if (!c) throw new TaskError(404, tr("coreWork.workTaskChatNotFound"));
    const t = text.trim();
    if (!t) throw new TaskError(400, tr("coreWork.workTaskMessageEmpty"));
    if (c.status === "running") throw new TaskError(409, tr("coreWork.workTaskStillRunning"));
    if (!c.asideId) throw new TaskError(409, tr("coreWork.workTaskNoSession"));
    if (c.error?.startsWith(ASIDE_GONE)) throw new TaskError(409, tr("coreWork.workTaskGone"));
    if (this.runningCount() >= this.d.maxRunning) throw new TaskError(409, tr("coreWork.workTaskTooManySend", { count: this.d.maxRunning }));
    const at = this.iso();
    this.db.prepare("UPDATE aside_chats SET status = 'running', error = NULL, progress = NULL, turn_at = ?, updated_at = ? WHERE id = ?").run(at, at, chatId);
    this.addMessage(chatId, "me", "say", t);
    this.d.audit("me", "aside.resume", chatId, { asideId: c.asideId, chars: t.length });
    this.changed(chatId);
    void this.turn(cli, chatId, t, c.asideId, c.account);
    return this.chat(chatId)!;
  }

  /** 하는 중에 끼어들어 방향 바꾸기(Aside session steer) */
  async steer(chatId: string, text: string): Promise<void> {
    const cli = this.need();
    const c = this.chat(chatId);
    if (!c) throw new TaskError(404, tr("coreWork.workTaskChatNotFound"));
    const t = text.trim();
    if (!t) throw new TaskError(400, tr("coreWork.workTaskMessageEmpty"));
    if (c.status !== "running") throw new TaskError(409, tr("coreWork.workTaskNotRunningSend"));
    if (!c.asideId) throw new TaskError(409, tr("coreWork.workTaskOpening"));
    this.d.audit("me", "aside.steer", chatId, { asideId: c.asideId, chars: t.length });
    await cli.steer(c.asideId, t, c.account);
    this.addMessage(chatId, "me", "steer", t);
    this.changed(chatId);
  }

  /** 멈추기(Aside session stop). 세션 id 를 아직 모르면 받자마자 멈춘다 */
  async stop(chatId: string): Promise<void> {
    const cli = this.need();
    const c = this.chat(chatId);
    if (!c) throw new TaskError(404, tr("coreWork.workTaskChatNotFound"));
    if (c.status !== "running") throw new TaskError(409, tr("coreWork.workTaskNotRunning"));
    this.stopWanted.add(chatId);
    this.d.audit("me", "aside.stop", chatId, { asideId: c.asideId });
    if (c.asideId) await cli.stop(c.asideId, c.account);
    // 다음 inspect 가 끝난 것을 보고 닫는다. 바로 한 번 더 본다
    if (c.asideId && !this.starting.has(chatId)) this.schedule(chatId, 300);
  }

  private async turn(cli: AsideCli, chatId: string, text: string, asideId: string | null, account: string | null): Promise<void> {
    this.starting.add(chatId);
    const before = asideId ? this.lastAnswer(chatId) : null;
    let id = asideId;
    try {
      const r = asideId ? await cli.resume(asideId, text, this.d.waitSec, account) : await cli.exec(text, this.d.waitSec, account);
      id = r.id;
      if (!asideId) {
        // 가져오기가 먼저 이 세션을 들였으면(경합) 들인 것을 지우고 OTTO 대화로 잇는다
        this.db.prepare("DELETE FROM aside_chats WHERE aside_id = ? AND id != ? AND source = 'aside'").run(r.id, chatId);
        this.db.prepare("UPDATE aside_chats SET aside_id = ? WHERE id = ?").run(r.id, chatId);
        this.d.log(`맡긴 일 ${chatId.slice(0, 8)} → Aside 세션 ${r.id}`);
      }
      this.starting.delete(chatId);
      if (this.closed) return;
      if (this.stopWanted.has(chatId) && r.outcome === "timed_out") {
        await cli.stop(r.id, account).catch((e: unknown) => this.d.log(`Aside 멈추기 실패: ${msg(e)}`));
        this.schedule(chatId, 300, before);
        return;
      }
      if (r.outcome === "completed") {
        const title = asideId ? null : await cli.inspect(r.id, account).then((x) => x.title).catch(() => null);
        this.finish(chatId, { answer: r.answer, error: r.error, title });
        return;
      }
      if (r.outcome !== "timed_out") {
        if (asideId && isSessionGone(r.error) && !r.answer) return this.finish(chatId, { answer: null, error: GONE_TEXT });
        this.finish(chatId, { answer: r.answer, error: r.error ?? tr("coreWork.workTaskEndedAs", { outcome: r.outcome }) });
        return;
      }
      this.schedule(chatId, this.d.pollMs, before);
    } catch (e) {
      this.starting.delete(chatId);
      if (this.closed) return;
      this.d.log(`맡긴 일 ${chatId.slice(0, 8)} 시작 실패: ${msg(e)}`);
      if (id && id !== asideId) this.schedule(chatId, this.d.pollMs, before);
      else this.finish(chatId, { answer: null, error: asideId && isSessionGone(msg(e)) ? GONE_TEXT : msg(e) });
    }
  }

  private lastAnswer(chatId: string): string | null {
    const r = this.db.prepare("SELECT text FROM aside_messages WHERE chat_id = ? AND role = 'aside' AND kind = 'answer' ORDER BY id DESC LIMIT 1").get(chatId) as
      | { text: string }
      | undefined;
    return r?.text ?? null;
  }

  private schedule(chatId: string, ms: number, before: string | null = this.lastAnswer(chatId)): void {
    if (this.closed) return;
    clearTimeout(this.timers.get(chatId));
    const t = setTimeout(() => {
      this.timers.delete(chatId);
      void this.poll(chatId, before);
    }, ms);
    t.unref?.();
    this.timers.set(chatId, t);
  }

  private async poll(chatId: string, before: string | null): Promise<void> {
    const c = this.chat(chatId);
    if (!c || c.status !== "running" || !c.asideId || !this.cli || this.closed) return;
    let x: AsideInspect;
    try {
      x = await this.cli.inspect(c.asideId, c.account);
    } catch (e) {
      if (isSessionGone(msg(e))) return this.finish(chatId, { answer: null, error: GONE_TEXT });
      // 잠깐 못 읽는 것은 넘어간다(상한은 아래에서 지킨다)
      this.d.log(`Aside 세션 ${c.asideId} 읽기 실패: ${msg(e)}`);
      return this.overdue(c) ? this.timeout(c) : this.schedule(chatId, this.d.pollMs * 2, before);
    }
    if (this.closed) return;
    if (BUSY.has(x.status)) {
      if (this.overdue(c)) return this.timeout(c);
      const p = x.answer && x.answer !== before ? progressOf(x.answer) : null;
      if (p && p !== c.progress) {
        this.db.prepare("UPDATE aside_chats SET progress = ? WHERE id = ?").run(p, chatId);
        this.changed(chatId);
      }
      return this.schedule(chatId, this.d.pollMs, before);
    }
    const first = this.messages(chatId).filter((m) => m.role === "me" && m.kind === "say").length <= 1;
    // 이번 차례에 새 답이 없으면(멈춤 등) 답을 덧붙이지 않는다
    const answer = x.answer && x.answer !== before ? x.answer : null;
    this.finish(chatId, { answer, error: x.error, title: first ? x.title : null });
  }

  private overdue(c: AsideChat): boolean {
    return !!c.turnAt && this.d.now().getTime() - Date.parse(c.turnAt) > this.d.turnMaxMs;
  }

  private timeout(c: AsideChat): void {
    const mins = Math.round(this.d.turnMaxMs / 60_000);
    if (c.asideId && this.cli) {
      this.d.audit("core", "aside.stop", c.id, { asideId: c.asideId, reason: "turn_max" });
      void this.cli.stop(c.asideId, c.account).catch((e: unknown) => this.d.log(`Aside 멈추기 실패: ${msg(e)}`));
    }
    this.finish(c.id, { answer: null, error: tr("coreWork.workTaskTurnTimeout", { mins }) });
  }

  private finish(chatId: string, r: { answer: string | null; error: string | null; title?: string | null }): void {
    clearTimeout(this.timers.get(chatId));
    this.timers.delete(chatId);
    const stopped = this.stopWanted.delete(chatId);
    if (r.answer) this.addMessage(chatId, "aside", "answer", r.answer);
    let status: ChatStatus;
    let error: string | null = null;
    if (stopped) {
      status = "stopped";
      this.addMessage(chatId, "aside", "stopped", tr("coreWork.workTaskStopped"));
    } else if (r.error && !r.answer) {
      status = "failed";
      error = r.error.slice(0, 2000);
      this.addMessage(chatId, "aside", "error", error);
    } else status = "done";
    const at = this.iso();
    this.db.prepare("UPDATE aside_chats SET status = ?, error = ?, progress = NULL, updated_at = ? WHERE id = ?").run(status, error, at, chatId);
    if (r.title?.trim()) this.db.prepare("UPDATE aside_chats SET title = ? WHERE id = ? AND title_mine = 0").run(titleOf(r.title), chatId);
    this.d.log(`맡긴 일 ${chatId.slice(0, 8)} ${status}`);
    this.changed(chatId);
    const done = this.chat(chatId);
    if (done) for (const h of this.finishedHooks) h(done);
  }

  /** 대화 한 차례가 끝날 때(심부름 알림이 쓴다) */
  /** 이 대화가 끝나도 심부름 알림을 내지 않는다 */
  quiet(chatId: string): void {
    this.quietChats.add(chatId);
  }

  isQuiet(chatId: string): boolean {
    return this.quietChats.has(chatId);
  }

  onChatFinished(h: (c: AsideChat) => void): void {
    this.finishedHooks.push(h);
  }

  // ── 놓친 대화 가져오기 ─────────────────

  /** 맥서버 Aside 세션을 OTTO 목록과 맞춘다. force 가 아니면 15초에 한 번까지 */
  sync(force = false): Promise<SyncResult> {
    if (!this.cli || this.closed) return Promise.resolve({ added: 0, updated: 0, failed: 0 });
    if (this.syncing) return this.syncing;
    if (!force && this.d.now().getTime() - this.lastSync < SYNC_MIN_MS) return Promise.resolve({ added: 0, updated: 0, failed: 0 });
    this.syncing = this.doSync().finally(() => {
      this.syncing = null;
      this.lastSync = this.d.now().getTime();
    });
    return this.syncing;
  }

  private async doSync(): Promise<SyncResult> {
    const cli = this.cli!;
    const res: SyncResult = { added: 0, updated: 0, failed: 0 };
    let prof: AsideProfiles;
    try {
      prof = await this.profiles();
    } catch (e) {
      this.d.log(`Aside 가져오기: 프로필 목록 실패 — ${msg(e)}`);
      return { ...res, failed: 1 };
    }
    for (const p of prof.profiles.filter((x) => x.connected)) {
      let list: AsideSessionInfo[];
      try {
        list = await cli.sessions(p.account);
      } catch (e) {
        res.failed++;
        this.d.log(`Aside 가져오기: ${p.account.slice(0, 3)} 세션 목록 실패 — ${msg(e)}`);
        continue;
      }
      if (this.closed) return res;
      for (const x of list) {
        if (x.incognito || x.ephemeral) continue;
        try {
          const r = this.syncOne(p.account, prof.defaultAccount, x);
          if (r === "added") res.added++;
          else if (r === "updated") res.updated++;
        } catch (e) {
          res.failed++;
          this.d.log(`Aside 가져오기: 세션 ${x.id} 실패 — ${msg(e)}`);
        }
      }
    }
    if (res.added || res.updated) this.d.log(`Aside 가져오기: 새 대화 ${res.added}개, 이어진 대화 ${res.updated}개`);
    return res;
  }

  private syncOne(account: string, def: string | null, x: AsideSessionInfo): "added" | "updated" | null {
    const row = this.db
      .prepare("SELECT * FROM aside_chats WHERE aside_id = ? AND (account = ? OR (account IS NULL AND ? = ?)) ORDER BY created_at LIMIT 1")
      .get(x.id, account, account, def ?? "") as Row | undefined;
    const busy = BUSY.has(x.status);
    if (!row) {
      // OTTO 가 막 띄운 세션은 id 를 받기 전일 수 있다 — 띄우는 중이면 새 세션은 다음 차례에
      if (this.starting.size > 0 && x.createdAt && this.d.now().getTime() - Date.parse(x.createdAt) < 120_000) return null;
      const read = this.transcript(account, x.id);
      const msgs = read ?? [];
      const id = randomUUID();
      const at = this.iso();
      const created = x.createdAt ?? msgs[0]?.at ?? at;
      const updated = x.updatedAt ?? msgs.at(-1)?.at ?? created;
      const title = x.title?.trim() || (msgs[0] ? titleOf(msgs[0].text) : tr("coreWork.workTaskChatTitle"));
      this.db
        .prepare(
          "INSERT INTO aside_chats (id, aside_id, account, source, title, status, turn_at, synced_at, created_at, updated_at) VALUES (?, ?, ?, 'aside', ?, ?, ?, ?, ?, ?)",
        )
        .run(id, x.id, account, titleOf(title), busy ? "running" : "done", busy ? updated : null, read ? x.updatedAt : null, created, updated);
      this.putMessages(id, msgs, created);
      this.d.audit("core", "aside.import", id, { asideId: x.id, account, messages: msgs.length });
      if (busy) this.schedule(id, this.d.pollMs);
      this.changed(id);
      return "added";
    }
    const c = chatOf(row);
    if (x.updatedAt === s(row.synced_at) && this.compared.has(c.id)) return null;
    // OTTO 가 따라가는 중이면 그대로 둔다(본 것으로 치지 않는다 — 끝난 뒤 맞춘다)
    if (c.status === "running" || this.starting.has(c.id)) return null;
    const record = this.transcript(account, x.id);
    if (!record) return null;
    this.compared.add(c.id);
    this.db.prepare("UPDATE aside_chats SET synced_at = ? WHERE id = ?").run(x.updatedAt, c.id);
    const msgs = mergeTranscript(this.messages(c.id).map((m) => ({ ...m, at: m.createdAt })), record);
    if (!msgs) return null;
    // 맥서버에서 직접 이어 말했거나 예전에 빠진 말이 있다 — 기록과 합쳐 다시 짓는다
    this.db.prepare("DELETE FROM aside_messages WHERE chat_id = ?").run(c.id);
    this.putMessages(c.id, msgs, c.createdAt);
    // 새 말이 있을 때만 위로 올린다 — 옛 대화의 빠진 말을 되살린 것이면 차례를 지킨다
    const lastAt = record.at(-1)!.at;
    const updated = lastAt && lastAt > c.updatedAt ? lastAt : c.updatedAt;
    this.db
      .prepare("UPDATE aside_chats SET status = ?, error = NULL, progress = NULL, turn_at = ?, updated_at = ? WHERE id = ?")
      .run(busy ? "running" : "done", busy ? updated : c.turnAt, updated, c.id);
    this.d.audit("core", "aside.import", c.id, { asideId: x.id, account, messages: msgs.length, again: true });
    if (busy) this.schedule(c.id, this.d.pollMs);
    this.changed(c.id);
    return "updated";
  }

  /** Aside 기록의 말들. 못 읽으면 null(다음 차례에 다시 본다) */
  private transcript(account: string, sessionId: string): TranscriptMessage[] | null {
    try {
      const msgs = readTranscript(this.d.home, account, sessionId);
      this.transcriptDown.delete(account);
      return msgs.map((m) => ({ ...m, text: m.text.slice(0, 200_000) }));
    } catch (e) {
      if (!this.transcriptDown.has(account)) this.d.log(`Aside 가져오기: ${account.slice(0, 3)} 대화 기록을 읽지 못했습니다(Aside 새 판에서 꼴이 바뀌었을 수 있음) — ${msg(e)}`);
      this.transcriptDown.add(account);
      return null;
    }
  }

  private putMessages(chatId: string, msgs: { role: "me" | "aside"; kind: MessageKind; text: string; at: string | null }[], fallbackAt: string): void {
    const ins = this.db.prepare("INSERT INTO aside_messages (chat_id, role, kind, text, created_at) VALUES (?, ?, ?, ?, ?)");
    for (const m of msgs) ins.run(chatId, m.role, m.kind, m.text, m.at ?? fallbackAt);
  }

  // ── 대본 ─────────────────────────────

  private scriptChanged(scriptId: number): void {
    this.d.publish("tasks.script_updated", { scriptId });
  }

  /** 대본 저장. 프로필은 만든 대화의 것을 따른다(대화 없이 저장하면 Aside 기본) */
  saveScript(b: { name: string; code: string; chatId?: string | null | undefined }): AsideScript {
    const name = b.name.trim();
    if (!name) throw new TaskError(400, tr("coreWork.workTaskScriptNameEmpty"));
    if (!b.code.trim()) throw new TaskError(400, tr("coreWork.workTaskScriptEmpty"));
    const from = b.chatId ? this.chat(b.chatId) : null;
    const account = b.chatId ? (from?.account ?? null) : (this.prof?.v.defaultAccount ?? null);
    const at = this.iso();
    const r = this.db
      .prepare("INSERT INTO aside_scripts (name, code, chat_id, account, project_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(name.slice(0, NAME_MAX), b.code, b.chatId ?? null, account, from?.projectId ?? null, at, at);
    const id = Number(r.lastInsertRowid);
    this.d.audit("me", "aside.script.save", String(id), { chars: b.code.length });
    this.scriptChanged(id);
    return this.script(id)!;
  }

  updateScript(id: number, b: { name?: string | undefined; code?: string | undefined }): AsideScript {
    const cur = this.script(id);
    if (!cur) throw new TaskError(404, tr("coreWork.workTaskScriptNotFound"));
    const name = b.name === undefined ? cur.name : b.name.trim().slice(0, NAME_MAX);
    if (!name) throw new TaskError(400, tr("coreWork.workTaskScriptNameEmpty"));
    const code = b.code ?? cur.code;
    if (!code.trim()) throw new TaskError(400, tr("coreWork.workTaskScriptEmpty"));
    this.db.prepare("UPDATE aside_scripts SET name = ?, code = ?, updated_at = ? WHERE id = ?").run(name, code, this.iso(), id);
    this.d.audit("me", "aside.script.edit", String(id), { chars: code.length });
    this.scriptChanged(id);
    return this.script(id)!;
  }

  deleteScript(id: number): void {
    if (!this.script(id)) throw new TaskError(404, tr("coreWork.workTaskScriptNotFound"));
    this.db.prepare("DELETE FROM aside_script_runs WHERE script_id = ?").run(id);
    this.db.prepare("DELETE FROM aside_scripts WHERE id = ?").run(id);
    this.d.audit("me", "aside.script.delete", String(id), {});
    this.scriptChanged(id);
  }

  /** 대본 실행: 임시 파일로 `aside repl --file`(백그라운드). 바로 running 기록을 돌려준다 */
  runScript(id: number): ScriptRun {
    const cli = this.need();
    const sc = this.script(id);
    if (!sc) throw new TaskError(404, tr("coreWork.workTaskScriptNotFound"));
    if (sc.lastRun?.status === "running") throw new TaskError(409, tr("coreWork.workTaskScriptRunning"));
    if (this.replRunning >= this.d.maxRepl) throw new TaskError(409, tr("coreWork.workTaskTooManyScripts", { count: this.d.maxRepl }));
    const r = this.db.prepare("INSERT INTO aside_script_runs (script_id, status, started_at) VALUES (?, 'running', ?)").run(id, this.iso());
    const runId = Number(r.lastInsertRowid);
    this.d.audit("me", "aside.repl", String(id), { run: runId, chars: sc.code.length, account: sc.account });
    this.scriptChanged(id);
    this.replRunning++;
    void this.repl(cli, sc, runId).finally(() => {
      this.replRunning--;
    });
    return runOf(this.db.prepare("SELECT * FROM aside_script_runs WHERE id = ?").get(runId) as Row);
  }

  private async repl(cli: AsideCli, sc: AsideScript, runId: number): Promise<void> {
    fs.mkdirSync(this.d.tmpDir, { recursive: true, mode: 0o700 });
    const file = path.join(this.d.tmpDir, `run-${runId}-${randomUUID().slice(0, 8)}.js`);
    let status: "ok" | "failed" = "failed";
    let output = "";
    let error: string | null = null;
    let ms: number | null = null;
    try {
      fs.writeFileSync(file, sc.code, { mode: 0o600 });
      const res = await cli.repl(file, sc.account);
      status = res.ok ? "ok" : "failed";
      output = res.output;
      error = res.error;
      ms = Math.round(res.ms);
    } catch (e) {
      error = msg(e);
    } finally {
      fs.rmSync(file, { force: true });
    }
    if (this.closed) return;
    this.db
      .prepare("UPDATE aside_script_runs SET status = ?, output = ?, error = ?, ms = ?, ended_at = ? WHERE id = ?")
      .run(status, output, error, ms, this.iso(), runId);
    this.d.audit("core", "aside.repl.done", String(sc.id), { run: runId, ok: status === "ok", ms });
    this.scriptChanged(sc.id);
  }

  // ── 켜고 끄기 ─────────────────────────

  /** core 가 켜질 때: 하는 중이던 대화는 다시 따라가고, 하는 중이던 대본 실행은 실패로 닫는다. 놓친 대화 가져오기를 건다 */
  recover(): void {
    if (this.cli && this.d.syncEveryMs > 0) {
      const t0 = setTimeout(() => void this.sync(true), 5000);
      t0.unref?.();
      this.syncTimer = setInterval(() => void this.sync(true), this.d.syncEveryMs);
      this.syncTimer.unref?.();
    }
    for (const c of this.listChats(1000).filter((x) => x.status === "running")) {
      if (c.asideId && this.cli) this.schedule(c.id, 1000);
      else this.finish(c.id, { answer: null, error: tr("coreWork.workTaskRestartChat") });
    }
    const n = this.db
      .prepare("UPDATE aside_script_runs SET status = 'failed', error = ?, ended_at = ? WHERE status = 'running'")
      .run(tr("coreWork.workTaskRestartScript"), this.iso()).changes;
    if (n) this.d.log(`끝나지 않은 대본 실행 ${n}개를 실패로 닫음`);
  }

  /** core 종료: 따라가기를 멈추고 자식 프로세스를 끈다(Aside 쪽 세션은 그대로 돈다 — 다음에 켜지면 recover) */
  close(): void {
    this.closed = true;
    if (this.syncTimer) clearInterval(this.syncTimer);
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    this.cli?.killAll();
  }
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 중간 글 → 진행 한 토막(마지막 문단, 그림 줄은 뺌, 300자) */
export function progressOf(answer: string): string | null {
  const paras = answer
    .split(/\n{2,}/)
    .map((p) => p.replace(/!\[[^\]]*\]\([^)]*\)/g, "").trim())
    .filter(Boolean);
  const last = paras.at(-1);
  if (!last) return null;
  return last.length > 300 ? `${last.slice(0, 299)}…` : last;
}

/**
 * 답 속 그림 경로 확인(순수): ~/.aside/u/<계정>/sessions/<세션 폴더>/… 아래 그림 파일만. 상대 경로·`..`·다른 확장자는 null.
 * API 는 realpath 로 한 번 더 본다(심볼릭 링크로 빠져나가기).
 */
export function asideImagePath(raw: string, home: string): string | null {
  if (!raw || raw.includes("\0") || !path.isAbsolute(raw)) return null;
  const p = path.normalize(raw);
  if (p !== raw) return null;
  const rel = path.relative(path.join(home, ".aside", "u"), p);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
  const parts = rel.split(path.sep);
  if (parts.length < 4 || parts[1] !== "sessions" || parts.some((x) => x === "" || x === "." || x === "..")) return null;
  if (!/\.(png|jpe?g|webp|gif)$/i.test(p)) return null;
  return p;
}
