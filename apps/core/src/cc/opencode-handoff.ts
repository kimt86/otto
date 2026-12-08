// Claude Code 세션 기록 → opencode 에 넘길 「앞 대화」 글(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md).
// 1단계 시험 스크립트(scripts/cc-to-opencode.mjs)에 있던 함수를 core 로 옮겼다 — 스크립트는 이 파일을 가져다 쓴다(같은 시험이 그대로 돈다).
// 그대로 옮기지 못하는 것: thinking, 도구 결과 원문(앞부분만), 첨부 그림. 마지막 압축(compact_boundary) 뒤부터만 — 그 앞은 압축 요약 줄로.
// opencode API 는 2.2.5 실측(GET /openapi.json, 서버가 스스로 「Experimental」이라 적음 — 판이 바뀌면 깨질 수 있다).
import { existsSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { redactSecrets } from "@otto/shared";

export const DEFAULT_MODEL = "openrouter/deepseek/deepseek-v4.1-flash";
/** 옮기는 글 상한(글자). 넘으면 앞쪽(오래된 것)부터 버린다 */
export const MAX_CHARS = 400_000;
const RESULT_MAX = 400;
const INPUT_MAX = 300;

export type TurnWho = "summary" | "user" | "assistant" | "tool" | "result";
export interface Turn {
  who: TurnWho;
  text: string;
}
export interface Turns {
  cwd: string | null;
  turns: Turn[];
}

/** Claude Code 기록 폴더 기본값(~/.claude/projects) */
export const defaultProjectsRoot = (): string => path.join(os.homedir(), ".claude", "projects");

/** 세션 ID → 기록 파일(모든 프로젝트 폴더에서 찾는다). 모양이 틀리거나 없으면 던진다 */
export function findTranscript(id: string, root: string = defaultProjectsRoot()): string {
  const f = findTranscriptOrNull(id, root);
  if (f === null) {
    if (!/^[0-9a-f-]{8,64}$/i.test(id ?? "")) throw new Error("세션 ID 가 맞지 않습니다");
    throw new Error(`기록 파일이 없습니다: ${id}`);
  }
  return f;
}

/** 세션 ID → 기록 파일, 없으면 null(던지지 않음 — core 가 「이 맥의 세션인가」를 볼 때) */
export function findTranscriptOrNull(id: string, root: string = defaultProjectsRoot()): string | null {
  if (!/^[0-9a-f-]{8,64}$/i.test(id ?? "")) return null;
  let dirs: string[];
  try {
    dirs = existsSync(root) ? readdirSync(root) : [];
  } catch {
    return null;
  }
  for (const d of dirs) {
    const f = path.join(root, d, `${id}.jsonl`);
    if (existsSync(f)) return f;
  }
  return null;
}

const clip = (s: string, n: number): string => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
/** 사용자 글에서 Claude Code 가 끼운 것(system-reminder 등)을 뺀다 */
const stripInjected = (s: string): string =>
  s
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .replace(/<(local-command-stdout|local-command-caveat|command-message)>[\s\S]*?<\/\1>/g, "")
    .trim();

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === "string" ? x : undefined);

const toolLine = (b: Obj): string => {
  const i = isObj(b.input) ? b.input : {};
  const what = str(i.description) || str(i.command) || str(i.file_path) || str(i.pattern) || str(i.url) || str(i.prompt) || JSON.stringify(i);
  const extra = i.description && i.command ? ` — ${String(i.command)}` : "";
  return `[도구 ${String(b.name)}] ${clip(String(what) + extra, INPUT_MAX)}`;
};
const resultText = (c: unknown): string =>
  typeof c === "string"
    ? c
    : Array.isArray(c)
      ? c.map((x: unknown) => (isObj(x) && x.type === "text" ? String(x.text ?? "") : isObj(x) && x.type === "image" ? "[그림]" : "")).join("\n")
      : "";

