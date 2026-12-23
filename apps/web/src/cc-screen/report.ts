// 차례 하나를 「지시 → 한 일 → 결론」으로 나누는 규칙(O-94, 순수 함수). 화면은 turn.tsx · turn-strip.tsx.
//   단계: 글이 나올 때마다 새 단계가 열리고, 그 뒤 도구가 그 단계에 든다. 한 단계가 홈의 한 줄이다.
//   결론: 차례가 끝났을 때 마지막 도구·질문 뒤에 남은 글. 도는 동안은 결론이 없다(글이 홈과 결론을 오가지 않게).
//   실패: 같은 것을 나중에 다시 해서 되면 고쳐짐, 다른 길로 이어 갔으면 넘어감, 둘 다 아니면 안 고쳐짐(이것만 인주).
// 기록에 없는 값은 만들지 않는다: 시각·걸린 시간·바꾼 줄 수는 기록에서 셀 수 있을 때만 준다.
import { toolName, type ReplyPart, type ToolStep, type Turn } from "./turns.ts";

export type TextPart = Extract<ReplyPart, { kind: "text" }>;
export type NoticePart = Extract<ReplyPart, { kind: "notice" }>;
export type AskPart = Extract<ReplyPart, { kind: "ask" }>;
export type SayPart = Exclude<ReplyPart, { kind: "tool" } | { kind: "ask" }>;

/** 실패가 어떻게 됐나. denied: 내가 거절한 것(실패가 아님) */
export type Fate = "fixed" | "moved" | "open" | "denied";
/** 구슬의 꼴. none: 결과가 끝내 안 온 도구 */
export type Look = "ok" | "edit" | "failed" | "denied" | "running" | "wait" | "none";

export interface ToolAct {
  kind: "tool";
  id: string;
  step: ToolStep;
  look: Look;
  fate: Fate | null;
}
export interface AskAct {
  kind: "ask";
  id: string;
  part: AskPart;
  look: Look;
  fate: null;
}
export type Act = ToolAct | AskAct;

/** 홈의 한 줄: 그때 한 말 + 한 일 */
export interface WorkStep {
  id: string;
  say: SayPart[];
  acts: Act[];
}

export type TurnState = "running" | "approval" | "question" | "done" | "stopped" | "carried" | "open" | "empty";

export interface ChangedFile {
  path: string;
  add: number | null;
  del: number | null;
}

export interface Report {
  state: TurnState;
  steps: WorkStep[];
  conclusion: TextPart[];
  /** 결론 뒤(또는 도구 없이 온) 알림 줄 */
  after: NoticePart[];
  tools: number;
  fails: { fixed: number; moved: number; open: number };
  files: ChangedFile[];
  /** 지시부터 마지막 칸까지(ms). 지시가 앞쪽에 있거나 시각을 모르면 null */
  ms: number | null;
  endAt: string;
}

export interface ReportOpts {
  /** 세션이 이 차례를 지금 하고 있나 */
  live?: boolean;
  /** 이 차례가 내 답을 기다리나. tool: 허락을 기다리는 도구 이름 */
  wait?: { kind: "approval" | "question"; tool?: string | undefined } | null;
  /** 기록의 마지막 차례인가 */
  last?: boolean;
}

