// Claude Code 토큰 사용량(2026-10-31 사용자 「세션 토큰량 쓰는 걸 추적하는 시스템 + OTTO 앱에서 보게」 — research/2026-10-31-토큰-추적/기준.md).
//   - relay 가 보낸 기록(tokens)과 core 가 직접 읽은 OTTO 에이전트 기록(data/claude-config/projects, 호스트 「OTTO」·프로젝트 「OTTO 앱」)을 cc_tokens 표에.
//   - 같은 응답은 (호스트, id) 로 한 번만(마지막 값). 90일 지나면 지운다.
//   - 집계(GET /api/cc/tokens): 기간(이번 주기 — 7일 창 시작 시각부터·오늘·7일·30일, 주인 시간대 날) — 프로젝트별·날마다·모델별·많이 쓴 세션 10개.
import { localDay, zonedMs } from "@otto/shared/tz";
import type { DatabaseSync } from "node:sqlite";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import type { TokenRange, TokenRecord, TokenSums, TokenSummary } from "@otto/shared";
import { TokenScanner } from "@otto/shared/cc-tokens-scan";
import type { Repo } from "../db/repo.ts";

export const TOKEN_KEEP_DAYS = 90;
/** OTTO 에이전트 기록의 호스트·프로젝트 이름(새로 쓰는 줄) */
export const AGENT_HOST = "OTTO";
export const AGENT_PROJECT = "OTTO 앱"; // i18n-ignore — 저장되는 프로젝트 이름 값(웹 cc-screen/usage.tsx 가 비교해 화면 이름으로 바꾼다)
/** 모모 때 쌓인 에이전트 기록의 호스트 이름 — 모모 DB 를 이어받으므로(O-06) 세션 표에서 찾지 않는 이름으로 함께 본다 */
export const LEGACY_AGENT_HOSTS: readonly string[] = ["모모"]; // i18n-ignore — 저장된 옛 호스트 이름 값
const isAgentHost = (h: string) => h === AGENT_HOST || LEGACY_AGENT_HOSTS.includes(h);
const RANGE_DAYS: Record<Exclude<TokenRange, "cycle">, number> = { today: 1, "7d": 7, "30d": 30 };
const WEEK = 7 * 86_400_000;

const kstDate = (ms: number) => localDay(ms);
/** 주인 시간대 날짜 00:00 의 UTC ISO */
const kstStart = (date: string) => new Date(zonedMs(date)).toISOString();

type Row = Record<string, unknown>;
const SUMS = "SUM(input) AS input, SUM(cache_write) AS cw, SUM(cache_read) AS cr, SUM(output) AS output, COUNT(*) AS n";
const FRESH = "(SUM(input) + SUM(cache_write) + SUM(output))";
const sums = (r: Row): TokenSums => ({
  input: Number(r.input ?? 0),
  cacheWrite: Number(r.cw ?? 0),
  cacheRead: Number(r.cr ?? 0),
  output: Number(r.output ?? 0),
  responses: Number(r.n ?? 0),
});

export class TokenStore {
  private readonly db: DatabaseSync;
  private readonly repo: Repo;
  private readonly now: () => number;

  constructor(repo: Repo, now: () => number = Date.now) {
    this.repo = repo;
    this.db = repo.db;
    this.now = now;
  }

