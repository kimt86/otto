// 작업실 프로젝트 화면의 데이터 층(U42b). 프로젝트 목록·방·시키기 화면은 여기 한 곳에서만 core API 를 부른다(api.ts 는 모모 계약 그대로 둠).
//   GET    /api/projects?archived=1               보고판 {now, projects, quietOver30d, archived}(U20)
//   GET    /api/projects/:id                      방 하나(요약·목표 태그·저장소·세션 — 최근 활동 순)
//   POST   /api/projects {name, repos?}           직접 만들기 · PATCH /api/projects/:id {name?, addRepos?, removeRepos?, goalTags?}
//   POST   /api/projects/:id/repos {host, path}   저장소 붙이기 · DELETE /api/projects/:id/repos?host=&path=
//   DELETE /api/projects/:id/goals/:goalId        목표 태그 떼기
//   POST   /api/projects/:id/join {from}          다른 기기의 같은 프로젝트 묶기(방의 joinable)
//   POST   /api/projects/:id/archive|unarchive    보관·되살리기
//   POST   /api/plan/tags/confirm|dismiss {projectId, goalId}   OTTO 권함 태그 확인·버리기(U26)
//   GET    /api/plan/goals?status=all             목표 이름(태그 글)
//   GET    /api/projects/:id/oneline              요약 또는 OTTO 한 줄(U42a)
//   GET    /api/projects/:id/brief                「지금 상황」(O-30) — POST …/brief/refresh 는 다시 쓴 것을 기다린다
//   POST   /api/projects/:id/dispatch {text, dryRun?, choice?}   프로젝트에 시키기(U42a)
//   띠: GET /api/aside/projects/:id(맡긴 일) · GET /api/heard/projects/:id/notes(회의록) · GET /api/cc/sessions/:h/:s/files(문서 — 레포 맨 위 마크다운, O-24) · GET /api/todos?view=open&project=(할 일)
import { AuthError, call } from "../api.ts";
import type { TaskChat } from "../api.ts";
import type { FilesList } from "@otto/shared/files";
import type { RoomDoc } from "./room-model.ts";
import { t } from "../i18n.ts";

export type ProjectKind = "repo" | "workspace" | "manual";

export interface ProjectRepoRef {
  host: string;
  path: string;
  workspace: string | null;
}

export interface GoalTag {
  goalId: string;
  /** OTTO 가 권한 것(사용자 확인 전) */
  suggested: boolean;
}

export interface ProjectSessionLine {
  host: string;
  sessionId: string;
  name: string;
  state: string;
  cwd: string | null;
  /** ACP 세션(O-58)의 에이전트 id — Claude 세션은 없다(서비스 표지) */
  agent?: string;
}

/** core projects/service.ts ProjectView */
export interface ProjectView {
  id: string;
  key: string;
  name: string;
  kind: ProjectKind;
  createdBy: "auto" | "user" | "otto";
  createdAt: string;
  lastActiveAt: string | null;
  lastAt: number | null;
  archivedAt: string | null;
  repos: ProjectRepoRef[];
  goalTags: GoalTag[];
  summary: { lines: string[]; at: string | null } | null;
  cwd: string | null;
  doing: string | null;
  doingFrom: "current" | "request" | null;
  /** 「지금 상황」 첫 문장(받아 둔 것만 — 없으면 null) */
  brief?: string | null;
  counts: { working: number; waiting: number; needsYou: number; done: number };
  /** 승인·질문 카드를 기다리는 세션 수(needs_attention) */
  approvals: number;
  sessions: ProjectSessionLine[];
  folded: boolean;
  /** 묶을 만한 다른 기기의 프로젝트(방에서만, 있을 때만) */
  joinable?: { id: string; name: string; hosts: string[]; same: "repo" | "name" }[];
}

/** 새 세션 시트에 미리 골라 줄 자리(프로젝트 방) */
export interface SessionStart {
  host: string;
  path: string;
  /** 그 프로젝트의 폴더 전부 — 기기는 이 가운데서만 고르고, 기기를 바꾸면 그 기기의 폴더로 바뀐다 */
  places?: { host: string; path: string }[];
}

