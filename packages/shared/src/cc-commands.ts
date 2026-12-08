// Claude Code 슬래시 명령 목록(2차 B, 2026-10-26): 입력창 맨 앞 `/` 에 뜨는 명령·스킬.
// 내장 7개는 여기 상수 하나(BUILTIN_COMMANDS) — core 가 relay 목록 앞에 붙이고, web 은 서버 목록을 못 받으면 이것만 보인다(이름·순서가 같아야 한다).
// relay 가 장비의 ~/.claude·레포 .claude 를 훑을 때 쓰는 순수 규칙(frontmatter 읽기·이름 규칙·글 다듬기·상한)도 여기에 둔다(apps/relay/src/commands.ts).
//
// 규칙: research/2026-10-26-cc-진행표시/원문-지시문.md 4.1~4.3절, 계획.md 「2차 B」.
//   - frontmatter: 맨 앞 `---` 줄과 그다음 `---` 줄 사이의 최상위 `키: 값`만. 따옴표 글, 여러 줄 `|`·`>`, 들여 쓴 이어지는 줄을 읽는다.
//     목록 값·객체 값은 버린다. 닫는 `---` 가 없으면 frontmatter 가 없는 것.
//   - 보이는 글: 제어 문자·글 방향 글자를 빼고 공백을 하나로. 설명 300자, 인자 안내 100자.
//   - 이름 한 조각: [글자 숫자 _ . -] 1~64자. 빈칸이 있으면 부를 수 없어 뺀다.
// 이 파일은 zod 를 쓰지 않는다 — web 이 내장 목록을 가져가도 번들에 zod(시작할 때 new Function 으로 eval 을 시험해 CSP 위반을 남김)가 들어가지 않게.
// relay↔core 메시지 검사용 zod 스키마(CmdItemSchema)는 relay.ts 에 있다.

/** 파일 앞에서 읽는 바이트(본문은 보내지 않는다) */
export const CMD_FILE_MAX_BYTES = 64 * 1024;
/** synced 스킬 묶음의 manifest.json — 이보다 크면 잘린 것으로 보고 폴더 이름을 쓴다 */
export const CMD_MANIFEST_MAX_BYTES = 256 * 1024;
/** 목록 전체(내장 포함) */
export const MAX_CMD_ITEMS = 300;
/** 폴더 하나에서 훑는 항목 */
export const MAX_CMD_DIR_ENTRIES = 3000;
/** commands 하위 폴더 단계 */
export const MAX_CMD_DEPTH = 5;
/** 프로젝트 것: 세션 폴더에서 레포 뿌리까지 올라가는 단계(가까운 폴더부터) */
export const MAX_CMD_PROJECT_LEVELS = 20;
export const CMD_DESC_MAX = 300;
export const CMD_HINT_MAX = 100;
/** 이름 한 조각 */
export const CMD_NAME_PART_RE = /^[\p{L}\p{N}_.-]{1,64}$/u;
/** 동기화된 스킬 이름 앞(원문 4.2절) */
export const SYNCED_SKILL_PREFIX = "anthropic-skills";

/** 목록 한 줄의 이름 모양: "/compact" · "/a:b:c" (빈칸·`/` 없음) */
export const CMD_NAME_RE = /^\/[^\s/]+$/;
export const CMD_NAME_MAX = 500;
export type CmdSource = "builtin" | "user" | "project";
export type CmdKind = "command" | "skill";
/** 목록 한 줄(계약). name 은 "/compact" 꼴(`:` 로 이은 조각들). 메시지 검사는 relay.ts 의 CmdItemSchema */
export interface CmdItem {
  name: string;
  description: string | null;
  argumentHint: string | null;
  source: CmdSource;
  kind: CmdKind;
}

/**
 * 내장 명령(원문 4.1 표). 앱은 글을 치고 Enter 를 누르는 방식이라 선택 창·대화 상자가 열리는 명령(/config·/login·/agents·/permissions·/resume·/usage·/review)은 넣지 않는다.
 * 순서도 계약이다 — core 목록 앞 7개, web 대체 목록, mock 이 모두 이것을 쓴다.
 */
