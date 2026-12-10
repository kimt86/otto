// 프로젝트 화면의 계산(순수 함수 — 시험이 그대로 부른다, U42b).
// 방 띠는 늘 세션 · 맡긴 일 · 회의록 · 문서 · 할 일 순(docs/frame.md 「프로젝트 방 — 정함」), 띠 안에서는 내 차례 줄이 맨 위.
// 띠 머리에는 개수를 쓰지 않는다(모모 NOTES 23행 — 묶음은 띠 하나+줄·띠 머리 개수 없음).
import type { TaskChat } from "../api.ts";

/** 문서 띠 한 줄의 재료(레포 맨 위 마크다운 — O-24) */
export interface RoomDoc {
  path: string;
  title: string | null;
  mtime: string;
}
import { WORKSHOP_LIST_HASH, filesHash, sessionHash, talkHash } from "../nav.ts";
import { taskChatHash } from "../tasks-nav.ts";
import type { GoalBrief, GoalTag, ProjectBoard, ProjectNote, ProjectSessionLine, ProjectView, TodoBrief } from "./projects-api.ts";

/** 프로젝트 방 주소 #/workshop/projects/<id> */
export const projectHash = (id: string) => `${WORKSHOP_LIST_HASH}/${encodeURIComponent(id)}`;

export type BandKey = "sessions" | "aside" | "notes" | "docs" | "todos";

/** 띠 순서와 이름 — 바꾸지 않는다(완료 기준) */
export const BANDS: { key: BandKey; label: string }[] = [
  { key: "sessions", label: "세션" },
  { key: "aside", label: "맡긴 일" },
  { key: "notes", label: "회의록" },
  { key: "docs", label: "문서" },
  { key: "todos", label: "할 일" },
];

export interface BandLine {
  id: string;
  title: string;
  /** 흐린 글(상태·때 — 쉼표로 이음) */
  sub?: string;
  href?: string;
  myTurn: boolean;
}

export interface Band {
  key: BandKey;
  label: string;
  lines: BandLine[];
  /** 아직 못 읽었거나(로딩) 읽기 실패 */
  note?: string;
}

/** 내 차례 줄을 맨 위로(나머지는 원래 순서 그대로) */
export function myTurnFirst<T extends { myTurn: boolean }>(xs: T[]): T[] {
  return [...xs.filter((x) => x.myTurn), ...xs.filter((x) => !x.myTurn)];
}

const SESSION_STATE: Record<string, string> = {
  working: "일하는 중",
  needs_attention: "답할 차례",
  waiting_input: "입력 기다림",
  done: "쉬는 중",
  error: "오류",
  ended: "끝남",
};
const ASIDE_STATE: Record<TaskChat["status"], string> = { running: "하는 중", done: "끝남", failed: "실패", stopped: "멈춤" };

