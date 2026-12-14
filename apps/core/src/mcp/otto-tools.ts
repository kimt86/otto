// OTTO 가 MCP 에 더한 읽기 도구(U45, open-items 「MCP 도구」): todo_list·records_read. 쓰기 도구는 두지 않는다 —
// 테오가 회의 중 할 일·기록을 볼 수 있게 하되 바깥에서 쓰는 길은 열지 않는다. 감사 로그에는 도구·토큰 이름·개수만(server.ts).
import type { RecordRegistry } from "../records/registry.ts";
import { RecordError, type RecordStore } from "../records/store.ts";
import type { TodoStore } from "../todos/store.ts";
import { datesWord, ToolError, type Json, type McpExtraTool } from "./server.ts";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function int(v: unknown, min: number, max: number, def: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : def;
}

export function todoListTool(store: TodoStore): McpExtraTool {
  return {
    def: {
      name: "todo_list",
      get description() {
        return `The user's to-do list in OTTO (read-only). which=today (default): open items with no date + due today + overdue; open: all open items; done: finished items, newest first. Dates are ${datesWord("Korean dates (Asia/Seoul)", (tz) => `local dates in ${tz}`)}.`;
      },
      inputSchema: {
        type: "object",
        properties: {
          which: { type: "string", enum: ["today", "open", "done"], default: "today" },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
        },
        additionalProperties: false,
      },
      annotations: { title: "To-do list", ...READ_ONLY },
    },
    run(a) {
      const which = a.which === "open" || a.which === "done" ? a.which : "today";
      if (a.which !== undefined && a.which !== which) throw new ToolError("which must be today, open or done");
      const limit = int(a.limit, 1, 200, 50);
      const all = which === "today" ? store.listToday() : which === "open" ? store.listOpen({ limit }) : store.listFinished({ status: "done", limit });
      const todos = all.slice(0, limit).map(
        (t): Json => ({
          id: t.id,
          title: t.title,
          ...(t.notes ? { notes: t.notes } : {}),
          dueDate: t.dueDate,
          dueTime: t.dueTime,
          ...(t.repeatText ? { repeat: t.repeatText } : {}),
          ...(t.projectName ? { project: t.projectName } : {}),
          status: t.status,
          overdue: t.overdue,
          ...(t.doneAt ? { doneAt: t.doneAt } : {}),
        }),
      );
      return { data: { which, today: store.today(), total: all.length, todos }, count: todos.length };
    },
  };
}

export function recordsReadTool(store: RecordStore, registry: RecordRegistry): McpExtraTool {
  return {
    def: {
      name: "records_read",
      get description() {
        return `Read the user's OTTO records (read-only): ledger, diary, calendar, meals, reading, travel, memo, workout ... Without \`app\`, lists the record apps (app id, label). With \`app\`, returns that app's records newest first, optionally within from..to (YYYY-MM-DD, ${datesWord("Korean dates", (tz) => `local dates in ${tz}`)}). Cannot write.`;
      },
      inputSchema: {
        type: "object",
        properties: {
          app: { type: "string", description: "Record app id from the list (omit to list apps)." },
          from: { type: "string", description: "First day, YYYY-MM-DD." },
          to: { type: "string", description: "Last day, YYYY-MM-DD." },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 50 },
          offset: { type: "integer", minimum: 0, default: 0 },
        },
        additionalProperties: false,
      },
      annotations: { title: "Read records", ...READ_ONLY },
    },
    run(a) {
      if (typeof a.app !== "string" || !a.app) {
        const apps = registry.list().map((d): Json => ({ app: d.app, label: d.label }));
        return { data: { apps }, count: apps.length };
      }
      if (!registry.list().some((d) => d.app === a.app)) throw new ToolError(`Unknown record app: ${a.app}`);
      for (const k of ["from", "to"] as const) if (a[k] !== undefined && !(typeof a[k] === "string" && DAY_RE.test(a[k]))) throw new ToolError(`${k} must be YYYY-MM-DD`);
      try {
        const records = store.list(a.app, {
          ...(typeof a.from === "string" ? { from: a.from } : {}),
          ...(typeof a.to === "string" ? { to: a.to } : {}),
          limit: int(a.limit, 1, 200, 50),
          offset: int(a.offset, 0, 1_000_000, 0),
        });
        return { data: { app: a.app, records: records as unknown as Json }, count: records.length };
      } catch (e) {
        if (e instanceof RecordError) throw new ToolError(e.message);
        throw e;
      }
    },
  };
}
