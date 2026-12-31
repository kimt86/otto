// 프로젝트 화면의 계산(순수 함수 — 시험이 그대로 부른다, U42b).
// 방 띠는 늘 세션 · 맡긴 일 · 회의록 · 문서 · 할 일 순(docs/frame.md 「프로젝트 방 — 정함」), 띠 안은 받은 차례 그대로(최근 것 먼저 — O-30 「내 차례」 차례 없음).
// 띠 머리에는 개수를 쓰지 않는다(모모 NOTES 23행 — 묶음은 띠 하나+줄·띠 머리 개수 없음).
import { localDay, wallClock } from "@otto/shared/tz";
import type { TaskChat } from "../api.ts";
import { t } from "../i18n.ts";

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
  { key: "sessions", get label() { return t("workshop.roomModelBandSessions"); } },
  { key: "aside", get label() { return t("workshop.roomModelBandAside"); } },
  { key: "notes", get label() { return t("workshop.roomModelBandNotes"); } },
  { key: "docs", get label() { return t("workshop.roomModelBandDocs"); } },
  { key: "todos", get label() { return t("workshop.roomModelBandTodos"); } },
];

export interface BandLine {
  id: string;
  title: string;
  /** 흐린 글(상태·때 — 쉼표로 이음) */
  sub?: string;
  href?: string;
  /** 승인·질문 카드를 기다리는 세션 줄(needs_attention — 사실만) */
  ask: boolean;
}

export interface Band {
  key: BandKey;
  label: string;
  lines: BandLine[];
  /** 아직 못 읽었거나(로딩) 읽기 실패 */
  note?: string;
}

const SESSION_STATE: Record<string, string> = {
  get working() { return t("workshop.roomModelWorking"); },
  get needs_attention() { return t("workshop.roomModelNeedsAttention"); },
  get waiting_input() { return t("workshop.roomModelIdle"); },
  get done() { return t("workshop.roomModelDone"); },
  get error() { return t("workshop.roomModelError"); },
  get ended() { return t("workshop.roomModelEnded"); },
};
const ASIDE_STATE: Record<TaskChat["status"], string> = {
  get running() { return t("workshop.roomModelAsideRunning"); },
  get done() { return t("workshop.roomModelAsideDone"); },
  get failed() { return t("workshop.roomModelAsideFailed"); },
  get stopped() { return t("workshop.roomModelAsideStopped"); },
};

/** 한국 날짜 YYYY-MM-DD */
export const kstDate = (ms: number) => localDay(ms);
const shortWhen = (iso: string) => {
  const d = wallClock(Date.parse(iso));
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
};

/** 세션 띠 줄: 승인을 기다리는 줄이 맨 위(O-47 — 폰 첫 화면에서 바로 누르게), 나머지는 받은 차례(최근 순) 그대로 */
export const sessionLines = (xs: ProjectSessionLine[]): BandLine[] =>
  [...xs.filter((s) => s.state === "needs_attention"), ...xs.filter((s) => s.state !== "needs_attention")].map((s) => ({
    id: `s:${s.host}/${s.sessionId}`,
    title: s.name,
    sub: SESSION_STATE[s.state] ?? s.state,
    href: sessionHash(s.host, s.sessionId),
    ask: s.state === "needs_attention",
  }));

/** 맡긴 일: 상태 낱말(하는 중·끝남·실패·멈춤) + 때 */
export const asideLines = (xs: TaskChat[]): BandLine[] =>
  xs.map((c) => ({
    id: `a:${c.id}`,
    title: c.title || t("workshop.roomModelUntitled"),
    sub: [ASIDE_STATE[c.status], shortWhen(c.updatedAt)].join(", "),
    href: taskChatHash(c.id),
    ask: false,
  }));

/** 회의록: 때 · 이어지는 중 · 기다리는 후보 수(core projectNotes) */
export const noteLines = (xs: ProjectNote[]): BandLine[] =>
  xs.map((n) => ({
    id: `n:${n.groupId}`,
    title: n.title ?? (n.live ? t("workshop.roomModelLiveMeeting") : t("workshop.roomModelUnsorted")),
    sub: [shortWhen(n.startedAt), n.live ? t("workshop.roomModelLive") : "", n.pending ? t("workshop.roomModelCandidates", { count: n.pending }) : ""].filter(Boolean).join(", "),
    href: talkHash(n.groupId),
    ask: false,
  }));

/** 문서: 대표 세션 레포 맨 위 마크다운(세션 파일 탭으로 연다) */
export const docLines = (xs: RoomDoc[], at: { host: string; sessionId: string } | null, max = 12): BandLine[] =>
  [...xs]
    .sort((a, b) => (a.mtime < b.mtime ? 1 : a.mtime > b.mtime ? -1 : 0))
    .slice(0, max)
    .map((d) => ({
      id: `d:${d.path}`,
      title: d.title?.trim() || d.path.split("/").pop() || d.path,
      sub: [d.path, d.mtime ? shortWhen(d.mtime) : ""].filter(Boolean).join(", "),
      ...(at ? { href: filesHash(at.host, at.sessionId, d.path) } : {}),
      ask: false,
    }));

