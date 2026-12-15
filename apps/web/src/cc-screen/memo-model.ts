// 메모 탭 규칙(순수 함수 — 2026-11-26, 화면은 memo-tab.tsx): 이름 짓기·고치기, 서식 넣기, 보낼 수 있는지.
import { MEMO_NAME_MAX, memoNameOk } from "@otto/shared/cc-memo";
import type { CcSession } from "../api.ts";
import { sendBlock } from "./send-rules.ts";
import { t as tr } from "../i18n.ts";

/** 탭에 보이는 이름(.md 뺌) */
export const memoTitle = (name: string) => name.replace(/\.md$/, "");

/** 새 메모 이름: 「메모.md」, 있으면 「메모 2.md」 … */
export function newMemoName(existing: readonly string[], base = tr("session.memoModelDefaultName")): string {
  const taken = new Set(existing.map((n) => n.normalize("NFC").toLowerCase()));
  for (let i = 1; ; i++) {
    const name = `${i === 1 ? base : `${base} ${i}`}.md`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** 사람이 친 제목 → 파일 이름. 틀리면 까닭 */
export function toMemoName(title: string): { ok: true; name: string } | { ok: false; why: string } {
  const t = title.trim().replace(/\.md$/i, "").trim();
  if (!t) return { ok: false, why: tr("session.memoModelNameEmpty") };
  const name = `${t}.md`;
  if (name.length > MEMO_NAME_MAX) return { ok: false, why: tr("session.memoModelNameTooLong", { max: MEMO_NAME_MAX - 3 }) };
  if (!memoNameOk(name)) return { ok: false, why: tr("session.memoModelNameBadChars") };
  return { ok: true, name };
}

/**
 * 메모 글을 이 세션에 보낼 수 없는 까닭(보낼 수 있으면 null). 입력창(send-rules sendBlock — composer 와 같이 씀)과 같은 판단 —
 * 끝난 세션 · herdr 밖 · relay 끊김 — 에 더해, 지금 질문·권한 창이 떠 있으면 막는다(창에 글을 보내면 답으로 들어가 버린다).
 */
export function memoSendBlock(s: Pick<CcSession, "state" | "viaHerdr" | "hostConnected" | "host"> & { agent?: string | undefined }, waitingCards: number): string | null {
  const b = sendBlock(s);
  if (b) return b;
  if (waitingCards > 0 || s.state === "needs_attention") return tr("session.memoModelSendBlockedCard");
  return null;
}

export type Format = "bold" | "italic" | "code" | "h2" | "list" | "check" | "quote" | "link";
export interface Edit {
  text: string;
  start: number;
  end: number;
}

/** 줄 머리표(제목·목록·체크·인용): 고른 줄마다 붙이고, 이미 모두 붙어 있으면 뗀다 */
function linePrefix(e: Edit, mark: string): Edit {
  const from = e.text.lastIndexOf("\n", e.start - 1) + 1;
  const endNl = e.text.indexOf("\n", e.end > e.start && e.text[e.end - 1] === "\n" ? e.end - 1 : e.end);
  const to = endNl === -1 ? e.text.length : endNl;
  const lines = e.text.slice(from, to).split("\n");
  const all = lines.every((l) => l.startsWith(mark));
  const next = lines.map((l) => (all ? l.slice(mark.length) : l.startsWith(mark) ? l : mark + l)).join("\n");
  const text = e.text.slice(0, from) + next + e.text.slice(to);
  const delta = next.length - (to - from);
  // 한 줄 커서면 커서를 머리표 뒤로 따라 옮긴다
  const start = lines.length === 1 ? Math.max(from, e.start + (all ? -mark.length : next.length - lines[0]!.length)) : from;
  return { text, start, end: lines.length === 1 && e.start === e.end ? start : to + delta };
}

/** 감싸기(굵게·기울임·코드): 고른 글이 이미 감싸져 있으면 푼다. 고른 게 없으면 표만 넣고 커서를 가운데로 */
function wrap(e: Edit, mark: string): Edit {
  const sel = e.text.slice(e.start, e.end);
  const before = e.text.slice(e.start - mark.length, e.start);
  const after = e.text.slice(e.end, e.end + mark.length);
  if (sel && before === mark && after === mark)
    return { text: e.text.slice(0, e.start - mark.length) + sel + e.text.slice(e.end + mark.length), start: e.start - mark.length, end: e.end - mark.length };
  const text = e.text.slice(0, e.start) + mark + sel + mark + e.text.slice(e.end);
  return { text, start: e.start + mark.length, end: e.end + mark.length };
}

/** 서식 단추 하나 → 새 글과 고른 자리 */
export function applyFormat(e: Edit, f: Format): Edit {
  switch (f) {
    case "bold":
      return wrap(e, "**");
    case "italic":
      return wrap(e, "*");
    case "code":
      return wrap(e, "`");
    case "h2":
      return linePrefix(e, "## ");
    case "list":
      return linePrefix(e, "- ");
    case "check":
      return linePrefix(e, "- [ ] ");
    case "quote":
      return linePrefix(e, "> ");
    case "link": {
      const sel = e.text.slice(e.start, e.end) || tr("session.memoModelLinkText");
      const ins = `[${sel}](https://)`;
      const text = e.text.slice(0, e.start) + ins + e.text.slice(e.end);
      // 주소 자리를 고른다
      const at = e.start + sel.length + 3;
      return { text, start: at, end: at + "https://".length };
    }
  }
}

/** 단축키(⌘/Ctrl) → 서식. 없으면 null */
export function formatKey(e: { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): Format | "save" | null {
  if (!(e.metaKey || e.ctrlKey) || e.altKey) return null;
  const k = e.key.toLowerCase();
  if (k === "s" && !e.shiftKey) return "save";
  if (k === "b" && !e.shiftKey) return "bold";
  if (k === "i" && !e.shiftKey) return "italic";
  if (k === "k" && !e.shiftKey) return "link";
  return null;
}

/** 체크 상자 줄 세기(미리보기 머리 「할 일 2/5」) */
export function checkCount(text: string): { done: number; all: number } {
  let done = 0;
  let all = 0;
  for (const m of text.matchAll(/^\s*[-*] \[( |x|X)\] /gm)) {
    all++;
    if (m[1] !== " ") done++;
  }
  return { done, all };
}

/** 저장 상태 글 */
export type SaveState = "saved" | "dirty" | "saving" | "conflict" | "error";
export const saveLabel: Record<SaveState, string> = {
  get saved() { return tr("session.memoModelSaved"); },
  get dirty() { return tr("session.memoModelDirty"); },
  get saving() { return tr("session.memoModelSaving"); },
  get conflict() { return tr("session.memoModelConflict"); },
  get error() { return tr("session.memoModelError"); },
};
