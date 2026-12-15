// 대화·이벤트·승인·감사 로그 저장소. SQL 은 여기에만 둔다.
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { CcSession, CcSituation } from "@otto/connector-claude-code";
import type { ApprovalStatus } from "@otto/shared";
import { t as tr } from "../i18n.ts";

export interface Thread {
  id: string;
  title: string;
  /** 목록에서 지운 대화(2026-10-27) — 열지도 쓰지도 않는다 */
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  /** Agent SDK 세션 ID. thread 생성 시 우리가 정하고(`sessionId` 옵션), 이후엔 `resume` 으로 이어 연다. */
  sdkSessionId: string;
  sdkSessionStarted: boolean;
}

export interface Message {
  id: string;
  threadId: string;
  role: "user" | "assistant";
  content: string;
  status: "complete" | "error" | "interrupted";
  model: string | null;
  meta: Record<string, unknown> | null;
  createdAt: string;
  /** 모모 답의 도구 줄(S2a 계약 7) — meta.tools 를 꺼낸 것. 2026-10-21 이전 답엔 없다 */
  tools?: { name: string; summary: string; ok: boolean }[];
  /** 모모 답의 결과물(실제로 만들어진 문서·초안·일정·할 일·링크) — meta.artifacts 를 꺼낸 것 */
  artifacts?: { kind: "doc" | "draft" | "event" | "task" | "link"; title: string; url?: string }[];
}

/** 기억 L3 사실 하나(docs/MEMORY-DESIGN.md §4) */
export interface Fact {
  id: number;
  /** person · preference · plan · event · project · place · thing · other */
  kind: string;
  /** 누구·무엇에 대한 사실(예: 엄마, nanalog) */
  subject: string;
  text: string;
  /** 찾기 낱말(띄어 쓴 목록) */
  keywords: string;
  /** 누가 한 말: taekwang · other · unknown */
  saidBy: string;
  sourceType: string | null;
  sourceId: string | null;
  /** momo(대화 중) · me(사용자가 화면에서) · consolidation(쉴 때 정리) */
  createdBy: string;
  createdAt: string;
  validFrom: string;
  validTo: string | null;
  supersededBy: number | null;
}

/** 모모 머리 교대 하나(docs/MEMORY-DESIGN.md §3) */
export interface MomoShift {
  id: number;
  threadId: string;
  sdkSessionId: string;
  startedAt: string;
  endedAt: string | null;
  startReason: string;
  endReason: string | null;
  /** 새 세션 시스템 지시 뒤에 붙는 씨앗(작업 기억 + 최근 원문) — 교대 동안 바뀌지 않는다 */
  seed: string;
  seedChars: number;
  promptHash: string;
  lastTokens: number | null;
  /** 씨앗에 넣은 마지막 메시지 시각 */
  throughAt: string | null;
}

export interface StoredEvent {
  id: number;
  ts: string;
  type: string;
  data: unknown;
}

/** 상시 청취 대화(③) */
export interface ListenConversation {
  id: number;
  deviceId: string;
  startedAt: string;
  endedAt: string;
  status: "open" | "closed";
  closedAt: string | null;
  segments: number;
  chars: number;
  /** ④ 버릴지 판단(아직이면 null) */
  decision: "keep" | "discard" | null;
  decidedBy: "rule" | "llm" | "fail_open" | null;
  /** 규칙 이름(규칙 판단) */
  decisionRule: string | null;
  /** 모델이 댄 이유 */
  decisionReason: string | null;
  decidedAt: string | null;
  /** 사용자가 직접 고른 것 */
  label: "keep" | "discard" | null;
}

/** 소리 1분 요약(g2/sound.ts) — groups: 갈래별 창 수, top: 많이 나온 라벨과 창 수 */
export interface SoundMinute {
  id: number;
  deviceId: string;
  minuteAt: string;
  windows: number;
  main: string;
  groups: Partial<Record<string, number>>;
  top: [string, number][];
}

/** 찾은 노래(g2/song.ts) — at: 확정한 소리 조각이 끝난 녹음 시각 */
export interface ListenSong {
  id: number;
  deviceId: string;
  at: string;
  artist: string;
  title: string;
  album: string | null;
  link: string | null;
}

/** 폰 위치 점(g2/places.ts) */
export interface LocationPoint {
  at: string;
  lat: number;
  lon: number;
  acc: number | null;
  speed: number | null;
}
const toLocation = (r: Row): LocationPoint & { deviceId: string } => ({
  deviceId: String(r.device_id),
  at: String(r.at),
  lat: Number(r.lat),
  lon: Number(r.lon),
  acc: r.acc === null ? null : Number(r.acc),
  speed: r.speed === null ? null : Number(r.speed),
});

/** 대화 안의 확정 문장 */
export interface ListenSegment {
  id: number;
  conversationId: number;
  startAt: string;
  endAt: string;
  text: string;
  speaker: string | null;
  /** Soniox 연결 번호(화자 번호는 연결마다 새로 매겨진다) */
  stream: number | null;
  lang: string | null;
  /** 목소리로 알아본 사람 이름(O-63) — 알아봤을 때만. segmentsByIds·listSegments·segmentsBetween·findSegments 가 싣는다 */
  voice?: string;
}

/** 한눈에 대화 묶음 요약 캐시(docs/glance.md §5.2) */
export interface TalkSummary {
  firstConversationId: number;
  lastConversationId: number;
  startedAt: string;
  endedAt: string;
  /** 120자까지. 아직 못 만들었으면 null */
  summary: string | null;
  model: string;
  attempts: number;
  /** 대화 정리 항목 JSON(docs/insights.md §5.1, v13). 아직(v12 요약만)·실패면 null */
  insights: string | null;
  /** 항목까지 받으려고 부른 수(v12 요약만 있던 묶음은 0) */
  insightsAttempts: number;
  createdAt: string;
  updatedAt: string;
}

/** 힌트 점수(사용자가 나중에 매김): 잘했다/보통/못했다 */
export type HintScore = "good" | "ok" | "bad";
/** 안경 표시 결과: 띄움 / 설정에서 끔(1단계 기록 포함) / 안경 연결 없음 / 늦어서 안 띄움 */
export type HintShown = "glasses" | "off" | "offline" | "late";

/**
 * 힌트 기록 한 줄(실시간 비서 — 1단계 "들은 제안" 표를 넓힘, DB v11). 띄운 힌트·정리한 것이 장면 종류(scene)와 함께 남는다.
 * 저장은 판단 결과(종류·제목·날짜·확신도)·인용 1문장·시각·안경 표시 결과·점수뿐 — 앞뒤 문맥은 담지 않는다.
 */
export interface ListenSuggestion {
  id: number;
  /** 장면 종류: commitment(약속·기한). 뒤에 대화 끝 정리·일정 전 귀띔 등 */
  scene: string;
  deviceId: string;
  /** 대화가 없는 장면(일정 귀띔)은 null */
  conversationId: number | null;
  segmentId: number | null;
  /** 장면 안의 종류(commitment: task·event) */
  kind: string;
  title: string;
  /** YYYY-MM-DD(한국 날짜), 모르면 null */
  due: string | null;
  /** HH:MM */
  dueTime: string | null;
  confidence: number | null;
  /** 근거 한 문장(받아쓴 글 그대로) */
  quote: string;
  /** 걸린 1차 규칙(v1:deadline+promise) */
  rule: string;
  /** 걸린 문장이 끝난 녹음 시각 */
  saidAt: string;
  createdAt: string;
  /** 말 끝 → 판단(ms) */
  lagMs: number | null;
  shown: HintShown | null;
  /** 안경에 보낸 시각 */
  shownAt: string | null;
  /** 안경에서 눌러 담은 시각 */
  acceptedAt: string | null;
  score: HintScore | null;
  scoredAt: string | null;
}

/** 집계용 한 줄(글 없음) */
export interface HintMark {
  scene: string;
  createdAt: string;
  score: HintScore | null;
  shown: HintShown | null;
  accepted: boolean;
}

export type ExecStatus = "running" | "succeeded" | "failed";
export type ApprovalSource = "agent" | "cc" | "ingest";
/** terminal: Claude Code 터미널에서 먼저 결정 / core: relay 끊김·core 재시작으로 닫음 */
export type Decider = "me" | "policy" | "timeout" | "terminal" | "core";

export interface ExecOutcome {
  text: string;
  link?: string;
  /** 모델에게만 알려 줄 식별자. 웹앱에는 보이지 않는다. */
  ref?: string;
}

export interface Approval {
  id: string;
  source: ApprovalSource;
  threadId: string | null;
  action: string;
  summary: string;
  detail: string;
  payload: unknown;
  status: ApprovalStatus;
  decidedBy: Decider | null;
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  execStatus: ExecStatus | null;
  execResult: ExecOutcome | null;
  executedAt: string | null;
  notified: boolean;
}

export interface RelayHost {
  name: string;
  createdAt: string;
  revokedAt: string | null;
  epoch: string | null;
  lastSeq: number;
  lastConnectedAt: string | null;
  lastSeenAt: string | null;
  version: string | null;
}

export interface PushSubscriptionRow {
  endpoint: string;
  p256dh: string;
  auth: string;
  label: string;
  createdAt: string;
  lastOkAt: string | null;
  failures: number;
}

export interface AuditEntry {
  id: number;
  ts: string;
  actor: string;
  action: string;
  target: string;
  detail: unknown;
}

const now = () => new Date().toISOString();

type Row = Record<string, unknown>;

/** 세션 메모(v20): 세션 것(host + sessionId), 쓸 때의 폴더·워크스페이스. doneAt = 「했음」, sentAt = 마지막으로 세션에 보낸 때 */
export interface CcNote {
  id: number;
  host: string;
  sessionId: string;
  cwd: string | null;
  workspace: string | null;
  text: string;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  sentAt: string | null;
}

function toCcNote(r: Row): CcNote {
  return {
    id: Number(r.id),
    host: r.host as string,
    sessionId: r.session_id as string,
    cwd: (r.cwd as string | null) ?? null,
    workspace: (r.workspace as string | null) ?? null,
    text: r.text as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    doneAt: (r.done_at as string | null) ?? null,
    sentAt: (r.sent_at as string | null) ?? null,
  };
}