/** 할 일: 기한(지남·오늘·날짜) + 시각 */
export const todoLines = (xs: TodoBrief[], today: string): BandLine[] =>
  xs.map((x) => {
    const due = x.dueDate ? (x.dueDate < today ? t("workshop.roomModelOverdue") : x.dueDate === today ? t("workshop.roomModelToday") : x.dueDate.slice(5).replace("-", "/")) : "";
    return {
      id: `t:${x.id}`,
      title: x.title,
      ...(due || x.dueTime ? { sub: [due, x.dueTime ?? ""].filter(Boolean).join(", ") } : {}),
      ask: false,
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

/** 방 띠 다섯(순서 고정, 띠 안은 받은 차례 — 세션 띠만 승인 기다림이 먼저) */
export function roomBands(i: BandInput): Band[] {
  const pend = <T>(v: T | null | undefined, f: (x: T) => BandLine[]): { lines: BandLine[]; note?: string } =>
    v === undefined ? { lines: [], note: t("workshop.roomModelLoading") } : v === null ? { lines: [], note: t("workshop.roomModelLoadFailed") } : { lines: f(v) };
  const by: Record<BandKey, { lines: BandLine[]; note?: string }> = {
    sessions: { lines: sessionLines(i.sessions) },
    aside: pend(i.aside, asideLines),
    notes: pend(i.notes, noteLines),
    docs: i.docs && !i.docs.at && !i.docs.items.length ? { lines: [], note: t("workshop.roomModelNoDocs") } : pend(i.docs, (d) => docLines(d.items, d.at)),
    todos: pend(i.todos, (x) => todoLines(x, kstDate(i.now))),
  };
  return BANDS.map((b) => ({ ...b, ...by[b.key] }));
}

/** 폴더가 둘 이상의 기기에 있는 프로젝트인가 — 그때만 세션 줄에 기기 이름을 보인다 */
export const manyDevices = (p: Pick<ProjectView, "repos">): boolean => new Set(p.repos.map((r) => r.host)).size > 1;

/** 문서를 읽을 세션: 살아 있는 세션 중 첫 줄(방 세션 줄은 최근 순) */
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

const LEVEL: Record<GoalBrief["level"], string> = {
  get year() { return t("workshop.roomModelYear"); },
  get month() { return t("workshop.roomModelMonth"); },
  get week() { return t("workshop.roomModelWeek"); },
};

/** 태그 → 보일 글(목표 글을 모르면 「지난 목표」) */
export function tagViews(tags: GoalTag[], goals: GoalBrief[] | null): TagView[] {
  const by = new Map((goals ?? []).map((g) => [g.id, g]));
  return tags.map((tag) => {
    const g = by.get(tag.goalId);
    return { goalId: tag.goalId, label: g ? `${LEVEL[g.level]} · ${g.text}` : goals ? t("workshop.roomModelPastGoal") : t("workshop.roomModelGoal"), suggested: tag.suggested };
  });
}

/** 붙일 수 있는 목표(진행 중이고 아직 안 붙은 것) */
export const taggableGoals = (goals: GoalBrief[], tags: GoalTag[]) => goals.filter((g) => g.status === "active" && !tags.some((tag) => tag.goalId === g.id));

// ── 목록 ─────────────────────────────

/** 목록 줄 흐린 글: 승인 기다림(사실) → 하는 일 한 줄 → 조용함 */
export function projectSub(p: ProjectView, now: number): string {
  const parts: string[] = [];
  if (p.approvals) parts.push(t("workshop.roomModelApprovals", { n: p.approvals }));
  if (p.doing) parts.push(p.doing);
  else if (p.summary?.lines[0]) parts.push(p.summary.lines[0]);
  if (!p.approvals && p.lastAt && now - p.lastAt > 86_400_000) parts.push(t("workshop.roomModelQuiet", { n: Math.floor((now - p.lastAt) / 86_400_000) }));
  return parts.join(", ");
}

/** 목록에 보일 것: 보관 안 한 것(core 순서 그대로 — 최근 활동) + 30일 조용(뒤에, 접힘). 보관한 것은 ⌘K 로만 */
export function listOf(b: ProjectBoard | null): { active: ProjectView[]; quiet: ProjectView[] } {
  if (!b) return { active: [], quiet: [] };
  return { active: b.projects.filter((p) => !p.archivedAt), quiet: b.quietOver30d.filter((p) => !p.archivedAt) };
}

/** 모든 프로젝트(보관 포함) — ⌘K·시키기 이름 맞추기 */
export const allProjects = (b: ProjectBoard | null): ProjectView[] => (b ? [...b.projects, ...b.quietOver30d, ...(b.archived ?? [])] : []);
