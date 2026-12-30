// Claude Code 화면 읽기(1차 A+C, 2026-10-26): relay 가 herdr pane.read(format ansi)로 읽은 화면을 이 순수 함수로 풀어
// 진행 줄·완료 줄·추천 문구·안내 줄만 core 로 보낸다. 화면 원문은 보내지 않는다.
//
// 규칙: research/2026-10-26-cc-진행표시/원문-지시문.md 3.2절 + 계획.md M1·M2(Claude Code 2.1.310 견본 fixtures/*.ansi 에 맞춤).
//   1. ANSI → 줄마다 [글자, 흐림]. SGR 2 = 흐림 시작, 0·22·빈 SGR = 흐림 끝. 색 값(38/48/58;2;r;g;b · ;5;n) 안의 2 는 건너뛴다.
//      흐림은 줄을 넘어 이어진다. 제어 문자·글 방향 글자는 버린다. NBSP(U+00A0)는 공백으로 본다(M1).
//   2. `─` 가 10개 이상인 줄 가운데 마지막 두 줄이 입력 상자 테두리. 못 찾으면 모두 "없음".
//   3. 위 테두리 바로 위부터 위로 30줄 안에서 진행 줄·기다림 줄(M2)·완료 줄을 찾는다. `❯` 줄을 만나면 멈춘다(지난 차례).
//   4. 진행 줄 `✽ Wrangling… (1m 34s · ↓ 4.1k tokens)`. 시간은 큰 단위부터, 같은 단위 두 번이면 모르는 모양(null).
//   5. 완료 줄 `✻ Baked for 55s · done 2:04 PM`. 시각은 글 그대로(날짜가 붙어도), 뒤 꼬리(` · 2 shells … still running`)는 시각에 넣지 않는다(M1).
//      도는 쉘·모니터 수(2026-11-02)는 입력 상자 아래 줄(`⏵⏵ auto mode on · 2 shells, 1 monitor · ← 2 agents`)에서, 없으면 완료 줄 꼬리에서 센다.
//   6. 안내 줄: 위 테두리 바로 위 한 줄, 앞 공백 10칸 이상, 진행·완료 줄이나 `❯` 줄이 아닐 때. ` · ` 로 나눈다.
//   7. 추천: 입력 상자 첫 줄이 `❯` 로 시작하고 그 뒤 글자(공백 빼고)가 모두 흐릴 때만. busy 면 늘 null. `Try "…"` 는 추천 아님.
//   모르는 모양이면 지어내지 않고 null·빈 목록.
import { modeOfLine, PERMISSION_MODES } from "./cc-mode.ts";
import { z } from "zod";

export const LIVE_VERB_MAX = 60;
export const LIVE_TOKENS_MAX = 30;
export const LIVE_AT_MAX = 100;
export const LIVE_SUGGESTION_MAX = 1000;
export const LIVE_TIPS_MAX = 10;
export const LIVE_TIP_MAX = 200;
/** 위 테두리에서 위로 이만큼까지 진행·완료 줄을 찾는다 */
export const LIVE_SCAN_LINES = 30;
/** 질문·권한 창 바로 위 답 글(pendingReply) 상한 */
export const LIVE_PENDING_MAX = 8000;
/** pendingReply 를 찾으려고 relay 가 읽는 최근 화면 줄 수 */
export const LIVE_PENDING_LINES = 300;

/** 서브 에이전트 id 모양(hook 의 agent_id — 기록 파일 이름 agent-<id>.jsonl 에 쓴다) */
export const AGENT_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
/** live 한 번에 지금 도구를 읽는 실행 중 서브 에이전트 수 상한 */
export const LIVE_SUBAGENTS_MAX = 20;
export const LIVE_TOOL_NAME_MAX = 100;
export const LIVE_TOOL_SUMMARY_MAX = 300;
/** live 한 번에 보내는 도는 쉘·모니터 수 상한 */
export const LIVE_SHELLS_MAX = 20;
export const LIVE_SHELL_DESC_MAX = 200;
export const LIVE_SHELL_CMD_MAX = 160;

