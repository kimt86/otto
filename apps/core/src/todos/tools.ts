// 할 일 도구(U21): 레지스트리 묶음 "todos" — todo_list(읽기)·todo_add·todo_done·todo_link(쓰기 → 승인 서비스, 정책 기본 ask).
// 쓰기 도구는 바로 실행하지 않고 승인 카드를 올린다. 실행 함수는 todoActions 를 승인 서비스에 등록한다(모듈 setup).
// 「오토야」로 시작한 말 명령의 바로 실행(O-14)은 U29 가 이 행동 ID 를 command_runs 로 부른다 — 여기서는 정책을 거친다.
// 셋 다 reversible + undo(만들기 → 지우기, 끝냄 → 다시 열기, 묶기 → 앞 묶음 — G1-5)라 「오토야」면 카드 없이 실행된다.
import { isoOffset, zonedMs } from "@otto/shared/tz";
import { z } from "zod";
import type { Registered } from "../approvals/service.ts";
import { ottoTool, text, type OttoTool } from "../agent/registry.ts";
import type { ProjectsService } from "../projects/service.ts";
import { describeRepeat, normalizeRepeat } from "./repeat.ts";
import { TodoError, type Todo, type TodoStore } from "./store.ts";

export const TODOS_GROUP = "todos";
export const ACTION_TODO_ADD = "todos.add";
export const ACTION_TODO_DONE = "todos.done";
export const ACTION_TODO_LINK = "todos.link";

export const TODOS_GUIDE = [
  "할 일은 OTTO 가 원본으로 가진 목록이에요(Google 할 일 도구로 만들지 말고 todo_add 를 써요). todo_list 로 오늘 할 일(날짜 없음 + 오늘 마감 + 밀린 것)·열린 것·끝낸 것을 봐요.",
  "할 일 만들기(todo_add)·완료(todo_done)·목표/프로젝트 묶기(todo_link)는 승인 카드로 올라가요 — 사용자가 승인해야 실행돼요.",
  "목표·프로젝트 묶기는 선택이에요. 어울리면 권하되 억지로 묶지 않아요. 반복은 매일·평일·매주 요일·매월 날짜만 돼요.",
].join(" ");

function line(t: Todo): string {
  const when = [t.dueDate, t.dueTime].filter(Boolean).join(" ");
  const bits = [
    when ? `마감 ${when}${t.overdue ? "(밀림)" : ""}` : "날짜 없음",
    t.repeatText ? `반복 ${t.repeatText}` : "",
    t.projectName ? `프로젝트 ${t.projectName}` : "",
    t.goalId ? `목표 ${t.goalId}` : "",
    t.status !== "open" ? (t.status === "done" ? `끝냄 ${t.doneAt?.slice(0, 10) ?? ""}` : "버림") : "",
  ].filter(Boolean);
  return `- [${t.id}] ${t.title} — ${bits.join(" · ")}`;
}

export interface TodoAddPayload {
  title: string;
  notes?: string;
  dueDate?: string;
  dueTime?: string;
  remindAt?: string;
  repeat?: string;
  goalId?: string;
  projectId?: string;
}
export interface TodoDonePayload {
  id: number;
  title: string;
}
export interface TodoLinkPayload {
  id: number;
  goalId?: string | null;
  projectId?: string | null;
}

/** todos.done 실행 결과 ref(JSON) — 되돌리기 재료 */
interface DoneRef {
  prev: Todo["status"];
  next: number | null;
}
/** todos.link 실행 결과 ref(JSON) — 바꾼 칸의 앞 값 */
interface LinkRef {
  goalId?: string | null;
  projectId?: string | null;
}
function readRef<T>(ref: string | undefined): T | null {
  if (!ref) return null;
  try {
    const v = JSON.parse(ref) as unknown;
    return v && typeof v === "object" ? (v as T) : null;
  } catch {
    return null;
  }
}

/** 프로젝트 id 또는 이름 → id(없으면 TodoError) */
function projectIdOf(projects: ProjectsService | undefined, key: string): string {
  const p = projects?.find(key);
  if (!p) throw new TodoError("invalid", `없는 프로젝트: ${key}`);
  return p.id;
}