export interface ProjectBoard {
  now: number;
  projects: ProjectView[];
  quietOver30d: ProjectView[];
  archived?: ProjectView[];
}

export interface OneLine {
  projectId: string;
  summary: string[] | null;
  oneLine: string | null;
  from: "doc" | "otto" | null;
}

/** core api/dispatch.ts BriefRouteView — 「지금 상황」(O-30) */
export interface ProjectBrief {
  projectId: string;
  sentences: string[];
  /** otto 모델이 씀 · rule 사실만 모음(모델이 없거나 가드에 걸림) */
  from: "otto" | "rule";
  /** 쓴 시각(ms) */
  at: number;
  /** 뒤에서 다시 쓰는 중(잠시 뒤 다시 읽는다) */
  refreshing: boolean;
  /** 상태 문서 원문 */
  doc: { name: string; text: string; mtime: string | null } | null;
}

/** 목표(태그 이름에 쓰는 칸만) */
export interface GoalBrief {
  id: string;
  level: "year" | "month" | "week";
  text: string;
  status: string;
}

/** core heard/meeting.ts ProjectNote */
export interface ProjectNote {
  groupId: number;
  startedAt: string;
  endedAt: string | null;
  title: string | null;
  meeting: boolean;
  live: boolean;
  pending: number;
}

/** 할 일(띠에 쓰는 칸만 — core todos/store.ts Todo) */
export interface TodoBrief {
  id: number;
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  status: string;
  overdue: boolean;
}

// ── 프로젝트에 시키기(core projects/dispatch.ts) ─────────────────────────────

export interface RouteChoice {
  host: string;
  sessionId: string;
  name: string;
  state: string;
}

export type DispatchOption =
  | { target: "session"; session: RouteChoice; newSession: null; label: string }
  | { target: "session"; session: null; newSession: { host: string; cwd: string }; label: string }
  | { target: "aside"; label: string };

export type DispatchChoice = { target: "session"; host: string; sessionId: string } | { target: "session"; newSession: true } | { target: "aside" };

export type DispatchSent =
  | { target: "session"; host: string; sessionId: string; how: "sent" }
  | { target: "session"; host: string; sessionId: string | null; cwd: string; how: "started"; note?: string }
  | { target: "session"; approvalId: number | string; how: "card" }
  | { target: "aside"; chatId: string; how: "started" };

export interface DispatchResult {
  project: { id: string; name: string };
  text: string;
  confident: boolean;
  score: number;
  via: "rule" | "model" | "fallback";
  reason: string;
  options: DispatchOption[];
  dryRun: boolean;
  sent: DispatchSent | null;
}

export interface SimilarName {
  id: string;
  name: string;
  archived: boolean;
}

/** 시키기 API 답: 성공·없는 이름(비슷한 이름)·그 밖 실패 */
export type DispatchReply = { ok: true; result: DispatchResult } | { ok: false; status: number; message: string; similar: SimilarName[] };

/** 고른 후보 → 다시 보낼 choice */
export function choiceOf(o: DispatchOption): DispatchChoice {
  if (o.target === "aside") return { target: "aside" };
  if (o.session) return { target: "session", host: o.session.host, sessionId: o.session.sessionId };
  return { target: "session", newSession: true };
}

const enc = encodeURIComponent;
const json = (body: unknown): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export interface ProjectEdit {
  name?: string;
  addRepos?: { host: string; path: string }[];
  removeRepos?: { host: string; path: string }[];
}