/* ── 실패 ── */

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
/** 다시 돌려서 되어야 고쳐진 것으로 치는 명령(시험·타입 검사·린트·빌드) */
const CHECKS: [string, RegExp][] = [
  ["test", /\b(test|tests|vitest|jest|pytest|playwright)\b/i],
  ["types", /\b(typecheck|type-check|tsc|mypy)\b/i],
  ["lint", /\b(lint|eslint|biome|ruff)\b/i],
  ["build", /\bbuild\b/i],
];
/** Claude Code 가 거절을 적는 글(영어로 고정) */
const DENIED = /^(The user doesn't want to (proceed|take this action)|Permission to use .{1,80} (has been denied|was denied)|\[Request interrupted by user)/;

const checksOf = (cmd: string) => CHECKS.filter(([, re]) => re.test(cmd)).map(([k]) => k);
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** 실패마다 어떻게 됐나(도구 차례대로, 실패가 아니면 null) */
export function fatesOf(tools: ToolStep[]): (Fate | null)[] {
  return tools.map((s, i) => {
    if (s.status !== "failed") return null;
    if (DENIED.test(s.result?.trim() ?? "")) return "denied";
    const ok = tools.slice(i + 1).filter((x) => x.status === "ok");
    if (EDIT_TOOLS.has(s.name)) return ok.some((x) => EDIT_TOOLS.has(x.name) && x.summary === s.summary) ? "fixed" : "open";
    if (ok.some((x) => x.name === s.name && squash(x.input) === squash(s.input))) return "fixed";
    if (s.name === "Bash") {
      const checks = checksOf(s.input);
      if (checks.length) return checks.every((c) => ok.some((x) => x.name === "Bash" && checksOf(x.input).includes(c))) ? "fixed" : "open";
    }
    return ok.length ? "moved" : "open";
  });
}

/** 색·커서 제어 글자 벗기기 */
const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");

const FAIL_WORD = /error|fail|expected|cannot|can't|denied|not found|no such|refused|timed? ?out|exception|✗|×|실패|오류|없/i; // i18n-ignore: 결과 글 읽기

/** 오류의 첫 줄부터 max 줄. 「Exit code 1」 같은 머리는 건너뛰고, 앞 60줄에 오류다운 줄이 있으면 거기서부터 */
export function errorLines(result: string | null, max = 1): string[] {
  const lines = stripAnsi(result ?? "")
    .replace(/<\/?(tool_use_error|error)>/g, "")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim() && !/^(Exit code|exit) \d+$/i.test(l.trim()));
  if (!lines.length) return [];
  const at = lines.slice(0, 60).findIndex((l) => FAIL_WORD.test(l));
  return lines.slice(Math.max(0, at), Math.max(0, at) + max).map((l) => (l.length > 300 ? `${l.slice(0, 300)}…` : l));
}

/* ── 바꾼 줄 ── */

export interface DiffLine {
  sign: "+" | "-" | " ";
  text: string;
}
const LCS_MAX = 40_000;
const linesOf = (s: string) => (s === "" ? [] : s.replace(/\n$/, "").split("\n"));

/** 두 글의 바뀐 줄. 너무 길면(칸 4만 넘음) 앞뒤 같은 줄만 빼고 통째로 바뀐 것으로 본다 */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = linesOf(before);
  const b = linesOf(after);
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  const x = a.slice(s, a.length - e);
  const y = b.slice(s, b.length - e);
  const mid: DiffLine[] = [];
  if (x.length * y.length > LCS_MAX) mid.push(...x.map((text): DiffLine => ({ sign: "-", text })), ...y.map((text): DiffLine => ({ sign: "+", text })));
  else {
    const w = y.length + 1;
    const t = new Uint32Array((x.length + 1) * w);
    for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1]! + 1 : Math.max(t[(i + 1) * w + j]!, t[i * w + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < x.length || j < y.length) {
      if (i < x.length && j < y.length && x[i] === y[j]) {
        mid.push({ sign: " ", text: x[i]! });
        i++;
        j++;
      } else if (i < x.length && (j >= y.length || t[(i + 1) * w + j]! >= t[i * w + j + 1]!)) mid.push({ sign: "-", text: x[i++]! });
      else mid.push({ sign: "+", text: y[j++]! });
    }
  }
  const same = (text: string): DiffLine => ({ sign: " ", text });
  return [...a.slice(Math.max(0, s - 1), s).map(same), ...mid, ...a.slice(a.length - e, a.length - e + 1).map(same)];
}

export interface EditView {
  lines: DiffLine[];
  add: number;
  del: number;
  /** 같은 글을 모두 바꿨다 — 몇 군데인지 기록에 없어 줄 수를 말하지 않는다 */
  all: boolean;
}

