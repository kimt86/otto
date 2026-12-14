// 계획 처음부터 다시 · 지난 계획 되살리기(O-41).
// - 처음부터 다시(reset): 지금 계획을 kv `plan.archive.<id>` 한 덩이(JSON)로 남긴 뒤 비운다. 지우지 않고 보관한다.
//   비우는 것 = 지금·앞으로의 목표(period_end ≥ 오늘 — 올해·다가오는 해·이번 달·이번 주, 상태 무관)와 그 장애물 kv,
//   인생 층(방향·영역), 계획 인터뷰 상태 kv(plan.interview.*). 기간이 끝난 목표·돌아보기·상한·기록·매일 질문·일기·할 일은 그대로.
//   목표에 묶인 할 일은 떼기만 하고(트리거 goals_unlink), 프로젝트 목표 태그는 지워진다(같은 트리거) — 둘 다 덩이에 적어 두었다가 되살린다.
// - 되살리기(restore): 덩이를 그대로 되넣는다(같은 목표 id). 지금 계획이 있으면 replace 일 때만 — 지금 것은 먼저 보관된다.
//   할 일은 아직 있고 다른 목표에 묶이지 않았을 때만, 태그는 프로젝트가 아직 있을 때만 다시 잇는다. 되살린 덩이는 목록에서 빠진다.
// - 마이그레이션 없이 kv 만 쓴다(더하기만 — 옛 core 는 이 열쇠를 모른 채 돈다). 감사 로그 plan.reset·plan.restore.
import { randomUUID } from "node:crypto";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { t } from "../i18n.ts";
import { today } from "./period.ts";
import { PlanError } from "./store.ts";

const ARCHIVE_PREFIX = "plan.archive.";
const INTERVIEW_PREFIX = "plan.interview.";
const OBSTACLE_PREFIX = "plan.goal.obstacle.";
const LEVEL_ORDER: Record<string, number> = { year: 0, month: 1, week: 2 };

/** 처음부터 다시 확인 시트에 보이는 셈(지울 것 · 떼어 낼 것) */
export interface ResetCounts {
  /** 비울 목표(진행 중·끝냄) — 층별 */
  year: number;
  month: number;
  week: number;
  /** 인생 층: 방향 문장이 있나 · 영역 수 */
  direction: boolean;
  areas: number;
  /** 확정하지 않은 인터뷰 */
  interviews: number;
  /** 떼어 낼 할 일 묶음 · 프로젝트 목표 태그 */
  todos: number;
  tags: number;
}

export interface ArchiveSummary {
  id: string;
  /** 보관한 때(ISO) · 그날(한국 날짜) */
  at: string;
  day: string;
  /** 「12월 11일까지의 계획」 */
  label: string;
  counts: ResetCounts;
  /** 대표 문장 몇 줄(방향 첫 줄·올해 목표) — 목록에서 무엇인지 알아보게 */
  lines: string[];
}

interface GoalRow {
  id: string;
  level: string;
  period_start: string;
  period_end: string;
  text: string;
  parent_id: string | null;
  measure_json: string;
  status: string;
  done_at: string | null;
  sort: number;
  created_at: string;
  updated_at: string;
  source: string | null;
  from_goal_id: string | null;
}

interface Snapshot {
  v: 1;
  goals: GoalRow[];
  /** 덩이 밖(기간이 끝난) 목표가 덩이 안 목표에 묶여 있던 것 — 지우면 FK 가 비우므로 되살릴 때 다시 잇는다 */
  childLinks: { id: string; parentId: string }[];
  obstacles: Record<string, string>;
  todos: { id: string; goalId: string }[];
  tags: { projectId: string; goalId: string; suggested: number; createdAt: string }[];
  seen: { projectId: string; goalId: string; at: string }[];
  life: { direction: string; updatedAt: string } | null;
  areas: { name: string; vision: string; sort: number }[];
  kv: Record<string, string>;
}

interface Stored extends Omit<ArchiveSummary, "id"> {
  snapshot: Snapshot;
}

export class ArchiveConflict extends Error {
  readonly counts: ResetCounts;
  constructor(message: string, counts: ResetCounts) {
    super(message);
    this.counts = counts;
  }
}