export const BUILTIN_COMMANDS: readonly CmdItem[] = Object.freeze([
  { name: "/compact", description: "지금까지 대화를 요약해 컨텍스트를 비운다", argumentHint: "[요약할 때 지킬 지시]", source: "builtin", kind: "command" },
  { name: "/clear", description: "대화를 비우고 새로 시작한다 (이전 대화는 기록에 남는다)", argumentHint: null, source: "builtin", kind: "command" },
  { name: "/init", description: "레포를 살펴 CLAUDE.md를 만든다", argumentHint: null, source: "builtin", kind: "command" },
  { name: "/context", description: "컨텍스트 사용량을 본다", argumentHint: null, source: "builtin", kind: "command" },
  { name: "/model", description: "모델을 바꾼다 (예: opus, sonnet)", argumentHint: "<모델 이름>", source: "builtin", kind: "command" },
  { name: "/effort", description: "생각 수준을 바꾼다 (예: low, medium, high)", argumentHint: "<수준>", source: "builtin", kind: "command" },
  { name: "/security-review", description: "지금 브랜치의 바뀐 코드를 보안 관점에서 검토한다", argumentHint: null, source: "builtin", kind: "command" },
] satisfies CmdItem[]);

/** 내장 목록 뒤에 장비 목록을 붙인다. 이름이 겹치면 앞의 것을 남기고, 이름 모양이 틀린 줄은 버리고, 전체 MAX_CMD_ITEMS 개까지 */
export function mergeCommands(device: readonly CmdItem[]): CmdItem[] {
  const seen = new Set<string>();
  const out: CmdItem[] = [];
  for (const it of [...BUILTIN_COMMANDS, ...device]) {
    if (out.length >= MAX_CMD_ITEMS) break;
    if (seen.has(it.name) || it.name.length > CMD_NAME_MAX || !CMD_NAME_RE.test(it.name)) continue;
    seen.add(it.name);
    out.push(it);
  }
  return out;
}

/** 이름 조각들이 모두 규칙에 맞으면 "/a:b:c", 아니면 null */
export function commandName(parts: readonly string[]): string | null {
  if (!parts.length || !parts.every((p) => CMD_NAME_PART_RE.test(p))) return null;
  return `/${parts.join(":")}`;
}

/** 화면에 보일 글: 제어 문자·글 방향 글자를 빼고(줄바꿈·탭은 공백으로) 공백을 하나로, max 자(코드 포인트)까지. 비면 null */
export function cleanText(s: string | undefined, max: number): string | null {
  if (s === undefined) return null;
  let out = "";
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x09 || cp === 0x0a || cp === 0x0d) out += " ";
    else if (
      cp < 0x20 ||
      (cp >= 0x7f && cp <= 0x9f) ||
      cp === 0x061c ||
      cp === 0x200e ||
      cp === 0x200f ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2066 && cp <= 0x2069)
    )
      continue;
    else out += ch;
  }
  const t = [...out.replace(/\s+/g, " ").trim()].slice(0, max).join("").trim();
  return t ? t : null;
}

const KEY_RE = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)[ \t]*:(?:[ \t]+(.*))?$/;
const indented = (l: string) => /^[ \t]/.test(l);
const blank = (l: string) => l.trim() === "";

/** 값 전체가 한 덩어리 목록 `[…]`·객체 `{…}` 인가(맨 앞 괄호가 맨 끝에서 닫힘). `[a] [b]` 는 아니다 */
function wholeFlow(v: string): boolean {
  const open = v[0];
  const close = open === "[" ? "]" : open === "{" ? "}" : null;
  if (!close || !v.endsWith(close)) return false;
  let depth = 0;
  for (let i = 0; i < v.length; i++) {
    if (v[i] === open) depth++;
    else if (v[i] === close && --depth === 0) return i === v.length - 1;
  }
  return false;
}