/** 고친 도구의 바뀐 줄. 입력이 잘렸거나(8000자) 모양이 다르면 null */
export function editOf(step: Pick<ToolStep, "name" | "input" | "result">): EditView | null {
  if (step.name !== "Edit" && step.name !== "MultiEdit" && step.name !== "Write") return null;
  let v: Record<string, unknown>;
  try {
    v = JSON.parse(step.input) as Record<string, unknown>;
  } catch {
    return null;
  }
  const one = (o: Record<string, unknown>) => (typeof o.old_string === "string" && typeof o.new_string === "string" ? lineDiff(o.old_string, o.new_string) : null);
  let lines: DiffLine[] | null = null;
  let all = false;
  if (step.name === "Write") {
    // 새 파일일 때만 — 있던 파일을 덮어쓴 것은 앞의 글을 몰라 무엇이 바뀌었는지 말할 수 없다
    if (typeof v.content !== "string" || !/created successfully/i.test(step.result ?? "")) return null;
    lines = linesOf(v.content).map((text) => ({ sign: "+", text }));
  } else if (step.name === "Edit") {
    lines = one(v);
    all = v.replace_all === true;
  } else if (Array.isArray(v.edits)) {
    const each = (v.edits as Record<string, unknown>[]).map(one);
    if (each.every((x): x is DiffLine[] => !!x)) lines = each.flat();
    all = (v.edits as Record<string, unknown>[]).some((o) => o.replace_all === true);
  }
  if (!lines) return null;
  return { lines, add: lines.filter((l) => l.sign === "+").length, del: lines.filter((l) => l.sign === "-").length, all };
}

/** 바꾼 파일(처음 바꾼 차례, 된 것만). 하나라도 줄 수를 모르면 그 파일은 이름만 */
export function filesOf(tools: ToolStep[]): ChangedFile[] {
  const out = new Map<string, ChangedFile>();
  for (const s of tools) {
    if (!EDIT_TOOLS.has(s.name) || s.status !== "ok" || !s.summary) continue;
    const e = editOf(s);
    const known = e && !e.all;
    const f = out.get(s.summary) ?? { path: s.summary, add: 0, del: 0 };
    out.set(s.summary, { path: f.path, add: known && f.add !== null ? f.add + e.add : null, del: known && f.del !== null ? f.del + e.del : null });
  }
  return [...out.values()];
}

/** 파일 조각의 이름: 파일 이름만. 이름이 같은 것이 둘 이상이면 윗폴더까지 */
export function chipNames(files: ChangedFile[]): string[] {
  const parts = files.map((f) => f.path.split("/").filter(Boolean));
  return parts.map((p) => p.slice(parts.filter((o) => o.at(-1) === p.at(-1)).length > 1 ? -2 : -1).join("/"));
}

/** 도구 줄 끝 한마디의 재료(글은 화면이 붙인다). 기록에서 셀 수 있을 때만 */
export type Digest = { kind: "edit"; add: number; del: number } | { kind: "lines"; n: number } | { kind: "passed"; n: number };
export function digestOf(step: ToolStep): Digest | null {
  if (step.status !== "ok") return null;
  const e = editOf(step);
  if (e) return e.all ? null : { kind: "edit", add: e.add, del: e.del };
  if (step.truncated || !step.result) return null;
  if (step.name === "Read") {
    const n = step.result.split("\n").filter((l) => /^\s*\d+(→|\t)/.test(l)).length;
    return n ? { kind: "lines", n } : null;
  }
  if (step.name === "Bash" && checksOf(step.input).includes("test")) {
    // vitest·jest 의 「Tests  148 passed」, pytest 의 「12 passed in 3s」 — 여러 묶음이면 더한다
    const text = stripAnsi(step.result);
    const hits = [...text.matchAll(/^\s*Tests:?\s.*?(\d[\d,]*) passed/gm), ...text.matchAll(/^=*\s*(\d[\d,]*) passed.* in [\d.]+/gm)];
    if (hits.length) return { kind: "passed", n: hits.reduce((a, m) => a + Number(m[1]!.replace(/,/g, "")), 0) };
  }
  return null;
}

/* ── 단계와 결론 ── */

/** relay 가 중단을 적는 알림(relay.transcriptInterrupted — 두 말. 시험이 글 묶음과 견준다) */
// i18n-ignore
const INTERRUPTED = new Set(["중단함", "Interrupted"]);
export const isInterrupted = (p: ReplyPart) => p.kind === "notice" && INTERRUPTED.has(p.text.trim());

function lookOf(s: ToolStep, fate: Fate | null, o: ReportOpts): Look {
  if (s.status === "failed") return fate === "denied" ? "denied" : "failed";
  if (s.status === "ok") return EDIT_TOOLS.has(s.name) ? "edit" : "ok";
  if (o.wait?.kind === "approval" && (!o.wait.tool || o.wait.tool === s.name)) return "wait";
  return o.live || o.wait ? "running" : "none";
}