/** 기록 줄들 → { cwd, turns } — 마지막 압축 뒤부터, 대화 줄(사이드체인·meta 제외)만 */
export function readTurns(lines: readonly string[]): Turns {
  const objs: Obj[] = [];
  for (const l of lines) {
    if (!l.trim()) continue;
    try {
      const o: unknown = JSON.parse(l);
      if (isObj(o)) objs.push(o);
    } catch {
      /* 잘린 줄 */
    }
  }
  let start = 0;
  objs.forEach((o, i) => {
    if (o.type === "system" && o.subtype === "compact_boundary") start = i + 1;
  });
  let cwd: string | null = null;
  const turns: Turn[] = [];
  for (const o of objs.slice(start)) {
    if (typeof o.cwd === "string") cwd = o.cwd;
    if ((o.type !== "user" && o.type !== "assistant") || o.isSidechain || o.isMeta) continue;
    const c = isObj(o.message) ? o.message.content : undefined;
    const who = o.isCompactSummary ? "summary" : "user";
    if (o.type === "user") {
      if (typeof c === "string") {
        const t = stripInjected(c);
        if (t) turns.push({ who, text: t });
        continue;
      }
      for (const b of Array.isArray(c) ? (c as unknown[]) : []) {
        if (!isObj(b)) continue;
        if (b.type === "text") {
          const t = stripInjected(str(b.text) ?? "");
          if (t) turns.push({ who, text: t });
        } else if (b.type === "tool_result") {
          const t = resultText(b.content);
          if (t.trim()) turns.push({ who: "result", text: `${b.is_error ? "(오류) " : ""}${clip(t, RESULT_MAX)}` });
        }
      }
    } else {
      for (const b of Array.isArray(c) ? (c as unknown[]) : []) {
        if (!isObj(b)) continue;
        const t = str(b.text);
        if (b.type === "text" && t?.trim()) turns.push({ who: "assistant", text: t.trim() });
        else if (b.type === "tool_use") turns.push({ who: "tool", text: toolLine(b) });
      }
    }
  }
  return { cwd, turns };
}

const LABEL: Record<TurnWho, string> = { summary: "## 앞 대화 압축 요약", user: "### 사용자", assistant: "### Claude", tool: "  ↳", result: "    결과:" };

/** 앞 대화 → opencode 에 넣을 글 하나(비밀값 가림, 상한 넘으면 오래된 것부터 버림) */
export function handoffText({ cwd, turns }: Turns, sessionId: string, max: number = MAX_CHARS): string {
  const parts = turns.map((t) => (t.who === "tool" || t.who === "result" ? `${LABEL[t.who]} ${t.text}` : `${LABEL[t.who]}\n${t.text}`));
  let dropped = 0;
  let total = parts.reduce((n, p) => n + p.length + 2, 0);
  while (total > max && parts.length > 1) {
    total -= parts.shift()!.length + 2;
    dropped++;
  }
  const head = [
    "# 이어 받는 작업 — Claude Code 세션에서 옮겨 옴",
    `이 대화는 Claude Code 세션 ${sessionId}${cwd ? `(작업 폴더 ${cwd})` : ""}에서 하던 일을 이어 받은 것이다.`,
    "아래는 그 세션의 대화를 정리한 기록이다. 도구 결과는 앞부분만, thinking 은 빠졌다. 파일 내용이 필요하면 다시 읽어서 확인하고, 기록만 믿고 단정하지 말 것.",
    "저장소에 CLAUDE.md·AGENTS.md·CURRENT.md 가 있으면 먼저 읽고 그 규칙을 따른다. 이 기록에는 답하지 말고, 다음에 오는 사용자 명령을 수행한다.",
    dropped ? `(기록이 길어 오래된 ${dropped}개 칸을 뺐다)` : "",
    "",
  ]
    .filter((x) => x !== "")
    .join("\n");
  return redactSecrets(`${head}\n\n${parts.join("\n\n")}`);
}

/** "openrouter/deepseek/deepseek-v4.1-flash" → { providerID: "openrouter", id: "deepseek/deepseek-v4.1-flash" } */
export function modelRef(s: string): { providerID: string; id: string } {
  const i = s.indexOf("/");
  if (i < 1 || i === s.length - 1) throw new Error(`모델은 provider/model 모양으로: ${s}`);
  return { providerID: s.slice(0, i), id: s.slice(i + 1) };
}

/** 안전 모드: 읽기만 허용, 나머지(쉘·고치기 등)는 모두 물음. opencode build 에이전트 기본값은 「* 전부 allow」이고 뒤 규칙이 앞을 덮는다(2.2.5 실측).
 *  도구 이름은 Claude Code 와 다르다(쉘은 bash 가 아니라 shell — bash 규칙은 안 걸렸음, 11-04 1회) — 그래서 이름을 하나씩 막지 않고 * 로 묻는다 */
export const SAFE_PERMISSIONS: readonly { action: string; resource: string; effect: "ask" | "allow" }[] = [
  { action: "*", resource: "*", effect: "ask" },
  { action: "read", resource: "*", effect: "allow" },
  { action: "question", resource: "*", effect: "allow" },
  // 찾기만 하는 도구(11-04 메인 판단 — 실측에서 glob 이 카드가 됨). opencode 의 이름이 다르면 그냥 안 걸린다(카드로 물음)
  { action: "glob", resource: "*", effect: "allow" },
  { action: "grep", resource: "*", effect: "allow" },
  { action: "list", resource: "*", effect: "allow" },
];
