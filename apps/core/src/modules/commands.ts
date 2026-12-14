// 「오토야」 말 명령 모듈(U29, docs/decisions.md O-14·docs/migration.md §3.7): 서비스 "commands"(CommandService)와 /api/commands*.
// - 도메인 행동 선언(승인 서비스): records.line(기록 한 줄 — 되돌리기 = U28 한 줄 되돌리기), projects.create(프로젝트 만들기 — 되돌리기 = 보관),
//   plan.goal_add(목표 만들기 — 되돌리기 = 그 목표 지우기, H4-1. 결과 알림에 세는 법 한 줄 — O-17 「한 줄로 확인」).
//   일정·Google 할 일은 커넥터 선언(connectors/google actions.ts reversible·undo), OTTO 할 일은 todos/tools.ts todoActions 에 있다.
//   메일 보내기 등 reversible 이 없는 행동은 되돌릴 수 없는 것으로 본다 — 「오토야」로 불러도 확인 카드.
// - 결과 알림은 알림 엔진(ctx.notify, kind command)만 거친다. 안경 HUD 한 줄은 엔진의 안경 입구(setGlass) ← 안경 서비스 notice(U14b).
// - 들은 것(g2 모듈 hint-command)·입력칸(대화 보내기 — api/chat.ts)·에이전트 「오토야」 턴(agent 모듈 wakeWrite)이 이 서비스를 부를 때 찾는다.
// records·record-lines·projects·todos·google·g2·agent 뒤(modules/index.ts).
import { zonedMs } from "@otto/shared/tz";
import { commandRoutes } from "../api/commands.ts";
import { ACTION_GOAL_ADD, ACTION_PROJECT_CREATE, ACTION_RECORD_LINE, CommandService } from "../command/service.ts";
import type { OttoModule } from "../core.ts";
import type { ExecOutcome } from "../db/repo.ts";
import { LEVELS, type Level } from "../plan/period.ts";
import { recordItemsIn, type RecordCalItem } from "../records/calendar-items.ts";
import { t as tr } from "../i18n.ts";

/** 그날(한국) 기록 캘린더 일정 — 기록 캘린더(앱)가 없으면 null. 서비스는 부를 때마다 찾는다(H3-2) */
function recordsOnDay(services: Parameters<typeof recordItemsIn>[0], day: string): RecordCalItem[] | null {
  if (!services.get("records") || !services.get("records.registry")?.get("calendar")) return null;
  const ms = zonedMs(day, "12:00");
  return recordItemsIn(services, ms, ms);
}

declare module "../core.ts" {
  interface ServiceMap {
    /** 「오토야」 말 명령 — 바로 실행·확인 카드·되돌리기(U29) */
    commands: CommandService;
  }
}