const kept = new WeakMap<Turn, { key: string; report: Report }>();
/** 차례 → 보고. 같은 차례·같은 형편이면 앞서 만든 것(띠와 본문이 함께 쓰고, 바뀌지 않은 차례는 다시 세지 않는다) */
export function reportOf(turn: Turn, o: ReportOpts = {}): Report {
  const key = `${o.live ? 1 : 0}${o.last ? 1 : 0}${o.wait ? `${o.wait.kind}:${o.wait.tool ?? ""}` : ""}`;
  const hit = kept.get(turn);
  if (hit?.key === key) return hit.report;
  const report = makeReport(turn, o);
  kept.set(turn, { key, report });
  return report;
}

function makeReport(turn: Turn, given: ReportOpts): Report {
  const parts = turn.reply;
  // 마지막 차례가 답 없는 질문으로 끝났으면, 세션이 뭐라 하든 내 답을 기다리는 것
  const tip = parts.at(-1);
  const o: ReportOpts = given.last && !given.live && !given.wait && tip?.kind === "ask" && !tip.done ? { ...given, wait: { kind: "question" } } : given;
  const working = !!o.live || !!o.wait;
  let cut = parts.length;
  while (cut > 0 && parts[cut - 1]!.kind !== "tool" && parts[cut - 1]!.kind !== "ask") cut--;
  const tail = parts.slice(cut);
  const stopped = !working && parts.some(isInterrupted) && isInterrupted(parts.findLast((p) => p.kind !== "thought")!);

  // 도는 동안: 도구가 하나라도 있으면 꼬리 글도 홈의 마지막 단계다. 아직 말뿐이면 글을 그 자리(결론 자리)에 두고, 도구가 오면 홈이 그 글을 감싼다
  const inWork = working && cut > 0;
  const conclusion = inWork ? [] : tail.filter((p): p is TextPart => p.kind === "text");
  const firstText = tail.findIndex((p) => p.kind === "text");
  const after = inWork ? [] : tail.filter((p, i): p is NoticePart => p.kind === "notice" && !isInterrupted(p) && (firstText < 0 || i > firstText));
  const work = inWork ? parts : [...parts.slice(0, cut), ...tail.filter((p, i) => p.kind === "thought" || (p.kind === "notice" && !isInterrupted(p) && firstText >= 0 && i < firstText))];

  const tools = parts.flatMap((p) => (p.kind === "tool" ? [p.step] : []));
  // 카드의 도구 이름이 기록과 다르면(ACP: 카드는 edit, 기록은 write_file) 끝나지 않은 도구가 모두 허락을 기다리는 것으로 본다
  const named = tools.some((s) => s.status === "running" && s.name === o.wait?.tool);
  const lookO: ReportOpts = o.wait && !named ? { ...o, wait: { kind: o.wait.kind } } : o;
  const fates = fatesOf(tools);
  const fails = { fixed: 0, moved: 0, open: 0 };
  for (const f of fates) if (f && f !== "denied") fails[f]++;

  const steps: WorkStep[] = [];
  let at = 0;
  let cur: WorkStep | null = null;
  for (const p of work) {
    if (p.kind === "tool" || p.kind === "ask") {
      // 알림 줄(「이전 대화가 요약되었습니다」)에는 도구를 달지 않는다
      if (!cur || cur.say.some((x) => x.kind === "notice")) steps.push((cur = { id: p.id, say: [], acts: [] }));
      if (p.kind === "ask") cur.acts.push({ kind: "ask", id: p.id, part: p, look: p.done ? "ok" : working ? "wait" : "none", fate: null });
      else {
        const fate = fates[at++]!;
        cur.acts.push({ kind: "tool", id: p.id, step: p.step, look: lookOf(p.step, fate, lookO), fate });
      }
      continue;
    }
    if (isInterrupted(p) && p === parts.at(-1)) continue;
    // 알림은 그것만의 줄, 글·생각은 도구 뒤에 나오면 새 단계
    if (!cur || cur.acts.length || p.kind === "notice" || cur.say.some((x) => x.kind === "notice")) steps.push((cur = { id: p.id, say: [], acts: [] }));
    cur.say.push(p);
  }

  const start = turn.request ? Date.parse(turn.at) : NaN;
  const end = Date.parse(turn.endAt ?? "");
  const busy = tools.length > 0 || parts.some((p) => p.kind === "ask");
  const state: TurnState = o.wait
    ? o.wait.kind
    : o.live
      ? "running"
      : stopped
        ? "stopped"
        : conclusion.length
          ? "done"
          : !o.last
            ? "carried"
            : busy
              ? "open"
              : parts.length
                ? "done"
                : "empty";
  return {
    // 도구 없이 알림만 온 차례(/model 같은 것)는 이어진 것이 아니라 끝난 것
    state: state === "carried" && !busy && after.length ? "done" : state,
    steps,
    conclusion,
    after,
    tools: tools.length,
    fails,
    files: filesOf(tools),
    ms: Number.isFinite(start) && Number.isFinite(end) && end > start ? end - start : null,
    endAt: turn.endAt ?? "",
  };
}

