// HTML 글자 편집의 글 조각 표(decisions O-24, 명세 docs/ref/teo-files-tab.md 6.3절). core 와 relay 가 같은 함수를 쓴다.
// 글 조각 = 브라우저가 글 노드로 만드는 소스 구간. 번호 i 는 0 부터 차례로.
//
// 빼는 곳: 태그·주석·doctype·CDATA, script style template textarea title xmp iframe noembed noframes noscript plaintext 안,
//   svg·math 안, ASCII 공백만인 조각, <pre>·<listing> 시작 태그 바로 뒤 줄바꿈 하나(브라우저가 버림 — 조각은 그 뒤에서 시작).
// 위치는 UTF-8 로 읽은 글의 UTF-16 위치. BOM 은 지우지 않고 0번 글자로 두되, 브라우저가 버리므로 어느 조각에도 넣지 않는다.
// text 는 브라우저가 보이는 글: 문자 참조를 풀고(WHATWG 이름 참조 표 전부 — html-entities.ts) CRLF·CR 을 LF 로.
//
// 알고 둔 한계(가설 수준으로 드묾): script 안 `<!--<script>` 이중 이스케이프, svg 안에서 HTML 태그로 빠져나오는 경우,
//   <pre> 바로 뒤 &#10; 참조 줄바꿈은 브라우저와 다르게 볼 수 있다. 이런 파일도 저장은 조각 안 글자만 바꾸므로 태그는 깨지지 않는다.
// zod 를 쓰지 않는다. web 은 이 파일을 쓰지 않는다(이름 참조 표가 크다 — web 은 html-edit-msg.ts).
import { LEGACY_NO_SEMI, NAMED_REF_MAX, NAMED_REFS } from "./html-entities.ts";

export interface HtmlPiece {
  i: number;
  /** 소스 시작(UTF-16, 포함) */
  start: number;
  /** 소스 끝(UTF-16, 뺌) */
  end: number;
  /** 브라우저가 보이는 글 */
  text: string;
}
export interface SourceEdit {
  start: number;
  end: number;
  text: string;
}
export type Eol = "\n" | "\r\n" | "\r";

const RAW_TEXT = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);
const FOREIGN = new Set(["svg", "math"]);
const isWs = (c: string | undefined) => c === " " || c === "\t" || c === "\n" || c === "\f" || c === "\r";
const isAlpha = (c: string | undefined) => c !== undefined && /[A-Za-z]/.test(c);
const isAlnum = (c: string | undefined) => c !== undefined && /[A-Za-z0-9]/.test(c);
const ASCII_WS_ONLY = /^[\t\n\f\r ]*$/;

/** 태그 하나를 읽은 결과(end 는 `>` 다음). EOF 안에서 끝나면 null(브라우저는 그 태그를 버린다) */
function readTag(src: string, from: number): { end: number; name: string; selfClosing: boolean } | null {
  let p = from;
  let name = "";
  while (p < src.length && !isWs(src[p]) && src[p] !== "/" && src[p] !== ">") name += src[p++];
  let selfClosing = false;
  while (p < src.length) {
    const c = src[p]!;
    if (isWs(c)) {
      p++;
      continue;
    }
    if (c === ">") return { end: p + 1, name: name.toLowerCase(), selfClosing };
    if (c === "/") {
      selfClosing = src[p + 1] === ">";
      p++;
      continue;
    }
    selfClosing = false;
    // 속성 이름(첫 글자는 = 이어도 이름에 든다)
    p++;
    while (p < src.length && !isWs(src[p]) && src[p] !== "/" && src[p] !== ">" && src[p] !== "=") p++;
    while (p < src.length && isWs(src[p])) p++;
    if (src[p] !== "=") continue;
    p++;
    while (p < src.length && isWs(src[p])) p++;
    const q = src[p];
    if (q === '"' || q === "'") {
      const close = src.indexOf(q, p + 1);
      if (close < 0) return null;
      p = close + 1;
    } else while (p < src.length && !isWs(src[p]) && src[p] !== ">") p++;
  }
  return null;
}

/** 토큰: 글 구간 사이의 마크업(태그·주석·doctype 등). 글 조각은 마크업 사이에서 나온다 */
type Mark = { end: number; tag?: { name: string; endTag: boolean; selfClosing: boolean } };