  /** 기록 묶음 저장(같은 응답은 마지막 값으로). 넣은(바꾼) 줄 수 */
  add(host: string, records: readonly TokenRecord[]): number {
    if (!records.length) return 0;
    const st = this.db.prepare(
      `INSERT INTO cc_tokens (host, msg_id, session_id, project, model, at, input, cache_write, cache_read, output, sub)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (host, msg_id) DO UPDATE SET session_id = excluded.session_id, project = excluded.project, model = excluded.model, at = excluded.at,
         input = excluded.input, cache_write = excluded.cache_write, cache_read = excluded.cache_read, output = excluded.output, sub = excluded.sub`,
    );
    let n = 0;
    this.db.exec("BEGIN");
    try {
      for (const r of records) n += Number(st.run(host, r.id, r.sessionId, r.project, r.model, r.at, r.input, r.cacheWrite, r.cacheRead, r.output, r.sub ? 1 : 0).changes);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return n;
  }

  /**
   * 세션마다 마지막 답의 모델 ID(본 대화만 — 서브 에이전트·<synthetic> 빼고, 최근 days 일). 열쇠 "호스트/세션 ID".
   * 코드 세션 머리의 지금 모델(11-10)에 쓴다. 같은 시각이면 아무거나.
   */
  /** 요즘 본 모델 ID 들(서브 에이전트 포함 — 모델 바꾸기 시트가 종류별 최신 판 이름을 보이려고, 11-10) */
  recentModelIds(days = 90): string[] {
    const since = new Date(this.now() - days * 86_400_000).toISOString();
    return (this.db.prepare(`SELECT DISTINCT model FROM cc_tokens WHERE at >= ? AND model LIKE 'claude-%'`).all(since) as { model: string }[]).map((r) => r.model);
  }

  lastModels(days = 14): Map<string, { model: string; at: string }> {
    const since = new Date(this.now() - days * 86_400_000).toISOString();
    const rows = this.db
      .prepare(`SELECT host, session_id AS sid, model, MAX(at) AS at FROM cc_tokens WHERE at >= ? AND sub = 0 AND model LIKE 'claude-%' GROUP BY host, session_id`)
      .all(since) as { host: string; sid: string; model: string; at: string }[];
    return new Map(rows.map((r) => [`${r.host}/${r.sid}`, { model: r.model, at: r.at }]));
  }

  /**
   * 기간 집계 — 기간은 주인 시간대 날짜(오늘 포함 N일). cycle 은 cycleStart(7일 창 시작 시각 — SubUsageStore.cycleStart)부터 지금까지,
   * 날마다는 그 시각의 주인 시간대 날짜부터 오늘까지. cycleStart 가 없으면(사용률 표본 없음) 지금 − 7일부터 세고 fallback 을 붙인다.
   */
  summary(range: TokenRange, cycleStart?: string | null): TokenSummary {
    const now = this.now();
    const to = kstDate(now);
    let from: string;
    let since: string;
    let fallback = false;
    if (range === "cycle") {
      const ms = cycleStart ? Date.parse(cycleStart) : Number.NaN;
      fallback = !Number.isFinite(ms);
      since = new Date(fallback ? now - WEEK : ms).toISOString();
      from = kstDate(Date.parse(since));
    } else {
      from = kstDate(Date.parse(`${to}T12:00:00Z`) - (RANGE_DAYS[range] - 1) * 86_400_000);
      since = kstStart(from);
    }
    const nDays = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
    const q = (sql: string, ...a: (string | number)[]) => this.db.prepare(sql).all(...a) as Row[];
    const totals = sums((q(`SELECT ${SUMS} FROM cc_tokens WHERE at >= ?`, since)[0] ?? {}) as Row);
    const byProject = q(
      `SELECT project, ${SUMS}, COUNT(DISTINCT host || ' ' || session_id) AS sessions FROM cc_tokens WHERE at >= ? GROUP BY project ORDER BY ${FRESH} DESC`,
      since,
    ).map((r) => ({ project: String(r.project), sessions: Number(r.sessions), ...sums(r) }));
    // 날마다(주인 시간대): 비어 있는 날도 0 으로
    const dayRows = q(
      `SELECT date(datetime(at, '+9 hours')) AS d, project, ${SUMS} FROM cc_tokens WHERE at >= ? GROUP BY d, project`,
      since,
    );
    const days = new Map<string, TokenSums & { date: string; projects: Record<string, number> }>();
    for (let i = 0; i < nDays; i++) {
      const d = new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
      days.set(d, { date: d, input: 0, cacheWrite: 0, cacheRead: 0, output: 0, responses: 0, projects: {} });
    }
    for (const r of dayRows) {
      const day = days.get(String(r.d));
      if (!day) continue;
      const s = sums(r);
      day.input += s.input;
      day.cacheWrite += s.cacheWrite;
      day.cacheRead += s.cacheRead;
      day.output += s.output;
      day.responses += s.responses;
      day.projects[String(r.project)] = s.input + s.cacheWrite + s.output;
    }
    const byModel = q(`SELECT model, ${SUMS} FROM cc_tokens WHERE at >= ? GROUP BY model ORDER BY ${FRESH} DESC`, since).map((r) => ({
      model: String(r.model),
      ...sums(r),
    }));
    const topSessions = q(
      `SELECT host, session_id, MAX(project) AS project, MAX(at) AS last_at, ${SUMS} FROM cc_tokens WHERE at >= ? GROUP BY host, session_id ORDER BY ${FRESH} DESC LIMIT 10`,
      since,
    ).map((r) => {
      const host = String(r.host);
      const sessionId = String(r.session_id);
      const s = isAgentHost(host) ? undefined : this.repo.getCcSession(host, sessionId);
      return {
        host,
        sessionId,
        project: String(r.project),
        name: s ? sessionOwnName(s) || null : null,
        workspace: s ? workspaceName(s) || null : null,
        lastAt: String(r.last_at),
        ...sums(r),
      };
    });
    const hosts = q("SELECT host, MAX(at) AS last_at FROM cc_tokens GROUP BY host ORDER BY host").map((r) => ({ host: String(r.host), lastAt: String(r.last_at) }));
    return { range, from, to, start: since, ...(range === "cycle" ? { fallback } : {}), totals, byProject, byDay: [...days.values()], byModel, topSessions, hosts };
  }

  /**
   * 모모 때 이미 쌓인 응답(LEGACY_AGENT_HOSTS 에 같은 msg_id)은 뺀다 — 바꿔치기 뒤 지난 대화의 세션 기록(jsonl)을
   * OTTO claude-config 로 옮겨 오면(C2-1) 그 안의 옛 응답이 호스트 「OTTO」로 한 번 더 세지는 것을 막는다.
   */
  withoutLegacy(records: readonly TokenRecord[]): TokenRecord[] {
    if (!records.length || !LEGACY_AGENT_HOSTS.length) return [...records];
    const st = this.db.prepare(`SELECT 1 FROM cc_tokens WHERE host IN (${LEGACY_AGENT_HOSTS.map(() => "?").join(", ")}) AND msg_id = ? LIMIT 1`);
    return records.filter((r) => !st.get(...LEGACY_AGENT_HOSTS, r.id));
  }

  /** 오래된 줄 지우기. 지운 수 */
  sweep(): number {
    const before = new Date(this.now() - TOKEN_KEEP_DAYS * 86_400_000).toISOString();
    return Number(this.db.prepare("DELETE FROM cc_tokens WHERE at < ?").run(before).changes);
  }
}

/** OTTO 에이전트(Agent SDK) 기록을 core 가 직접 이어 읽어 넣는다 — relay 를 거치지 않으니 받았다는 답 없이 저장 뒤 바로 위치 저장 */
export class AgentTokenReader {
  private readonly scanner: TokenScanner;
  private readonly store: TokenStore;

  constructor(o: { root: string; statePath: string; store: TokenStore; now?: () => number }) {
    this.store = o.store;
    this.scanner = new TokenScanner({
      root: o.root,
      statePath: o.statePath,
      project: () => AGENT_PROJECT,
      sinceMs: 35 * 86_400_000,
      maxBytes: 16 * 1024 * 1024,
      ...(o.now ? { now: o.now } : {}),
    });
  }

  /** 한 번 읽어 넣기. 더 남았나 */
  tick(): boolean {
    const b = this.scanner.scan();
    this.store.add(AGENT_HOST, this.store.withoutLegacy(b.records));
    b.commit();
    return b.more;
  }
}