/**
 * 세션이 일하는 중일 때 그것이 이 마지막 차례의 일인가. 방금 보낸 지시가 아직 기록에 없으면(지시 시각이 마지막 칸보다 뒤이고 꼬리에 글이 있음)
 * 끝난 차례를 다시 도는 것으로 그리지 않는다 — 결론이 홈으로 빨려 들어갔다 나오지 않게.
 */
export function worksOn(turn: Turn | undefined, lastPromptAt: string | null | undefined): boolean {
  if (!turn) return false;
  if (turn.reply.at(-1)?.kind !== "text") return true;
  const asked = Date.parse(lastPromptAt ?? "");
  const end = Date.parse(turn.endAt ?? "");
  return !(asked > end);
}

/** 마지막 차례의 기다림. 카드 없이 세션만 기다린다고 하면(guess) 끝나지 않은 도구·질문이 있을 때만 믿는다 — 결론으로 끝난 차례를 도로 펴지 않게 */
export type Wait = { kind: "approval" | "question"; tool?: string | undefined; guess?: boolean };
export function waitOf(turn: Turn | undefined, wait: Wait | null | undefined): { kind: "approval" | "question"; tool?: string | undefined } | null {
  if (!turn || !wait) return null;
  if (!wait.guess) return wait;
  const open = turn.reply.findLast((p) => (p.kind === "tool" && p.step.status === "running") || (p.kind === "ask" && !p.done));
  return open ? { kind: open.kind === "ask" ? "question" : "approval" } : null;
}

/* ── 줄이기 ── */

/** 홈의 구슬: 다섯까지 다 보이고, 넘으면 둘 + 「외 n개」. 둘은 급한 것부터(기다림·안 고쳐진 실패·도는 중 → 실패 → 고친 것), 놓는 차례는 그대로 */
export const BEADS_MAX = 5;
export function beadsOf(acts: Act[]): { shown: Act[]; more: number } {
  if (acts.length <= BEADS_MAX) return { shown: acts, more: 0 };
  const rank = (a: Act) => (a.look === "wait" ? 0 : a.look === "failed" && a.fate === "open" ? 1 : a.look === "running" ? 2 : a.look === "failed" ? 3 : a.look === "edit" ? 4 : 5);
  const pick = new Set(
    acts
      .map((a, i) => ({ i, r: rank(a) }))
      .sort((x, y) => x.r - y.r || x.i - y.i)
      .slice(0, 2)
      .map((x) => x.i),
  );
  return { shown: acts.filter((_, i) => pick.has(i)), more: acts.length - 2 };
}

export type Folded<T> = { gap: false; item: T } | { gap: true; items: T[] };
/** 긴 목록의 가운데를 접는다: 앞 head · 뒤 tail · keep 인 것은 보인다. 접을 것이 3개도 안 되면 다 보인다 */
export function foldMiddle<T>(list: T[], o: { max: number; head: number; tail: number; keep: (x: T) => boolean }): Folded<T>[] {
  if (list.length <= o.max) return list.map((item) => ({ gap: false, item }));
  const out: Folded<T>[] = [];
  let run: T[] = [];
  const flush = () => {
    if (run.length >= 3) out.push({ gap: true, items: run });
    else out.push(...run.map((item): Folded<T> => ({ gap: false, item })));
    run = [];
  };
  list.forEach((x, i) => {
    if (i < o.head || i >= list.length - o.tail || o.keep(x)) {
      flush();
      out.push({ gap: false, item: x });
    } else run.push(x);
  });
  flush();
  return out;
}

