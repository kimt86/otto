// 자료(sources) 글 다루기 — 조각 나누기와 낱말 찾기(FTS5) 색인 글(O-71).
// i18n-ignore-file — 자료 종류 이름·맥락 줄은 모델과 찾기가 읽는 글(화면 글은 web 이 따로 단다)
//   - 한국어 두 글자 낱말(「치과·엄마·회의」)을 찾으려고 FTS5 trigram 대신 JS 에서 한글 덩어리를 두 글자씩(bigram) 겹쳐 낱말로 넣는다.
//     영문·숫자는 낱말 그대로(소문자). 찾을 때는 질문 낱말(memory/facts.ts terms — 조사 뗌)을 같은 방식으로 나눠 「구절」(이웃한 낱말들)로 찾는다:
//     「바른치과」 → "바른 른치 치과" 구절 = 글 안에 「바른치과」가 붙어 있을 때만 맞는다(부분 일치는 LIKE 와 같고 순위는 bm25).
//   - 조각: 줄·문단 경계에서 CHUNK_CHARS 자 안팎으로 자른다(임베딩 모델 최대 512 토큰 안).
import { createHash } from "node:crypto";
import { terms } from "../memory/facts.ts";

/** 조각 하나의 글자 수 목표(한국어 약 300~400 토큰) */
export const CHUNK_CHARS = 700;
/** 한 줄이 이보다 길면 문장·글자로 더 자른다 */
const HARD_MAX = 1000;

export const sha = (s: string): string => createHash("sha256").update(s).digest("hex").slice(0, 32);

const HANGUL_RUN = /[가-힣]+/g;

/** 낱말 하나 → 색인 낱말들. 한글 덩어리는 두 글자씩 겹쳐(한 글자면 그대로), 나머지는 소문자 낱말 */
function tokensOfWord(w: string, out: string[]): void {
  let last = 0;
  for (const m of w.matchAll(HANGUL_RUN)) {
    if (m.index > last) latin(w.slice(last, m.index), out);
    const run = m[0];
    if (run.length === 1) out.push(run);
    else for (let i = 0; i + 1 < run.length; i++) out.push(run.slice(i, i + 2));
    last = m.index + run.length;
  }
  if (last < w.length) latin(w.slice(last), out);
}

function latin(s: string, out: string[]): void {
  for (const t of s.toLowerCase().split(/[^\p{L}\p{N}]+/u)) if (t) out.push(t);
}

/** 글 → FTS5 에 넣을 낱말 줄(공백으로 이음) */
export function indexTerms(text: string): string {
  const out: string[] = [];
  for (const w of text.split(/\s+/)) if (w) tokensOfWord(w, out);
  return out.join(" ");
}

/** FTS5 구절 하나(따옴표 안 따옴표는 둘로) */
const phrase = (toks: string[]) => `"${toks.join(" ").replace(/"/g, '""')}"`;

/** 질문 → FTS5 MATCH 식(낱말마다 구절, OR). 찾을 낱말이 없으면 null */
export function matchQuery(q: string): string | null {
  const ps: string[] = [];
  for (const t of terms(q)) {
    const toks: string[] = [];
    tokensOfWord(t, toks);
    if (toks.length) ps.push(phrase(toks));
  }
  return ps.length ? [...new Set(ps)].join(" OR ") : null;
}

/** 글을 조각으로: 빈 줄(문단) → 줄 → 문장 경계 차례로, CHUNK_CHARS 자 안팎 */
export function chunkText(text: string, size = CHUNK_CHARS): string[] {
  const clean = text.replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
  if (!clean) return [];
  if (clean.length <= size) return [clean];
  const pieces: string[] = [];
  for (const line of clean.split(/\n/)) {
    if (line.length <= HARD_MAX) pieces.push(line);
    else for (const s of splitLong(line, size)) pieces.push(s);
  }
  const out: string[] = [];
  let cur = "";
  for (const p of pieces) {
    if (cur && cur.length + 1 + p.length > size) {
      out.push(cur.trim());
      cur = "";
    }
    cur = cur ? `${cur}\n${p}` : p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

/** 긴 줄 하나를 문장 끝(. ! ? 다. 요.)에서, 없으면 글자 수로 */
function splitLong(line: string, size: number): string[] {
  const sentences = line.split(/(?<=[.!?。]|다\.|요\.)\s+/);
  const out: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if (s.length > HARD_MAX) {
      if (cur) out.push(cur);
      cur = "";
      for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size));
      continue;
    }
    if (cur && cur.length + 1 + s.length > size) {
      out.push(cur);
      cur = "";
    }
    cur = cur ? `${cur} ${s}` : s;
  }
  if (cur) out.push(cur);
  return out;
}

/** 대략 토큰 수(한국어 약 1.5자 = 1토큰, 영문 4자 = 1토큰을 섞어 어림) */
export function approxTokens(s: string): number {
  const hangul = (s.match(/[가-힣]/g) ?? []).length;
  return Math.ceil(hangul / 1.5 + (s.length - hangul) / 4);
}
