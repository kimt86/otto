// 구독 사용량 집계(2026-11-18 사용자 「사용량 페이지에 구독량 … 일별로 몇 % 썼고 프로젝트나 세션별로 몇 % 썼고」).
//   - 표본: 계정 사용량을 읽을 때마다(accounts.ts onUsage) 계정별 7일 사용률을 cc_limit_samples 에. 값이 바뀔 때만 새 줄.
//   - 집계: 이웃한 두 표본 사이에 오른 %(같은 7일 창)를 그 사이의 토큰 기록(cc_tokens)에 견적 무게로 나눈다 → 날·프로젝트·세션별 %.
//     새 창의 첫 표본과, 쌓기 전(첫 표본 — 그때 지금 계정이던 것만)은 창 시작(초기화 시각 − 7일)에서 0% 로 본다.
//   - 견적 무게 = 모델 API 단가($/100만 토큰) × 토큰(입력·캐시 쓰기 1.25배·캐시 읽기·출력). 구독 한도가 실제로 어떻게 세는지는 공개돼 있지 않아 가정이다.
//     Claude 가 아닌 모델은 0. 사이에 토큰 기록이 없으면 「기록 없는 사용」.
//   - 한계: 계정을 바꾼 직전·직후 구간은 두 계정 토큰이 섞일 수 있다. 5시간 창은 보지 않는다.
//   - 11-18 사용량 화면 한 장(시안 A 「한도 띠」): % 는 지금 계정 표본만 센다. 기간 cycle = 지금 계정의 7일 창 시작 시각부터(cycleStart —
//     토큰 집계도 같은 시각에서 센다), today 는 오늘 0시와 창 시작 중 늦은 쪽부터. 30d 는 주기 목록(cycles — 표본 전 주기는 % 없음).
import { localDay, zonedMs } from "@otto/shared/tz";
import type { DatabaseSync } from "node:sqlite";
import { sessionOwnName, workspaceName } from "@otto/shared/workspace";
import type { SubUsageCycle, SubUsageSummary, TokenRange } from "@otto/shared";
import type { Repo } from "../db/repo.ts";
import { AGENT_HOST } from "./tokens.ts";

const WEEK = 7 * 86_400_000;
const KEEP_DAYS = 90;
const RANGE_DAYS: Record<Exclude<TokenRange, "cycle">, number> = { today: 1, "7d": 7, "30d": 30 };
/** 같은 7일 창으로 보는 초기화 시각 차이 */
const SAME_WINDOW_MS = 3600_000;
export const UNTRACKED = "기록 없는 사용"; // i18n-ignore — 웹(cc-screen/usage.tsx)과 맞춘 열쇠 값

const kstDate = (ms: number) => localDay(ms);

/** 모델 단가($/100만 토큰: 입력·출력·캐시 읽기 — claude-api 가격표 2026-11-03). 모르는 Claude 모델은 종류로, Claude 가 아니면 null */
export function modelPrice(model: string): { input: number; output: number; read: number } | null {
  if (!model.startsWith("claude-")) return null;
  if (/fable-5-2|mythos-5-2/.test(model)) return { input: 8, output: 40, read: 0.2 };
  if (/fable|mythos/.test(model)) return { input: 10, output: 50, read: 1 };
  if (/opus-5-5/.test(model)) return { input: 4, output: 20, read: 0.2 };
  if (/opus/.test(model)) return { input: 5, output: 25, read: 0.5 };
  if (/sonnet-5/.test(model)) return { input: 2, output: 10, read: model.includes("5-5") ? 0.1 : 0.2 };
  if (/sonnet/.test(model)) return { input: 3, output: 15, read: 0.3 };
  if (/haiku-5-5/.test(model)) return { input: 0.1, output: 0.5, read: 0.01 };
  if (/haiku/.test(model)) return { input: 1, output: 5, read: 0.1 };
  return { input: 4, output: 20, read: 0.2 };
}

/** 응답 묶음의 견적 무게 */
export function tokenWeight(model: string, t: { input: number; cacheWrite: number; cacheRead: number; output: number }): number {
  const p = modelPrice(model);
  return p ? p.input * (t.input + 1.25 * t.cacheWrite) + p.read * t.cacheRead + p.output * t.output : 0;
}

interface Sample {
  account: string;
  at: string;
  percent: number;
  resets_at: string;
  seen_at: string;
  cur: number;
}