/** pos 의 `<` 가 마크업이면 그 끝. 글자 `<` 면 null */
function readMark(src: string, pos: number, foreign: boolean): Mark | null {
  const n = src[pos + 1];
  if (n === "!") {
    if (src.startsWith("<!--", pos)) {
      if (src.startsWith("<!-->", pos)) return { end: pos + 5 };
      if (src.startsWith("<!--->", pos)) return { end: pos + 6 };
      let p = pos + 4;
      for (;;) {
        const a = src.indexOf("--", p);
        if (a < 0) return { end: src.length };
        if (src[a + 2] === ">") return { end: a + 3 };
        if (src[a + 2] === "!" && src[a + 3] === ">") return { end: a + 4 };
        p = a + 1;
      }
    }
    if (foreign && src.startsWith("<![CDATA[", pos)) {
      const e = src.indexOf("]]>", pos + 9);
      return { end: e < 0 ? src.length : e + 3 };
    }
    const e = src.indexOf(">", pos + 2);
    return { end: e < 0 ? src.length : e + 1 };
  }
  if (n === "?") {
    const e = src.indexOf(">", pos + 2);
    return { end: e < 0 ? src.length : e + 1 };
  }
  if (n === "/") {
    const m = src[pos + 2];
    if (m === undefined) return null;
    if (m === ">") return { end: pos + 3 };
    if (!isAlpha(m)) {
      const e = src.indexOf(">", pos + 2);
      return { end: e < 0 ? src.length : e + 1 };
    }
    const t = readTag(src, pos + 2);
    if (!t) return { end: src.length };
    return { end: t.end, tag: { name: t.name, endTag: true, selfClosing: false } };
  }
  if (isAlpha(n)) {
    const t = readTag(src, pos + 1);
    if (!t) return { end: src.length };
    return { end: t.end, tag: { name: t.name, endTag: false, selfClosing: t.selfClosing } };
  }
  return null;
}

/** raw text 요소 안 글의 끝(`</이름` + 공백·/·> 앞). 없으면 파일 끝 */
function rawTextEnd(src: string, from: number, name: string): number {
  const low = src.toLowerCase();
  let p = from;
  for (;;) {
    const a = low.indexOf(`</${name}`, p);
    if (a < 0) return src.length;
    const c = src[a + 2 + name.length];
    if (c === undefined || isWs(c) || c === "/" || c === ">") return a;
    p = a + 1;
  }
}

/** 문서의 마크업을 차례로 훑는다. 글 구간마다 onText(start, end, 뺄지) */
function walk(src: string, onText: (start: number, end: number, excluded: boolean) => void, onTag?: (name: string, endTag: boolean, start: number, end: number) => boolean | void): void {
  let pos = src.charCodeAt(0) === 0xfeff ? 1 : 0;
  let textStart = pos;
  let foreign = 0;
  let template = 0;
  const flush = (to: number) => {
    if (to > textStart) onText(textStart, to, foreign > 0 || template > 0);
  };
  while (pos < src.length) {
    const lt = src.indexOf("<", pos);
    if (lt < 0) break;
    const m = readMark(src, lt, foreign > 0);
    if (!m) {
      pos = lt + 1;
      continue;
    }
    flush(lt);
    pos = m.end;
    textStart = pos;
    const t = m.tag;
    if (!t) continue;
    if (onTag?.(t.name, t.endTag, lt, m.end)) return;
    if (t.endTag) {
      if (FOREIGN.has(t.name) && foreign > 0) foreign--;
      else if (t.name === "template" && template > 0 && foreign === 0) template--;
      continue;
    }
    if (FOREIGN.has(t.name)) {
      if (!t.selfClosing) foreign++;
      continue;
    }
    if (foreign > 0) continue;
    if (t.name === "template") {
      template++;
      continue;
    }
    if (t.name === "plaintext") {
      // 그 뒤 전부가 글이지만 빼는 곳
      pos = textStart = src.length;
      break;
    }
    if (RAW_TEXT.has(t.name)) {
      pos = textStart = rawTextEnd(src, pos, t.name);
      continue;
    }
    if (t.name === "pre" || t.name === "listing") {
      if (src[pos] === "\r" && src[pos + 1] === "\n") pos += 2;
      else if (src[pos] === "\n" || src[pos] === "\r") pos += 1;
      textStart = pos;
    }
  }
  flush(src.length);
}

// ── 문자 참조 ──
/** WHATWG 숫자 참조 바꿈 표(0x80~0x9F) */
const C1: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039,
  0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122,
  0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};
function numericChar(v: number): string {
  if (v === 0 || v > 0x10ffff || (v >= 0xd800 && v <= 0xdfff)) return "�";
  return String.fromCodePoint(C1[v] ?? v);
}

/** 소스의 낱 단위(글자 하나·CRLF·문자 참조 하나)와 그것이 보이는 글 */
export interface Seg {
  from: number;
  to: number;
  text: string;
}

