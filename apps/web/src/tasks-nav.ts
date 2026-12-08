// 맡긴 일(Aside) 화면 주소(U34). 모모는 #/tasks(여섯째 공간)였고, OTTO 는 작업실 탭 안 #/workshop/aside 아래다(O-19 작업실·프로젝트).
// 작업실 탭은 주소 조각을 path 로 넘긴다(nav.ts parseHash) — path[0] === "aside" 면 tasksRoute(path) 로 TasksSpace 의 route 를 만든다.
// 모모 꼴 옛 주소 #/tasks/… 는 nav.ts LEGACY 가 TASKS_HASH 로 바꿔 적는다.
export const TASKS_HASH = "#/workshop/aside";
export const TASKS_NEW_HASH = `${TASKS_HASH}/new`;
export const TASKS_MASTER_HASH = `${TASKS_HASH}/master`;
export const taskChatHash = (id: string) => `${TASKS_HASH}/c/${encodeURIComponent(id)}`;
export const taskScriptHash = (id: number) => `${TASKS_HASH}/s/${id}`;

export interface TasksRoute {
  chat?: string;
  script?: number;
  fresh?: boolean;
  master?: boolean;
}

/** 작업실 탭 path(["aside", …]) → TasksSpace route. aside 가 아니면 null, 모르는 하위 주소는 첫 화면({}) */
export function tasksRoute(path: readonly string[]): TasksRoute | null {
  if (path[0] !== "aside") return null;
  const [, a, b] = path;
  if (a === undefined) return {};
  if (a === "new" && b === undefined) return { fresh: true };
  if (a === "master" && b === undefined) return { master: true };
  if (a === "c" && b && /^[0-9a-f-]{36}$/.test(b)) return { chat: b };
  if (a === "s" && b && /^\d{1,9}$/.test(b)) return { script: Number(b) };
  return {};
}