export class SubUsageStore {
  private readonly db: DatabaseSync;
  private readonly repo: Repo;
  private readonly now: () => number;

  constructor(repo: Repo, now: () => number = Date.now) {
    this.repo = repo;
    this.db = repo.db;
    this.now = now;
  }

  /** 계정 사용률 한 번 적기. 새 줄을 넣었으면 true(같은 값이면 seen_at 만) */
  sample(account: string, w: { percent: number; resetsAt: string | null } | null | undefined, when: string, current: boolean): boolean {
    if (!w?.resetsAt || !Number.isFinite(w.percent) || Number.isNaN(Date.parse(w.resetsAt)) || Number.isNaN(Date.parse(when))) return false;
    // 시각은 토큰 기록과 같은 모양(밀리초까지의 UTC ISO)으로 — cswap 은 「…34Z」「…845485+00:00」 처럼 준다(글자 비교가 어긋남)
    const at = new Date(when).toISOString();
    const weekly = { percent: w.percent, resetsAt: new Date(w.resetsAt).toISOString() };
    const last = this.db.prepare("SELECT * FROM cc_limit_samples WHERE account = ? ORDER BY at DESC LIMIT 1").get(account) as Sample | undefined;
    if (last && at <= last.at) return false;
    if (last && Math.round(last.percent) === Math.round(weekly.percent) && sameWindow(last.resets_at, weekly.resetsAt)) {
      this.db.prepare("UPDATE cc_limit_samples SET seen_at = ? WHERE account = ? AND at = ?").run(at, account, last.at);
      return false;
    }
    this.db.prepare("INSERT INTO cc_limit_samples (account, at, percent, resets_at, seen_at, cur) VALUES (?, ?, ?, ?, ?, ?)").run(account, at, weekly.percent, weekly.resetsAt, at, current ? 1 : 0);
    return true;
  }

  /** 지금 계정: cur 로 적은 가장 최근 표본의 계정(없으면 가장 최근 표본의 계정). 표본이 없으면 null */
  currentAccount(): string | null {
    const r = (this.db.prepare("SELECT account FROM cc_limit_samples ORDER BY cur DESC, at DESC LIMIT 1").get() as { account: string } | undefined) ?? null;
    return r?.account ?? null;
  }

  /**
   * 이번 7일 창(지금 계정): 시작 = 마지막 표본의 초기화 시각 − 7일. 초기화 시각이 지났는데 새 표본이 아직 없으면 7일씩 앞으로.
   * 표본이 없으면 null. resetsAt 은 마지막 표본 값(앞으로 민 창이면 null — 그 창의 표본이 아직 없음).
   */
  cycle(account = this.currentAccount()): { start: number; end: number; resetsAt: string | null } | null {
    if (!account) return null;
    const last = this.db.prepare("SELECT resets_at FROM cc_limit_samples WHERE account = ? ORDER BY at DESC LIMIT 1").get(account) as { resets_at: string } | undefined;
    if (!last) return null;
    let end = Date.parse(last.resets_at);
    const now = this.now();
    let moved = false;
    while (end <= now) {
      end += WEEK;
      moved = true;
    }
    return { start: end - WEEK, end, resetsAt: moved ? null : last.resets_at };
  }

  /** 이번 7일 창 시작 시각(UTC ISO — 토큰 기록 시각과 같은 모양). 표본이 없으면 null(부르는 쪽이 최근 7일로) */
  cycleStart(): string | null {
    const c = this.cycle();
    return c ? new Date(c.start).toISOString() : null;
  }