/** 따옴표 없는 글의 꼬리 주석(` #…`)을 뗀다 */
const stripComment = (v: string) => v.replace(/[ \t]+#.*$/, "");

/** 큰따옴표 글 안의 \" \\ \n \t 등 */
function unescapeDouble(s: string): string {
  return s.replace(/\\(["\\/nt0rbf ]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/g, (_m, e: string) => {
    if (e === "n") return "\n";
    if (e === "t") return "\t";
    if (e === "r" || e === "0" || e === "b" || e === "f") return " ";
    if (e[0] === "x" || e[0] === "u") return String.fromCodePoint(parseInt(e.slice(1), 16));
    return e;
  });
}

/** 따옴표 글 하나(닫는 따옴표 뒤는 버린다). 안 닫혔으면 null */
function quoted(v: string): string | null {
  const q = v[0]!;
  if (q === "'") {
    for (let i = 1; i < v.length; i++) {
      if (v[i] === "'") {
        if (v[i + 1] === "'") {
          i++;
          continue;
        }
        return v.slice(1, i).replace(/''/g, "'");
      }
    }
    return null;
  }
  for (let i = 1; i < v.length; i++) {
    if (v[i] === "\\") {
      i++;
      continue;
    }
    if (v[i] === '"') return unescapeDouble(v.slice(1, i));
  }
  return null;
}

/**
 * frontmatter 의 최상위 글 값들(키 → 글). 목록·객체 값은 버린다(키가 없음). 닫는 `---` 가 없으면 빈 것.
 * 줄 끝 \r 과 맨 앞 BOM 은 무시한다.
 */
export function parseFrontmatter(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const lines = text.replace(/^﻿/, "").split("\n").map((l) => l.replace(/\r$/, ""));
  if (lines[0]?.trimEnd() !== "---") return out;
  const end = lines.findIndex((l, i) => i > 0 && l.trimEnd() === "---");
  if (end < 0) return out;
  const body = lines.slice(1, end);
  let i = 0;
  while (i < body.length) {
    const line = body[i]!;
    i++;
    if (indented(line) || blank(line) || line.startsWith("#")) continue;
    const m = KEY_RE.exec(line);
    if (!m) continue;
    const key = m[1]!;
    const raw = (m[2] ?? "").trim();
    // 이어지는 줄(들여 쓴 줄과 그 사이 빈 줄)
    const cont: string[] = [];
    while (i < body.length && (indented(body[i]!) || blank(body[i]!))) cont.push(body[i++]!);
    while (cont.length && blank(cont[cont.length - 1]!)) cont.pop();
    let value: string | null = null;
    if (/^[|>][+-]?[1-9]?[+-]?(\s+#.*)?$/.test(raw)) {
      // 여러 줄 글: | 는 줄을 지키고 > 는 접는다(보일 때 공백을 하나로 줄이므로 둘 다 이어 붙인다)
      const sep = raw[0] === "|" ? "\n" : " ";
      value = cont.map((l) => l.trim()).join(sep);
    } else if (raw.startsWith('"') || raw.startsWith("'")) {
      const joined = [raw, ...cont.map((l) => l.trim())].join(" ");
      value = quoted(joined);
    } else if (raw === "") {
      // 값이 아래 줄에: `- x` 는 목록, `k: v` 는 객체 → 버린다. 그 밖은 이어지는 글
      const first = cont.find((l) => !blank(l))?.trim();
      if (first === undefined || first.startsWith("- ") || first === "-" || /^[^\s:]+:(\s|$)/.test(first)) value = null;
      else value = cont.map((l) => stripComment(l.trim())).join(" ");
    } else if (wholeFlow(raw) || raw.startsWith("&") || raw.startsWith("*") || raw.startsWith("!")) {
      // 한 덩어리 목록 `[a, b]`·객체 `{k: v}`(과 앵커·별칭·태그)는 버린다. `[a] [b]` 처럼 목록 꼴이 아닌 글은 글로 읽는다
      value = null;
    } else {
      value = [stripComment(raw), ...cont.map((l) => stripComment(l.trim()))].join(" ");
    }
    if (value !== null) out[key] = value;
  }
  return out;
}

/** frontmatter 에서 쓰는 셋 + 부를 수 있는지. user-invocable: false 면 invocable false */
export interface CmdMeta {
  name: string | null;
  description: string | null;
  argumentHint: string | null;
  invocable: boolean;
}

export function commandMeta(text: string): CmdMeta {
  const fm = parseFrontmatter(text);
  return {
    name: fm.name !== undefined ? fm.name.trim() || null : null,
    description: cleanText(fm.description, CMD_DESC_MAX),
    argumentHint: cleanText(fm["argument-hint"], CMD_HINT_MAX),
    invocable: (fm["user-invocable"] ?? "").trim().toLowerCase() !== "false",
  };
}

/** 앞 max 바이트를 자른 버퍼에서 끝의 갈린 UTF-8 글자를 뺀 길이 */
export function utf8CutEnd(buf: Uint8Array, len: number): number {
  if (len <= 0) return 0;
  let i = len - 1;
  while (i > 0 && (buf[i]! & 0xc0) === 0x80) i--;
  const lead = buf[i]!;
  const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
  return len - i < need ? i : len;
}
