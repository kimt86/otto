// 오른쪽 패널 ③ 「최근 작업」(설계서 §5.4): 지금 받아 둔 대화 기록에서 바로 계산한다(토큰 안 씀, 순수 함수).
// 지금 하는 일(가장 최근 TodoWrite 의 진행 중 항목, 없으면 마지막 지시) · 할 일 목록 · 바뀐 파일(최대 8) · 최근 명령(Bash 4개).
import type { TranscriptItem } from "../api.ts";
import { t } from "../i18n.ts";
import { splitAttachments, parseTodos, type Todo, type ToolStatus } from "./turns.ts";

export interface Activity {
  /** 지금 하는 일, 없으면 마지막 지시 */
  doing: { label: string; text: string } | null;
  todos: Todo[];
  /** 바뀐 파일(최근 것부터, 겹치지 않게) */
  files: string[];
  /** 최근 명령(최근 것 위) */
  commands: { id: string; summary: string; input: string; status: ToolStatus }[];
}

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
export const MAX_FILES = 8;
export const MAX_COMMANDS = 4;

export function activityOf(items: TranscriptItem[]): Activity {
  const results = new Map<string, Extract<TranscriptItem, { kind: "result" }>>();
  for (const it of items) if (it.kind === "result") results.set(it.toolUseId, it);
  let todos: Todo[] | null = null;
  let lastPrompt: string | null = null;
  const files: string[] = [];
  const commands: Activity["commands"] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]!;
    if (it.kind === "user") {
      if (lastPrompt === null && it.text.trim()) lastPrompt = splitAttachments(it.text).text.trim() || null;
      continue;
    }
    if (it.kind !== "tool") continue;
    if (it.name === "TodoWrite" && todos === null) todos = parseTodos(it.input);
    else if (EDIT_TOOLS.has(it.name) && it.summary && files.length < MAX_FILES && !files.includes(it.summary)) files.push(it.summary);
    else if (it.name === "Bash" && commands.length < MAX_COMMANDS) {
      const r = results.get(it.toolUseId);
      commands.push({ id: it.id, summary: it.summary, input: it.input, status: !r ? "running" : r.isError ? "failed" : "ok" });
    }
  }
  const doingTodo = todos?.find((x) => x.status === "in_progress");
  const doing = doingTodo
    ? { label: t("session.activityDoing"), text: doingTodo.activeForm || doingTodo.content }
    : lastPrompt
      ? { label: t("session.activityLastPrompt"), text: lastPrompt }
      : null;
  return { doing, todos: todos ?? [], files, commands };
}

export const isEmptyActivity = (a: Activity) => !a.doing && !a.todos.length && !a.files.length && !a.commands.length;

/** 서브 에이전트 경과·걸린 시간: "47초", "3분 05초", "1시간 12분" */
export function durationText(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return t("session.activitySec", { s });
  const m = Math.floor(s / 60);
  if (m < 60) return t("session.activityMinSec", { m, s: String(s % 60).padStart(2, "0") });
  return t("session.activityHourMin", { h: Math.floor(m / 60), m: m % 60 });
}