  summary(range: TokenRange): SubUsageSummary {
    const nowMs = this.now();
    const to = kstDate(nowMs);
    const account = this.currentAccount();
    const cyc = this.cycle(account);
    // 세기 시작(시각): cycle 은 창 시작(표본이 없으면 지금 − 7일), today 는 오늘 0시와 창 시작 중 늦은 쪽(초기화 날 앞 창 몫을 섞지 않게)
    let rangeStart: number;
    let fallback = false;
    if (range === "cycle") {
      fallback = !cyc;
      rangeStart = cyc ? cyc.start : nowMs - WEEK;
    } else {
      const from = kstDate(Date.parse(`${to}T12:00:00Z`) - (RANGE_DAYS[range] - 1) * 86_400_000);
      rangeStart = zonedMs(from);
      if (range === "today" && cyc) rangeStart = Math.max(rangeStart, cyc.start);
    }
    const from = range === "cycle" ? kstDate(rangeStart) : kstDate(Date.parse(`${to}T12:00:00Z`) - (RANGE_DAYS[range] - 1) * 86_400_000);
    const nDays = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1;
    const days = new Map<string, { date: string; percent: number; est: boolean; projects: Record<string, number> }>();
    for (let i = 0; i < nDays; i++) {
      const d = new Date(Date.parse(`${from}T12:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);
      days.set(d, { date: d, percent: 0, est: false, projects: {} });
    }
    const projects = new Map<string, { percent: number; sessions: Set<string> }>();
    const sessions = new Map<string, { host: string; sessionId: string; project: string; percent: number }>();
    const models = new Map<string, number>();
    let total = 0;
    let untracked = 0;
    const startIso = new Date(rangeStart).toISOString();
    const give = (date: string, project: string, session: { host: string; sessionId: string; model: string } | null, pct: number, est: boolean) => {
      const day = days.get(date);
      if (!day || pct <= 0) return;
      day.percent += pct;
      day.projects[project] = (day.projects[project] ?? 0) + pct;
      if (est) day.est = true;
      total += pct;
      if (!session) {
        untracked += pct;
        return;
      }
      models.set(session.model, (models.get(session.model) ?? 0) + pct);
      const p = projects.get(project) ?? { percent: 0, sessions: new Set<string>() };
      p.percent += pct;
      const key = `${session.host}/${session.sessionId}`;
      p.sessions.add(key);
      projects.set(project, p);
      const s = sessions.get(key) ?? { host: session.host, sessionId: session.sessionId, project, percent: 0 };
      s.percent += pct;
      sessions.set(key, s);
    };

    const all = this.db.prepare("SELECT * FROM cc_limit_samples ORDER BY account, at").all() as unknown as Sample[];
    // % 는 지금 계정 것만 센다 — 두 계정은 한도가 따로라 더하면 「7일 한도의 %」가 아니게 된다(11-18 이번 주기: 몫을 더하면 지금 사용률)
    const mine = all.filter((s) => s.account === account);
    const tokens = this.db.prepare(
      `SELECT date(datetime(at, '+9 hours')) AS d, host, session_id AS sid, MAX(project) AS project, model,
              SUM(input) AS input, SUM(cache_write) AS cw, SUM(cache_read) AS cr, SUM(output) AS output
       FROM cc_tokens WHERE at > ? AND at <= ? GROUP BY d, host, session_id, model`,
    );
    for (let i = 0; i < mine.length; i++) {
      const s = mine[i]!;
      const prev = i > 0 ? mine[i - 1]! : null;
      const end = Date.parse(s.at);
      if (end <= rangeStart) continue;
      const windowStart = Date.parse(s.resets_at) - WEEK;
      const same = prev && sameWindow(prev.resets_at, s.resets_at);
      // 쌓기 전 구간은 그때 지금 계정이던 것만(두 계정에 같은 토큰을 두 번 나누지 않게)
      if (!prev && !s.cur) continue;
      const start = same ? Date.parse(prev.at) : Math.max(windowStart, prev ? Date.parse(prev.at) : windowStart);
      const delta = s.percent - (same ? prev.percent : 0);
      if (delta <= 0 || end <= start) continue;
      const est = !prev;
      // 기간 밖 날의 몫은 give 가 버린다(날 칸이 없음) — 무게 합에는 들어가 기간 안 몫이 부풀지 않는다
      const rows = tokens.all(new Date(start).toISOString(), s.at) as Record<string, unknown>[];
      const parts = rows
        .map((r) => ({
          d: String(r.d),
          host: String(r.host),
          sid: String(r.sid),
          project: String(r.project),
          model: String(r.model),
          w: tokenWeight(String(r.model), { input: Number(r.input), cacheWrite: Number(r.cw), cacheRead: Number(r.cr), output: Number(r.output) }),
        }))
        .filter((r) => r.w > 0);
      const sum = parts.reduce((a, r) => a + r.w, 0);
      if (sum <= 0) {
        // 쌓기 전 구간에 토큰 기록이 없으면 어느 날 것인지 알 수 없다 → 나누지 않는다
        if (est) continue;
        give(kstDate(end), UNTRACKED, null, delta, est);
        continue;
      }
      for (const r of parts) give(r.d, r.project, { host: r.host, sessionId: r.sid, model: r.model }, (delta * r.w) / sum, est);
    }

    const latest = new Map<string, Sample>();
    for (const s of all) latest.set(s.account, s);
    const since = all.reduce<string | null>((m, s) => (m === null || s.at < m ? s.at : m), null);
    const fresh = this.db.prepare("SELECT SUM(input) + SUM(cache_write) + SUM(output) AS f FROM cc_tokens WHERE host = ? AND session_id = ? AND at >= ?");
    return {
      range,
      from,
      to,
      start: startIso,
      fallback,
      account,
      total,
      untracked,
      byDay: [...days.values()],
      byProject: [...projects.entries()].map(([project, p]) => ({ project, percent: p.percent, sessions: p.sessions.size })).sort((a, b) => b.percent - a.percent),
      byModel: [...models.entries()].map(([model, percent]) => ({ model, percent })).sort((a, b) => b.percent - a.percent),
      topSessions: [...sessions.values()]
        .sort((a, b) => b.percent - a.percent)
        .slice(0, 10)
        .map((x) => {
          const s = x.host === AGENT_HOST ? undefined : this.repo.getCcSession(x.host, x.sessionId);
          const f = Number((fresh.get(x.host, x.sessionId, startIso) as { f: number | null } | undefined)?.f ?? 0);
          return { ...x, name: s ? sessionOwnName(s) || null : null, workspace: s ? workspaceName(s) || null : null, fresh: f };
        }),
      ...(range === "30d" ? { cycles: this.cycles(mine, cyc, rangeStart) } : {}),
      accounts: [...latest.values()].map((s) => ({ account: s.account, percent: s.percent, resetsAt: s.resets_at, at: s.seen_at })),
      since,
    };
  }

  /**
   * 30일 보기의 주기 목록(새 주기부터): 지금 계정 표본의 창마다(초기화 시각이 1시간 안이면 같은 창) 마지막 표본의 % ·
   * 가장 오래된 창 앞은 7일씩 거슬러 잡아 % 없이(null) · 각 주기에 새로 처리한 토큰(모든 계정 — 계정 바꾼 주기는 섞인다).
   */
  private cycles(mine: Sample[], cyc: { start: number; end: number } | null, rangeStart: number): SubUsageCycle[] {
    if (!cyc) return [];
    const wins: { start: number; end: number; percent: number | null }[] = [];
    for (const s of mine) {
      const last = wins.at(-1);
      const end = Date.parse(s.resets_at);
      if (last && Math.abs(last.end - end) < SAME_WINDOW_MS) {
        // 마지막 표본의 초기화 시각으로(cycleStart 와 같은 경계)
        Object.assign(last, { start: end - WEEK, end, percent: s.percent });
        continue;
      }
      wins.push({ start: end - WEEK, end, percent: s.percent });
    }
    // 초기화가 지났는데 새 창의 표본이 아직 없으면 그 창(앞으로 민 것)을 % 없이 더한다
    if (!wins.length || cyc.end - wins.at(-1)!.end >= SAME_WINDOW_MS) wins.push({ start: cyc.start, end: cyc.end, percent: null });
    for (let e = wins[0]!.start; e > rangeStart; e -= WEEK) wins.unshift({ start: e - WEEK, end: e, percent: null });
    const now = this.now();
    const sum = this.db.prepare("SELECT SUM(input) + SUM(cache_write) + SUM(output) AS f FROM cc_tokens WHERE at >= ? AND at < ?");
    return wins
      .filter((w) => w.end > rangeStart)
      .reverse()
      .map((w) => {
        const start = new Date(w.start).toISOString();
        const end = new Date(w.end).toISOString();
        return {
          start,
          end,
          percent: w.percent,
          fresh: Number((sum.get(start, end) as { f: number | null } | undefined)?.f ?? 0),
          current: w.start <= now && now < w.end,
        };
      });
  }

  /** 오래된 표본 지우기 */
  sweep(): number {
    return Number(this.db.prepare("DELETE FROM cc_limit_samples WHERE at < ?").run(new Date(this.now() - KEEP_DAYS * 86_400_000).toISOString()).changes);
  }
}

function sameWindow(a: string, b: string): boolean {
  return Math.abs(Date.parse(a) - Date.parse(b)) < SAME_WINDOW_MS;
}
