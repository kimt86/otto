// Claude Code 화면 대화 기록의 규칙(순수 함수). 화면은 transcript.tsx · turn.tsx.
// relay 가 준 기록 칸(TranscriptItem)을 차례(turn)로 묶는다: 내 요청 하나 + 그 뒤 Claude 의 답(글·도구·질문·알림).
// 리디자인 S2b(설계서 §5.4): 도구는 하나에 한 줄(아이콘·이름·요약, 펼치면 입력·결과). 대화 글은 접지 않는다(2026-11-19).
import type { AskQuestion, TranscriptItem } from "../api.ts";
import { toolChipLabel, toolChipNames } from "../chat-parts.tsx";
import { t } from "../i18n.ts";

export type ToolStatus = "running" | "ok" | "failed";

export interface ToolStep {
  id: string;
  name: string;
  summary: string;
  /** 도구 입력(relay 가 8000자까지 — Bash 는 명령 글, 그 밖은 JSON) */
  input: string;
  status: ToolStatus;
  /** 결과 글(결과를 아직 못 받았으면 null) */
  result: string | null;
  /** 결과가 잘렸으면 원래 글자 수 */
  truncated?: number;
}

export type ReplyPart =
  | { kind: "text"; id: string; text: string }
  | { kind: "tool"; id: string; step: ToolStep }
  /** Claude 의 질문(AskUserQuestion). answers: 고른 답, 아직 답이 없으면 null */
  | { kind: "ask"; id: string; summary: string; questions: AskQuestion[]; answers: Record<string, string> | null; done: boolean }
  | { kind: "notice"; id: string; text: string }
  /** 에이전트의 생각(ACP — O-58). 접어 두고 누르면 펼친다 */
  | { kind: "thought"; id: string; text: string };

export interface Turn {
  id: string;
  at: string;
  /** 내 요청. 기록 쪽 맨 앞이 요청 없이 시작하면(이전 쪽에 있음) null */
  request: { text: string; images: { mime: string; data?: string }[] } | null;
  reply: ReplyPart[];
}

type ResultItem = Extract<TranscriptItem, { kind: "result" }>;

/** 답 없는 질문인데 기다리는 카드가 없을 때(relay 가 hook 을 30분 붙잡은 뒤 만료됐거나 연결이 끊김 — 터미널 대화상자는 그대로 떠 있다) */
export const noAskCard = () => t("session.turnsNoAskCard");

function questionsOf(input: string): AskQuestion[] {
  try {
    const parsed = JSON.parse(input) as { questions?: AskQuestion[] };
    return Array.isArray(parsed.questions) ? parsed.questions : [];
  } catch {
    // 입력이 잘려 JSON 이 아니면 요약만
    return [];
  }
}

export function toTurns(items: TranscriptItem[]): Turn[] {
  const results = new Map<string, ResultItem>();
  for (const it of items) if (it.kind === "result") results.set(it.toolUseId, it);
  const turns: Turn[] = [];
  const current = (it: TranscriptItem): Turn => {
    const last = turns.at(-1);
    if (last) return last;
    const t: Turn = { id: `start-${it.id}`, at: it.at, request: null, reply: [] };
    turns.push(t);
    return t;
  };
  for (const it of items) {
    if (it.kind === "result") continue;
    if (it.kind === "user") {
      turns.push({ id: it.id, at: it.at, request: { text: it.text, images: it.images }, reply: [] });
      continue;
    }
    const reply = current(it).reply;
    if (it.kind === "assistant") {
      if (it.text.trim()) reply.push({ kind: "text", id: it.id, text: it.text });
    } else if (it.kind === "notice") reply.push({ kind: "notice", id: it.id, text: it.text });
    else if (it.kind === "thought") {
      if (it.text.trim()) reply.push({ kind: "thought", id: it.id, text: it.text });
    }
    else if (it.name === "AskUserQuestion") {
      const r = results.get(it.toolUseId);
      reply.push({ kind: "ask", id: it.id, summary: it.summary, questions: questionsOf(it.input), answers: r?.answers ?? null, done: !!r });
    } else {
      const r = results.get(it.toolUseId);
      reply.push({
        kind: "tool",
        id: it.id,
        step: {
          id: it.id,
          name: it.name,
          summary: it.summary,
          input: it.input,
          status: !r ? "running" : r.isError ? "failed" : "ok",
          result: r ? r.text : null,
          ...(r?.truncated ? { truncated: r.truncated } : {}),
        },
      });
    }
  }
  return turns;
}

/** MCP 도구 이름은 mcp__서버__도구 → 서버 · 도구 */
export function toolName(n: string): string {
  const m = n.match(/^mcp__(.+?)__(.+)$/);
  return m ? `${m[1]} · ${m[2]}` : n;
}

/** 도구 요약 글꼴(설계서 §5.4): 경로·명령은 고정폭, 설명 글은 본문 글꼴 */
const MONO_TOOLS = new Set(["Bash", "Read", "Write", "Edit", "MultiEdit", "NotebookEdit", "Grep", "Glob", "LS", "WebFetch", "BashOutput", "KillShell"]);
const TEXT_TOOLS = new Set(["Task", "Agent", "WebSearch", "AskUserQuestion", "TodoWrite", "ExitPlanMode"]);

export interface SummaryParts {
  /** 본문 글꼴 부분(Bash 설명 등) */
  text: string;
  /** 고정폭 부분(명령·경로) */
  mono: string;
}

