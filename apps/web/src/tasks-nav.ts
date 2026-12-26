// 심부름(Aside 맡긴 일) 화면 주소. 모모는 #/tasks(여섯째 공간), OTTO 첫 판(U34)은 작업실 안 #/workshop/aside 였고,
// O-31(2026-12-11)부터 아래 자리 「심부름」 #/errands 다. 옛 주소 #/tasks/… · #/workshop/aside/… 는 nav.ts parseHash 가 같은 하위 주소로 옮겨 적는다.
// 심부름 탭 path(#/errands 뒤 조각)를 tasksRoute(path) 로 TasksSpace 의 route 로 바꾼다.
export const TASKS_HASH = "#/errands";
export const TASKS_NEW_HASH = `${TASKS_HASH}/new`;
export const taskChatHash = (id: string) => `${TASKS_HASH}/c/${encodeURIComponent(id)}`;
export const taskScriptHash = (id: number) => `${TASKS_HASH}/s/${id}`;

/** 자동화(O-116) — 목록과 하나의 단계 */
export type AutoId = "meetup" | "cancel" | "coach";
export const AUTO_IDS: readonly AutoId[] = ["meetup", "cancel", "coach"];
export const autoHash = (id?: AutoId) => `${TASKS_HASH}/auto${id ? `/${id}` : ""}`;

export interface TasksRoute {
  chat?: string;
  script?: number;
  fresh?: boolean;
  auto?: AutoId;
}

/** 심부름 탭 path → TasksSpace route. 모르는 하위 주소는 첫 화면({}) — 마스터를 뺀(O-33) 옛 #/errands/master 도 여기로 */
export function tasksRoute(path: readonly string[]): TasksRoute {
  const [a, b] = path;
  if (a === undefined) return {};
  if (a === "new" && b === undefined) return { fresh: true };
  if (a === "auto") return { auto: AUTO_IDS.find((x) => x === b) ?? "meetup" };
  if (a === "c" && b && /^[0-9a-f-]{36}$/.test(b)) return { chat: b };
  if (a === "s" && b && /^\d{1,9}$/.test(b)) return { script: Number(b) };
  return {};
}