export const archiveLabel = (day: string): string => t("coreWork.planChatArchiveLabel", { m: Number(day.slice(5, 7)), d: Number(day.slice(8, 10)) });

export interface PlanArchiveDeps {
  repo: Repo;
  bus?: EventBus | undefined;
  now?: () => number;
}

export class PlanArchive {
  private readonly repo: Repo;
  private readonly bus: EventBus | undefined;
  private readonly now: () => number;

  constructor(d: PlanArchiveDeps) {
    this.repo = d.repo;
    this.bus = d.bus;
    this.now = d.now ?? Date.now;
  }

  private get db() {
    return this.repo.db;
  }

  private kvLike(prefix: string): { key: string; value: string }[] {
    return this.db.prepare("SELECT key, value FROM kv WHERE substr(key, 1, ?) = ? ORDER BY key").all(prefix.length, prefix) as { key: string; value: string }[];
  }

  private liveGoals(): GoalRow[] {
    return this.db.prepare("SELECT * FROM goals WHERE period_end >= ? ORDER BY period_start, sort, created_at, id").all(today(this.now())) as unknown as GoalRow[];
  }

  private snapshot(): Snapshot {
    const goals = this.liveGoals();
    const ids = new Set(goals.map((g) => g.id));
    const idList = [...ids];
    const inList = (col: string) => (idList.length ? `${col} IN (${idList.map(() => "?").join(", ")})` : "0");
    const obstacles: Record<string, string> = {};
    for (const id of idList) {
      const v = this.repo.getKv(`${OBSTACLE_PREFIX}${id}`);
      if (v !== undefined) obstacles[id] = v;
    }
    const childLinks = (this.db.prepare(`SELECT id, parent_id FROM goals WHERE ${inList("parent_id")}`).all(...idList) as { id: string; parent_id: string }[])
      .filter((r) => !ids.has(r.id))
      .map((r) => ({ id: r.id, parentId: r.parent_id }));
    const todos = (this.db.prepare(`SELECT id, goal_id FROM todos WHERE ${inList("goal_id")}`).all(...idList) as { id: number | string; goal_id: string }[]).map((r) => ({ id: String(r.id), goalId: r.goal_id }));
    const tags = (this.db.prepare(`SELECT project_id, goal_id, suggested, created_at FROM project_goal_tags WHERE ${inList("goal_id")}`).all(...idList) as { project_id: string; goal_id: string; suggested: number; created_at: string }[]).map(
      (r) => ({ projectId: r.project_id, goalId: r.goal_id, suggested: r.suggested, createdAt: r.created_at }),
    );
    const seen = (this.db.prepare(`SELECT project_id, goal_id, at FROM plan_tag_seen WHERE ${inList("goal_id")}`).all(...idList) as { project_id: string; goal_id: string; at: string }[]).map((r) => ({
      projectId: r.project_id,
      goalId: r.goal_id,
      at: r.at,
    }));
    const lp = this.db.prepare("SELECT direction_md, updated_at FROM life_plan WHERE id = 1").get() as { direction_md: string; updated_at: string } | undefined;
    const areas = this.db.prepare("SELECT name, vision, sort FROM life_areas ORDER BY sort, id").all() as { name: string; vision: string; sort: number }[];
    const kv: Record<string, string> = {};
    for (const r of this.kvLike(INTERVIEW_PREFIX)) kv[r.key] = r.value;
    return { v: 1, goals, childLinks, obstacles, todos, tags, seen, life: lp ? { direction: lp.direction_md, updatedAt: lp.updated_at } : null, areas, kv };
  }

  private countsOf(s: Snapshot): ResetCounts {
    const live = s.goals.filter((g) => g.status === "active" || g.status === "done");
    const n = (l: string) => live.filter((g) => g.level === l).length;
    let interviews = 0;
    for (const [k, v] of Object.entries(s.kv)) {
      if (k === `${INTERVIEW_PREFIX}latest`) continue;
      try {
        const st = JSON.parse(v) as { confirmedAt?: unknown };
        if (!st.confirmedAt) interviews += 1;
      } catch {
        // 깨진 상태는 세지 않는다(그래도 보관·비움)
      }
    }
    return {
      year: n("year"),
      month: n("month"),
      week: n("week"),
      direction: !!s.life?.direction.trim(),
      areas: s.areas.length,
      interviews,
      todos: s.todos.length,
      tags: s.tags.length,
    };
  }