/** 도구 한 줄 요약을 글꼴별로 나눈다. TodoWrite 는 입력에서 "할 일 a/b · 지금 하는 일" */
export function toolSummary(step: Pick<ToolStep, "name" | "summary" | "input">): SummaryParts {
  if (step.name === "TodoWrite") {
    const todos = parseTodos(step.input);
    if (todos) {
      const done = todos.filter((x) => x.status === "completed").length;
      const doing = todos.find((x) => x.status === "in_progress");
      return { text: t("session.turnsTodos", { done, total: todos.length, doing: doing ? `, ${doing.activeForm || doing.content}` : "" }), mono: "" };
    }
  }
  if (step.name === "Bash") {
    const i = step.summary.indexOf(" — ");
    if (i > 0) return { text: step.summary.slice(0, i), mono: step.summary.slice(i + 3) };
    return { text: "", mono: step.summary };
  }
  if (MONO_TOOLS.has(step.name)) return { text: "", mono: step.summary };
  if (TEXT_TOOLS.has(step.name)) return { text: step.summary, mono: "" };
  // 그 밖: 한글이나 공백이 없으면 고정폭
  return /[\s가-힣]/.test(step.summary) ? { text: step.summary, mono: "" } : { text: "", mono: step.summary };
}

export interface Todo {
  content: string;
  activeForm?: string;
  status: "pending" | "in_progress" | "completed";
}

/** TodoWrite 입력(JSON)에서 할 일 목록. 잘렸거나 모양이 다르면 null */
export function parseTodos(input: string): Todo[] | null {
  try {
    const v = JSON.parse(input) as { todos?: unknown };
    if (!Array.isArray(v.todos)) return null;
    return v.todos
      .filter((t): t is Todo => !!t && typeof (t as Todo).content === "string")
      .map((t) => ({ content: t.content, ...(typeof t.activeForm === "string" ? { activeForm: t.activeForm } : {}), status: t.status === "completed" || t.status === "in_progress" ? t.status : "pending" }));
  } catch {
    return null;
  }
}

/** 보이는 입력 글: JSON 이면 들여쓴 모양 그대로, Bash 는 명령 */
export function inputText(step: Pick<ToolStep, "name" | "input">): string {
  if (step.name === "Bash") {
    try {
      const v = JSON.parse(step.input) as { command?: unknown };
      if (typeof v.command === "string") return v.command;
    } catch {
      // relay 는 Bash 입력을 명령 글 그대로 준다
    }
  }
  return step.input;
}

/**
 * 요청 글 끝의 첨부 줄(계약 6: "첨부 파일: <절대 경로>", 예전 PDF 도 같은 꼴)을 떼어 파일 칩으로.
 * 끝에서부터 그런 줄만 이어질 때 뗀다. 경로는 / · ~/ · C:\ 로 시작해야 한다.
 */
export function splitAttachments(text: string): { text: string; files: string[] } {
  const lines = text.split("\n");
  const files: string[] = [];
  while (lines.length) {
    const m = lines.at(-1)!.trim().match(/^첨부 파일:\s*(.+)$/);
    if (!m || !/^(\/|~\/|[A-Za-z]:\\)/.test(m[1]!.trim())) break;
    files.unshift(m[1]!.trim());
    lines.pop();
  }
  if (!files.length) return { text, files };
  return { text: lines.join("\n").replace(/\s+$/, ""), files };
}

/** 경로의 파일 이름 */
export const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/** 아티팩트 도구(Artifact)가 올린 페이지 주소 — 결과 글의 claude.ai 아티팩트 주소(첫 번째). 없으면 null */
export function artifactUrl(step: Pick<ToolStep, "name" | "result">): string | null {
  if (step.name !== "Artifact" || !step.result) return null;
  return step.result.match(/https:\/\/claude\.ai\/(?:code\/)?artifact\/[\w-]+/)?.[0] ?? null;
}

/* ── 대화방 구조(2026-12-03 회청방): 답 글은 말풍선, 최상위 코드 블록·표는 말풍선 밖 첨부 카드, 연달은 도구 줄은 묶음 칩 ── */

/** 답 조각 묶음: 연달은 도구 줄은 한 묶음, 나머지는 그대로 */
export type ReplyGroup = { kind: "tools"; id: string; steps: ToolStep[] } | { kind: "part"; id: string; part: Exclude<ReplyPart, { kind: "tool" }> };

export function groupReply(parts: ReplyPart[]): ReplyGroup[] {
  const out: ReplyGroup[] = [];
  for (const p of parts) {
    if (p.kind !== "tool") {
      out.push({ kind: "part", id: p.id, part: p });
      continue;
    }
    const last = out.at(-1);
    if (last?.kind === "tools") last.steps.push(p.step);
    else out.push({ kind: "tools", id: `tools-${p.id}`, steps: [p.step] });
  }
  return out;
}

/** 도구 묶음 칩의 글: 「도구 4개를 썼습니다」 · 아직 도는 것이 있으면 「도구 4개를 쓰는 중」 · 실패 수 */
export const toolGroupLabel = (steps: ToolStep[]): string => toolChipLabel(steps.length, steps.some((s) => s.status === "running"), steps.filter((s) => s.status === "failed").length, steps[0] && toolName(steps[0].name));

/** 묶음에 쓴 도구 이름(나온 차례, 겹치면 한 번, 셋까지 + 「외 n」) */
export const toolGroupNames = (steps: ToolStep[]): string => toolChipNames(steps.map((s) => toolName(s.name)));

// 답 글 나누기(splitBlocks)는 대화방 공통 부품(chat-parts.tsx)으로 옮겼다 — OTTO 와의 대화도 같이 쓴다(12-04)
export { splitBlocks, type TextSeg } from "../chat-parts.tsx";