const KST = 9 * 3600_000;
/** 한국 날짜 YYYY-MM-DD */
export const kstDate = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
const shortWhen = (iso: string) => {
  const d = new Date(Date.parse(iso) + KST);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

export const sessionLines = (xs: ProjectSessionLine[]): BandLine[] =>
  xs.map((s) => ({
    id: `s:${s.host}/${s.sessionId}`,
    title: s.name,
    sub: [s.myTurn ? "내 차례" : (SESSION_STATE[s.state] ?? s.state), s.host].join(", "),
    href: sessionHash(s.host, s.sessionId),
    myTurn: s.myTurn,
  }));

/** 맡긴 일: 실패한 것이 내 차례(다시 시키거나 접을 것) */
export const asideLines = (xs: TaskChat[]): BandLine[] =>
  xs.map((c) => ({
    id: `a:${c.id}`,
    title: c.title || "제목 없음",
    sub: [ASIDE_STATE[c.status], shortWhen(c.updatedAt)].join(", "),
    href: taskChatHash(c.id),
    myTurn: c.status === "failed",
  }));

/** 회의록: 그 회의에서 나온 기다리는 후보가 있으면 내 차례(core projectNotes) */
export const noteLines = (xs: ProjectNote[]): BandLine[] =>
  xs.map((n) => ({
    id: `n:${n.groupId}`,
    title: n.title ?? (n.live ? "진행 중인 회의" : "정리 전 대화"),
    sub: [shortWhen(n.startedAt), n.live ? "이어지는 중" : "", n.pending ? `후보 ${n.pending}개 확인` : ""].filter(Boolean).join(", "),
    href: talkHash(n.groupId),
    myTurn: n.myTurn,
  }));

/** 문서: 대표 세션 레포 맨 위 마크다운(세션 파일 탭으로 연다). 문서는 내 차례가 없다 */
export const docLines = (xs: RoomDoc[], at: { host: string; sessionId: string } | null, max = 12): BandLine[] =>
  [...xs]
    .sort((a, b) => (a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : 0))
    .slice(0, max)
    .map((d) => ({
      id: `d:${d.path}`,
      title: d.title?.trim() || d.path.split("/").pop() || d.path,
      sub: [d.path, d.mtime ? shortWhen(d.mtime) : ""].filter(Boolean).join(", "),
      ...(at ? { href: filesHash(at.host, at.sessionId, d.path) } : {}),
      myTurn: false,
    }));

/** 할 일: 기한이 지났거나 오늘이면 내 차례 */
export const todoLines = (xs: TodoBrief[], today: string): BandLine[] =>
  xs.map((t) => {
    const due = t.dueDate ? (t.dueDate < today ? "기한 지남" : t.dueDate === today ? "오늘" : t.dueDate.slice(5).replace("-", "/")) : "";
    return {
      id: `t:${t.id}`,
      title: t.title,
      ...(due || t.dueTime ? { sub: [due, t.dueTime ?? ""].filter(Boolean).join(", ") } : {}),
      myTurn: t.overdue || (!!t.dueDate && t.dueDate <= today),
    };
  });

/** 띠 자료(없는 것은 undefined = 아직 못 읽음, null = 읽기 실패) */
export interface BandInput {
  sessions: ProjectSessionLine[];
  aside?: TaskChat[] | null;
  notes?: ProjectNote[] | null;
  docs?: { items: RoomDoc[]; at: { host: string; sessionId: string } | null } | null;
  todos?: TodoBrief[] | null;
  now: number;
}

/** 방 띠 다섯(순서 고정, 띠 안 내 차례 먼저) */
export function roomBands(i: BandInput): Band[] {
  const pend = <T>(v: T | null | undefined, f: (x: T) => BandLine[]): { lines: BandLine[]; note?: string } =>
    v === undefined ? { lines: [], note: "읽는 중" } : v === null ? { lines: [], note: "읽지 못했어요" } : { lines: myTurnFirst(f(v)) };
  const by: Record<BandKey, { lines: BandLine[]; note?: string }> = {
    sessions: { lines: myTurnFirst(sessionLines(i.sessions)) },
    aside: pend(i.aside, asideLines),
    notes: pend(i.notes, noteLines),
    docs: i.docs && !i.docs.at && !i.docs.items.length ? { lines: [], note: "세션이 없어 문서를 못 읽어요" } : pend(i.docs, (d) => docLines(d.items, d.at)),
    todos: pend(i.todos, (t) => todoLines(t, kstDate(i.now))),
  };
  return BANDS.map((b) => ({ ...b, ...by[b.key] }));
}

/** 문서를 읽을 세션: 살아 있는 세션 중 내 차례 → 첫 줄(방 세션 줄은 이미 내 차례·최근 순) */
export function docsSession(room: Pick<ProjectView, "sessions">): { host: string; sessionId: string } | null {
  const s = room.sessions.find((x) => x.state !== "ended") ?? null;
  return s ? { host: s.host, sessionId: s.sessionId } : null;
}

// ── 목표 태그 ─────────────────────────────

export interface TagView {
  goalId: string;
  label: string;
  /** OTTO 권함(확인 전) — 다른 모양, 확인·버리기 단추 */
  suggested: boolean;
}

const LEVEL: Record<GoalBrief["level"], string> = { year: "올해", month: "이달", week: "이번 주" };

/** 태그 → 보일 글(목표 글을 모르면 「지난 목표」) */
export function tagViews(tags: GoalTag[], goals: GoalBrief[] | null): TagView[] {
  const by = new Map((goals ?? []).map((g) => [g.id, g]));
  return tags.map((t) => {
    const g = by.get(t.goalId);
    return { goalId: t.goalId, label: g ? `${LEVEL[g.level]} · ${g.text}` : goals ? "지난 목표" : "목표", suggested: t.suggested };
  });
}

/** 붙일 수 있는 목표(진행 중이고 아직 안 붙은 것) */
export const taggableGoals = (goals: GoalBrief[], tags: GoalTag[]) => goals.filter((g) => g.status === "active" && !tags.some((t) => t.goalId === g.id));

// ── 목록 ─────────────────────────────

/** 목록 줄 흐린 글: 내 차례 → 하는 일 한 줄 → 조용함 */
export function projectSub(p: ProjectView, now: number): string {
  const parts: string[] = [];
  if (p.myTurn) parts.push("내 차례");
  if (p.doing) parts.push(p.doing);
  else if (p.summary?.lines[0]) parts.push(p.summary.lines[0]);
  if (!p.myTurn && p.lastAt && now - p.lastAt > 86_400_000) parts.push(`${Math.floor((now - p.lastAt) / 86_400_000)}일 조용`);
  return parts.join(", ");
}

/** 목록에 보일 것: 보관 안 한 것(내 차례 먼저 — core 순서 그대로) + 30일 조용(뒤에, 접힘). 보관한 것은 ⌘K 로만 */
export function listOf(b: ProjectBoard | null): { active: ProjectView[]; quiet: ProjectView[] } {
  if (!b) return { active: [], quiet: [] };
  return { active: b.projects.filter((p) => !p.archivedAt), quiet: b.quietOver30d.filter((p) => !p.archivedAt) };
}

/** 모든 프로젝트(보관 포함) — ⌘K·시키기 이름 맞추기 */
export const allProjects = (b: ProjectBoard | null): ProjectView[] => (b ? [...b.projects, ...b.quietOver30d, ...(b.archived ?? [])] : []);