/** 글 구간을 낱 단위로 푼다(본문 글 규칙) */
export function decodeSegments(src: string, start: number, end: number): Seg[] {
  const out: Seg[] = [];
  let p = start;
  while (p < end) {
    const c = src[p]!;
    if (c === "\r") {
      const two = src[p + 1] === "\n" && p + 1 < end;
      out.push({ from: p, to: p + (two ? 2 : 1), text: "\n" });
      p += two ? 2 : 1;
      continue;
    }
    if (c === "&") {
      const r = charRef(src, p, end);
      if (r) {
        out.push({ from: p, to: r.to, text: r.text });
        p = r.to;
        continue;
      }
    }
    const cp = src.codePointAt(p)!;
    const w = cp > 0xffff && p + 1 < end ? 2 : 1;
    out.push({ from: p, to: p + w, text: src.slice(p, p + w) });
    p += w;
  }
  return out;
}

/** p 의 `&` 로 시작하는 문자 참조(본문 글). 아니면 null(`&` 는 글자 그대로) */
function charRef(src: string, p: number, end: number): { to: number; text: string } | null {
  const n = src[p + 1];
  if (p + 1 >= end) return null;
  if (n === "#") {
    let q = p + 2;
    const hex = src[q] === "x" || src[q] === "X";
    if (hex) q++;
    const d0 = q;
    const re = hex ? /[0-9A-Fa-f]/ : /[0-9]/;
    let v = 0;
    while (q < end && re.test(src[q]!)) {
      v = Math.min(v * (hex ? 16 : 10) + parseInt(src[q]!, 16), 0x110000);
      q++;
    }
    if (q === d0) return null;
    if (src[q] === ";" && q < end) q++;
    return { to: q, text: numericChar(v) };
  }
  if (!isAlnum(n)) return null;
  // 가장 긴 이름(「;」 붙은 것 또는 「;」 없이 되는 옛 이름)
  let best: { to: number; text: string } | null = null;
  let len = 0;
  while (len < NAMED_REF_MAX && p + 1 + len < end && isAlnum(src[p + 1 + len])) len++;
  for (let k = len; k >= 1; k--) {
    const name = src.slice(p + 1, p + 1 + k);
    const v = NAMED_REFS[name];
    if (v === undefined) continue;
    if (src[p + 1 + k] === ";" && p + 1 + k < end) return { to: p + 2 + k, text: v };
    if (!best && LEGACY_NO_SEMI.has(name)) best = { to: p + 1 + k, text: v };
  }
  return best;
}

/** 글 조각 표 */
export function htmlPieces(src: string): HtmlPiece[] {
  const out: HtmlPiece[] = [];
  walk(src, (start, end, excluded) => {
    if (excluded) return;
    const text = decodeSegments(src, start, end)
      .map((s) => s.text)
      .join("");
    if (ASCII_WS_ONLY.test(text)) return;
    out.push({ i: out.length, start, end, text });
  });
  return out;
}

/** 머리 스크립트를 끼울 자리: <head> 시작 태그 뒤, 없으면 <html> 시작 태그 뒤, 없으면 doctype 뒤, 없으면 맨 앞(BOM 뒤) */
export function headInsertAt(src: string): number {
  let head = -1;
  let html = -1;
  walk(
    src,
    () => {},
    (name, endTag, _s, e) => {
      if (endTag) return;
      if (name === "head") {
        head = e;
        return true;
      }
      if (name === "html" && html < 0) html = e;
      // 몸 내용이 나오면 그만(그 뒤의 head 는 브라우저가 버린다)
      if (name === "body") return true;
    },
  );
  if (head >= 0) return head;
  if (html >= 0) return html;
  const bom = src.charCodeAt(0) === 0xfeff ? 1 : 0;
  const m = /^\s*<!doctype[^>]*>/i.exec(src.slice(bom));
  return m ? bom + m[0].length : bom;
}

// ── 쓰기 ──
/** 새 글을 소스로: & < > U+00A0 → &amp; &lt; &gt; &nbsp; */
export const encodePieceText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/ /g, "&nbsp;");

/** 파일의 줄끝(처음 나온 줄바꿈 꼴, 없으면 LF) */
export function fileEolOf(src: string): Eol {
  const m = /\r\n|\n|\r/.exec(src);
  return (m?.[0] as Eol | undefined) ?? "\n";
}
function pieceEol(raw: string, fileEol: Eol): Eol {
  if (raw.includes("\r\n")) return "\r\n";
  if (raw.includes("\n")) return "\n";
  if (raw.includes("\r")) return "\r";
  return fileEol;
}
const normNl = (s: string) => s.replace(/\r\n?/g, "\n");

/**
 * 조각 하나를 newText 로 바꾸는 소스 편집. 앞뒤 같은 부분(낱 단위 — 문자 참조·대리 글자 쌍을 쪼개지 않음)은 원본 바이트 그대로 두고 가운데만 새로 쓴다.
 * 줄바꿈은 그 조각의 줄끝(없으면 파일의 줄끝). 바꿔 쓴 뒤 그 자리를 다시 풀어 newText 와 같지 않으면(앞 `&` 와 새 글이 이어져 참조가 되는 등) 조각 전체를 새로 쓴다.
 */