export const projectsApi = {
  board: () => call<ProjectBoard>("/api/projects?archived=1"),
  room: (id: string) => call<ProjectView>(`/api/projects/${enc(id)}`),
  oneLine: (id: string) => call<OneLine>(`/api/projects/${enc(id)}/oneline`),
  brief: (id: string) => call<ProjectBrief>(`/api/projects/${enc(id)}/brief`),
  rewriteBrief: (id: string) => call<ProjectBrief>(`/api/projects/${enc(id)}/brief/refresh`, json({})),
  create: (name: string, repos: { host: string; path: string }[] = []) => call<ProjectView>("/api/projects", json({ name, repos })),
  /** 이름·폴더를 한 번에(폴더 바꾸기 = removeRepos + addRepos). movedFrom: 폴더를 내준 프로젝트 이름 */
  edit: (id: string, b: ProjectEdit) => call<ProjectView & { movedFrom: string[] }>(`/api/projects/${enc(id)}`, { method: "PATCH", body: JSON.stringify(b) }),
  addGoalTag: (id: string, goalId: string) => call<ProjectView>(`/api/projects/${enc(id)}`, { method: "PATCH", body: JSON.stringify({ goalTags: [{ goalId }] }) }),
  removeGoalTag: (id: string, goalId: string) => call<{ ok: true }>(`/api/projects/${enc(id)}/goals/${enc(goalId)}`, { method: "DELETE" }),
  confirmTag: (projectId: string, goalId: string) => call<{ ok: true }>("/api/plan/tags/confirm", json({ projectId, goalId })),
  dismissTag: (projectId: string, goalId: string) => call<{ ok: true }>("/api/plan/tags/dismiss", json({ projectId, goalId })),
  join: (id: string, from: string) => call<ProjectView>(`/api/projects/${enc(id)}/join`, json({ from })),
  archive: (id: string) => call<unknown>(`/api/projects/${enc(id)}/archive`, json({})),
  unarchive: (id: string) => call<unknown>(`/api/projects/${enc(id)}/unarchive`, json({})),
  goals: () => call<{ goals: GoalBrief[] }>("/api/plan/goals?status=all"),
  asideChats: (id: string) => call<{ chats: TaskChat[] }>(`/api/aside/projects/${enc(id)}`),
  notes: (id: string) => call<{ notes: ProjectNote[] }>(`/api/heard/projects/${enc(id)}/notes`),
  todos: (id: string) => call<{ todos: TodoBrief[] }>(`/api/todos?view=open&project=${enc(id)}&limit=50`),
  /** 문서 띠: 파일 탭 목록(O-24)의 레포 맨 위 마크다운 파일(옛 문서 목록 API 는 지웠다) */
  docs: (host: string, sessionId: string) =>
    call<FilesList>(`/api/cc/sessions/${enc(host)}/${enc(sessionId)}/files?dir=`).then((l) => ({
      items: l.entries
        .filter((e) => e.type === "file" && !e.locked && /\.(md|markdown)$/i.test(e.name))
        .map((e): RoomDoc => ({ path: e.path, title: null, mtime: e.mtime ?? "" })),
    })),
};

/**
 * 시키기: POST /api/projects/:key/dispatch. 404(없는 이름 — similar)·409(needs_choice)·400 은 결과로 돌려준다
 * (api.ts call 은 409·400 을 ConflictError 로 바꾸고 404 의 similar 를 버리므로 fetch 를 바로 읽는다 — records-api.ts sendLine 과 같은 까닭).
 */
export async function dispatchTo(key: string, text: string, o: { dryRun?: boolean; choice?: DispatchChoice } = {}): Promise<DispatchReply> {
  const res = await fetch(`/api/projects/${enc(key)}/dispatch`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text, ...(o.dryRun ? { dryRun: true } : {}), ...(o.choice ? { choice: o.choice } : {}) }),
  });
  if (res.type === "opaqueredirect" || res.status === 401) throw new AuthError(t("workshop.projectsApiLogin"));
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok) return { ok: true, result: body as unknown as DispatchResult };
  return {
    ok: false,
    status: res.status,
    message: typeof body.message === "string" ? body.message : t("workshop.projectsApiFailed", { status: res.status }),
    similar: Array.isArray(body.similar) ? (body.similar as SimilarName[]) : [],
  };
}