export const commandsModule: OttoModule = {
  name: "commands",
  setup(ctx) {
    const { services, approvals } = ctx;
    const lines = services.get("records.line");
    if (lines) {
      approvals.register({
        id: ACTION_RECORD_LINE,
        kind: "write",
        get label() {
          return tr("coreApi.cmdRecordLineLabel");
        },
        execute: async (payload): Promise<ExecOutcome> => {
          const r = await lines.submit(String((payload as { text?: unknown }).text ?? ""), { via: "command", actor: "command" });
          if (r.line.status !== "applied") throw new Error(r.notice);
          return { text: r.notice, ref: String(r.line.id) };
        },
        reversible: true,
        undo: async (_p, r) => lines.undo(Number(r.ref), "command").notice,
        notice: (_p, r) => r.text,
      });
    }
    const projects = services.get("projects");
    if (projects) {
      approvals.register({
        id: ACTION_PROJECT_CREATE,
        kind: "write",
        get label() {
          return tr("coreApi.cmdProjectCreateLabel");
        },
        execute: async (payload): Promise<ExecOutcome> => {
          const p = projects.create({ name: String((payload as { name?: unknown }).name ?? ""), by: "otto" });
          return { text: tr("coreApi.cmdProjectCreated", { name: p.name }), ref: p.id };
        },
        // 되돌리기 = 보관(지우지 않음 — 그 사이 붙은 세션·할 일이 있을 수 있어서)
        reversible: true,
        undo: async (_p, r) => tr("coreApi.cmdProjectArchived", { name: projects.archive(String(r.ref), "agent").name }),
      });
    }
    const plan = services.get("plan");
    if (plan) {
      approvals.register({
        id: ACTION_GOAL_ADD,
        kind: "write",
        get label() {
          return tr("coreApi.cmdGoalAddLabel");
        },
        execute: async (payload): Promise<ExecOutcome> => {
          const p = payload as { text?: unknown; level?: unknown; date?: unknown; when?: unknown };
          const level = LEVELS.includes(p.level as Level) ? (p.level as Level) : undefined;
          // 세는 법은 계획 저장소의 초안 규칙 그대로(규칙 → 모델 → check). 감사 로그 plan.goal.create 는 actor command
          const r = await plan.create({ text: String(p.text ?? ""), ...(level ? { level } : {}), ...(typeof p.date === "string" ? { date: p.date } : {}) }, "command");
          const when = typeof p.when === "string" && p.when ? p.when : "";
          const g = r.goal;
          const cap = r.cap.overCap ? tr("coreApi.cmdGoalOverCap", { cap: r.cap.cap, count: r.cap.count }) : "";
          return { text: `${when ? `${when} ` : ""}${tr("coreApi.cmdGoalAdded", { text: g.text, explain: g.explain })}${cap}`, ref: g.id };
        },
        reversible: true,
        undo: async (_p, r) => {
          const g = plan.get(String(r.ref));
          if (!g || !plan.remove(g.id, "command")) return tr("coreApi.cmdGoalGone");
          return tr("coreApi.cmdGoalRemoved", { text: g.text });
        },
        notice: (_p, r) => r.text,
      });
    }
    const todos = services.get("todos");
    const svc = new CommandService({
      repo: ctx.repo,
      approvals,
      notify: ctx.notify,
      bus: ctx.bus,
      tools: () => services.get("agent")?.tools,
      recordsOn: (day) => recordsOnDay(services, day),
      // 날짜 있는 할 일 읽기(H4-1): 그 날(기간)에 마감이 든 열린 할 일, 마감 순
      todosDue: (start, end) =>
        todos
          ? todos
              .listOpen({ limit: 500 })
              .filter((t) => !!t.dueDate && t.dueDate >= start && t.dueDate <= end)
              .sort((x, y) => `${x.dueDate} ${x.dueTime ?? ""}`.localeCompare(`${y.dueDate} ${y.dueTime ?? ""}`) || x.id - y.id)
          : null,
      now: ctx.now,
      log: ctx.log,
    });
    services.provide("commands", svc);
    // 확인 카드로 간 명령의 결과 되비치기: 승인·거절·만료·실행 결과가 나면 command_runs(asked)를 done/failed 로 옮긴다
    ctx.bus.subscribe((e) => {
      if (e.type !== "approval.updated") return;
      const id = (e.data as { approvalId?: unknown } | null)?.approvalId;
      if (typeof id !== "string") return;
      svc.reflectApproval(id).catch((err: unknown) => ctx.log(`명령 결과 되비치기 실패(${id}): ${err instanceof Error ? err.message : String(err)}`));
    });
    // 안경 HUD 한 줄: 알림 엔진 → 안경 서비스 알림 입구(U14b). 안경 서비스가 없는 core(시험)면 푸시만
    const g2 = services.get("g2");
    if (g2) ctx.notify.setGlass({ notice: (text, key) => g2.notice(text, key) });
  },
  routes: {
    web(ctx) {
      return commandRoutes(ctx.services.get("commands")!);
    },
  },
};