export function todoTools(store: TodoStore, projects?: ProjectsService): OttoTool[] {
  const must = (id: number) => {
    const t = store.get(id);
    if (!t) throw new Error(`없는 할 일: ${id}`);
    return t;
  };
  return [
    ottoTool({
      kind: "read",
      name: "todo_list",
      description: "할 일 목록을 본다(읽기만). which=today(기본): 열린 것 중 날짜 없음 + 오늘 마감 + 지난 마감, open: 열린 것 전부(미래 포함), done: 끝낸 것(최근 순). [id] 가 앞에 붙는다.",
      input: {
        which: z.enum(["today", "open", "done"]).optional().describe("today·open·done(기본 today)"),
        project: z.string().max(100).optional().describe("프로젝트 id 또는 이름으로 고르기(open·done)"),
        limit: z.number().int().min(1).max(200).optional(),
      },
      run: async ({ which, project, limit }) => {
        const w = which ?? "today";
        const projectId = project ? projectIdOf(projects, project) : undefined;
        const list =
          w === "today"
            ? store.listToday()
            : w === "open"
              ? store.listOpen({ ...(projectId ? { projectId } : {}), ...(limit ? { limit } : {}) })
              : store.listFinished({ ...(projectId ? { projectId } : {}), limit: limit ?? 30 });
        const head = w === "today" ? `오늘(${store.today()}) 할 일` : w === "open" ? "열린 할 일" : "끝낸 할 일";
        return text([`${head} ${list.length}개`, ...(list.length ? list.map(line) : ["(없음)"])].join("\n"));
      },
    }),
    ottoTool({
      kind: "write",
      name: "todo_add",
      action: ACTION_TODO_ADD,
      description:
        "할 일을 만든다(승인 카드 — 사용자가 승인해야 만들어진다). 날짜·시각·알림·반복·목표·프로젝트는 모두 선택. repeat 는 daily·weekdays 또는 RRULE(FREQ=WEEKLY;BYDAY=MO,WE · FREQ=MONTHLY;BYMONTHDAY=15).",
      input: {
        title: z.string().trim().min(1).max(300).describe("할 일 제목"),
        notes: z.string().max(2000).optional(),
        due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe("마감 한국 날짜 YYYY-MM-DD"),
        due_time: z.string().regex(/^\d{2}:\d{2}$/).optional().describe("마감 시각 HH:MM(한국)"),
        remind_at: z.string().optional().describe(`알림 시각 ISO(시간대 포함, 예: 2026-12-08T09:00:00${isoOffset(zonedMs("2026-12-08", "09:00"))}). 안 주면 마감 날짜·시각이 있을 때 그 시각 정각으로 잡힘`),
        repeat: z.string().max(200).optional(),
        goal_id: z.string().max(100).optional(),
        project: z.string().max(100).optional().describe("프로젝트 id 또는 이름(하나)"),
      },
      propose: ({ title, notes, due_date, due_time, remind_at, repeat, goal_id, project }) => {
        const rule = normalizeRepeat(repeat);
        const payload: TodoAddPayload = {
          title,
          ...(notes ? { notes } : {}),
          ...(due_date ? { dueDate: due_date } : {}),
          ...(due_time ? { dueTime: due_time } : {}),
          ...(remind_at ? { remindAt: remind_at } : {}),
          ...(rule ? { repeat: rule } : {}),
          ...(goal_id ? { goalId: goal_id } : {}),
          ...(project ? { projectId: projectIdOf(projects, project) } : {}),
        };
        const when = [due_date, due_time].filter(Boolean).join(" ");
        const detail = [when ? `마감 ${when}` : "날짜 없음", rule ? `반복 ${describeRepeat(rule)}` : "", project ? `프로젝트 ${projects?.find(project)?.name ?? project}` : "", goal_id ? `목표 ${goal_id}` : ""].filter(Boolean).join(" · ");
        return { summary: `할 일 만들기: ${title}`, detail, payload };
      },
    }),
    ottoTool({
      kind: "write",
      name: "todo_done",
      action: ACTION_TODO_DONE,
      description: "할 일을 끝냄으로 표시한다(승인 카드). 반복 할 일이면 다음 것이 저절로 생긴다. id 는 todo_list 의 [id].",
      input: { id: z.number().int().positive() },
      propose: ({ id }) => {
        const t = must(id);
        const payload: TodoDonePayload = { id, title: t.title };
        return { summary: `할 일 끝냄: ${t.title}`, detail: t.repeatText ? `반복 ${t.repeatText} — 다음 것이 생겨요` : "", payload };
      },
    }),
    ottoTool({
      kind: "write",
      name: "todo_link",
      action: ACTION_TODO_LINK,
      description: "할 일을 목표·프로젝트에 묶거나 뗀다(승인 카드). 프로젝트는 하나만(새로 주면 바뀜). 빈 글자 \"\" 를 주면 뗀다. 준 칸만 바꾼다.",
      input: {
        id: z.number().int().positive(),
        goal_id: z.string().max(100).optional().describe("목표 id(\"\" 이면 떼기)"),
        project: z.string().max(100).optional().describe("프로젝트 id 또는 이름(\"\" 이면 떼기)"),
      },
      propose: ({ id, goal_id, project }) => {
        const t = must(id);
        if (goal_id === undefined && project === undefined) throw new Error("goal_id 나 project 중 하나는 있어야 해요");
        const payload: TodoLinkPayload = {
          id,
          ...(goal_id === undefined ? {} : { goalId: goal_id || null }),
          ...(project === undefined ? {} : { projectId: project ? projectIdOf(projects, project) : null }),
        };
        const bits = [
          goal_id === undefined ? "" : goal_id ? `목표 ${goal_id}` : "목표 떼기",
          project === undefined ? "" : project ? `프로젝트 ${projects?.find(project)?.name ?? project}` : "프로젝트 떼기",
        ].filter(Boolean);
        return { summary: `할 일 묶기: ${t.title}`, detail: bits.join(" · "), payload };
      },
    }),
  ];
}