/**
 * 세션에서 지금 도는 쉘 명령·모니터(2026-11-02 사용자 「도는 쉘과 무슨 일인지」): relay 가 세션 기록(JSONL) 끝에서 읽는다.
 * - 앞쪽(background false): 결과가 아직 없는 Bash — 화면이 일하는 중일 때만.
 * - 뒤쪽(true): run_in_background Bash·Monitor 중 끝남 알림(<task-notification> 의 tool-use-id)·멈춤(TaskStop·KillShell)이 아직 없는 것.
 * description 은 도구 입력의 설명 한 줄(없으면 빈 글), command 는 명령 앞부분을 비밀값 가린 것. startedAt 은 그 기록 줄 시각.
 */
export const LiveShell = z.object({
  kind: z.enum(["shell", "monitor"]),
  description: z.string().max(LIVE_SHELL_DESC_MAX),
  command: z.string().max(LIVE_SHELL_CMD_MAX),
  background: z.boolean(),
  startedAt: z.string().max(40),
});
export type LiveShell = z.infer<typeof LiveShell>;

/**
 * 실행 중 서브 에이전트의 지금 도구(2026-11-01 G7): relay 가 그 서브 에이전트 기록(subagents/agent-<id>.jsonl) 끝에서 읽은 마지막 tool_use.
 * summary 는 relay transcript.ts toolSummary 와 같은 규칙. at 은 그 기록 줄의 시각(없으면 빈 글).
 */
export const LiveSubagent = z.object({
  id: z.string().regex(AGENT_ID_RE),
  tool: z.string().min(1).max(LIVE_TOOL_NAME_MAX),
  summary: z.string().max(LIVE_TOOL_SUMMARY_MAX),
  at: z.string().max(40),
});
export type LiveSubagent = z.infer<typeof LiveSubagent>;

/** 화면에서 읽은 진행 상태(원문 3.3절 + waitingAgents). relay 가 보내기 전에, core 가 받을 때 이 스키마로 검사한다. */
export const LiveState = z.object({
  /** 진행 줄(또는 백그라운드 에이전트 기다림 줄)이 보인다 */
  busy: z.boolean(),
  /** "Wrangling" (… 뺀 것) */
  verb: z.string().min(1).max(LIVE_VERB_MAX).nullable(),
  elapsedSec: z.number().int().nonnegative().nullable(),
  /** 글 그대로 "↓ 4.1k" — 숫자로 바꾸지 않는다(Teo 함정: 화살표를 두 번 붙임) */
  tokens: z.string().min(1).max(LIVE_TOKENS_MAX).nullable(),
  done: z
    .object({
      verb: z.string().min(1).max(LIVE_VERB_MAX),
      durationSec: z.number().int().nonnegative(),
      /** "2:04 PM", "Thursday, Oct 15 at 3:15 PM" 처럼 화면 글 그대로(날짜·시간대가 없을 수 있어 바꾸지 않는다) */
      at: z.string().min(1).max(LIVE_AT_MAX).nullable(),
    })
    .nullable(),
  /** 흐린 추천 문구(기능 C). busy 면 늘 null */
  suggestion: z.string().min(1).max(LIVE_SUGGESTION_MAX).nullable(),
  tips: z.array(z.string().min(1).max(LIVE_TIP_MAX)).max(LIVE_TIPS_MAX),
  /** `✻ Waiting for N background agents to finish` 의 N(M2). 그 줄이 없으면 null */
  waitingAgents: z.number().int().nonnegative().nullable(),
  /**
   * 질문(AskUserQuestion)·권한 창이 떠 있을 때 그 바로 위 Claude 답 글(parsePendingReply, 2026-10-30).
   * Claude Code 는 창이 떠 있는 동안 그 답을 기록 파일(JSONL)에 아직 쓰지 않아 기록으로는 안 보인다. 창이 없거나 못 찾으면 null.
   * 옛 relay 는 이 칸을 안 보낸다(선택 칸).
   */
  pendingReply: z.string().min(1).max(LIVE_PENDING_MAX).nullable().optional(),
  /** 실행 중 서브 에이전트의 마지막 도구(core 가 live 명령에 agents 를 실어 보낸 때만). 옛 relay·못 읽은 것은 빠진다(선택 칸) */
  subagents: z.array(LiveSubagent).max(LIVE_SUBAGENTS_MAX).optional(),
  /** 화면이 말하는 뒤에서 도는 쉘·모니터 수(입력 상자 아래 줄 또는 완료 줄 꼬리). 화면에 그 글이 없으면 빠진다(선택 칸) */
  bgCount: z.object({ shells: z.number().int().nonnegative(), monitors: z.number().int().nonnegative() }).optional(),
  /** 상태 줄의 권한 모드(「⏵⏵ auto mode on」 — cc-mode.ts, 11-10). 그 줄을 못 찾으면 빠진다(선택 칸 — 옛 relay 도 안 보냄) */
  mode: z.enum(PERMISSION_MODES).optional(),
  /** 지금 도는 쉘·모니터(세션 기록에서 — LiveShell). 옛 relay·없음이면 빠진다(선택 칸) */
  shells: z.array(LiveShell).max(LIVE_SHELLS_MAX).optional(),
});
export type LiveState = z.infer<typeof LiveState>;

