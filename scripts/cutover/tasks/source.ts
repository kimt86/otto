// Google 할 일(Tasks v1) 읽기 입구(U48). 가져오기는 이 좁은 인터페이스로만 읽는다 — 쓰기 함수는 없다.
// 실제 구현은 OTTO Google 커넥터(U05)의 GoogleApi 위에 얹는다(시험은 가짜 fetch 로 만든 GoogleApi).
import type { GoogleGetter } from "../google-records/source.ts";

export interface GTaskList {
  id: string;
  title: string;
}

export interface GTask {
  id: string;
  title?: string;
  notes?: string;
  status?: "needsAction" | "completed";
  /** RFC3339 — Google 은 날짜만 의미가 있다(시각은 항상 00:00Z) */
  due?: string;
  completed?: string;
  deleted?: boolean;
}

export interface TasksSource {
  lists(): Promise<GTaskList[]>;
  tasks(listId: string, opts: { includeDone: boolean }): Promise<GTask[]>;
}

export const TASKS_BASE = "https://tasks.googleapis.com/tasks/v1";
const MAX_PAGES = 100;
const enc = encodeURIComponent;

/** 쪽을 끝까지 따라간다(100쪽 상한 — 고장 난 토큰 되풀이 막기). 말없이 잘리지 않게. */
async function pages<T>(api: GoogleGetter, url: string, query: Record<string, string | number | boolean>): Promise<T[]> {
  const out: T[] = [];
  let pageToken: string | undefined;
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new Error(`Google 할 일 읽기가 ${MAX_PAGES}쪽을 넘음 — 멈춤`);
    const r = await api.get<{ items?: T[]; nextPageToken?: string }>(url, { query: { ...query, maxResults: 100, pageToken } });
    out.push(...(r?.items ?? []));
    pageToken = r?.nextPageToken || undefined;
    if (!pageToken) return out;
  }
}

export function tasksSource(api: GoogleGetter): TasksSource {
  return {
    async lists() {
      const items = await pages<{ id: string; title?: string }>(api, `${TASKS_BASE}/users/@me/lists`, {});
      return items.map((l) => ({ id: l.id, title: l.title || "(이름 없는 목록)" }));
    },
    async tasks(listId, { includeDone }) {
      // 끝난 것을 안 가져올 때는 서버가 거르고(showCompleted=false), run 에서 status 로 한 번 더 거른다
      return pages<GTask>(api, `${TASKS_BASE}/lists/${enc(listId)}/tasks`, { showCompleted: includeDone, showHidden: includeDone, showDeleted: false });
    },
  };
}
