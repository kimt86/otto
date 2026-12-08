// 후보함 데이터 층(U35b — 공용, U44 들은 것 대화 상세가 다시 쓴다). 모양은 core candidates/store.ts Candidate 와 같게 둔다(바꾸면 둘 다).
//   GET  /api/candidates?status=pending          대기 목록 {candidates, pending}
//   POST /api/candidates/:id/accept              넣기 → {candidate, todo, recordLineId}
//   POST /api/candidates/:id/drop                버리기 → {candidate}
//   GET  /api/talks/:id/candidates               그 대화 묶음에서 나온 후보(모든 상태 — U44)
import { call } from "../api.ts";

export type CandidateKind = "todo" | "promise" | "record";
export type CandidateStatus = "pending" | "accepted" | "dropped";

export interface CandidateTalk {
  /** 묶음 첫 대화 번호(#/heard/talks/<id>) */
  id: number;
  startedAt: string;
  /** 정리 제목(없으면 요약 앞부분) */
  title: string | null;
}

export interface Candidate {
  id: number;
  kind: CandidateKind;
  text: string;
  dueDate: string | null;
  dueTime: string | null;
  talkRef: string | null;
  talk: CandidateTalk | null;
  projectId: string | null;
  projectName: string | null;
  status: CandidateStatus;
  todoId: number | null;
  recordLineId: number | null;
  createdAt: string;
  decidedAt: string | null;
}

const post = { method: "POST", body: "{}" } as const;

export const candidatesApi = {
  pending: () => call<{ candidates: Candidate[]; pending: number }>("/api/candidates?status=pending"),
  ofTalk: (talkId: number) => call<{ candidates: Candidate[] }>(`/api/talks/${talkId}/candidates`),
  accept: (id: number) => call<{ candidate: Candidate; todo: { id: number; title: string } | null; recordLineId: number | null }>(`/api/candidates/${id}/accept`, post),
  drop: (id: number) => call<{ candidate: Candidate }>(`/api/candidates/${id}/drop`, post),
};

export type CandidatesApi = typeof candidatesApi;