export const EMPTY_LIVE: LiveState = Object.freeze({ busy: false, verb: null, elapsedSec: null, tokens: null, done: null, suggestion: null, tips: [], waitingAgents: null }) as LiveState;

export interface Cell {
  ch: string;
  dim: boolean;
}

/** 버리는 글자: 제어 문자(줄바꿈은 따로), 글 방향을 바꾸는 글자 */
function dropped(cp: number): boolean {
  return (
    cp < 0x20 ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0x061c ||
    cp === 0x200e ||
    cp === 0x200f ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069)
  );
}

/** ANSI 글 → 줄마다 글자와 흐림 여부(규칙 1) */
export function ansiCells(ansi: string): Cell[][] {
  const lines: Cell[][] = [[]];
  let dim = false;
  const n = ansi.length;
  for (let i = 0; i < n; ) {
    const c = ansi.charCodeAt(i);
    if (c === 0x1b) {
      const next = ansi[i + 1];
      if (next === "[") {
        // CSI: ESC [ 매개 바이트(0x30–0x3F)* 중간 바이트(0x20–0x2F)* 끝 바이트(0x40–0x7E)
        let j = i + 2;
        while (j < n && ansi.charCodeAt(j) >= 0x20 && ansi.charCodeAt(j) <= 0x3f) j++;
        while (j < n && ansi.charCodeAt(j) >= 0x20 && ansi.charCodeAt(j) <= 0x2f) j++;
        const fin = ansi[j];
        if (fin === "m") dim = applySgr(ansi.slice(i + 2, j), dim);
        i = j + 1;
        continue;
      }
      if (next === "]" || next === "P" || next === "_" || next === "^") {
        // OSC·DCS 등 문자열: BEL 이나 ESC \ 까지 건너뛴다
        let j = i + 2;
        while (j < n && ansi[j] !== "\x07" && !(ansi[j] === "\x1b" && ansi[j + 1] === "\\")) j++;
        i = ansi[j] === "\x07" ? j + 1 : j + 2;
        continue;
      }
      i += 2;
      continue;
    }
    if (c === 0x0a) {
      lines.push([]);
      i++;
      continue;
    }
    const cp = ansi.codePointAt(i)!;
    const len = cp > 0xffff ? 2 : 1;
    i += len;
    if (cp === 0x09) {
      lines.at(-1)!.push({ ch: " ", dim });
      continue;
    }
    if (dropped(cp)) continue;
    // NBSP 는 공백으로(2.1.310: 입력 상자 `❯` 뒤가 U+00A0)
    lines.at(-1)!.push({ ch: cp === 0xa0 ? " " : String.fromCodePoint(cp), dim });
  }
  return lines;
}

/** SGR 매개값을 적용한 뒤의 흐림 상태. 색 값(38/48/58 ; 2 ; r;g;b · ; 5 ; n) 안의 숫자는 흐림이 아니다. */
function applySgr(params: string, dim: boolean): boolean {
  if (params === "") return false;
  const parts = params.split(/[;:]/);
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k] === "" ? "0" : parts[k]!;
    if (p === "38" || p === "48" || p === "58") {
      if (parts[k + 1] === "2") k += 4;
      else if (parts[k + 1] === "5") k += 2;
      continue;
    }
    if (p === "2") dim = true;
    else if (p === "0" || p === "22") dim = false;
  }
  return dim;
}