export function pieceSourceEdit(src: string, piece: Pick<HtmlPiece, "start" | "end">, newText: string, fileEol: Eol): SourceEdit {
  const want = normNl(newText);
  const segs = decodeSegments(src, piece.start, piece.end);
  const eol = pieceEol(src.slice(piece.start, piece.end), fileEol);
  const enc = (s: string) => encodePieceText(s).replace(/\n/g, eol);
  let pre = 0;
  let preLen = 0;
  while (pre < segs.length && want.startsWith(segs[pre]!.text, preLen)) {
    preLen += segs[pre]!.text.length;
    pre++;
  }
  let suf = 0;
  let sufLen = 0;
  while (suf < segs.length - pre) {
    const s = segs[segs.length - 1 - suf]!;
    if (want.length - sufLen - s.text.length < preLen || !want.endsWith(s.text, want.length - sufLen)) break;
    sufLen += s.text.length;
    suf++;
  }
  const start = pre < segs.length ? segs[pre]!.from : piece.end;
  const end = suf > 0 ? segs[segs.length - suf]!.from : piece.end;
  const mid: SourceEdit = { start, end: Math.max(start, end), text: enc(want.slice(preLen, want.length - sufLen)) };
  const next = src.slice(piece.start, mid.start) + mid.text + src.slice(mid.end, piece.end);
  const check = decodeSegments(next, 0, next.length)
    .map((s) => s.text)
    .join("");
  if (check === want) return mid;
  return { start: piece.start, end: piece.end, text: enc(want) };
}

export interface EditOne {
  i: number;
  old: string;
  text: string;
}
/** 화면의 바뀐 곳 → 소스 범위 편집. old 가 지금 조각 글과 다르면 거절. 바뀌지 않은 것(text===old)은 뺀다 */
export function editsToSource(src: string, pieces: readonly HtmlPiece[], edits: readonly EditOne[]): { ok: true; sourceEdits: SourceEdit[]; changed: number } | { ok: false; reason: string; i?: number } {
  const seen = new Set<number>();
  const fileEol = fileEolOf(src);
  const out: SourceEdit[] = [];
  for (const e of edits) {
    if (seen.has(e.i)) return { ok: false, reason: "같은 조각을 두 번 고쳤습니다", i: e.i };
    seen.add(e.i);
    const p = pieces[e.i];
    if (!p || p.i !== e.i) return { ok: false, reason: "없는 조각입니다", i: e.i };
    if (p.text !== e.old) return { ok: false, reason: "조각의 원래 글이 지금 파일과 다릅니다", i: e.i };
    if (normNl(e.text) === e.old) continue;
    out.push(pieceSourceEdit(src, p, e.text, fileEol));
  }
  out.sort((a, b) => a.start - b.start);
  return { ok: true, sourceEdits: out, changed: out.length };
}

/**
 * 소스 범위 편집을 다시 검사하고 적용(relay 가 쓰기 직전에 부른다). 범위마다 조각 하나 안, 서로 겹치지 않음,
 * 새 글에 `<`·`>`·NUL 이 없음(태그를 만들지 못하게)을 본다. 뒤에서부터 적용해 범위 밖은 그대로다.
 */
export function applySourceEdits(src: string, edits: readonly SourceEdit[]): { ok: true; out: string } | { ok: false; reason: string } {
  const pieces = htmlPieces(src);
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  let prevEnd = -1;
  for (const e of sorted) {
    if (!Number.isInteger(e.start) || !Number.isInteger(e.end) || e.start < 0 || e.end < e.start || e.end > src.length) return { ok: false, reason: "편집 범위가 맞지 않습니다" };
    if (typeof e.text !== "string" || /[<>\0]/.test(e.text)) return { ok: false, reason: "편집 글에 쓸 수 없는 글자가 있습니다" };
    if (e.start < prevEnd) return { ok: false, reason: "편집 범위가 겹칩니다" };
    prevEnd = e.end;
    if (!pieces.some((p) => p.start <= e.start && e.end <= p.end)) return { ok: false, reason: "편집 범위가 글 조각 밖입니다" };
  }
  let out = src;
  for (let k = sorted.length - 1; k >= 0; k--) {
    const e = sorted[k]!;
    out = out.slice(0, e.start) + e.text + out.slice(e.end);
  }
  return { ok: true, out };
}

/** UTF-8 글(엄격 — 틀린 바이트·NUL 이면 null). BOM 은 0번 글자로 남는다 */
export function isUtf8Text(bytes: Uint8Array): string | null {
  try {
    const s = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    return s.includes("\0") ? null : s;
  } catch {
    return null;
  }
}
