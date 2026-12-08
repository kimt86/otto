// 시험용 가짜 Google 할 일(U48) — 진짜 GoogleApi 에 가짜 auth·가짜 fetch 를 넣는다. 받은 요청을 모두 적고 읽기(GET)만 답한다.
// 시험 자료는 모두 가짜(실제 계정·사람·가게 이름 없음).
import { GoogleApi } from "../../../connectors/google/src/http.ts";
import type { GTask, GTaskList } from "./source.ts";

export interface FakeTasks {
  api: GoogleApi;
  calls: { method: string; url: string }[];
  tokenCalls: () => number;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** lists: 목록과 그 안의 할 일들. opts.pageSize: 한 쪽 크기를 줄여 쪽 나누기를 시험 */
export function fakeTasks(lists: { list: GTaskList; tasks: GTask[] }[], opts: { pageSize?: number } = {}): FakeTasks {
  const calls: { method: string; url: string }[] = [];
  let tokens = 0;
  const auth = {
    accessToken: async () => {
      tokens++;
      return "fake-access-token";
    },
    markOk: () => {},
  };
  const page = <T>(all: T[], u: URL) => {
    const size = Math.min(Number(u.searchParams.get("maxResults") ?? 100) || 100, opts.pageSize ?? Infinity);
    const start = Number(u.searchParams.get("pageToken") ?? 0);
    const next = start + size < all.length ? String(start + size) : undefined;
    return { items: all.slice(start, start + size), ...(next ? { nextPageToken: next } : {}) };
  };
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    calls.push({ method, url: u.toString() });
    if (method !== "GET") return json(405, { error: { message: "가짜 Google 은 읽기만" } });
    if (u.host !== "tasks.googleapis.com") return json(404, { error: { message: `가짜 할 일이 모르는 주소: ${u.host}` } });
    if (u.pathname === "/tasks/v1/users/@me/lists") return json(200, page(lists.map((l) => l.list), u));
    const m = /^\/tasks\/v1\/lists\/([^/]+)\/tasks$/.exec(u.pathname);
    const l = m && lists.find((x) => x.list.id === decodeURIComponent(m[1]!));
    if (!l) return json(404, { error: { message: "없는 목록" } });
    // 실제 서버처럼 showCompleted=false 면 끝난 것을 안 준다
    const all = u.searchParams.get("showCompleted") === "true" ? l.tasks : l.tasks.filter((t) => t.status !== "completed");
    return json(200, page(all, u));
  }) as typeof fetch;
  return { api: new GoogleApi(auth, fetchFn), calls, tokenCalls: () => tokens };
}