const textOf = (l: Cell[]) => l.map((x) => x.ch).join("");
const isPromptLine = (t: string) => /^\s*❯/.test(t);
const isBorder = (t: string) => {
  let k = 0;
  for (const ch of t) if (ch === "─" && ++k >= 10) return true;
  return false;
};

const UNIT: Record<string, number> = { d: 86_400, h: 3_600, m: 60, s: 1 };
const ORDER = "dhms";

/** `12s` · `1m 34s` · `1h 2m` · `1d 2h` → 초. 단위가 거꾸로이거나 같은 단위가 두 번이면 null */
export function durationSeconds(s: string): number | null {
  const parts = s.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  let total = 0;
  let last = -1;
  for (const p of parts) {
    const m = /^(\d{1,6})([dhms])$/.exec(p);
    if (!m) return null;
    const o = ORDER.indexOf(m[2]!);
    if (o <= last) return null;
    last = o;
    total += Number(m[1]) * UNIT[m[2]!]!;
  }
  return total;
}

const GLYPH = "[·✢✳✶✻✽✺*]";
const WORD = "\\p{L}[\\p{L}\\p{M}'’-]*";
/** 진행 줄: 앞 글자, 동사…, (괄호) */
const PROGRESS = new RegExp(`^\\s*${GLYPH}\\s+(${WORD})(?:…|\\.\\.\\.)\\s*(?:\\((.*)\\))?\\s*$`, "u");
/** 기다림 줄(M2): `✻ Waiting for 2 background agents to finish` */
const WAITING = /^\s*[·✢✳✶✻✽✺*]\s+Waiting for (\d{1,4}) background agents? to finish\s*(?:\((.*)\))?\s*$/u;
/** 완료 줄: 앞 글자, 동사 1~4 낱말, for, 나머지(` · ` 로 나눔) */
const DONE = new RegExp(`^\\s*${GLYPH}\\s+((?:${WORD}\\s+){0,3}${WORD})\\s+for\\s+(.+?)\\s*$`, "u");
const TOKENS = /^([↓↑]\s*)?\d[\d.,]*\s*[kKmM]?\s+tokens?$/u;

/** 괄호 안(`11m 41s · ↓ 53.2k tokens`)에서 경과 시간과 토큰 */
function progressParts(inner: string | undefined): { elapsedSec: number | null; tokens: string | null } {
  let elapsedSec: number | null = null;
  let tokens: string | null = null;
  for (const raw of (inner ?? "").split("·")) {
    const part = raw.trim().replace(/\s+/g, " ");
    if (!part) continue;
    if (/^\d/.test(part) && /^[\d\sdhms]+$/.test(part)) {
      // 시간 모양 — 순서가 틀리면 모르는 값
      elapsedSec = durationSeconds(part);
    } else if (TOKENS.test(part)) {
      tokens = part.replace(/\s+tokens?$/u, "");
    }
  }
  return { elapsedSec, tokens };
}

/** 완료 줄 나머지(`14m 56s · done 7:58 AM · 2 shells, 1 monitor still running`) → 걸린 시간·시각. 시간이 틀리면 null */
function doneParts(rest: string): { durationSec: number; at: string | null } | null {
  const parts = rest.split(/\s+·\s+/);
  const durationSec = durationSeconds(parts[0] ?? "");
  if (durationSec === null) return null;
  const d = /^done\s+(.+)$/.exec((parts[1] ?? "").trim());
  return { durationSec, at: d ? d[1]!.trim() : null };
}

const fit = (s: string | null | undefined, max: number): string | null => (s && s.length <= max ? s : null);

/** 「2 shells, 1 monitor」·「1 shell」·「3 monitors」 → 수. 둘 다 없으면 null */
export function bgCountOf(text: string): { shells: number; monitors: number } | null {
  // 뒤에 쉼표·가운뎃점·still·줄 끝만 — 「Ran 2 shell commands」 같은 도구 줄은 세지 않는다
  const sh = /(?:^|[\s·,(])(\d{1,3}) shells?(?=\s*(?:,|·|\)|still\b|$))/u.exec(text);
  const mo = /(?:^|[\s·,(])(\d{1,3}) monitors?(?=\s*(?:,|·|\)|still\b|$))/u.exec(text);
  if (!sh && !mo) return null;
  return { shells: sh ? Number(sh[1]) : 0, monitors: mo ? Number(mo[1]) : 0 };
}