const urgent = (a: Act) => a.look === "wait" || a.look === "running" || a.fate === "open";
export const foldSteps = (steps: WorkStep[]) => foldMiddle(steps, { max: 9, head: 2, tail: 5, keep: (s) => s.acts.some(urgent) });
export const foldActs = (acts: Act[]) => foldMiddle(acts, { max: 14, head: 4, tail: 6, keep: urgent });

/* ── 한 줄 글 ── */

/** 마크다운 글의 첫 줄(꾸밈을 벗긴 것). 코드 블록·표·그림은 건너뛴다 */
export function firstLine(md: string): string {
  let fence = false;
  for (const raw of md.split("\n")) {
    if (/^\s*(`{3,}|~{3,})/.test(raw)) {
      fence = !fence;
      continue;
    }
    if (fence || /^\s*(\||[-*_]{3,}\s*$|!\[)/.test(raw)) continue;
    const l = raw
      .replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)+/, "")
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/(\*\*|__|~~|`)/g, "")
      .replace(/(^|[^\w*])\*(\S[^*]*)\*/g, "$1$2")
      .trim();
    if (l) return l.slice(0, 240);
  }
  return "";
}

/** 단계 한 줄의 글. 말이 있으면 말의 첫 줄, 없으면 도구 이름들 */
export function lineOfStep(s: WorkStep): { kind: "say" | "thought" | "notice" | "tools"; text: string } {
  for (const kind of ["text", "notice", "thought"] as const) {
    for (const p of s.say) {
      if (p.kind !== kind) continue;
      const text = kind === "text" ? firstLine(p.text) : p.text.replace(/\s+/g, " ").trim().slice(0, 240);
      if (text) return { kind: kind === "text" ? "say" : kind, text };
    }
  }
  return { kind: "tools", text: namesOf(s.acts) };
}

/** 펼친 단계에 보일 말. 줄에 이미 온전히 보이는 첫 문단은 뺀다(같은 글이 두 번 나오지 않게). 링크·목록·제목·여러 줄 문단이면 그대로 둔다 */
export function sayUnderLine(s: WorkStep): WorkStep["say"] {
  const line = lineOfStep(s);
  if (line.kind !== "say") return s.say;
  const at = s.say.findIndex((p) => p.kind === "text" && firstLine(p.text) !== "");
  const p = s.say[at]!;
  const [, para = "", rest = ""] = /^\s*([^\n]+)(?:\n\s*\n([\s\S]*))?\s*$/.exec(p.text) ?? [];
  if (!para || para.trim().length >= 240 || /\]\(|^\s*(#{1,6}\s|>|[-*+]\s|\d+[.)]\s)/.test(para) || firstLine(para) !== line.text) return s.say;
  return rest.trim() ? s.say.map((q, i) => (i === at ? { ...q, text: rest } : q)) : s.say.filter((_, i) => i !== at);
}

/** 쓴 도구 이름(나온 차례, 겹치면 한 번) */
export const namesOf = (acts: Act[]): string => [...new Set(acts.map((a) => (a.kind === "ask" ? "AskUserQuestion" : toolName(a.step.name))))].join(" · ");

/** 단계의 말 속 그림 수(접힌 줄에 알린다) */
export const picturesIn = (s: WorkStep): number => s.say.reduce((n, p) => n + (p.kind === "text" ? (p.text.match(/!\[[^\]]*\]\([^)]+\)/g)?.length ?? 0) : 0), 0);

/** 접힌 단계에 둘 찾기용 글(브라우저의 찾기가 접힌 줄도 찾아 펼친다) */
export function searchText(s: WorkStep): string {
  return [...s.say.map((p) => p.text), ...s.acts.map((a) => (a.kind === "tool" ? `${a.step.summary}\n${a.step.input}\n${a.step.result ?? ""}` : a.part.summary))].join("\n");
}
