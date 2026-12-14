// Google Tasks v1 — https://developers.google.com/workspace/tasks/reference/rest
// i18n-ignore-file — 할 일 한 줄(describeTask)은 읽기 도구 결과 — 모델이 읽는 글. 지시문 정책(decisions O-51 ②-2a)대로 한국어 그대로, 모델이 주인 언어로 옮겨 말한다(O-51 ②-2b).
import type { GoogleApi } from "./http.ts";
import { formatDate } from "./text.ts";

const BASE = "https://tasks.googleapis.com/tasks/v1";
const enc = encodeURIComponent;

export interface Task {
  id: string;
  title?: string;
  notes?: string;
  status?: "needsAction" | "completed";
  due?: string;
  completed?: string;
  webViewLink?: string;
}

export interface TaskInput {
  title?: string;
  notes?: string;
  due?: string | null;
  status?: "needsAction" | "completed";
  /** 완료 시각. 다시 열 때 null 로 비운다(G1-5) */
  completed?: string | null;
}

export function listTaskLists(api: GoogleApi) {
  return api.get<{ items?: { id: string; title: string }[] }>(`${BASE}/users/@me/lists`, { query: { maxResults: 100 } });
}

export function listTasks(api: GoogleApi, p: { listId: string; showCompleted: boolean; dueMax?: string | undefined; max: number }) {
  return api.get<{ items?: Task[] }>(`${BASE}/lists/${enc(p.listId)}/tasks`, {
    query: { showCompleted: p.showCompleted, showHidden: p.showCompleted, dueMax: p.dueMax, maxResults: p.max },
  });
}

export function getTask(api: GoogleApi, listId: string, taskId: string) {
  return api.get<Task>(`${BASE}/lists/${enc(listId)}/tasks/${enc(taskId)}`);
}

export function insertTask(api: GoogleApi, listId: string, body: TaskInput) {
  return api.request<Task>("POST", `${BASE}/lists/${enc(listId)}/tasks`, { json: body });
}

export function patchTask(api: GoogleApi, listId: string, taskId: string, body: TaskInput) {
  return api.request<Task>("PATCH", `${BASE}/lists/${enc(listId)}/tasks/${enc(taskId)}`, { json: body });
}

export function deleteTask(api: GoogleApi, listId: string, taskId: string) {
  return api.request<void>("DELETE", `${BASE}/lists/${enc(listId)}/tasks/${enc(taskId)}`);
}

export function describeTask(t: Task): string {
  const mark = t.status === "completed" ? "[완료]" : "[ ]";
  const due = t.due ? `  (마감 ${formatDate(t.due)})` : "";
  const notes = t.notes ? `\n  메모: ${t.notes.replace(/\s+/g, " ").slice(0, 200)}` : "";
  return `${mark} ${t.title || "(제목 없음)"}${due}${notes}\n  id: ${t.id}`;
}