/** Claude Code 화면(ANSI) → 진행 상태. 모르는 모양이면 null·빈 목록. 늘 LiveState 스키마를 지키는 값을 돌려준다. */
export function parseLive(ansi: string): LiveState {
  const lines = ansiCells(ansi);
  const texts = lines.map(textOf);
  const borders: number[] = [];
  texts.forEach((t, i) => {
    if (isBorder(t)) borders.push(i);
  });
  if (borders.length < 2) return { ...EMPTY_LIVE, tips: [] };
  const top = borders.at(-2)!;
  const bottom = borders.at(-1)!;

  const r: LiveState = { ...EMPTY_LIVE, tips: [] };
  let used = -1;
  for (let i = top - 1; i >= Math.max(0, top - LIVE_SCAN_LINES); i--) {
    const t = texts[i]!;
    if (isPromptLine(t)) break;
    const w = WAITING.exec(t);
    if (w) {
      r.busy = true;
      r.waitingAgents = Number(w[1]);
      Object.assign(r, progressParts(w[2]));
      used = i;
      break;
    }
    const p = PROGRESS.exec(t);
    if (p) {
      r.busy = true;
      r.verb = fit(p[1], LIVE_VERB_MAX);
      Object.assign(r, progressParts(p[2]));
      r.tokens = fit(r.tokens, LIVE_TOKENS_MAX);
      used = i;
      break;
    }
    const d = DONE.exec(t);
    if (d) {
      const parts = doneParts(d[2]!);
      const verb = fit(d[1]!.replace(/\s+/g, " "), LIVE_VERB_MAX);
      if (parts && verb) {
        r.done = { verb, durationSec: parts.durationSec, at: fit(parts.at, LIVE_AT_MAX) };
        const tail = bgCountOf(d[2]!.split(/\s+·\s+/).slice(2).join(" · "));
        if (tail) r.bgCount = tail;
        used = i;
        break;
      }
    }
  }

  // 안내 줄: 위 테두리 바로 위 한 줄(오른쪽 정렬이라 앞이 많이 빈다)
  const hi = top - 1;
  if (hi >= 0 && hi !== used) {
    const t = texts[hi]!;
    const lead = /^ */.exec(t)![0].length;
    if (lead >= 10 && !isPromptLine(t)) {
      r.tips = t
        .trim()
        .split(/\s+·\s+/)
        .map((x) => x.trim())
        .filter((x) => x.length > 0 && x.length <= LIVE_TIP_MAX)
        .slice(0, LIVE_TIPS_MAX);
    }
  }

  // 도는 쉘·모니터 수: 입력 상자 아래 줄(모드 줄 `⏵⏵ auto mode on · 2 shells, 1 monitor`)이 지금 값 — 완료 줄 꼬리보다 앞선다
  // 모드 줄(⏵⏵ … · ? for shortcuts)이 보이는데 수가 없으면 뒤에서 도는 것이 없다(0)
  const below = texts.slice(bottom + 1);
  const counted = below.map(bgCountOf).find((c) => c !== null);
  if (counted) r.bgCount = counted;
  else if (below.some((t) => /⏵|\? for shortcuts/u.test(t))) r.bgCount = { shells: 0, monitors: 0 };
  // 권한 모드: 입력 상자 아래 상태 줄(11-10)
  const mode = below.map(modeOfLine).find((m) => m !== null);
  if (mode) r.mode = mode;

  // 추천: 입력 상자(마지막 두 테두리 사이) 첫 줄이 ❯ 로 시작하고 그 뒤 글자가 모두 흐릴 때
  const box = lines.slice(top + 1, bottom);
  if (!r.busy && box.length && isPromptLine(textOf(box[0]!))) {
    const first = box[0]!;
    const at = first.findIndex((x) => x.ch === "❯");
    const rest = [...first.slice(at + 1), ...box.slice(1).flat()];
    const visible = rest.filter((x) => x.ch.trim() !== "");
    if (visible.length > 0 && visible.every((x) => x.dim)) {
      const s = [textOf(first.slice(at + 1)), ...box.slice(1).map(textOf)]
        .map((x) => x.trim())
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
      if (s && !/^Try "/.test(s)) r.suggestion = fit(s, LIVE_SUGGESTION_MAX);
    }
  }

  // 마지막 안전망: 스키마를 못 지키는 값이면 모두 "없음"
  return LiveState.safeParse(r).success ? r : { ...EMPTY_LIVE, tips: [] };
}

/** 입력 상자가 보이고 사람이 쓰던 글이 없다(흐린 추천 글은 빈 것으로 본다). 질문·선택 창이 떠 있거나 모양을 모르면 false */
export function inputEmpty(ansi: string): boolean {
  const lines = ansiCells(ansi);
  while (lines.length && !textOf(lines.at(-1)!).trim()) lines.pop();
  const borders = lines.flatMap((l, i) => (isBorder(textOf(l)) ? [i] : []));
  if (borders.length < 2) return false;
  const [top, bottom] = [borders.at(-2)!, borders.at(-1)!];
  // 입력 상자 아래는 상태 줄 몇 줄뿐이다 — 더 길면 상자가 아니라 지난 화면의 줄이다
  if (lines.length - 1 - bottom > 6) return false;
  const box = lines.slice(top + 1, bottom);
  if (!box.length || !isPromptLine(textOf(box[0]!))) return false;
  const at = box[0]!.findIndex((x) => x.ch === "❯");
  return [...box[0]!.slice(at + 1), ...box.slice(1).flat()].every((x) => x.dim || x.ch.trim() === "");
}

// ── 질문·권한 창 바로 위 답 글(2026-10-30, 사용자 「질문 카드 직전 내용이 세션창에 안 떠」) ──
// Claude Code(2.1.312·2.1.314 실측)는 AskUserQuestion·권한 창을 띄운 채 hook 답을 기다리는 동안 그 차례의 답 글을 기록 파일에 쓰지 않는다
// (다른 일이 생길 때 몰아서 씀). 그래서 relay 가 화면(최근 줄, 글만)에서 창 바로 위 답 글만 풀어 보낸다 — 화면 원문은 보내지 않는다.
// 화면 모양: 답 글 덩어리는 `⏺ 글…` 로 시작하고 이어지는 줄은 앞 공백 2칸(빈 줄은 문단 사이). 도구는 `⏺ 이름(…)` + `  ⎿ …`,
// 접힌 도구 묶음은 `  Ran 2 shell commands`, 쌓인 메시지는 `› …`, 지난 내 말은 `❯ …`·`> …`. 창은 `─` 줄 다음 `☐ 머리`(질문) 또는 `Do you want to …`(권한).

const RULE = /^─{10,}/;
const ASK_HEAD = /^\s*☐ /;
const PERM_ASK = /^\s*(?:│\s*)?Do you want to /;
/** 도구 덩어리 머리: `⏺ Bash(…)`, `⏺ Artifact("…")`, `⏺ claude-in-chrome - navigate (MCP)(…)` */
const TOOL_HEAD = /^⏺ [\w.:-]+(?: - [\w.:-]+)?(?: \(MCP\))?\(/;
/** 접힌 도구 묶음 줄: `  Ran 2 shell commands`, `  Read 2 files`, `  Searched for 3 patterns` */
const FOLDED_TOOLS = /^ {2}[A-Z][a-z]+(?: [a-z]+)? \d+ [a-z]/;
/** 목록·제목처럼 앞 줄에 이어 붙이지 않을 줄 */
const NEW_LINE = /^(?:[-*•·]\s|\d+[.)]\s|#{1,6}\s|[│|]|```)/;

/** 화면(글, ANSI 없음)에 질문·권한 창이 떠 있으면 그 창이 시작하는 줄 번호(그 위 `─` 줄), 아니면 -1 */
export function dialogStart(lines: readonly string[]): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!ASK_HEAD.test(lines[i]!) && !PERM_ASK.test(lines[i]!)) continue;
    for (let j = i - 1; j >= Math.max(0, i - 40); j--) if (RULE.test(lines[j]!)) return j;
    return -1;
  }
  return -1;
}

