// 할 일 모듈(U21): 할 일 저장소를 서비스 "todos" 로 내주고 /api/todos 를 붙인다. 도구 묶음 "todos"(todo_list·todo_add·todo_done·todo_link)를
// agent 레지스트리에 등록하고, 쓰기 도구의 실행 함수(todos.add·todos.done·todos.link)를 승인 서비스에 등록한다(정책 기본 ask).
// i18n-ignore — 모듈 차례 불변식(로그)
// 프로젝트 모듈 뒤에 와야 한다(v29 todos.project_id 는 projects 표를 가리키고, 도구가 프로젝트 이름을 찾는다).
// 후보함(U27)·브리핑(U31)·알림 엔진(U30)·말 명령(U29)·가져오기(U48)는 "todos" 서비스를 쓴다.
import { todoRoutes } from "../api/todos.ts";
import type { OttoModule } from "../core.ts";
import { TodoStore } from "../todos/store.ts";
import { todoActions, todoTools, TODOS_GROUP, TODOS_GUIDE } from "../todos/tools.ts";

declare module "../core.ts" {
  interface ServiceMap {
    /** 할 일 저장소(U21) — 원본 OTTO DB */
    todos: TodoStore;
  }
}

export const todosModule: OttoModule = {
  name: "todos",
  setup(ctx) {
    const agent = ctx.services.get("agent");
    // i18n-ignore — 모듈 차례 불변식(로그)
    if (!agent) throw new Error("todos 모듈은 agent 모듈 뒤에 와야 한다");
    // 시계는 core 시계(시험이 고정 — U31 저녁 정리 「오늘 끝낸 일」이 같은 날을 본다)
    const store = new TodoStore({ repo: ctx.repo, bus: ctx.bus, now: ctx.now });
    for (const a of todoActions(store)) ctx.approvals.register(a);
    agent.tools.registerTools(TODOS_GROUP, todoTools(store, ctx.services.get("projects")), { guide: TODOS_GUIDE });
    ctx.services.provide("todos", store);
  },
  routes: {
    web(ctx) {
      return todoRoutes(ctx.services.get("todos")!);
    },
  },
};