/** 메시지 조건: 대화 하나, 또는(null) 지우지 않은 모든 대화 */
function threadScope(threadId: string | null): [string, string[]] {
  return threadId === null ? ["thread_id IN (SELECT id FROM threads WHERE archived = 0)", []] : ["thread_id = ?", [threadId]];
}

function toThread(r: Row): Thread {
  return {
    id: r.id as string,
    title: r.title as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    sdkSessionId: r.sdk_session_id as string,
    sdkSessionStarted: r.sdk_session_started === 1,
    archived: r.archived === 1,
  };
}

function toMessage(r: Row): Message {
  const meta = r.meta ? (JSON.parse(r.meta as string) as Record<string, unknown>) : null;
  return {
    id: r.id as string,
    threadId: r.thread_id as string,
    role: r.role as Message["role"],
    content: r.content as string,
    status: r.status as Message["status"],
    model: (r.model as string | null) ?? null,
    meta,
    createdAt: r.created_at as string,
    ...liftTurnTools(meta),
  };
}

/** 답의 도구 줄·결과물(meta 에 저장, S2a 계약 7)을 메시지 칸으로 꺼낸다 */
export function liftTurnTools(meta: Record<string, unknown> | null): Pick<Message, "tools" | "artifacts"> {
  return {
    ...(Array.isArray(meta?.tools) ? { tools: meta.tools as NonNullable<Message["tools"]> } : {}),
    ...(Array.isArray(meta?.artifacts) ? { artifacts: meta.artifacts as NonNullable<Message["artifacts"]> } : {}),
  };
}

function toHost(r: Row): RelayHost & { tokenHash: string } {
  return {
    name: r.name as string,
    tokenHash: r.token_hash as string,
    createdAt: r.created_at as string,
    revokedAt: (r.revoked_at as string | null) ?? null,
    epoch: (r.epoch as string | null) ?? null,
    lastSeq: r.last_seq as number,
    lastConnectedAt: (r.last_connected_at as string | null) ?? null,
    lastSeenAt: (r.last_seen_at as string | null) ?? null,
    version: (r.version as string | null) ?? null,
  };
}

/** cc_sessions 에서 읽는 칸: 세션 JSON + 「지금 한 줄」(v19) */
const CC_COLS = "data, task_line, task_line_at, situation";
function ccSessionRow(r: Row): CcSession {
  const s = JSON.parse(r.data as string) as CcSession;
  // 아직 한 줄·상황이 없는 세션은 칸 자체를 붙이지 않는다(웹은 없음 = null 로 본다)
  const withLine = typeof r.task_line === "string" ? { ...s, taskLine: r.task_line, taskLineAt: (r.task_line_at as string | null) ?? null } : s;
  const sit = typeof r.situation === "string" ? parseSituationCol(r.situation) : null;
  return sit ? { ...withLine, situation: sit } : withLine;
}
function parseSituationCol(v: string): CcSituation | null {
  try {
    const o = JSON.parse(v) as CcSituation;
    return o && typeof o.did === "string" && typeof o.from === "string" ? o : null;
  } catch {
    return null;
  }
}

function toApproval(r: Row): Approval {
  return {
    id: r.id as string,
    source: r.source as ApprovalSource,
    threadId: (r.thread_id as string | null) ?? null,
    action: r.action as string,
    summary: r.summary as string,
    detail: r.detail as string,
    payload: JSON.parse(r.payload as string),
    status: r.status as ApprovalStatus,
    decidedBy: (r.decided_by as Decider | null) ?? null,
    createdAt: r.created_at as string,
    expiresAt: r.expires_at as string,
    decidedAt: (r.decided_at as string | null) ?? null,
    execStatus: (r.exec_status as ExecStatus | null) ?? null,
    execResult: r.exec_result ? (JSON.parse(r.exec_result as string) as ExecOutcome) : null,
    executedAt: (r.executed_at as string | null) ?? null,
    notified: r.notified === 1,
  };
}

export class Repo {
  /** 다른 저장소 조각(org/store.ts)이 같은 DB 를 쓴다 */
  readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  createThread(title = ""): Thread {
    const ts = now();
    const t = { id: randomUUID(), sdkSessionId: randomUUID() };
    this.db
      .prepare("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id) VALUES (?, ?, ?, ?, ?)")
      .run(t.id, title, ts, ts, t.sdkSessionId);
    return this.getThread(t.id)!;
  }

  getThread(id: string): Thread | undefined {
    const r = this.db.prepare("SELECT * FROM threads WHERE id = ?").get(id) as Row | undefined;
    return r ? toThread(r) : undefined;
  }

  listThreads(limit = 100): Thread[] {
    return (
      this.db.prepare("SELECT * FROM threads WHERE archived = 0 ORDER BY updated_at DESC LIMIT ?").all(limit) as Row[]
    ).map(toThread);
  }

  /** 대화를 목록에서 빼기(원문·승인은 그대로 — 2026-10-27 새 대화 지우기) */
  archiveThread(id: string): void {
    this.db.prepare("UPDATE threads SET archived = 1 WHERE id = ?").run(id);
  }

  setThreadTitle(id: string, title: string): void {
    this.db.prepare("UPDATE threads SET title = ? WHERE id = ?").run(title, id);
  }

  markSessionStarted(id: string): void {
    this.db.prepare("UPDATE threads SET sdk_session_started = 1 WHERE id = ?").run(id);
  }

