// 돌아보기 화면(U36b)의 데이터 층. core rhythm/review.ts(U32)·api/reviews.ts 와 모양을 같게 둔다(바꾸면 둘 다).
//   GET  /api/plan/reviews?level=week|month&date=        그 날이 든 기간의 돌아보기 {review}
//   POST /api/plan/reviews/:id/goals/:goalId {choice, target?}   못 이룬 목표 고르기 → {review, goal, next}
//   POST /api/plan/reviews/:id/learnings/:key/save        알게 된 것 → 기억(memory_facts) {review, factId, created}
//   POST /api/plan/reviews/:id/finish {note?}             끝내기 → {review}
import { call } from "../api.ts";

export type ReviewLevel = "week" | "month";
export type Choice = "carry" | "shrink" | "drop";

export interface Decision {
  choice: Choice;
  target?: number;
  nextId: string | null;
  at: string;
}

export interface MissedGoal {
  id: string;
  text: string;
  progress: string;
  measurable: boolean;
  current: number | null;
  target: number | null;
  recommend: Choice;
  why: string;
  shrinkTo: number | null;
  choices: Choice[];
  decided: Decision | null;
}

export interface Learning {
  key: string;
  text: string;
  factId: number | null;
}

export interface ReviewDraft {
  level: ReviewLevel;
  period: { start: string; end: string };
  done: { goals: { id: string; text: string; progress: string }[]; todos: number; todoTitles: string[]; records: { source: string; label: string; count: number }[] };
  missed: MissedGoal[];
  next: { fromId: string; text: string; choice: Choice; target: number | null }[];
  learnings: Learning[];
  untouched: { flagged: boolean; todos: number; records: number; touched: number; upperGoals: number; line: string | null };
  archive: { projectId: string; name: string; quietDays: number; lastActiveAt: string | null }[];
  body: string;
}

export interface Review {
  id: number;
  level: ReviewLevel;
  periodStart: string;
  periodEnd: string;
  title: string;
  status: "draft" | "done";
  draft: ReviewDraft;
  note: string;
  decisions: { goals: Record<string, Decision>; learnings: Record<string, { factId: number; text: string }> };
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
}

const post = (body?: unknown): RequestInit => ({ method: "POST", ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const base = (id: number) => `/api/plan/reviews/${id}`;

export const reviewApi = {
  open: (level: ReviewLevel, date?: string) => call<{ review: Review }>(`/api/plan/reviews?level=${level}${date ? `&date=${encodeURIComponent(date)}` : ""}`),
  decide: (id: number, goalId: string, choice: Choice, target?: number) =>
    call<{ review: Review }>(`${base(id)}/goals/${encodeURIComponent(goalId)}`, post({ choice, ...(target !== undefined ? { target } : {}) })),
  saveLearning: (id: number, key: string) => call<{ review: Review }>(`${base(id)}/learnings/${encodeURIComponent(key)}/save`, post()),
  finish: (id: number, note?: string) => call<{ review: Review }>(`${base(id)}/finish`, post(note ? { note } : {})),
};
export type ReviewApi = typeof reviewApi;
