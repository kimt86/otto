// 슬래시 명령 목록(2차 B — research/2026-10-26-cc-진행표시/계획.md, 원문 4.4절)의 순수 계산. 화면(slash-list.tsx·composer.tsx)은 이 함수들만 보고 정한다.
import { BUILTIN_COMMANDS, type CmdItem } from "@otto/shared/cc-commands";
import { t } from "../i18n.ts";

/** 서버 목록을 못 받을 때(옛 core 404·옛 relay 409·실패) 보이는 목록 — core 목록 앞 7개와 같은 상수 */
export const FALLBACK_COMMANDS: readonly CmdItem[] = BUILTIN_COMMANDS;

/** 입력창 글 전체가 `/단어`(띄어쓰기 전)일 때만 그 단어(빈 글 가능), 아니면 null */
export function slashQuery(text: string): string | null {
  return /^\/[^\s]*$/.test(text) ? text.slice(1) : null;
}

/** 거른 한 줄: hit 는 이름(name, `/` 포함) 안에서 맞은 자리 [start, end) — 빈 거름이면 null */
export interface SlashMatch {
  item: CmdItem;
  hit: { start: number; end: number } | null;
}

const byName = (a: SlashMatch, b: SlashMatch) => (a.item.name < b.item.name ? -1 : a.item.name > b.item.name ? 1 : 0);

/**
 * 거르기: 이름 앞부분이 맞는 것 먼저, 그다음 이름 안 어디에든 들어 있는 것. 같은 무리 안에서는 이름 순. 대소문자는 가리지 않는다.
 * q 는 `/` 뒤의 글(slashQuery).
 */
export function filterCommands(items: readonly CmdItem[], q: string): SlashMatch[] {
  const needle = q.toLowerCase();
  const head: SlashMatch[] = [];
  const mid: SlashMatch[] = [];
  for (const item of items) {
    const bare = item.name.slice(1).toLowerCase();
    if (!needle) head.push({ item, hit: null });
    else if (bare.startsWith(needle)) head.push({ item, hit: { start: 1, end: 1 + needle.length } });
    else {
      const i = bare.indexOf(needle);
      if (i >= 0) mid.push({ item, hit: { start: 1 + i, end: 1 + i + needle.length } });
    }
  }
  return [...head.sort(byName), ...mid.sort(byName)];
}

/** 이름을 [앞, 맞은 곳, 뒤] 로 나눈다(강조용) */
export function splitHit(m: SlashMatch): [string, string, string] {
  const n = m.item.name;
  if (!m.hit) return [n, "", ""];
  return [n.slice(0, m.hit.start), n.slice(m.hit.start, m.hit.end), n.slice(m.hit.end)];
}

/** 넣은 글: `/이름 `(뒤에 빈칸) — 보내지 않는다 */
export const insertText = (item: CmdItem) => `${item.name} `;

/** 넣은 뒤 `/이름 ` 뒤에 아직 아무것도 없으면 그 명령의 인자 안내, 아니면 null */
export function argHintOf(text: string, items: readonly CmdItem[]): string | null {
  const m = /^(\/[^\s]+) $/.exec(text);
  if (!m) return null;
  return items.find((it) => it.name === m[1])?.argumentHint ?? null;
}

export const SOURCE_LABEL: Record<CmdItem["source"], string> = {
  get builtin() { return t("session.slashSourceBuiltin"); },
  get user() { return t("session.slashSourceUser"); },
  get project() { return t("session.slashSourceProject"); },
};
export const KIND_LABEL: Record<CmdItem["kind"], string> = {
  get command() { return t("session.slashKindCommand"); },
  get skill() { return t("session.slashKindSkill"); },
};

/** ↑↓ 로 옮기기(끝에서 처음으로 돈다) */
export function moveActive(active: number, n: number, dir: 1 | -1): number {
  if (n <= 0) return 0;
  return (((active + dir) % n) + n) % n;
}

/** 목록 키: 수정 키 없이 누른 ↑↓·Enter·Tab·Esc(한글 조합 중이면 아니다) */
export function slashKey(e: { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; isComposing?: boolean }): "up" | "down" | "insert" | "close" | null {
  if (e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return null;
  if (e.key === "ArrowUp") return "up";
  if (e.key === "ArrowDown") return "down";
  if (e.key === "Enter" || e.key === "Tab") return "insert";
  if (e.key === "Escape") return "close";
  return null;
}