  addMessage(m: Omit<Message, "id" | "createdAt">): Message {
    const ts = now();
    const id = randomUUID();
    this.db
      .prepare(
        "INSERT INTO messages (id, thread_id, role, content, status, model, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .run(id, m.threadId, m.role, m.content, m.status, m.model, m.meta ? JSON.stringify(m.meta) : null, ts);
    this.db.prepare("UPDATE threads SET updated_at = ? WHERE id = ?").run(ts, m.threadId);
    return { ...m, id, createdAt: ts, ...liftTurnTools(m.meta) };
  }

  listMessages(threadId: string): Message[] {
    return (
      this.db.prepare("SELECT * FROM messages WHERE thread_id = ? ORDER BY created_at, rowid").all(threadId) as Row[]
    ).map(toMessage);
  }

  getMessage(id: string): Message | null {
    const r = this.db.prepare("SELECT * FROM messages WHERE id = ?").get(id) as Row | undefined;
    return r ? toMessage(r) : null;
  }

  /** 한 대화의 첫 메시지(「이걸로 대화」로 옮겨 온 보고인지 보려고) */
  firstMessage(threadId: string): Message | null {
    const r = this.db.prepare("SELECT * FROM messages WHERE thread_id = ? ORDER BY created_at, rowid LIMIT 1").get(threadId) as Row | undefined;
    return r ? toMessage(r) : null;
  }

  /** 한 대화의 메시지 한 쪽: before 보다 앞선 것 중 마지막 limit 개(시간순) */
  listMessagesPage(threadId: string, opts: { before?: string; limit: number }): { messages: Message[]; hasMore: boolean } {
    const rows = (
      opts.before
        ? this.db.prepare("SELECT * FROM messages WHERE thread_id = ? AND created_at < ? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(threadId, opts.before, opts.limit + 1)
        : this.db.prepare("SELECT * FROM messages WHERE thread_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?").all(threadId, opts.limit + 1)
    ) as Row[];
    const hasMore = rows.length > opts.limit;
    return { messages: rows.slice(0, opts.limit).reverse().map(toMessage), hasMore };
  }

  /** after 이후(초과)의 메시지 전부, 시간순. threadId null = 지우지 않은 모든 대화(기본 + 따로 연 대화 — 2026-10-27) */
  messagesSince(threadId: string | null, after: string | null): Message[] {
    const [w, a] = threadScope(threadId);
    return (
      (after
        ? this.db.prepare(`SELECT * FROM messages WHERE ${w} AND created_at > ? ORDER BY created_at, rowid`).all(...a, after)
        : this.db.prepare(`SELECT * FROM messages WHERE ${w} ORDER BY created_at, rowid`).all(...a)) as Row[]
    ).map(toMessage);
  }

  /** 마지막 메시지 시각(threadId null = 지우지 않은 모든 대화) */
  lastMessageAt(threadId: string | null): string | null {
    const [w, a] = threadScope(threadId);
    const r = this.db.prepare(`SELECT MAX(created_at) AS at FROM messages WHERE ${w}`).get(...a) as Row | undefined;
    return (r?.at as string | null) ?? null;
  }

  /**
   * 모모 대화 하나로 합치기(2026-10-20): 다른 대화창의 메시지·승인을 main 으로 옮기고 그 대화창들은 보관함으로.
   * 메시지는 시각순으로 보이므로 그대로 시간순으로 섞인다. 한 번에(트랜잭션).
   */
  mergeThreadsInto(mainId: string): { moved: number; threads: number } {
    this.db.exec("BEGIN");
    try {
      const others = (this.db.prepare("SELECT id FROM threads WHERE id != ?").all(mainId) as Row[]).map((r) => r.id as string);
      let moved = 0;
      for (const id of others) {
        moved += Number(this.db.prepare("UPDATE messages SET thread_id = ? WHERE thread_id = ?").run(mainId, id).changes);
        this.db.prepare("UPDATE approvals SET thread_id = ? WHERE thread_id = ?").run(mainId, id);
        this.db.prepare("UPDATE threads SET archived = 1 WHERE id = ?").run(id);
      }
      this.db.exec("COMMIT");
      return { moved, threads: others.length };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** 대화의 Claude 세션을 새 것으로(교대): 다음에 열면 새 세션으로 시작한다 */
  resetThreadSession(threadId: string, sdkSessionId: string): void {
    this.db.prepare("UPDATE threads SET sdk_session_id = ?, sdk_session_started = 0 WHERE id = ?").run(sdkSessionId, threadId);
  }

  backupTo(file: string): void {
    this.db.prepare("VACUUM INTO ?").run(file);
  }

  // ── 기억 L3 사실 ─────────────────────────────

  addFact(f: Omit<Fact, "id" | "createdAt" | "validTo" | "supersededBy">): Fact {
    const r = this.db
      .prepare(
        "INSERT INTO memory_facts (kind, subject, text, keywords, said_by, source_type, source_id, created_by, created_at, valid_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *",
      )
      .get(f.kind, f.subject, f.text, f.keywords, f.saidBy, f.sourceType, f.sourceId, f.createdBy, now(), f.validFrom) as Row;
    return toFact(r);
  }

  getFact(id: number): Fact | undefined {
    const r = this.db.prepare("SELECT * FROM memory_facts WHERE id = ?").get(id) as Row | undefined;
    return r ? toFact(r) : undefined;
  }

  /** 사실 닫기(더는 맞지 않음). by: 이것을 바꾼 새 사실 */
  closeFact(id: number, at: string, by: number | null = null): void {
    this.db.prepare("UPDATE memory_facts SET valid_to = ?, superseded_by = ? WHERE id = ? AND valid_to IS NULL").run(at, by, id);
  }

  /** 사용자가 화면에서 고친 글(같은 사실의 말만 다듬기) */
  editFact(id: number, patch: { text?: string; subject?: string; kind?: string; keywords?: string }): void {
    const f = this.getFact(id);
    if (!f) return;
    this.db
      .prepare("UPDATE memory_facts SET text = ?, subject = ?, kind = ?, keywords = ? WHERE id = ?")
      .run(patch.text ?? f.text, patch.subject ?? f.subject, patch.kind ?? f.kind, patch.keywords ?? f.keywords, id);
  }

  /** 정말 지우기 — 사용자가 잊으라고 했을 때만 */
  deleteFact(id: number): boolean {
    this.db.prepare("UPDATE memory_facts SET superseded_by = NULL WHERE superseded_by = ?").run(id);
    return Number(this.db.prepare("DELETE FROM memory_facts WHERE id = ?").run(id).changes) > 0;
  }

  listFacts(o: { includeClosed?: boolean; kind?: string; limit?: number; offset?: number } = {}): Fact[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (!o.includeClosed) where.push("valid_to IS NULL");
    if (o.kind) {
      where.push("kind = ?");
      args.push(o.kind);
    }
    args.push(o.limit ?? 200, o.offset ?? 0);
    return (
      this.db.prepare(`SELECT * FROM memory_facts ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args) as Row[]
    ).map(toFact);
  }

  /** 낱말 중 하나라도 들어간 사실(찾기 후보) — 순위는 memory/recall.ts */
  factsMatching(terms: string[], includeClosed: boolean, limit = 300): Fact[] {
    if (!terms.length) return [];
    const like = terms.map(() => "(text LIKE ? OR subject LIKE ? OR keywords LIKE ?)").join(" OR ");
    const args = terms.flatMap((t) => [`%${t}%`, `%${t}%`, `%${t}%`]);
    return (
      this.db.prepare(`SELECT * FROM memory_facts WHERE (${like}) ${includeClosed ? "" : "AND valid_to IS NULL"} ORDER BY id DESC LIMIT ?`).all(...args, limit) as Row[]
    ).map(toFact);
  }

  /** 낱말 중 하나라도 들어간 대화 원문(찾기 후보) */
  /** threadId null = 지우지 않은 모든 대화 */
  messagesMatching(threadId: string | null, terms: string[], limit = 300): Message[] {
    if (!terms.length) return [];
    const like = terms.map(() => "content LIKE ?").join(" OR ");
    const [w, a] = threadScope(threadId);
    return (
      this.db.prepare(`SELECT * FROM messages WHERE ${w} AND (${like}) ORDER BY created_at DESC LIMIT ?`).all(...a, ...terms.map((t) => `%${t}%`), limit) as Row[]
    ).map(toMessage);
  }

  /** [from, to) 사이의 대화 원문(threadId null = 지우지 않은 모든 대화) */
  messagesBetween(threadId: string | null, from: string, to: string): Message[] {
    const [w, a] = threadScope(threadId);
    return (
      this.db.prepare(`SELECT * FROM messages WHERE ${w} AND created_at >= ? AND created_at < ? ORDER BY created_at, rowid`).all(...a, from, to) as Row[]
    ).map(toMessage);
  }

  // ── 기억 L2 하루 요약 ─────────────────────────────

  getDigest(day: string): { day: string; text: string; updatedAt: string; throughAt: string | null } | undefined {
    const r = this.db.prepare("SELECT * FROM memory_digests WHERE day = ?").get(day) as Row | undefined;
    return r ? { day: r.day as string, text: r.text as string, updatedAt: r.updated_at as string, throughAt: (r.through_at as string | null) ?? null } : undefined;
  }

  putDigest(day: string, text: string, throughAt: string | null): void {
    this.db
      .prepare("INSERT INTO memory_digests (day, text, updated_at, through_at) VALUES (?, ?, ?, ?) ON CONFLICT(day) DO UPDATE SET text = excluded.text, updated_at = excluded.updated_at, through_at = excluded.through_at")
      .run(day, text, now(), throughAt);
  }

  listDigests(limit = 30): { day: string; text: string; updatedAt: string }[] {
    return (this.db.prepare("SELECT * FROM memory_digests ORDER BY day DESC LIMIT ?").all(limit) as Row[]).map((r) => ({ day: r.day as string, text: r.text as string, updatedAt: r.updated_at as string }));
  }

  /** 낱말 중 하나라도 들어간 하루 요약 */
  digestsMatching(terms: string[], limit = 30): { day: string; text: string }[] {
    if (!terms.length) return [];
    const like = terms.map(() => "text LIKE ?").join(" OR ");
    return (this.db.prepare(`SELECT day, text FROM memory_digests WHERE ${like} ORDER BY day DESC LIMIT ?`).all(...terms.map((t) => `%${t}%`), limit) as Row[]).map((r) => ({
      day: r.day as string,
      text: r.text as string,
    }));
  }

  /** 이 시각 뒤에 생긴 사실(정리 창 안에서 모모가 이미 기억한 것) */
  factsCreatedSince(at: string | null): Fact[] {
    return ((at ? this.db.prepare("SELECT * FROM memory_facts WHERE created_at > ? ORDER BY id").all(at) : this.db.prepare("SELECT * FROM memory_facts ORDER BY id").all()) as Row[]).map(toFact);
  }

  // ── 모모 머리 교대 ─────────────────────────────

  currentShift(threadId: string): MomoShift | null {
    const r = this.db.prepare("SELECT * FROM momo_shifts WHERE thread_id = ? AND ended_at IS NULL ORDER BY id DESC LIMIT 1").get(threadId) as Row | undefined;
    return r ? toShift(r) : null;
  }

  listShifts(threadId: string, limit = 30): MomoShift[] {
    return (this.db.prepare("SELECT * FROM momo_shifts WHERE thread_id = ? ORDER BY id DESC LIMIT ?").all(threadId, limit) as Row[]).map(toShift);
  }

  /** 지금 교대를 끝내고 새 교대를 연다(한 번에) */
  startShift(s: { threadId: string; sdkSessionId: string; reason: string; seed: string; promptHash: string; throughAt: string | null }, endReason: string): MomoShift {
    const ts = now();
    this.db.exec("BEGIN");
    try {
      this.db.prepare("UPDATE momo_shifts SET ended_at = ?, end_reason = ? WHERE thread_id = ? AND ended_at IS NULL").run(ts, endReason, s.threadId);
      const r = this.db
        .prepare(
          "INSERT INTO momo_shifts (thread_id, sdk_session_id, started_at, start_reason, seed, seed_chars, prompt_hash, through_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *",
        )
        .get(s.threadId, s.sdkSessionId, ts, s.reason, s.seed, s.seed.length, s.promptHash, s.throughAt) as Row;
      this.db.prepare("UPDATE threads SET sdk_session_id = ?, sdk_session_started = 0 WHERE id = ?").run(s.sdkSessionId, s.threadId);
      this.db.exec("COMMIT");
      return toShift(r);
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  setShiftTokens(id: number, tokens: number): void {
    this.db.prepare("UPDATE momo_shifts SET last_tokens = ? WHERE id = ?").run(tokens, id);
  }

  appendEvent(type: string, data: unknown): StoredEvent {
    const ts = now();
    const r = this.db
      .prepare("INSERT INTO events (ts, type, data) VALUES (?, ?, ?)")
      .run(ts, type, JSON.stringify(data));
    return { id: Number(r.lastInsertRowid), ts, type, data };
  }

  /** 지금 기록된 마지막 이벤트 번호(없으면 0) — SSE 첫 연결이 「지금 이후만」 받게 */
  lastEventId(): number {
    return (this.db.prepare("SELECT MAX(id) AS id FROM events").get() as { id: number | null }).id ?? 0;
  }

  eventsAfter(id: number, limit = 500): StoredEvent[] {
    return (
      this.db.prepare("SELECT * FROM events WHERE id > ? ORDER BY id LIMIT ?").all(id, limit) as Row[]
    ).map((r) => ({ id: r.id as number, ts: r.ts as string, type: r.type as string, data: JSON.parse(r.data as string) }));
  }

  audit(actor: string, action: string, target: string, detail: unknown): void {
    this.db
      .prepare("INSERT INTO audit_log (ts, actor, action, target, detail) VALUES (?, ?, ?, ?, ?)")
      .run(now(), actor, action, target, JSON.stringify(detail));
  }

  // ── 승인 ─────────────────────────────

  createApproval(a: {
    source: ApprovalSource;
    threadId: string | null;
    action: string;
    summary: string;
    detail: string;
    payload: unknown;
    ttlMs: number;
    /** 화이트리스트 자동 실행이면 처음부터 auto_approved */
    auto: boolean;
  }): Approval {
    const id = randomUUID();
    const ts = now();
    const expires = new Date(Date.now() + a.ttlMs).toISOString();
    this.db
      .prepare(
        `INSERT INTO approvals (id, source, thread_id, action, summary, detail, payload, status, decided_by, created_at, expires_at, decided_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        a.source,
        a.threadId,
        a.action,
        a.summary,
        a.detail,
        JSON.stringify(a.payload),
        a.auto ? "auto_approved" : "pending",
        a.auto ? "policy" : null,
        ts,
        expires,
        a.auto ? ts : null,
      );
    return this.getApproval(id)!;
  }

  getApproval(id: string): Approval | undefined {
    const r = this.db.prepare("SELECT * FROM approvals WHERE id = ?").get(id) as Row | undefined;
    return r ? toApproval(r) : undefined;
  }

  listApprovals(f: { status?: ApprovalStatus; threadId?: string; limit?: number } = {}): Approval[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (f.status) {
      where.push("status = ?");
      args.push(f.status);
    }
    if (f.threadId) {
      where.push("thread_id = ?");
      args.push(f.threadId);
    }
    const sql = `SELECT * FROM approvals ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC, rowid DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, f.limit ?? 100) as Row[]).map(toApproval);
  }

  countPending(): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending'").get() as { n: number }).n;
  }

  /** pending 이고 만료 전일 때만 결정한다. 실제로 바꿨으면 true (중복 승인·만료 뒤 승인 방지). */
  decideApproval(id: string, to: "approved" | "denied", at = now()): boolean {
    const r = this.db
      .prepare("UPDATE approvals SET status = ?, decided_by = 'me', decided_at = ? WHERE id = ? AND status = 'pending' AND expires_at > ?")
      .run(to, at, id, at);
    return r.changes === 1;
  }

  /** 만료 시각이 지난 pending 을 expired 로. 바뀐 것만 돌려준다. */
  expireDue(at = now()): Approval[] {
    const due = (this.db.prepare("SELECT id FROM approvals WHERE status = 'pending' AND expires_at <= ?").all(at) as Row[]).map(
      (r) => r.id as string,
    );
    const changed: Approval[] = [];
    for (const id of due) {
      const r = this.db
        .prepare("UPDATE approvals SET status = 'expired', decided_by = 'timeout', decided_at = ? WHERE id = ? AND status = 'pending'")
        .run(at, id);
      if (r.changes === 1) changed.push(this.getApproval(id)!);
    }
    return changed;
  }

  /** 요청한 쪽이 사라져 닫음(withdrawn) 또는 시간 초과(expired). pending 일 때만 바꾼다. */
  closeApproval(id: string, status: "withdrawn" | "expired", by: Decider, at = now()): boolean {
    const r = this.db
      .prepare("UPDATE approvals SET status = ?, decided_by = ?, decided_at = ? WHERE id = ? AND status = 'pending'")
      .run(status, by, at, id);
    return r.changes === 1;
  }

  /** Claude Code 권한 요청 카드(대기 중) — relay 의 요청 ID 로 */
  findPendingCcByReq(reqId: string): Approval | undefined {
    const r = this.db
      .prepare("SELECT * FROM approvals WHERE source = 'cc' AND status = 'pending' AND json_extract(payload, '$.reqId') = ?")
      .get(reqId) as Row | undefined;
    return r ? toApproval(r) : undefined;
  }

  /** 대기 중인 Claude Code 권한 요청 카드들. host 를 주면 그 호스트 것만. */
  listPendingCc(host?: string): Approval[] {
    const rows = host
      ? this.db.prepare("SELECT * FROM approvals WHERE source = 'cc' AND status = 'pending' AND json_extract(payload, '$.host') = ?").all(host)
      : this.db.prepare("SELECT * FROM approvals WHERE source = 'cc' AND status = 'pending'").all();
    return (rows as Row[]).map(toApproval);
  }

  /** 실행 시작 표시. 승인됐고 아직 실행한 적 없을 때만 true — 실행은 최대 한 번. */
  startExecution(id: string): boolean {
    const r = this.db
      .prepare(
        "UPDATE approvals SET exec_status = 'running' WHERE id = ? AND exec_status IS NULL AND status IN ('approved', 'auto_approved')",
      )
      .run(id);
    return r.changes === 1;
  }

  finishExecution(id: string, ok: boolean, result: ExecOutcome): void {
    this.db
      .prepare("UPDATE approvals SET exec_status = ?, exec_result = ?, executed_at = ? WHERE id = ? AND exec_status = 'running'")
      .run(ok ? "succeeded" : "failed", JSON.stringify(result), now(), id);
  }

  /** 기다리는 승인의 payload 를 바꾼다(Claude Code 카드 맥락 채우기 — 2026-11-01 G2). 이미 결정·만료됐으면 false */
  setPendingApprovalPayload(id: string, payload: unknown): boolean {
    return this.db.prepare("UPDATE approvals SET payload = ? WHERE id = ? AND status = 'pending'").run(JSON.stringify(payload), id).changes === 1;
  }

  /** 실행 도중 core 가 죽은 것: 다시 실행하지 않고 실패로 둔다(Google 쪽에서 됐는지 알 수 없음). */
  failInterruptedExecutions(): Approval[] {
    const rows = (this.db.prepare("SELECT id FROM approvals WHERE exec_status = 'running'").all() as Row[]).map((r) => r.id as string);
    for (const id of rows) {
      this.finishExecution(id, false, { text: tr("coreApi.restartedMidExec") });
    }
    return rows.map((id) => this.getApproval(id)!);
  }

  /** thread 에서 결과가 확정됐지만 모모에게 아직 알리지 않은 승인들. 가져가면서 알림 표시. */
  takeUnnotified(threadId: string): Approval[] {
    const rows = (
      this.db
        .prepare(
          `SELECT * FROM approvals WHERE thread_id = ? AND notified = 0
           AND (status IN ('denied', 'expired') OR exec_status IN ('succeeded', 'failed'))
           ORDER BY created_at`,
        )
        .all(threadId) as Row[]
    ).map(toApproval);
    for (const a of rows) this.db.prepare("UPDATE approvals SET notified = 1 WHERE id = ?").run(a.id);
    return rows;
  }

  // ── relay 호스트 ─────────────────────────────

  /** 새 호스트(또는 해제됐던 이름을 다시) 등록. 이미 쓰는 이름이면 false. */
  createHost(name: string, tokenHash: string): boolean {
    const existing = this.getHost(name);
    if (existing && !existing.revokedAt) return false;
    this.db
      .prepare(
        `INSERT INTO relay_hosts (name, token_hash, created_at) VALUES (?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET token_hash = excluded.token_hash, created_at = excluded.created_at,
           revoked_at = NULL, epoch = NULL, last_seq = 0, last_connected_at = NULL, last_seen_at = NULL, version = NULL`,
      )
      .run(name, tokenHash, now());
    return true;
  }

  getHost(name: string): (RelayHost & { tokenHash: string }) | undefined {
    const r = this.db.prepare("SELECT * FROM relay_hosts WHERE name = ?").get(name) as Row | undefined;
    return r ? toHost(r) : undefined;
  }

  listHosts(): RelayHost[] {
    return (this.db.prepare("SELECT * FROM relay_hosts WHERE revoked_at IS NULL ORDER BY name").all() as Row[]).map((r) => {
      const { tokenHash: _t, ...h } = toHost(r);
      return h;
    });
  }

  revokeHost(name: string): boolean {
    return this.db.prepare("UPDATE relay_hosts SET revoked_at = ? WHERE name = ? AND revoked_at IS NULL").run(now(), name).changes === 1;
  }

  /** relay 가 붙음. epoch 가 바뀌었으면(버퍼를 새로 만듦) seq 를 처음부터. 이어 받을 마지막 seq 를 돌려준다. */
  hostConnected(name: string, epoch: string, version: string): number {
    const h = this.getHost(name);
    if (!h) return 0;
    const lastSeq = h.epoch === epoch ? h.lastSeq : 0;
    const ts = now();
    this.db
      .prepare("UPDATE relay_hosts SET epoch = ?, last_seq = ?, version = ?, last_connected_at = ?, last_seen_at = ? WHERE name = ?")
      .run(epoch, lastSeq, version, ts, ts, name);
    return lastSeq;
  }

  /** 이벤트 seq 를 받아들임. 이미 받은 것(중복)이면 false. */
  advanceHostSeq(name: string, seq: number): boolean {
    return (
      this.db.prepare("UPDATE relay_hosts SET last_seq = ?, last_seen_at = ? WHERE name = ? AND last_seq < ?").run(seq, now(), name, seq)
        .changes === 1
    );
  }

  touchHost(name: string): void {
    this.db.prepare("UPDATE relay_hosts SET last_seen_at = ? WHERE name = ?").run(now(), name);
  }

  // ── Claude Code 세션 ─────────────────────────────

  getCcSession(host: string, sessionId: string): CcSession | undefined {
    const r = this.db.prepare(`SELECT ${CC_COLS} FROM cc_sessions WHERE host = ? AND session_id = ?`).get(host, sessionId) as Row | undefined;
    return r ? ccSessionRow(r) : undefined;
  }

  /** 세션 JSON 은 그대로 두고 「지금 한 줄」 칸만 바꾼다(v19). 세션이 없으면 false */
  setCcTaskLine(host: string, sessionId: string, line: string, at: string): boolean {
    return this.db.prepare("UPDATE cc_sessions SET task_line = ?, task_line_at = ? WHERE host = ? AND session_id = ?").run(line, at, host, sessionId).changes === 1;
  }

  /** 세션 JSON 은 그대로 두고 상황 칸만 바꾼다(v23, null 이면 지움). 세션이 없으면 false */
  setCcSituation(host: string, sessionId: string, sit: CcSituation | null): boolean {
    return this.db.prepare("UPDATE cc_sessions SET situation = ? WHERE host = ? AND session_id = ?").run(sit ? JSON.stringify(sit) : null, host, sessionId).changes === 1;
  }

  /** 흐름 기록 한 줄을 넣고, 그 세션의 오래된 것은 keep 개만 남기고 지운다(v19) */
  addCcTimeline(host: string, sessionId: string, item: { at: string; title: string; detail: string | null }, keep = 30): void {
    this.db.prepare("INSERT INTO cc_timeline (host, session_id, at, title, detail) VALUES (?, ?, ?, ?, ?)").run(host, sessionId, item.at, item.title, item.detail);
    this.db
      .prepare(
        "DELETE FROM cc_timeline WHERE host = ? AND session_id = ? AND id NOT IN (SELECT id FROM cc_timeline WHERE host = ? AND session_id = ? ORDER BY id DESC LIMIT ?)",
      )
      .run(host, sessionId, host, sessionId, keep);
  }

  /** 흐름 기록(오래된 것부터, 최근 limit 개) */
  listCcTimeline(host: string, sessionId: string, limit = 30): { at: string; title: string; detail: string | null }[] {
    const rows = this.db
      .prepare("SELECT at, title, detail FROM cc_timeline WHERE host = ? AND session_id = ? ORDER BY id DESC LIMIT ?")
      .all(host, sessionId, limit) as Row[];
    return rows.reverse().map((r) => ({ at: r.at as string, title: r.title as string, detail: (r.detail as string | null) ?? null }));
  }

  /** 상태 문서 haiku 요약(v19). 없으면 undefined */
  getCcStatusSummary(host: string, path: string): { mtime: string; lines: string[]; at: string } | undefined {
    const r = this.db.prepare("SELECT mtime, lines, at FROM cc_status_summaries WHERE host = ? AND path = ?").get(host, path) as Row | undefined;
    if (!r) return undefined;
    try {
      const lines = JSON.parse(r.lines as string) as unknown;
      return Array.isArray(lines) ? { mtime: r.mtime as string, lines: lines.filter((l): l is string => typeof l === "string"), at: r.at as string } : undefined;
    } catch {
      return undefined;
    }
  }

  putCcStatusSummary(host: string, path: string, v: { mtime: string; lines: string[]; at: string }): void {
    this.db
      .prepare(
        `INSERT INTO cc_status_summaries (host, path, mtime, lines, at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(host, path) DO UPDATE SET mtime = excluded.mtime, lines = excluded.lines, at = excluded.at`,
      )
      .run(host, path, v.mtime, JSON.stringify(v.lines), v.at);
  }

  // ── 세션 메모(v20) ─────────────────────────────

  addCcNote(n: { host: string; sessionId: string; cwd: string | null; workspace: string | null; text: string }, at = now()): CcNote {
    const r = this.db
      .prepare("INSERT INTO cc_notes (host, session_id, cwd, workspace, text, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *")
      .get(n.host, n.sessionId, n.cwd, n.workspace, n.text, at, at) as Row;
    return toCcNote(r);
  }

  getCcNote(id: number): CcNote | undefined {
    const r = this.db.prepare("SELECT * FROM cc_notes WHERE id = ?").get(id) as Row | undefined;
    return r ? toCcNote(r) : undefined;
  }

  /** 세션의 메모 전부: 안 끝낸 것(새것부터) → 끝낸 것(끝낸 때 최근부터) */
  listCcNotes(host: string, sessionId: string): CcNote[] {
    return (
      this.db
        .prepare("SELECT * FROM cc_notes WHERE host = ? AND session_id = ? ORDER BY done_at IS NOT NULL, CASE WHEN done_at IS NULL THEN created_at ELSE done_at END DESC, id DESC")
        .all(host, sessionId) as Row[]
    ).map(toCcNote);
  }

  /** 같은 호스트·같은 폴더의 다른 세션들의 안 끝낸 메모(새것부터) */
  listCcNotesInFolder(host: string, cwd: string, exceptSessionId: string): CcNote[] {
    return (
      this.db
        .prepare("SELECT * FROM cc_notes WHERE host = ? AND cwd = ? AND session_id != ? AND done_at IS NULL ORDER BY created_at DESC, id DESC")
        .all(host, cwd, exceptSessionId) as Row[]
    ).map(toCcNote);
  }

  /** 세션마다 안 끝낸 메모 수 — 열쇠 "host/sessionId" */
  countOpenCcNotes(): Map<string, number> {
    const rows = this.db.prepare("SELECT host, session_id, COUNT(*) AS n FROM cc_notes WHERE done_at IS NULL GROUP BY host, session_id").all() as Row[];
    return new Map(rows.map((r) => [`${r.host as string}/${r.session_id as string}`, Number(r.n)]));
  }

  /** 글·끝냄·보냄을 바꾼다. done: true 면 끝낸 때를 지금으로(이미 끝냈으면 그대로), false 면 되살림. 없으면 undefined */
  updateCcNote(id: number, patch: { text?: string | undefined; done?: boolean | undefined; sent?: boolean | undefined }, at = now()): CcNote | undefined {
    const r = this.db
      .prepare(
        `UPDATE cc_notes SET
           text = COALESCE(?, text),
           done_at = CASE WHEN ? IS NULL THEN done_at WHEN ? = 1 THEN COALESCE(done_at, ?) ELSE NULL END,
           sent_at = CASE WHEN ? = 1 THEN ? ELSE sent_at END,
           updated_at = ?
         WHERE id = ? RETURNING *`,
      )
      .get(
        patch.text ?? null,
        patch.done === undefined ? null : 1,
        patch.done ? 1 : 0,
        at,
        patch.sent ? 1 : 0,
        at,
        at,
        id,
      ) as Row | undefined;
    return r ? toCcNote(r) : undefined;
  }

  /** 메모를 다른 세션으로 옮긴다(세션 ID·폴더·워크스페이스를 그 세션 것으로). 없으면 undefined */
  moveCcNote(id: number, to: { host: string; sessionId: string; cwd: string | null; workspace: string | null }, at = now()): CcNote | undefined {
    const r = this.db
      .prepare("UPDATE cc_notes SET host = ?, session_id = ?, cwd = ?, workspace = ?, updated_at = ? WHERE id = ? RETURNING *")
      .get(to.host, to.sessionId, to.cwd, to.workspace, at, id) as Row | undefined;
    return r ? toCcNote(r) : undefined;
  }

  deleteCcNote(id: number): boolean {
    return this.db.prepare("DELETE FROM cc_notes WHERE id = ?").run(id).changes === 1;
  }

  putCcSession(s: CcSession): void {
    // 「지금 한 줄」·상황은 행 칸(task_line·situation)에만 — JSON 에 넣지 않는다(읽을 때 붙임)
    const { taskLine: _t, taskLineAt: _ta, situation: _sit, ...data } = s;
    this.db
      .prepare(
        // 숨긴 세션이 다시 살아나면(끝나지 않은 상태로 저장) 숨김을 푼다(v14)
        `INSERT INTO cc_sessions (host, session_id, pane, state, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(host, session_id) DO UPDATE SET pane = excluded.pane, state = excluded.state, updated_at = excluded.updated_at, data = excluded.data,
           hidden_at = CASE WHEN excluded.state = 'ended' THEN cc_sessions.hidden_at ELSE NULL END`,
      )
      .run(s.host, s.sessionId, s.pane, s.state, s.updatedAt, JSON.stringify(data));
  }

  // ── ACP 세션 대화 칸(O-58, v42 acp_items) ──
  /** relay 가 보낸 칸을 넣거나 바꾼다. reset 이면 그 세션 칸을 먼저 다 지운다(relay 가 처음부터 다시 보냄) */
  putAcpItems(host: string, sessionId: string, items: readonly { ord: number; rev: number; item: { id: string; at: string } }[], reset: boolean): void {
    this.db.exec("BEGIN");
    try {
      if (reset) this.db.prepare("DELETE FROM acp_items WHERE host = ? AND session_id = ?").run(host, sessionId);
      const put = this.db.prepare(
        `INSERT INTO acp_items (host, session_id, item_id, ord, rev, at, data) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(host, session_id, item_id) DO UPDATE SET ord = excluded.ord, rev = excluded.rev, at = excluded.at, data = excluded.data`,
      );
      for (const x of items) put.run(host, sessionId, x.item.id, x.ord, x.rev, x.item.at, JSON.stringify(x.item));
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /**
   * ACP 칸 한 쪽. before: 그 ord 앞의 마지막 limit 개(없으면 끝에서 limit 개). after: rev 가 그보다 큰 칸 전부(바뀐 것 — 차례대로, 많아도 limit*4 까지).
   * 돌려준 칸은 ord 차례.
   */
  acpItems(host: string, sessionId: string, o: { before?: number; after?: number; limit: number }): { ord: number; rev: number; data: string }[] {
    let rows: Row[];
    if (o.after !== undefined) {
      rows = this.db.prepare("SELECT ord, rev, data FROM acp_items WHERE host = ? AND session_id = ? AND rev > ? ORDER BY ord LIMIT ?").all(host, sessionId, o.after, o.limit * 4) as Row[];
    } else {
      rows = (
        this.db
          .prepare(`SELECT ord, rev, data FROM acp_items WHERE host = ? AND session_id = ?${o.before !== undefined ? " AND ord < ?" : ""} ORDER BY ord DESC LIMIT ?`)
          .all(...(o.before !== undefined ? [host, sessionId, o.before, o.limit] : [host, sessionId, o.limit])) as Row[]
      ).reverse();
    }
    return rows.map((r) => ({ ord: Number(r.ord), rev: Number(r.rev), data: String(r.data) }));
  }

  /** ACP 세션 칸 판: 가장 큰 rev 와 칸 수 */
  acpItemsStat(host: string, sessionId: string): { maxRev: number; count: number } {
    const r = this.db.prepare("SELECT COALESCE(MAX(rev), 0) AS m, COUNT(*) AS n FROM acp_items WHERE host = ? AND session_id = ?").get(host, sessionId) as Row;
    return { maxRev: Number(r.m), count: Number(r.n) };
  }

  /** 끝나지 않은 세션 전부 + since 이후에 바뀐 세션(목록에서 지운 세션은 빼고) */
  listCcSessions(since: string): CcSession[] {
    return (
      this.db.prepare(`SELECT ${CC_COLS} FROM cc_sessions WHERE hidden_at IS NULL AND (state != 'ended' OR updated_at >= ?) ORDER BY updated_at DESC`).all(since) as Row[]
    ).map(ccSessionRow);
  }

  /**
   * 세션 바꾸기 목록(2026-12-10 「다른 프로젝트 세션으로 바로 이동」). 최근 것부터 limit 개.
   * q 가 없으면: 숨기지 않은 세션 중 끝나지 않았거나 since 이후에 바뀐 것.
   * q 가 있으면: 숨긴 것·오래된 것까지 전체에서 이름·터미널 제목·폴더·브랜치·호스트·마지막 요청·하는 일 한 줄·세션 ID 에 q 가 든 것(LIKE — 영문은 대소문자 무시)
   * + keys(워크스페이스 이름이 맞은 세션 키 「host/sessionId」).
   */
  findCcSessions(o: { since: string; limit: number; q?: string; keys?: string[] }): CcSession[] {
    const q = o.q?.trim();
    if (!q)
      return (
        this.db
          .prepare(`SELECT ${CC_COLS} FROM cc_sessions WHERE hidden_at IS NULL AND (state != 'ended' OR updated_at >= ?) ORDER BY updated_at DESC LIMIT ?`)
          .all(o.since, o.limit) as Row[]
      ).map(ccSessionRow);
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const hay = ["name", "title", "cwd", "branch", "lastPrompt"].map((k) => `coalesce(json_extract(data, '$.${k}'), '')`).join(" || char(10) || ");
    return (
      this.db
        .prepare(
          `SELECT ${CC_COLS} FROM cc_sessions
           WHERE (${hay} || char(10) || host || char(10) || session_id || char(10) || coalesce(task_line, '')) LIKE ? ESCAPE '\\'
              OR (host || '/' || session_id) IN (SELECT value FROM json_each(?))
           ORDER BY updated_at DESC LIMIT ?`,
        )
        .all(like, JSON.stringify(o.keys ?? []), o.limit) as Row[]
    ).map(ccSessionRow);
  }

  /** 끝난 세션을 목록에서 숨긴다(행은 남는다). 숨겼으면 true, 끝나지 않았거나 없거나 이미 숨겼으면 false */
  hideCcSession(host: string, sessionId: string): boolean {
    return (
      this.db.prepare("UPDATE cc_sessions SET hidden_at = ? WHERE host = ? AND session_id = ? AND state = 'ended' AND hidden_at IS NULL").run(now(), host, sessionId).changes === 1
    );
  }

  ccSessionHidden(host: string, sessionId: string): boolean {
    const r = this.db.prepare("SELECT hidden_at FROM cc_sessions WHERE host = ? AND session_id = ?").get(host, sessionId) as Row | undefined;
    return !!r?.hidden_at;
  }

  /** 호스트의 끝나지 않은 세션들 */
  liveCcSessions(host: string): CcSession[] {
    return (this.db.prepare(`SELECT ${CC_COLS} FROM cc_sessions WHERE host = ? AND state != 'ended'`).all(host) as Row[]).map(ccSessionRow);
  }

  // ── 웹 푸시 구독 ─────────────────────────────

  upsertPushSubscription(p: { endpoint: string; p256dh: string; auth: string; label: string }): void {
    this.db
      .prepare(
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, label, created_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label, failures = 0`,
      )
      .run(p.endpoint, p.p256dh, p.auth, p.label, now());
  }

  listPushSubscriptions(): PushSubscriptionRow[] {
    return (this.db.prepare("SELECT * FROM push_subscriptions ORDER BY created_at").all() as Row[]).map((r) => ({
      endpoint: r.endpoint as string,
      p256dh: r.p256dh as string,
      auth: r.auth as string,
      label: r.label as string,
      createdAt: r.created_at as string,
      lastOkAt: (r.last_ok_at as string | null) ?? null,
      failures: r.failures as number,
    }));
  }

  deletePushSubscription(endpoint: string): boolean {
    return this.db.prepare("DELETE FROM push_subscriptions WHERE endpoint = ?").run(endpoint).changes === 1;
  }

  markPush(endpoint: string, ok: boolean): void {
    if (ok) this.db.prepare("UPDATE push_subscriptions SET last_ok_at = ?, failures = 0 WHERE endpoint = ?").run(now(), endpoint);
    else this.db.prepare("UPDATE push_subscriptions SET failures = failures + 1 WHERE endpoint = ?").run(endpoint);
  }

  // ── 작은 설정 값 ─────────────────────────────

  getKv(key: string): string | undefined {
    const r = this.db.prepare("SELECT value FROM kv WHERE key = ?").get(key) as Row | undefined;
    return r ? (r.value as string) : undefined;
  }

  setKv(key: string, value: string): void {
    this.db.prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
  }

  // ── 상시 청취 대화(③) ─────────────────────────────

  openConversation(deviceId: string): ListenConversation | null {
    const r = this.db.prepare("SELECT * FROM listen_conversations WHERE status = 'open' AND device_id = ? ORDER BY id DESC LIMIT 1").get(deviceId) as Row | undefined;
    return r ? toConversation(r) : null;
  }

  openConversations(): ListenConversation[] {
    return (this.db.prepare("SELECT * FROM listen_conversations WHERE status = 'open'").all() as Row[]).map(toConversation);
  }

  createConversation(deviceId: string, startedAt: string): ListenConversation {
    const r = this.db
      .prepare("INSERT INTO listen_conversations (device_id, started_at, ended_at, status) VALUES (?, ?, ?, 'open') RETURNING *")
      .get(deviceId, startedAt, startedAt) as Row;
    return toConversation(r);
  }

  /** 문장 하나를 더하고 대화의 시작·끝·수를 늘린다 */
  addSegment(conversationId: number, seg: Omit<ListenSegment, "id" | "conversationId">): ListenSegment {
    this.db.exec("BEGIN");
    try {
      const r = this.db
        .prepare("INSERT INTO listen_segments (conversation_id, start_at, end_at, text, speaker, stream, lang) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *")
        .get(conversationId, seg.startAt, seg.endAt, seg.text, seg.speaker, seg.stream, seg.lang) as Row;
      this.db
        .prepare(
          `UPDATE listen_conversations SET segments = segments + 1, chars = chars + ?,
             started_at = MIN(started_at, ?), ended_at = MAX(ended_at, ?) WHERE id = ?`,
        )
        .run(seg.text.length, seg.startAt, seg.endAt, conversationId);
      this.db.exec("COMMIT");
      return toSegment(r);
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** open 일 때만 닫는다(두 번 닫히지 않게) */
  closeConversation(id: number, closedAt: string): boolean {
    return this.db.prepare("UPDATE listen_conversations SET status = 'closed', closed_at = ? WHERE id = ? AND status = 'open'").run(closedAt, id).changes === 1;
  }

  setDecision(id: number, d: { decision: "keep" | "discard"; by: "rule" | "llm" | "fail_open"; rule: string | null; reason: string | null; at: string }): void {
    this.db
      .prepare("UPDATE listen_conversations SET decision = ?, decided_by = ?, decision_rule = ?, decision_reason = ?, decided_at = ? WHERE id = ?")
      .run(d.decision, d.by, d.rule, d.reason, d.at, id);
  }

  setLabel(id: number, label: "keep" | "discard" | null, at: string): boolean {
    return this.db.prepare("UPDATE listen_conversations SET label = ?, labeled_at = ? WHERE id = ?").run(label, label ? at : null, id).changes === 1;
  }

  /** 닫혔는데 아직 판단 안 한 대화(오래된 것부터) */
  undecidedConversations(): ListenConversation[] {
    return (this.db.prepare("SELECT * FROM listen_conversations WHERE status = 'closed' AND decision IS NULL ORDER BY started_at").all() as Row[]).map(toConversation);
  }

  /** 이 대화 바로 앞의 버리지 않은 대화(같은 기기) */
  previousKeptConversation(deviceId: string, beforeStartedAt: string): ListenConversation | null {
    const r = this.db
      .prepare(
        "SELECT * FROM listen_conversations WHERE device_id = ? AND started_at < ? AND (decision IS NULL OR decision = 'keep') ORDER BY started_at DESC LIMIT 1",
      )
      .get(deviceId, beforeStartedAt) as Row | undefined;
    return r ? toConversation(r) : null;
  }

  getConversation(id: number): ListenConversation | null {
    const r = this.db.prepare("SELECT * FROM listen_conversations WHERE id = ?").get(id) as Row | undefined;
    return r ? toConversation(r) : null;
  }

  /** from ≤ 시작 < to 인 대화(최근 것 먼저) */
  listConversations(from: string, to: string, limit = 200): ListenConversation[] {
    return (
      this.db.prepare("SELECT * FROM listen_conversations WHERE started_at >= ? AND started_at < ? ORDER BY started_at DESC LIMIT ?").all(from, to, limit) as Row[]
    ).map(toConversation);
  }

  /** 문장 번호(id)들로 문장 읽기(들은 대화 카드의 근거 문장) — 없는 번호는 빠진다. 시각순 */
  segmentsByIds(ids: number[]): ListenSegment[] {
    const out: ListenSegment[] = [];
    const uniq = [...new Set(ids)].filter((x) => Number.isInteger(x));
    for (let i = 0; i < uniq.length; i += 500) {
      const part = uniq.slice(i, i + 500);
      out.push(...(this.db.prepare(`SELECT s.*, ${VOICE_NAME} FROM listen_segments s WHERE s.id IN (${part.map(() => "?").join(",")})`).all(...part) as Row[]).map(toSegment));
    }
    return out.sort((a, b) => (a.startAt < b.startAt ? -1 : a.startAt > b.startAt ? 1 : a.id - b.id));
  }

  listSegments(conversationId: number): ListenSegment[] {
    return (this.db.prepare(`SELECT s.*, ${VOICE_NAME} FROM listen_segments s WHERE s.conversation_id = ? ORDER BY s.start_at, s.id`).all(conversationId) as Row[]).map(toSegment);
  }

  /** from ≤ 문장 시작 < to 인 문장(버림 판단된 대화는 뺀다) — 모모 transcripts_read 시각 범위. 시각순 */
  segmentsBetween(from: string, to: string, limit = 5000): ListenSegment[] {
    return (
      this.db
        .prepare(
          `SELECT s.*, ${VOICE_NAME} FROM listen_segments s JOIN listen_conversations c ON c.id = s.conversation_id
           WHERE s.start_at >= ? AND s.start_at < ? AND (c.decision IS NULL OR c.decision <> 'discard') ORDER BY s.start_at, s.id LIMIT ?`,
        )
        .all(from, to, limit) as Row[]
    ).map(toSegment);
  }

  /** 같은 대화에서 이 문장 앞(먼저 들어온 것), from 뒤에 끝난 문장들 */
  segmentsBefore(conversationId: number, beforeId: number, from: string): ListenSegment[] {
    return (
      this.db
        .prepare("SELECT * FROM listen_segments WHERE conversation_id = ? AND id < ? AND end_at >= ? ORDER BY start_at, id")
        .all(conversationId, beforeId, from) as Row[]
    ).map(toSegment);
  }

  // ── 힌트 기록(실시간 비서, 1단계 "들은 제안" 표) ─────────────────────────────

  addSuggestion(s: Omit<ListenSuggestion, "id" | "shown" | "shownAt" | "acceptedAt" | "score" | "scoredAt">): ListenSuggestion {
    const r = this.db
      .prepare(
        `INSERT INTO listen_suggestions (scene, device_id, conversation_id, segment_id, kind, title, due, due_time, confidence, quote, rule, said_at, created_at, lag_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(
        s.scene,
        s.deviceId,
        s.conversationId,
        s.segmentId,
        s.kind,
        s.title,
        s.due,
        s.dueTime,
        s.confidence,
        s.quote,
        s.rule,
        s.saidAt,
        s.createdAt,
        s.lagMs,
      ) as Row;
    return toSuggestion(r);
  }

  getSuggestion(id: number): ListenSuggestion | null {
    const r = this.db.prepare("SELECT * FROM listen_suggestions WHERE id = ?").get(id) as Row | undefined;
    return r ? toSuggestion(r) : null;
  }

  /** 최근 것 먼저. score "none" 은 점수 안 매긴 것만 */
  listSuggestions(o: { limit?: number; score?: HintScore | "none"; scene?: string } = {}): ListenSuggestion[] {
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (o.score === "none") where.push("score IS NULL");
    else if (o.score) (where.push("score = ?"), args.push(o.score));
    if (o.scene) (where.push("scene = ?"), args.push(o.scene));
    const sql = `SELECT * FROM listen_suggestions ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC, id DESC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, o.limit ?? 300) as Row[]).map(toSuggestion);
  }

  /** 이 기기의 마지막 판단 */
  lastSuggestion(deviceId: string): ListenSuggestion | null {
    const r = this.db.prepare("SELECT * FROM listen_suggestions WHERE device_id = ? ORDER BY created_at DESC, id DESC LIMIT 1").get(deviceId) as Row | undefined;
    return r ? toSuggestion(r) : null;
  }

  /** 안경 표시 결과 */
  markSuggestionShown(id: number, shown: HintShown, at: string | null): void {
    this.db.prepare("UPDATE listen_suggestions SET shown = ?, shown_at = ? WHERE id = ?").run(shown, at, id);
  }

  /** 안경에서 눌러 담음 — 그 기기에 띄운 것이고 since 뒤에 띄웠을 때만(한 번만) */
  acceptSuggestion(id: number, deviceId: string, at: string, since: string): boolean {
    return (
      this.db
        .prepare("UPDATE listen_suggestions SET accepted_at = ? WHERE id = ? AND device_id = ? AND shown = 'glasses' AND shown_at >= ? AND accepted_at IS NULL")
        .run(at, id, deviceId, since).changes === 1
    );
  }

  /** 여러 개에 같은 점수(null 이면 지움) — 바뀐 수 */
  scoreSuggestions(ids: number[], score: HintScore | null, at: string): number {
    if (!ids.length) return 0;
    const q = this.db.prepare("UPDATE listen_suggestions SET score = ?, scored_at = ? WHERE id = ?");
    this.db.exec("BEGIN");
    try {
      let n = 0;
      for (const id of ids) n += Number(q.run(score, score ? at : null, id).changes);
      this.db.exec("COMMIT");
      return n;
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** 남아 있는 기록의 집계용 줄(글 없음) */
  suggestionMarks(scene?: string): HintMark[] {
    const rows = (
      scene
        ? this.db.prepare("SELECT scene, created_at, score, shown, accepted_at FROM listen_suggestions WHERE scene = ?").all(scene)
        : this.db.prepare("SELECT scene, created_at, score, shown, accepted_at FROM listen_suggestions").all()
    ) as Row[];
    return rows.map(toMark);
  }

  /**
   * 지울 때가 된 기록을 지운다 — 지운 것의 집계용 줄을 돌려준다(기간별 셈을 이어 가려고).
   * 점수도 없고 담지도 않은 것은 bareBefore 전, 점수를 매겼거나 담은 것은 keptBefore 전에 생겼으면.
   */
  addLocations(deviceId: string, points: LocationPoint[]): void {
    const st = this.db.prepare("INSERT INTO listen_locations (device_id, at, lat, lon, acc, speed) VALUES (?, ?, ?, ?, ?, ?)");
    this.db.exec("BEGIN");
    try {
      for (const p of points) st.run(deviceId, p.at, p.lat, p.lon, p.acc, p.speed);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  /** [from, to) 위치 점(시각 순) */
  locations(from: string, to: string): (LocationPoint & { deviceId: string })[] {
    const rows = this.db.prepare("SELECT * FROM listen_locations WHERE at >= ? AND at < ? ORDER BY at, id").all(from, to) as Row[];
    return rows.map(toLocation);
  }

  lastLocation(): (LocationPoint & { deviceId: string }) | null {
    const r = this.db.prepare("SELECT * FROM listen_locations ORDER BY at DESC, id DESC LIMIT 1").get() as Row | undefined;
    return r ? toLocation(r) : null;
  }

  /** 머문 곳 이름 캐시(name 은 JSON) */
  placeNames(keys: string[]): Map<string, string> {
    const out = new Map<string, string>();
    const st = this.db.prepare("SELECT name FROM listen_place_names WHERE key = ?");
    for (const k of keys) {
      const r = st.get(k) as Row | undefined;
      if (r) out.set(k, String(r.name));
    }
    return out;
  }

  setPlaceName(key: string, name: string, at: string): void {
    this.db.prepare("INSERT INTO listen_place_names (key, name, fetched_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET name = excluded.name, fetched_at = excluded.fetched_at").run(key, name, at);
  }

  deletePlaceNamesBefore(before: string): number {
    return Number(this.db.prepare("DELETE FROM listen_place_names WHERE fetched_at < ?").run(before).changes);
  }

  /** 지운 수 */
  deleteLocationsBefore(before: string): number {
    return Number(this.db.prepare("DELETE FROM listen_locations WHERE at < ?").run(before).changes);
  }

  addSoundMinute(m: Omit<SoundMinute, "id">): void {
    this.db
      .prepare("INSERT INTO listen_sounds (device_id, minute_at, windows, main, groups, top) VALUES (?, ?, ?, ?, ?, ?)")
      .run(m.deviceId, m.minuteAt, m.windows, m.main, JSON.stringify(m.groups), JSON.stringify(m.top));
  }

  /** [from, to) 분 요약(분 순서) */
  soundMinutes(from: string, to: string): SoundMinute[] {
    const rows = this.db.prepare("SELECT * FROM listen_sounds WHERE minute_at >= ? AND minute_at < ? ORDER BY minute_at, id").all(from, to) as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      deviceId: String(r.device_id),
      minuteAt: String(r.minute_at),
      windows: Number(r.windows),
      main: String(r.main),
      groups: JSON.parse(String(r.groups)) as SoundMinute["groups"],
      top: JSON.parse(String(r.top)) as SoundMinute["top"],
    }));
  }

  /** 지운 수 */
  deleteSoundsBefore(before: string): number {
    return Number(this.db.prepare("DELETE FROM listen_sounds WHERE minute_at < ?").run(before).changes);
  }

  addSong(m: Omit<ListenSong, "id">): ListenSong {
    const r = this.db
      .prepare("INSERT INTO listen_songs (device_id, at, artist, title, album, link) VALUES (?, ?, ?, ?, ?, ?)")
      .run(m.deviceId, m.at, m.artist, m.title, m.album, m.link);
    return { id: Number(r.lastInsertRowid), ...m };
  }

  /** [from, to) 찾은 노래(시각 순) */
  songs(from: string, to: string): ListenSong[] {
    const rows = this.db.prepare("SELECT * FROM listen_songs WHERE at >= ? AND at < ? ORDER BY at, id").all(from, to) as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      deviceId: String(r.device_id),
      at: String(r.at),
      artist: String(r.artist),
      title: String(r.title),
      album: r.album === null ? null : String(r.album),
      link: r.link === null ? null : String(r.link),
    }));
  }

  /** 지운 수 */
  deleteSongsBefore(before: string): number {
    return Number(this.db.prepare("DELETE FROM listen_songs WHERE at < ?").run(before).changes);
  }

  deleteStaleSuggestions(bareBefore: string, keptBefore: string): HintMark[] {
    this.db.exec("BEGIN");
    try {
      const where =
        "FROM listen_suggestions WHERE (score IS NULL AND accepted_at IS NULL AND created_at < ?) OR ((score IS NOT NULL OR accepted_at IS NOT NULL) AND created_at < ?)";
      const rows = this.db.prepare(`SELECT scene, created_at, score, shown, accepted_at ${where}`).all(bareBefore, keptBefore) as Row[];
      this.db.prepare(`DELETE ${where}`).run(bareBefore, keptBefore);
      this.db.exec("COMMIT");
      return rows.map(toMark);
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }

  // ── 한눈에 대화 묶음 요약 캐시 ─────────────────

  getTalkSummary(firstConversationId: number): TalkSummary | null {
    const r = this.db.prepare("SELECT * FROM listen_talk_summaries WHERE first_conversation_id = ?").get(firstConversationId) as Row | undefined;
    return r ? toTalkSummary(r) : null;
  }

  /**
   * 묶음 요약(+ 정리 항목)을 적는다(시도 수는 하나씩 늘린다). 같은 첫 대화 번호면 덮어쓴다.
   * 같은 묶음인데 이번에 못 받은 것(null)은 전 값을 둔다 — v12 요약이 있는 묶음의 항목 받기가 실패해도 요약은 남게.
   * insights 를 아예 안 넘기면(요약만 받은 옛 길) 항목 시도 수는 안 센다.
   */
  saveTalkSummary(
    s: Pick<TalkSummary, "firstConversationId" | "lastConversationId" | "startedAt" | "endedAt" | "summary" | "model"> & { insights?: string | null },
    at: string,
  ): TalkSummary {
    const r = this.db
      .prepare(
        `INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, attempts, insights, insights_attempts, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
         ON CONFLICT(first_conversation_id) DO UPDATE SET
           attempts = CASE WHEN last_conversation_id = excluded.last_conversation_id THEN attempts + 1 ELSE 1 END,
           insights_attempts = CASE WHEN last_conversation_id = excluded.last_conversation_id THEN insights_attempts + excluded.insights_attempts ELSE excluded.insights_attempts END,
           summary = CASE WHEN last_conversation_id = excluded.last_conversation_id THEN COALESCE(excluded.summary, summary) ELSE excluded.summary END,
           insights = CASE WHEN last_conversation_id = excluded.last_conversation_id THEN COALESCE(excluded.insights, insights) ELSE excluded.insights END,
           last_conversation_id = excluded.last_conversation_id, started_at = excluded.started_at, ended_at = excluded.ended_at,
           model = excluded.model, updated_at = excluded.updated_at
         RETURNING *`,
      )
      .get(s.firstConversationId, s.lastConversationId, s.startedAt, s.endedAt, s.summary, s.model, s.insights ?? null, s.insights === undefined ? 0 : 1, at, at) as Row;
    return toTalkSummary(r);
  }

  /** 요약 캐시 전부(오래된 묶음부터) — 옛 요약 찾기(pnpm insights:regen) */
  listTalkSummaries(): TalkSummary[] {
    return (this.db.prepare("SELECT * FROM listen_talk_summaries ORDER BY started_at, first_conversation_id").all() as Row[]).map(toTalkSummary);
  }

  /** 정리 항목만 고친다(할 일 → 승인 번호 적기) */
  setTalkInsights(firstConversationId: number, insights: string): boolean {
    return this.db.prepare("UPDATE listen_talk_summaries SET insights = ? WHERE first_conversation_id = ?").run(insights, firstConversationId).changes === 1;
  }

  /** from ≤ 대화 시작 < to 인 대화들의 문장 중 글에 낱말이 든 것(대화마다 앞 것 하나씩). 대소문자 무시(영문) */
  searchSegments(from: string, to: string, word: string, limit = 500): ListenSegment[] {
    const like = `%${word.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    return (
      this.db
        .prepare(
          // MIN 과 함께 고른 칸은 그 줄(가장 이른 문장)의 값이다(SQLite)
          `SELECT s.*, MIN(s.start_at) AS first_at FROM listen_segments s JOIN listen_conversations c ON c.id = s.conversation_id
           WHERE c.started_at >= ? AND c.started_at < ? AND s.text LIKE ? ESCAPE '\\'
           GROUP BY s.conversation_id LIMIT ?`,
        )
        .all(from, to, like, limit) as Row[]
    ).map(toSegment);
  }

  /**
   * from ≤ 대화 시작 < to 인 대화들의 문장 중 글에 낱말이 든 것 전부(버림 판단된 대화는 뺀다, 시각순, limit 개까지) — 들은 것 묻기·주간 찾기(O-59).
   * searchSegments 와 달리 대화마다 하나가 아니다. 대소문자 무시(영문)
   */
  findSegments(from: string, to: string, word: string, limit = 500): ListenSegment[] {
    const like = `%${word.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    return (
      this.db
        .prepare(
          `SELECT s.*, ${VOICE_NAME} FROM listen_segments s JOIN listen_conversations c ON c.id = s.conversation_id
           WHERE c.started_at >= ? AND c.started_at < ? AND (c.decision IS NULL OR c.decision <> 'discard') AND s.text LIKE ? ESCAPE '\\'
           ORDER BY s.start_at, s.id LIMIT ?`,
        )
        .all(from, to, like, limit) as Row[]
    ).map(toSegment);
  }

  /** from ≤ 시작 < to 인 대화 중 버림 판단된 것의 수(들은 것 「버린 소리 n」) */
  countDiscarded(from: string, to: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS n FROM listen_conversations WHERE decision = 'discard' AND started_at >= ? AND started_at < ?").get(from, to) as { n: number }).n;
  }

  /** 이 대화들에서 나온 힌트 기록(오래된 것부터) */
  suggestionsForConversations(ids: number[]): ListenSuggestion[] {
    if (ids.length === 0) return [];
    return (
      this.db.prepare(`SELECT * FROM listen_suggestions WHERE conversation_id IN (${ids.map(() => "?").join(",")}) ORDER BY said_at, id`).all(...ids) as Row[]
    ).map(toSuggestion);
  }

  /** 묶음이 끝난 시각이 before 보다 앞인 요약을 지운다 — 지운 수 */
  deleteTalkSummariesBefore(before: string): number {
    return Number(this.db.prepare("DELETE FROM listen_talk_summaries WHERE ended_at < ?").run(before).changes);
  }

  listAudit(limit = 100): AuditEntry[] {
    return (this.db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT ?").all(limit) as Row[]).map((r) => ({
      id: r.id as number,
      ts: r.ts as string,
      actor: r.actor as string,
      action: r.action as string,
      target: r.target as string,
      detail: JSON.parse(r.detail as string),
    }));
  }
}

function toConversation(r: Row): ListenConversation {
  return {
    id: r.id as number,
    deviceId: r.device_id as string,
    startedAt: r.started_at as string,
    endedAt: r.ended_at as string,
    status: r.status as ListenConversation["status"],
    closedAt: (r.closed_at as string | null) ?? null,
    segments: r.segments as number,
    chars: r.chars as number,
    decision: (r.decision as ListenConversation["decision"]) ?? null,
    decidedBy: (r.decided_by as ListenConversation["decidedBy"]) ?? null,
    decisionRule: (r.decision_rule as string | null) ?? null,
    decisionReason: (r.decision_reason as string | null) ?? null,
    decidedAt: (r.decided_at as string | null) ?? null,
    label: (r.label as ListenConversation["label"]) ?? null,
  };
}

function toSuggestion(r: Row): ListenSuggestion {
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: Number(r.id),
    scene: r.scene as string,
    deviceId: r.device_id as string,
    conversationId: num(r.conversation_id),
    segmentId: num(r.segment_id),
    kind: r.kind as string,
    title: r.title as string,
    due: (r.due as string | null) ?? null,
    dueTime: (r.due_time as string | null) ?? null,
    confidence: num(r.confidence),
    quote: r.quote as string,
    rule: r.rule as string,
    saidAt: r.said_at as string,
    createdAt: r.created_at as string,
    lagMs: num(r.lag_ms),
    shown: (r.shown as HintShown | null) ?? null,
    shownAt: (r.shown_at as string | null) ?? null,
    acceptedAt: (r.accepted_at as string | null) ?? null,
    score: (r.score as HintScore | null) ?? null,
    scoredAt: (r.scored_at as string | null) ?? null,
  };
}

function toMark(r: Row): HintMark {
  return {
    scene: r.scene as string,
    createdAt: r.created_at as string,
    score: (r.score as HintScore | null) ?? null,
    shown: (r.shown as HintShown | null) ?? null,
    accepted: r.accepted_at !== null && r.accepted_at !== undefined,
  };
}

function toTalkSummary(r: Row): TalkSummary {
  return {
    firstConversationId: r.first_conversation_id as number,
    lastConversationId: r.last_conversation_id as number,
    startedAt: r.started_at as string,
    endedAt: r.ended_at as string,
    summary: (r.summary as string | null) ?? null,
    model: r.model as string,
    attempts: r.attempts as number,
    insights: (r.insights as string | null) ?? null,
    insightsAttempts: Number(r.insights_attempts ?? 0),
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
  };
}

/** 문장(s)에 붙은 목소리의 이름(voices — g2/voice-id.ts) */
const VOICE_NAME = "(SELECT v.name FROM voice_segments x JOIN voices v ON v.id = x.voice_id WHERE x.segment_id = s.id) AS voice";

function toSegment(r: Row): ListenSegment {
  return {
    id: r.id as number,
    conversationId: r.conversation_id as number,
    startAt: r.start_at as string,
    endAt: r.end_at as string,
    text: r.text as string,
    speaker: (r.speaker as string | null) ?? null,
    stream: (r.stream as number | null) ?? null,
    lang: (r.lang as string | null) ?? null,
    ...(r.voice ? { voice: r.voice as string } : {}),
  };
}

function toShift(r: Row): MomoShift {
  return {
    id: Number(r.id),
    threadId: r.thread_id as string,
    sdkSessionId: r.sdk_session_id as string,
    startedAt: r.started_at as string,
    endedAt: (r.ended_at as string | null) ?? null,
    startReason: r.start_reason as string,
    endReason: (r.end_reason as string | null) ?? null,
    seed: r.seed as string,
    seedChars: Number(r.seed_chars),
    promptHash: r.prompt_hash as string,
    lastTokens: r.last_tokens === null || r.last_tokens === undefined ? null : Number(r.last_tokens),
    throughAt: (r.through_at as string | null) ?? null,
  };
}

function toFact(r: Row): Fact {
  return {
    id: Number(r.id),
    kind: r.kind as string,
    subject: r.subject as string,
    text: r.text as string,
    keywords: r.keywords as string,
    saidBy: r.said_by as string,
    sourceType: (r.source_type as string | null) ?? null,
    sourceId: (r.source_id as string | null) ?? null,
    createdBy: r.created_by as string,
    createdAt: r.created_at as string,
    validFrom: r.valid_from as string,
    validTo: (r.valid_to as string | null) ?? null,
    supersededBy: r.superseded_by === null || r.superseded_by === undefined ? null : Number(r.superseded_by),
  };
}