  /** 비울 것이 있나(목표 · 인생 층 · 인터뷰 상태 하나라도) */
  private hasAny(s: Snapshot): boolean {
    return s.goals.length > 0 || !!s.life?.direction.trim() || s.areas.length > 0 || Object.keys(s.kv).length > 0;
  }

  /** 확인 시트: 지금 비우면 무엇이 보관되나 */
  preview(): { counts: ResetCounts; empty: boolean; label: string } {
    const s = this.snapshot();
    return { counts: this.countsOf(s), empty: !this.hasAny(s), label: archiveLabel(today(this.now())) };
  }

  /** 처음부터 다시: 지금 계획을 보관하고 비운다. 비울 것이 없으면 invalid */
  reset(actor = "me", why: "reset" | "replace" = "reset"): ArchiveSummary {
    const s = this.snapshot();
    if (!this.hasAny(s)) throw new PlanError("invalid", t("coreWork.planChatNothingToReset"));
    const at = new Date(this.now()).toISOString();
    const day = today(this.now());
    const id = `${this.now().toString(36)}-${randomUUID().slice(0, 8)}`;
    const counts = this.countsOf(s);
    const year = s.goals.filter((g) => g.level === "year" && (g.status === "active" || g.status === "done")).map((g) => g.text);
    const lines = [...(s.life?.direction.trim() ? [s.life.direction.trim().split("\n")[0]!] : []), ...year].slice(0, 3);
    const stored: Stored = { at, day, label: archiveLabel(day), counts, lines, snapshot: s };
    this.db.exec("BEGIN");
    try {
      this.repo.setKv(`${ARCHIVE_PREFIX}${id}`, JSON.stringify(stored));
      const ids = s.goals.map((g) => g.id);
      // 아래 층부터 지운다(지울 때 FK SET NULL·트리거 goals_unlink 가 할 일을 떼고 태그를 지운다)
      const del = this.db.prepare("DELETE FROM goals WHERE id = ?");
      for (const g of [...s.goals].sort((a, b) => (LEVEL_ORDER[b.level] ?? 0) - (LEVEL_ORDER[a.level] ?? 0))) del.run(g.id);
      const delKv = this.db.prepare("DELETE FROM kv WHERE key = ?");
      for (const gid of ids) delKv.run(`${OBSTACLE_PREFIX}${gid}`);
      for (const k of Object.keys(s.kv)) delKv.run(k);
      this.db.exec("DELETE FROM life_areas");
      this.db.exec("DELETE FROM life_plan");
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    this.repo.audit(actor, "plan.reset", `plan.archive:${id}`, { ...counts, why });
    this.bus?.publish("plan.changed", { why: "reset", archive: id });
    if (counts.todos) this.bus?.publish("todos.changed", { op: "unlink", why: "plan.reset" });
    if (counts.tags) this.bus?.publish("projects.updated", { why: "goal_reset" });
    return { id, at, day, label: stored.label, counts, lines };
  }

  private load(id: string): Stored | null {
    const raw = this.repo.getKv(`${ARCHIVE_PREFIX}${id}`);
    if (!raw) return null;
    try {
      const s = JSON.parse(raw) as Stored;
      return s?.snapshot?.v === 1 ? s : null;
    } catch {
      return null;
    }
  }

  /** 지난 계획(최근 것 먼저) */
  list(): ArchiveSummary[] {
    const out: ArchiveSummary[] = [];
    for (const r of this.kvLike(ARCHIVE_PREFIX)) {
      const id = r.key.slice(ARCHIVE_PREFIX.length);
      const s = this.load(id);
      // 이름은 날짜로 다시 만든다(보관 때 언어와 지금 언어가 다를 수 있다 — ko 는 같은 함수라 같은 글)
      if (s) out.push({ id, at: s.at, day: s.day, label: s.day ? archiveLabel(s.day) : s.label, counts: s.counts, lines: s.lines ?? [] });
    }
    return out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  }

  /**
   * 되살리기. 지금 계획이 있으면 replace 일 때만(지금 것은 먼저 보관 — 그 보관 id 를 replaced 로 준다), 아니면 ArchiveConflict.
   */
  restore(id: string, o: { replace?: boolean } = {}, actor = "me"): { restored: ArchiveSummary; replaced: string | null } {
    const st = this.load(id);
    if (!st) throw new PlanError("not_found", t("coreWork.planChatNoArchive", { id }));
    const cur = this.snapshot();
    let replaced: string | null = null;
    if (this.hasAny(cur)) {
      if (!o.replace) throw new ArchiveConflict(t("coreWork.planChatRestoreConflict"), this.countsOf(cur));
      replaced = this.reset(actor, "replace").id;
    }
    const s = st.snapshot;
    const exists = (table: string, col: string, v: string) => !!this.db.prepare(`SELECT 1 FROM ${table} WHERE ${col} = ?`).get(v);
    this.db.exec("BEGIN");
    try {
      const ins = this.db.prepare(
        `INSERT OR IGNORE INTO goals (id, level, period_start, period_end, text, parent_id, measure_json, status, done_at, sort, created_at, updated_at, source, from_goal_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const g of [...s.goals].sort((a, b) => (LEVEL_ORDER[a.level] ?? 0) - (LEVEL_ORDER[b.level] ?? 0))) {
        const parent = g.parent_id && exists("goals", "id", g.parent_id) ? g.parent_id : null;
        const from = g.from_goal_id && exists("goals", "id", g.from_goal_id) ? g.from_goal_id : null;
        ins.run(g.id, g.level, g.period_start, g.period_end, g.text, parent, g.measure_json, g.status, g.done_at, g.sort, g.created_at, g.updated_at, g.source, from);
      }
      for (const [gid, v] of Object.entries(s.obstacles)) if (exists("goals", "id", gid)) this.repo.setKv(`${OBSTACLE_PREFIX}${gid}`, v);
      const relink = this.db.prepare("UPDATE goals SET parent_id = ? WHERE id = ? AND parent_id IS NULL");
      for (const l of s.childLinks) if (exists("goals", "id", l.parentId)) relink.run(l.parentId, l.id);
      const todo = this.db.prepare("UPDATE todos SET goal_id = ? WHERE id = ? AND goal_id IS NULL");
      for (const t of s.todos) if (exists("goals", "id", t.goalId)) todo.run(t.goalId, t.id);
      const tag = this.db.prepare("INSERT OR IGNORE INTO project_goal_tags (project_id, goal_id, suggested, created_at) VALUES (?, ?, ?, ?)");
      for (const t of s.tags) if (exists("projects", "id", t.projectId) && exists("goals", "id", t.goalId)) tag.run(t.projectId, t.goalId, t.suggested, t.createdAt);
      const seen = this.db.prepare("INSERT OR IGNORE INTO plan_tag_seen (project_id, goal_id, at) VALUES (?, ?, ?)");
      for (const t of s.seen) if (exists("projects", "id", t.projectId) && exists("goals", "id", t.goalId)) seen.run(t.projectId, t.goalId, t.at);
      if (s.life) this.db.prepare("INSERT INTO life_plan (id, direction_md, updated_at) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET direction_md = excluded.direction_md, updated_at = excluded.updated_at").run(s.life.direction, s.life.updatedAt);
      this.db.exec("DELETE FROM life_areas");
      const area = this.db.prepare("INSERT INTO life_areas (name, vision, sort) VALUES (?, ?, ?)");
      for (const a of s.areas) area.run(a.name, a.vision, a.sort);
      for (const [k, v] of Object.entries(s.kv)) this.repo.setKv(k, v);
      this.db.prepare("DELETE FROM kv WHERE key = ?").run(`${ARCHIVE_PREFIX}${id}`);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    this.repo.audit(actor, "plan.restore", `plan.archive:${id}`, { ...st.counts, replaced });
    this.bus?.publish("plan.changed", { why: "restore", archive: id });
    if (st.counts.todos) this.bus?.publish("todos.changed", { op: "link", why: "plan.restore" });
    if (st.counts.tags) this.bus?.publish("projects.updated", { why: "goal_restore" });
    return { restored: { id, at: st.at, day: st.day, label: st.day ? archiveLabel(st.day) : st.label, counts: st.counts, lines: st.lines ?? [] }, replaced };
  }
}