/** 승인 서비스에 등록할 행동들(실행은 승인 뒤 승인 서비스가 부른다 — 감사 로그 actor agent) */
export function todoActions(store: TodoStore): Registered[] {
  return [
    {
      id: ACTION_TODO_ADD,
      kind: "write",
      label: "할 일 만들기",
      execute: async (payload) => {
        const p = payload as TodoAddPayload;
        // 「오토야」 말 명령(U29)이 실행하면 출처 command(payload.via — 저장 칸 아님)
        const { via, ...fields } = p as TodoAddPayload & { via?: string };
        const { todo } = store.create(fields, { actor: via === "command" ? "wake" : "agent", source: via === "command" ? "command" : "agent" });
        return { text: `할 일을 만들었어요: [${todo.id}] ${todo.title}`, ref: String(todo.id) };
      },
      // 되돌리기(U29): 만든 할 일을 지운다(ref = 할 일 번호)
      reversible: true,
      undo: async (payload, r) => {
        const id = Number(r.ref);
        if (!Number.isInteger(id) || id <= 0) throw new Error("만든 할 일 번호가 없어 되돌릴 수 없음");
        if (!store.remove(id, "wake")) throw new Error(`할 일 ${id}번이 이미 없어요`);
        return `할 일을 지웠어요: ${(payload as TodoAddPayload).title}`;
      },
    },
    {
      id: ACTION_TODO_DONE,
      kind: "write",
      label: "할 일 끝냄",
      execute: async (payload) => {
        const p = payload as TodoDonePayload;
        const before = store.get(p.id);
        if (!before) throw new Error(`없는 할 일: ${p.id}`);
        const { todo, next, madeNext } = store.complete(p.id, "agent");
        // ref = 되돌리기 재료(G1-5): 끝내기 전 상태와 이번에 새로 만든 반복 다음 것
        const ref: DoneRef = { prev: before.status, next: madeNext && next ? next.id : null };
        return { text: `끝냄: ${todo.title}${next ? ` — 다음 것 ${next.dueDate}` : ""}`, ref: JSON.stringify(ref) };
      },
      // 되돌리기(G1-5, O-14): 다시 열고(버렸던 것이면 다시 버림), 이번 완료로 생긴 반복 다음 것은 아직 열려 있으면 지운다
      reversible: true,
      undo: async (payload, r) => {
        const p = payload as TodoDonePayload;
        const ref = readRef<DoneRef>(r.ref);
        if (!ref) throw new Error("끝내기 전 상태가 없어 되돌릴 수 없음");
        if (ref.prev === "done") return `이미 끝낸 할 일이라 그대로 둬요: ${p.title}`;
        if (ref.next !== null && store.get(ref.next)?.status === "open") store.remove(ref.next, "wake");
        if (ref.prev === "dropped") store.drop(p.id, "wake");
        else store.reopen(p.id, "wake");
        return `할 일을 다시 열었어요: ${p.title}`;
      },
    },
    {
      id: ACTION_TODO_LINK,
      kind: "write",
      label: "할 일 목표·프로젝트 묶기",
      execute: async (payload) => {
        const { id, ...rest } = payload as TodoLinkPayload;
        const before = store.get(id);
        if (!before) throw new Error(`없는 할 일: ${id}`);
        const t = store.link(id, rest, "agent");
        // ref = 바꾼 칸의 앞 값(G1-5 — 되돌리기가 그대로 다시 묶는다)
        const prev: LinkRef = {
          ...("goalId" in rest ? { goalId: before.goalId } : {}),
          ...("projectId" in rest ? { projectId: before.projectId } : {}),
        };
        return { text: `묶었어요: ${t.title}${t.projectName ? ` · 프로젝트 ${t.projectName}` : ""}${t.goalId ? ` · 목표 ${t.goalId}` : ""}`, ref: JSON.stringify(prev) };
      },
      // 되돌리기(G1-5, O-14): 앞 목표·프로젝트로 다시 묶는다(앞이 없었으면 뗀다)
      reversible: true,
      undo: async (payload, r) => {
        const { id } = payload as TodoLinkPayload;
        const prev = readRef<LinkRef>(r.ref);
        if (!prev) throw new Error("앞 묶음이 없어 되돌릴 수 없음");
        const t = store.link(id, prev, "wake");
        return `묶음을 되돌렸어요: ${t.title}`;
      },
    },
  ];
}
