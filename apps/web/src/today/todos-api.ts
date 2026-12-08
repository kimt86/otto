// 오늘 탭 할 일 줄 동작의 데이터 층(U35b). 모양은 core todos/store.ts Todo·api/todos.ts 와 같게 둔다(바꾸면 둘 다).
//   POST  /api/todos                 한 줄 입력으로 넣기 {title} → {todo, created}
//   GET   /api/todos/:id             편집 시트가 여는 한 줄(메모·반복·알림 시각까지)
//   PATCH /api/todos/:id             편집 시트 저장(바뀐 칸만, null 은 비우기 — 칸 이름은 core TodoFields: repeat·remindAt…)
//   POST  /api/todos/:id/done        완료 → {todo, next}(반복이면 다음 할 일)
//   POST  /api/todos/:id/reopen      되살리기(지난 할 일에서)
//   POST  /api/todos/:id/link        권함 줄 「묶기」 {goalId} | {projectId}
//   GET   /api/todos/:id/suggest     OTTO 가 권한 목표·프로젝트 {goals, projects, by}
//   GET   /api/todos?view=open       열린 할 일 전부(웹이 마감이 오늘 다음인 것만 골라 「다가오는 할 일」로 — G4-1)
//   GET   /api/todos?view=done       지난(끝난) 할 일
//   GET   /api/plan/goals?date=<오늘> · GET /api/projects   편집 시트의 목표·프로젝트 고르기(오늘이 든 기간의 진행 중 목표)
import { call } from "../api.ts";
import type { GoalBrief, ProjectBoard } from "../projects/projects-api.ts";

export type TodoStatus = "open" | "done" | "dropped";

export interface Todo {
  id: number;
  title: string;
  notes: string;
  dueDate: string | null;
  dueTime: string | null;
  remindAt: string | null;
  /** 정규화한 RRULE(FREQ=WEEKLY;BYDAY=MO,WE) — 표 칸 todos.repeat_rule */
  repeat: string | null;
  repeatText: string | null;
  repeatFrom: number | null;
  goalId: string | null;
  projectId: string | null;
  projectName: string | null;
  status: TodoStatus;
  doneAt: string | null;
  source: string;
  sourceRef: string | null;
  sort: number;
  createdAt: string;
  updatedAt: string;
  overdue: boolean;
}

/** PATCH 몸(core TodoFields 부분 — 준 칸만 바뀜) */
export interface TodoPatch {
  title?: string;
  notes?: string;
  dueDate?: string | null;
  dueTime?: string | null;
  remindAt?: string | null;
  repeat?: string | null;
  goalId?: string | null;
  projectId?: string | null;
}

export interface TodoSuggestion {
  kind: "goal" | "project";
  id: string;
  text: string;
  why: string[];
  score: number;
}

export interface SuggestResult {
  goals: TodoSuggestion[];
  projects: TodoSuggestion[];
  by: string;
}

export interface TodoOptions {
  goals: { id: string; text: string; level: GoalBrief["level"] }[];
  projects: { id: string; name: string }[];
}

const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

export const todosApi = {
  create: (title: string) => call<{ todo: Todo; created: boolean }>("/api/todos", json("POST", { title })),
  get: (id: number) => call<{ todo: Todo }>(`/api/todos/${id}`),
  update: (id: number, patch: TodoPatch) => call<{ todo: Todo }>(`/api/todos/${id}`, json("PATCH", patch)),
  done: (id: number) => call<{ todo: Todo; next: Todo | null }>(`/api/todos/${id}/done`, json("POST", {})),
  reopen: (id: number) => call<{ todo: Todo }>(`/api/todos/${id}/reopen`, json("POST", {})),
  link: (id: number, to: { goalId: string } | { projectId: string }) => call<{ todo: Todo }>(`/api/todos/${id}/link`, json("POST", to)),
  suggest: (id: number) => call<SuggestResult>(`/api/todos/${id}/suggest`),
  finished: (limit = 30) => call<{ todos: Todo[] }>(`/api/todos?view=done&limit=${limit}`),
  open: (limit = 500) => call<{ todos: Todo[] }>(`/api/todos?view=open&limit=${limit}`),
  /** 편집 시트의 고르기 목록(오늘이 든 기간의 진행 중 목표 + 보관 안 한 프로젝트) */
  options: async (date: string): Promise<TodoOptions> => {
    const [g, p] = await Promise.all([call<{ goals: GoalBrief[] }>(`/api/plan/goals?date=${encodeURIComponent(date)}`), call<ProjectBoard>("/api/projects")]);
    return {
      goals: g.goals.map((x) => ({ id: x.id, text: x.text, level: x.level })),
      projects: [...p.projects, ...(p.quietOver30d ?? [])].map((x) => ({ id: x.id, name: x.name })),
    };
  },
};

export type TodosApi = typeof todosApi;
