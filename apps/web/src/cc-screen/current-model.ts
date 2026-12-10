// 세션 「정보」 판의 현재 상태(CURRENT.md) 읽기 — 옛 문서 탭 docs-model.ts 에서 옮겼다(O-24 로 문서 탭을 파일 탭이 대신하며 그 파일은 지웠다).
// 머리글 견주기·칸 나누기는 shared cc-docs.ts 와 같은 함수.
import { fenceMask, headingIs, mdSections, SECTION_NAMES } from "@otto/shared/cc-docs";

// ── CURRENT ──

export type CurrentKey = "doing" | "now" | "left" | "ask";
export interface CurrentCard {
  key: CurrentKey;
  title: string;
  /** 칸 몸통(마크다운) */
  body: string;
  /** 목록 항목 수("없음" 이라고만 쓴 칸은 0) */
  count: number;
}
export interface CurrentDoc {
  updated: string | null;
  /** 마지막 갱신이 3일을 넘음 */
  stale: boolean;
  cards: CurrentCard[];
  /** 「사용자가 답해야 하는 것」 수 */
  askCount: number;
}
export const CURRENT_STALE_DAYS = 3;
const CURRENT_KEYS: CurrentKey[] = ["doing", "now", "left", "ask"];

/** 맨 앞 몇 줄의 「갱신 YYYY-MM-DD」 */
export function currentUpdated(text: string): string | null {
  for (const l of text.split("\n").slice(0, 6)) {
    const m = /갱신\s*[:：]?\s*(\d{4}-\d{2}-\d{2})/.exec(l);
    if (m) return m[1]!;
  }
  return null;
}

/** 날짜(YYYY-MM-DD, 그날 0시 지역 시각)에서 now 까지 3일을 넘었나 */
export function isStale(date: string | null, now: number, days = CURRENT_STALE_DAYS): boolean {
  if (!date) return false;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const t = new Date(y, m - 1, d).getTime();
  if (Number.isNaN(t)) return false;
  const today = new Date(now);
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return Math.round((t0 - t) / 86_400_000) > days;
}

/** 칸 몸통의 맨 위 목록 항목 수. 「없음」만 쓴 칸(또는 「- 없음」 하나)은 0 */
export function itemCount(lines: readonly string[]): number {
  const mask = fenceMask(lines);
  const items = lines.filter((l, i) => !mask[i] && /^[-*+]\s+\S|^\d+[.)]\s+\S/.test(l));
  const body = lines.filter((l, i) => !mask[i] && l.trim() && !/^<!--.*-->$/.test(l.trim()));
  const none = (s: string) => /^(?:[-*+]\s+|\d+[.)]\s+)?\(?없음\)?[.。]?$/.test(s.trim());
  if (body.length && body.every(none)) return 0;
  return items.filter((l) => !none(l)).length;
}

/** CURRENT.md → 네 칸 카드. 맞는 칸이 하나도 없으면 null */
export function parseCurrent(text: string, now: number): CurrentDoc | null {
  const secs = mdSections(text);
  const cards: CurrentCard[] = [];
  for (const s of secs) {
    if (s.level !== 2) continue;
    const key = CURRENT_KEYS.find((k) => headingIs(s.title, ...SECTION_NAMES.current[k]));
    if (!key || cards.some((c) => c.key === key)) continue;
    cards.push({ key, title: s.title, body: s.lines.join("\n").trim(), count: itemCount(s.lines) });
  }
  if (!cards.length) return null;
  cards.sort((a, b) => CURRENT_KEYS.indexOf(a.key) - CURRENT_KEYS.indexOf(b.key));
  const updated = currentUpdated(text);
  return { updated, stale: isStale(updated, now), cards, askCount: cards.find((c) => c.key === "ask")?.count ?? 0 };
}

/** 목록 항목 몇 개를 한 줄 글로(현재 상태 카드 요약) — 마크다운 기호는 가볍게 뺀다 */
export function bulletLines(body: string, max: number): string[] {
  const ls = body.split("\n");
  const mask = fenceMask(ls);
  const out: string[] = [];
  ls.forEach((l, i) => {
    if (mask[i] || out.length >= max) return;
    const m = /^[-*+]\s+(.*)$/.exec(l);
    if (m) out.push(plain(m[1]!));
  });
  return out;
}
/** 「사용자가 답해야 하는 것」 한 항목: 글(마크다운 꾸밈 뺌), 「추천」 뒤 글, 「~할지」처럼 예/아니오로 답할 물음인가 */
export interface AskItem {
  text: string;
  rec: string | null;
  yesNo: boolean;
}

/** 칸 몸통 → 맨 위 목록 항목들(들여 쓴 다음 줄은 그 항목에 붙임). 「없음」 항목은 뺀다 */
export function askItems(body: string): AskItem[] {
  const ls = body.split("\n");
  const mask = fenceMask(ls);
  const raw: string[] = [];
  ls.forEach((l, i) => {
    if (mask[i]) return;
    const m = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(l);
    if (m) raw.push(m[1]!);
    else if (raw.length && /^\s+\S/.test(l)) raw[raw.length - 1] += ` ${l.trim().replace(/^(?:[-*+]|\d+[.)])\s+/, "")}`;
  });
  return raw
    .map(askPlain)
    .filter((t) => t && !/^\(?없음\)?[.。]?$/.test(t))
    .map((text) => ({ text, rec: recOf(text), yesNo: endsWithJi(text) }));
}

/** 질문 글: 링크·굵게·코드 표시만 뺀다(MOMO_RETENTION_DELETE·*.md 같은 글자는 그대로) */
const askPlain = (s: string) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** 「추천: …」·「(추천 …)」·「…(추천)」에서 추천하는 것 */
function recOf(t: string): string | null {
  const m = /추천(?:안)?\s*(?:[:：은는]\s*|\s+)([^()（）;]+)/.exec(t);
  if (m) return m[1]!.replace(/[)）].*$/, "").trim() || null;
  // 「…로(추천, …)」: 괄호 앞 글이 추천
  const b = /([^,(（—]+?)\s*[(（]추천/.exec(t);
  return b ? b[1]!.trim() : null;
}

/** 「켤지」「할지」「갈지」처럼 ㄹ받침 + 지 로 묻는 말이 있나 */
function endsWithJi(t: string): boolean {
  for (const m of t.matchAll(/(\S)지(?=[\s(（:：—,.?)]|$)/g)) {
    const c = m[1]!.charCodeAt(0) - 0xac00;
    if (c >= 0 && c < 11172 && c % 28 === 8) return true;
  }
  return false;
}

/** 마크다운 꾸밈(굵게·코드·링크)을 뺀 글 */
export const plain = (s: string) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();