/**
 * 화면(글) → 질문·권한 창 바로 위 Claude 답 글. 창이 없거나, 창 위가 도구·내 말이면(답 글 없음) null.
 * 창 위로 올라가며 쌓인 메시지(›)·빈 줄은 건너뛰고, 마지막 도구·접힌 도구 묶음·내 말 뒤에 나온 답 글 덩어리만 모은다.
 * 줄바꿈된 줄은 빈칸으로 잇고, 빈 줄은 문단, 목록·제목 줄은 새 줄로 둔다.
 */
export function parsePendingReply(text: string): string | null {
  const lines = text.replace(/\r/g, "").split("\n").map((l) => l.replace(/\u00a0/g, " ").replace(/\s+$/, ""));
  const end = dialogStart(lines);
  if (end < 0) return null;
  // 덩어리 나누기: [시작, 끝) — 맨 앞 칸이 공백이 아닌 줄이 새 덩어리를 연다
  type Block = { kind: "text" | "other"; lines: string[] };
  const blocks: Block[] = [];
  let cur: Block | null = null;
  for (let i = 0; i < end; i++) {
    const l = lines[i]!;
    if (l === "") {
      cur?.lines.push("");
      continue;
    }
    if (!l.startsWith(" ")) {
      cur = { kind: l.startsWith("⏺ ") && !TOOL_HEAD.test(l) ? "text" : "other", lines: [l] };
      blocks.push(cur);
      continue;
    }
    // 2.1.358: 도는 도구의 머리가 「⏺ 하는 일 설명」이라 답 글처럼 생겼다(⏺ 는 깜박여 없을 때도 있다). 바로 아래(빈 줄 없이) ⎿ 가 오면 그 문단은 도구다
    if (l.startsWith("  ⎿") && cur?.kind === "text" && cur.lines.at(-1) !== "") {
      const head: string[] = cur.lines.splice(cur.lines.lastIndexOf("") + 1);
      if (!cur.lines.length) blocks.pop();
      cur = { kind: "other", lines: [...head, l] };
      blocks.push(cur);
      continue;
    }
    // 들여 쓴 줄: 답 글 안 이어지는 줄이거나, 빈 줄 뒤 접힌 도구 묶음·도구 결과(⎿)면 따로
    if (FOLDED_TOOLS.test(l) || l.startsWith("  ⎿")) {
      if (cur?.kind === "text" && (FOLDED_TOOLS.test(l) || cur.lines.at(-1) === "")) {
        cur = { kind: "other", lines: [l] };
        blocks.push(cur);
        continue;
      }
    }
    if (cur) cur.lines.push(l);
    else {
      cur = { kind: "other", lines: [l] };
      blocks.push(cur);
    }
  }
  // 창 바로 위부터: 쌓인 메시지(›)·그 이어지는 줄은 건너뛰고, 답 글 덩어리를 모은다
  const picked: Block[] = [];
  for (let k = blocks.length - 1; k >= 0; k--) {
    const b = blocks[k]!;
    if (b.kind === "text") {
      picked.unshift(b);
      continue;
    }
    const head = b.lines[0]!;
    if (picked.length === 0 && (head.startsWith("›") || /^to expand\)/.test(head))) continue;
    break;
  }
  if (picked.length === 0) return null;
  const paras: string[] = [];
  for (const b of picked) {
    let para = "";
    const flush = () => {
      if (para.trim()) paras.push(para.trim());
      para = "";
    };
    b.lines.forEach((raw, n) => {
      const l = n === 0 ? raw.slice(2) : raw.replace(/^ {2}/, "");
      if (l.trim() === "") return flush();
      if (para && NEW_LINE.test(l.trimStart())) {
        paras.push(para.trim());
        para = l;
        return;
      }
      para = para ? `${para} ${l.trim()}` : l;
    });
    flush();
  }
  const out = paras.join("\n\n").trim();
  if (!out) return null;
  return out.length > LIVE_PENDING_MAX ? `${out.slice(0, LIVE_PENDING_MAX - 1)}…` : out;
}
