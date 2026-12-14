// 파일 탭 xlsx·docx 보기(명세 4.2 — 브라우저에서 직접 푼다: zip + XML, 외부 라이브러리 없음).
// zip: 중앙 목록을 읽고 stored(0)·deflate(8)만 푼다(deflate 는 브라우저 DecompressionStream("deflate-raw")). zip64·암호는 거절.
// XML: OOXML 은 잘 짜인 XML 이라 작은 파서 하나로 충분하다(시험 환경에 DOMParser 가 없어 직접 — 화면도 같은 함수).
// xlsx: 공유 문자열·인라인 문자열·참거짓·숫자(서식: 날짜·시간·날짜+시간·백분율·소수 자리·천 단위), 1900·1904 날짜 체계, 시트마다 2,000행 × 100열.
// docx: 제목(스타일의 outlineLvl·이름 Heading N/제목 N), 번호 목록(numbering.xml — 1. 가. i. A. a. •), 표, 못 그리는 것(그림·차트·글상자)은 자리 표시.
// 못 읽으면 OfficeError(한국어 까닭)를 던진다.
import { FILES_XLSX_COLS, FILES_XLSX_ROWS } from "@otto/shared/files";
import { t as tr } from "../i18n.ts";

export class OfficeError extends Error {}

// ── zip ──
/** 압축을 푼 항목 하나의 상한(20MB 원본이 수백 MB 로 부푸는 zip 폭탄 막기) */
const ENTRY_MAX = 64 * 1024 * 1024;

export interface ZipEntry {
  name: string;
  method: number;
  compSize: number;
  size: number;
  offset: number;
}

/** 중앙 목록 읽기 */
export function zipEntries(buf: ArrayBuffer): Map<string, ZipEntry> {
  const v = new DataView(buf);
  const n = buf.byteLength;
  let eocd = -1;
  for (let i = n - 22; i >= Math.max(0, n - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new OfficeError(tr("session.filesOfficeNotZip"));
  const count = v.getUint16(eocd + 10, true);
  const cdOffset = v.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new OfficeError(tr("session.filesOfficeZip64"));
  const dec = new TextDecoder();
  const out = new Map<string, ZipEntry>();
  let p = cdOffset;
  for (let k = 0; k < count; k++) {
    if (p + 46 > n || v.getUint32(p, true) !== 0x02014b50) throw new OfficeError(tr("session.filesOfficeZipDirBroken"));
    const flags = v.getUint16(p + 8, true);
    const method = v.getUint16(p + 10, true);
    const compSize = v.getUint32(p + 20, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const extraLen = v.getUint16(p + 30, true);
    const commentLen = v.getUint16(p + 32, true);
    const offset = v.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nameLen));
    if (flags & 1) throw new OfficeError(tr("session.filesOfficeEncrypted"));
    out.set(name, { name, method, compSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const w = ds.writable.getWriter();
  w.write(data as Uint8Array<ArrayBuffer>).catch(() => {});
  w.close().catch(() => {});
  const chunks: Uint8Array[] = [];
  let total = 0;
  const r = ds.readable.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    total += value.length;
    if (total > ENTRY_MAX) {
      void r.cancel();
      throw new OfficeError(tr("session.filesOfficeTooBig"));
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** 항목 하나의 바이트. 없으면 null */
export async function zipRead(buf: ArrayBuffer, entries: Map<string, ZipEntry>, name: string): Promise<Uint8Array | null> {
  const e = entries.get(name);
  if (!e) return null;
  const v = new DataView(buf);
  if (e.offset + 30 > buf.byteLength || v.getUint32(e.offset, true) !== 0x04034b50) throw new OfficeError(tr("session.filesOfficeEntryBroken"));
  const start = e.offset + 30 + v.getUint16(e.offset + 26, true) + v.getUint16(e.offset + 28, true);
  if (start + e.compSize > buf.byteLength) throw new OfficeError(tr("session.filesOfficeEntryCut"));
  const data = new Uint8Array(buf, start, e.compSize);
  if (e.size > ENTRY_MAX) throw new OfficeError(tr("session.filesOfficeTooBig"));
  if (e.method === 0) return data;
  if (e.method === 8) {
    try {
      return await inflateRaw(data);
    } catch (err) {
      if (err instanceof OfficeError) throw err;
      throw new OfficeError(tr("session.filesOfficeInflateFailed"));
    }
  }
  throw new OfficeError(tr("session.filesOfficeUnknownMethod", { method: e.method }));
}

async function zipText(buf: ArrayBuffer, entries: Map<string, ZipEntry>, name: string): Promise<string | null> {
  const b = await zipRead(buf, entries, name);
  return b ? new TextDecoder().decode(b) : null;
}

// ── 작은 XML 파서 ──
export interface XNode {
  name: string;
  attrs: Record<string, string>;
  children: XNode[];
  /** 이 마디 바로 안의 글(자식 사이 글을 이어 붙임) */
  text: string;
}

const ENT: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
function decodeXml(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, g: string) => {
    if (g[0] === "#") {
      const cp = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return ENT[g] ?? m;
  });
}

/** XML 글 → 마디 나무(뿌리 하나). 깨졌으면 OfficeError */
export function parseXml(src: string): XNode {
  const root: XNode = { name: "#root", attrs: {}, children: [], text: "" };
  const stack: XNode[] = [root];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      stack[stack.length - 1]!.text += decodeXml(src.slice(i));
      break;
    }
    if (lt > i) stack[stack.length - 1]!.text += decodeXml(src.slice(i, lt));
    if (src.startsWith("<?", lt)) {
      const e = src.indexOf("?>", lt);
      if (e < 0) throw new OfficeError(tr("session.filesOfficeXmlBroken"));
      i = e + 2;
    } else if (src.startsWith("<!--", lt)) {
      const e = src.indexOf("-->", lt);
      if (e < 0) throw new OfficeError(tr("session.filesOfficeXmlBroken"));
      i = e + 3;
    } else if (src.startsWith("<![CDATA[", lt)) {
      const e = src.indexOf("]]>", lt);
      if (e < 0) throw new OfficeError(tr("session.filesOfficeXmlBroken"));
      stack[stack.length - 1]!.text += src.slice(lt + 9, e);
      i = e + 3;
    } else if (src.startsWith("<!", lt)) {
      const e = src.indexOf(">", lt);
      if (e < 0) throw new OfficeError(tr("session.filesOfficeXmlBroken"));
      i = e + 1;
    } else if (src[lt + 1] === "/") {
      const e = src.indexOf(">", lt);
      if (e < 0) throw new OfficeError(tr("session.filesOfficeXmlBroken"));
      const name = src.slice(lt + 2, e).trim();
      const top = stack.pop();
      if (!top || top.name !== name || !stack.length) throw new OfficeError(tr("session.filesOfficeXmlMismatch"));
      i = e + 1;
    } else {
      // 여는 태그: 속성 값 안의 > 를 건너뛰며 끝을 찾는다
      let j = lt + 1;
      let q: string | null = null;
      for (; j < n; j++) {
        const ch = src[j]!;
        if (q) {
          if (ch === q) q = null;
        } else if (ch === '"' || ch === "'") q = ch;
        else if (ch === ">") break;
      }
      if (j >= n) throw new OfficeError(tr("session.filesOfficeXmlBroken"));
      let body = src.slice(lt + 1, j);
      const self = body.endsWith("/");
      if (self) body = body.slice(0, -1);
      const m = /^([^\s/>]+)/.exec(body);
      if (!m) throw new OfficeError(tr("session.filesOfficeXmlBroken"));
      const node: XNode = { name: m[1]!, attrs: {}, children: [], text: "" };
      const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
      let a: RegExpExecArray | null;
      const rest = body.slice(m[1]!.length);
      while ((a = re.exec(rest))) node.attrs[a[1]!] = decodeXml(a[3] ?? a[4] ?? "");
      stack[stack.length - 1]!.children.push(node);
      if (!self) stack.push(node);
      i = j + 1;
    }
  }
  if (stack.length !== 1) throw new OfficeError(tr("session.filesOfficeXmlUnclosed"));
  return root;
}

/** 접두를 뗀 이름 */
const local = (name: string) => name.slice(name.indexOf(":") + 1);
/** 접두를 뗀 속성 값 */
function attr(n: XNode, name: string): string | undefined {
  if (name in n.attrs) return n.attrs[name];
  for (const [k, v] of Object.entries(n.attrs)) if (local(k) === name) return v;
  return undefined;
}
const kids = (n: XNode, name: string) => n.children.filter((c) => local(c.name) === name);
const kid = (n: XNode | undefined, name: string) => n?.children.find((c) => local(c.name) === name);
function* walk(n: XNode): Generator<XNode> {
  for (const c of n.children) {
    yield c;
    yield* walk(c);
  }
}
const find = (n: XNode, name: string) => {
  for (const c of walk(n)) if (local(c.name) === name) return c;
  return undefined;
};

/** 관계 파일(_rels) → Id → 대상 경로(base 폴더 기준으로 푼 zip 이름) */
function rels(xml: string | null, baseDir: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!xml) return out;
  for (const r of walk(parseXml(xml))) {
    if (local(r.name) !== "Relationship") continue;
    const id = attr(r, "Id");
    const t = attr(r, "Target");
    if (!id || !t || attr(r, "TargetMode") === "External") continue;
    out.set(id, joinZip(baseDir, t));
  }
  return out;
}
function joinZip(baseDir: string, target: string): string {
  const parts = target.startsWith("/") ? [] : baseDir.split("/").filter(Boolean);
  for (const s of target.split("/")) {
    if (!s || s === ".") continue;
    if (s === "..") parts.pop();
    else parts.push(s);
  }
  return parts.join("/");
}

// ── xlsx ──
export interface XlsxSheet {
  name: string;
  rows: string[][];
  /** 2,000행 × 100열을 넘어 잘림 */
  truncated: boolean;
}
export interface Xlsx {
  sheets: XlsxSheet[];
}

/** 기본 제공 서식 번호 → 서식 글(쓰는 것만). 27~36·50~58 은 동아시아 날짜 */
const BUILTIN_FMT: Record<number, string> = {
  0: "General",
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  11: "0.00E+00",
  12: "# ?/?",
  13: "# ??/??",
  14: "yyyy-mm-dd",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm AM/PM",
  19: "h:mm:ss AM/PM",
  20: "h:mm",
  21: "h:mm:ss",
  22: "yyyy-mm-dd h:mm",
  37: "#,##0 ;(#,##0)",
  38: "#,##0 ;[Red](#,##0)",
  39: "#,##0.00;(#,##0.00)",
  40: "#,##0.00;[Red](#,##0.00)",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mm:ss.0",
  48: "##0.0E+0",
  49: "@",
};
for (const id of [27, 28, 29, 30, 31, 34, 35, 36, 50, 51, 52, 53, 54, 57, 58]) BUILTIN_FMT[id] = "yyyy-mm-dd";
for (const id of [32, 33, 55, 56]) BUILTIN_FMT[id] = "h:mm:ss";

/** 서식 글의 꼴: 날짜·시간·백분율·숫자 */
export type FmtShape = { t: "general" } | { t: "text" } | { t: "date"; date: boolean; time: boolean; secs: boolean } | { t: "percent"; dp: number } | { t: "number"; dp: number; group: boolean } | { t: "sci" };

export function fmtShape(code: string): FmtShape {
  if (!code || /^general$/i.test(code)) return { t: "general" };
  // 첫 구역(양수)만 본다. 따옴표 글·\ 뒤 글자·[색] 등을 걷는다([h] 같은 지난 시간은 남김)
  const first = code.split(";")[0]!;
  const bare = first
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/_.|\*./g, "")
    .replace(/\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, "");
  if (bare.trim() === "@") return { t: "text" };
  if (/[ymdhs]/i.test(bare.replace(/AM\/PM|A\/P/gi, "")) && !/[0#?]/.test(bare.replace(/\.0+/g, ""))) {
    const b = bare.toLowerCase();
    const time = /[hs]/.test(b);
    const date = /[yd]/.test(b) || (/m/.test(b) && !time);
    return { t: "date", date, time, secs: /s/.test(b) };
  }
  if (bare.includes("%")) return { t: "percent", dp: decimals(bare) };
  if (/E[+-]/i.test(bare)) return { t: "sci" };
  if (/[0#?]/.test(bare)) return { t: "number", dp: decimals(bare), group: bare.includes(",") && /[0#],[0#]/.test(bare) };
  return { t: "general" };
}
function decimals(s: string): number {
  const m = /\.([0#?]+)/.exec(s);
  return m ? m[1]!.length : 0;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
/** 날짜 일련번호 → 글. date1904 면 1904 체계 */
export function serialToText(serial: number, shape: { date: boolean; time: boolean; secs: boolean }, date1904: boolean): string {
  if (!Number.isFinite(serial)) return String(serial);
  let days = Math.floor(serial);
  let ms = Math.round((serial - days) * 86400_000);
  if (ms >= 86400_000) {
    days += 1;
    ms -= 86400_000;
  }
  let ds: string;
  if (!date1904 && days === 60) ds = "1900-02-29"; // 1900 체계의 없는 날(Lotus 와 맞춘 자리)
  else {
    const epoch = date1904 ? Date.UTC(1904, 0, 1) : days < 60 ? Date.UTC(1899, 11, 31) : Date.UTC(1899, 11, 30);
    const d = new Date(epoch + days * 86400_000);
    ds = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const secsAll = Math.round(ms / 1000);
  const hh = Math.floor(secsAll / 3600);
  const mm = Math.floor((secsAll % 3600) / 60);
  const ss = secsAll % 60;
  const ts = `${pad(hh)}:${pad(mm)}${shape.secs ? `:${pad(ss)}` : ""}`;
  if (shape.date && shape.time) return `${ds} ${ts}`;
  if (shape.time) return ts;
  return ds;
}

function groupInt(s: string): string {
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}
/** 숫자 칸 값 → 화면 글 */
export function formatNumber(v: number, code: string, date1904: boolean): string {
  const sh = fmtShape(code);
  switch (sh.t) {
    case "date":
      return serialToText(v, sh, date1904);
    case "percent":
      return `${(v * 100).toFixed(sh.dp)}%`;
    case "number": {
      const s = v.toFixed(sh.dp);
      if (!sh.group) return s;
      const [i, f] = s.split(".");
      const neg = i!.startsWith("-");
      const g = groupInt(neg ? i!.slice(1) : i!);
      return `${neg ? "-" : ""}${g}${f !== undefined ? `.${f}` : ""}`;
    }
    case "sci":
      return v.toExponential(2).toUpperCase();
    default:
      return String(Number(v.toPrecision(15)));
  }
}

/** A1 의 열 글자 → 0부터 번호 */
function colIndex(ref: string): number {
  const m = /^([A-Z]+)/i.exec(ref);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[1]!.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
/** 글 묶음(<si>·<is>)의 글: <t> 와 <r><t> 를 잇고 소리 글(rPh)은 뺀다 */
function richText(n: XNode): string {
  let s = "";
  for (const c of n.children) {
    const l = local(c.name);
    if (l === "t") s += c.text;
    else if (l === "r") s += kids(c, "t").map((t) => t.text).join("");
  }
  return s;
}

export async function parseXlsx(buf: ArrayBuffer): Promise<Xlsx> {
  const ents = zipEntries(buf);
  const wbXml = await zipText(buf, ents, "xl/workbook.xml");
  if (!wbXml) throw new OfficeError(tr("session.filesOfficeNoWorkbook"));
  const wb = parseXml(wbXml);
  const pr = find(wb, "workbookPr");
  const d1904 = pr ? /^(1|true)$/i.test(attr(pr, "date1904") ?? "") : false;
  const rel = rels(await zipText(buf, ents, "xl/_rels/workbook.xml.rels"), "xl");
  const ssXml = await zipText(buf, ents, "xl/sharedStrings.xml");
  const shared = ssXml ? kids(kid(parseXml(ssXml), "sst") ?? { name: "", attrs: {}, children: [], text: "" }, "si").map(richText) : [];
  // 서식: cellXfs 의 차례 → 서식 글
  const fmts = new Map<number, string>();
  const xfFmt: string[] = [];
  const stXml = await zipText(buf, ents, "xl/styles.xml");
  if (stXml) {
    const st = parseXml(stXml);
    for (const f of walk(st)) if (local(f.name) === "numFmt") fmts.set(Number(attr(f, "numFmtId")), attr(f, "formatCode") ?? "");
    const xfs = find(st, "cellXfs");
    if (xfs)
      for (const xf of kids(xfs, "xf")) {
        const id = Number(attr(xf, "numFmtId") ?? 0);
        xfFmt.push(fmts.get(id) ?? BUILTIN_FMT[id] ?? "General");
      }
  }
  const sheets: XlsxSheet[] = [];
  const list = find(wb, "sheets");
  for (const s of list ? kids(list, "sheet") : []) {
    const name = attr(s, "name") ?? tr("session.filesOfficeSheet");
    const target = rel.get(attr(s, "id") ?? "") ?? "";
    const xml = target ? await zipText(buf, ents, target) : null;
    if (!xml) {
      sheets.push({ name, rows: [], truncated: false });
      continue;
    }
    sheets.push({ name, ...sheetRows(parseXml(xml), shared, xfFmt, d1904) });
  }
  if (!sheets.length) throw new OfficeError(tr("session.filesOfficeNoSheets"));
  return { sheets };
}

function sheetRows(doc: XNode, shared: string[], xfFmt: string[], d1904: boolean): { rows: string[][]; truncated: boolean } {
  const data = find(doc, "sheetData");
  const rows: string[][] = [];
  let truncated = false;
  let next = 0;
  for (const r of data ? kids(data, "row") : []) {
    const rn = attr(r, "r");
    const idx = rn ? Number(rn) - 1 : next;
    next = idx + 1;
    if (idx >= FILES_XLSX_ROWS) {
      truncated = true;
      break;
    }
    const row: string[] = [];
    let col = 0;
    for (const c of kids(r, "c")) {
      const ref = attr(c, "r");
      const ci = ref ? colIndex(ref) : col;
      col = ci + 1;
      if (ci >= FILES_XLSX_COLS) {
        truncated = true;
        continue;
      }
      const t = attr(c, "t") ?? "n";
      const v = kid(c, "v")?.text;
      let out = "";
      if (t === "s") out = shared[Number(v)] ?? "";
      else if (t === "inlineStr") out = richText(kid(c, "is") ?? c);
      else if (t === "b") out = v === "1" ? "TRUE" : "FALSE";
      else if (t === "str" || t === "e" || t === "d") out = v ?? "";
      else if (v !== undefined && v !== "") {
        const num = Number(v);
        out = Number.isFinite(num) ? formatNumber(num, xfFmt[Number(attr(c, "s") ?? 0)] ?? "General", d1904) : v;
      }
      while (row.length < ci) row.push("");
      row[ci] = out;
    }
    while (rows.length < idx) rows.push([]);
    rows[idx] = row;
  }
  return { rows, truncated };
}

// ── docx ──
export type DocxBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "para"; text: string; list?: { level: number; label: string } }
  | { kind: "table"; rows: string[][] }
  | { kind: "placeholder"; what: string };

interface LvlDef {
  fmt: string;
  text: string;
  start: number;
}
// i18n-ignore — 한국어 번호 목록 꼴(문서 내용)
const GANADA = "가나다라마바사아자차카타파하";
const CHOSUNG = "ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ"; // i18n-ignore
function roman(n: number): string {
  const t: [number, string][] = [
    [1000, "m"],
    [900, "cm"],
    [500, "d"],
    [400, "cd"],
    [100, "c"],
    [90, "xc"],
    [50, "l"],
    [40, "xl"],
    [10, "x"],
    [9, "ix"],
    [5, "v"],
    [4, "iv"],
    [1, "i"],
  ];
  let s = "";
  for (const [v, r] of t) while (n >= v) ((s += r), (n -= v));
  return s;
}
function letters(n: number): string {
  // a..z, aa..zz(워드 방식: 같은 글자 되풀이)
  const ch = String.fromCharCode(97 + ((n - 1) % 26));
  return ch.repeat(Math.floor((n - 1) / 26) + 1);
}
/** 번호 하나를 서식대로 */
export function numText(n: number, fmt: string): string {
  switch (fmt) {
    case "lowerRoman":
      return roman(n);
    case "upperRoman":
      return roman(n).toUpperCase();
    case "lowerLetter":
      return letters(n);
    case "upperLetter":
      return letters(n).toUpperCase();
    case "ganada":
      return GANADA[(n - 1) % GANADA.length]!;
    case "chosung":
      return CHOSUNG[(n - 1) % CHOSUNG.length]!;
    case "decimalZero":
      return pad(n);
    case "none":
      return "";
    default:
      return String(n);
  }
}

export async function parseDocx(buf: ArrayBuffer): Promise<DocxBlock[]> {
  const ents = zipEntries(buf);
  const docXml = await zipText(buf, ents, "word/document.xml");
  if (!docXml) throw new OfficeError(tr("session.filesOfficeNoDocument"));
  const doc = parseXml(docXml);
  // 스타일: id → { 제목 단계, 번호 }
  const styles = new Map<string, { level: number | null; numId?: string; ilvl?: number; basedOn?: string }>();
  const stXml = await zipText(buf, ents, "word/styles.xml");
  if (stXml)
    for (const s of walk(parseXml(stXml))) {
      if (local(s.name) !== "style") continue;
      const id = attr(s, "styleId");
      if (!id) continue;
      const name = attr(kid(s, "name") ?? s, "val") ?? "";
      const ppr = kid(s, "pPr");
      const ol = kid(ppr, "outlineLvl");
      let level: number | null = ol ? Number(attr(ol, "val")) + 1 : null;
      // i18n-ignore — 한국어 Word 의 제목 스타일 이름
      const m = /^(?:heading|제목)\s*(\d)$/i.exec(name) ?? /^(?:heading|제목)(\d)$/i.exec(id);
      if (level === null && m) level = Number(m[1]);
      if (level !== null && !(level >= 1 && level <= 9)) level = null;
      if (/^title$/i.test(name) && level === null) level = 1;
      const np = kid(ppr, "numPr");
      const based = attr(kid(s, "basedOn") ?? s, "val");
      styles.set(id, {
        level,
        ...(np && kid(np, "numId") ? { numId: attr(kid(np, "numId")!, "val") ?? "" } : {}),
        ...(np && kid(np, "ilvl") ? { ilvl: Number(attr(kid(np, "ilvl")!, "val")) } : {}),
        ...(based && based !== id ? { basedOn: based } : {}),
      });
    }
  const styleOf = (id: string | undefined) => {
    let cur = id;
    for (let k = 0; cur && k < 10; k++) {
      const s = styles.get(cur);
      if (!s) return null;
      if (s.level !== null || s.numId) return s;
      cur = s.basedOn;
    }
    return null;
  };
  // 번호: numId → 단계별 정의
  const nums = new Map<string, LvlDef[]>();
  const nbXml = await zipText(buf, ents, "word/numbering.xml");
  if (nbXml) {
    const nb = parseXml(nbXml);
    const abs = new Map<string, LvlDef[]>();
    for (const a of walk(nb)) {
      if (local(a.name) !== "abstractNum") continue;
      const lv: LvlDef[] = [];
      for (const l of kids(a, "lvl")) {
        const i = Number(attr(l, "ilvl") ?? 0);
        lv[i] = { fmt: attr(kid(l, "numFmt") ?? l, "val") ?? "decimal", text: attr(kid(l, "lvlText") ?? l, "val") ?? `%${i + 1}.`, start: Number(attr(kid(l, "start") ?? l, "val") ?? 1) };
      }
      abs.set(attr(a, "abstractNumId") ?? "", lv);
    }
    for (const nm of walk(nb)) {
      if (local(nm.name) !== "num") continue;
      const base = (abs.get(attr(kid(nm, "abstractNumId") ?? nm, "val") ?? "") ?? []).map((l) => (l ? { ...l } : l));
      for (const o of kids(nm, "lvlOverride")) {
        const i = Number(attr(o, "ilvl") ?? 0);
        const so = kid(o, "startOverride");
        if (so && base[i]) base[i] = { ...base[i]!, start: Number(attr(so, "val") ?? 1) };
      }
      nums.set(attr(nm, "numId") ?? "", base);
    }
  }
  const counters = new Map<string, number[]>();
  const label = (numId: string, ilvl: number): string | null => {
    const defs = nums.get(numId);
    if (!defs || !defs[ilvl]) return null;
    const c = counters.get(numId) ?? [];
    for (let k = 0; k < ilvl; k++) if (c[k] === undefined) c[k] = defs[k]?.start ?? 1;
    c[ilvl] = c[ilvl] === undefined ? defs[ilvl]!.start : c[ilvl]! + 1;
    c.length = ilvl + 1; // 더 깊은 단계는 다시 처음부터
    counters.set(numId, c);
    const d = defs[ilvl]!;
    if (d.fmt === "bullet") return "•";
    return d.text.replace(/%(\d)/g, (_m, k: string) => {
      const li = Number(k) - 1;
      return numText(c[li] ?? defs[li]?.start ?? 1, defs[li]?.fmt ?? "decimal");
    });
  };

  const blocks: DocxBlock[] = [];
  const body = find(doc, "body");
  if (!body) throw new OfficeError(tr("session.filesOfficeEmptyBody"));
  const visit = (n: XNode) => {
    for (const c of n.children) {
      const l = local(c.name);
      if (l === "p") para(c);
      else if (l === "tbl") blocks.push({ kind: "table", rows: tableRows(c) });
      else if (l === "sdt") visit(kid(c, "sdtContent") ?? c);
      else if (l === "customXml" || l === "smartTag") visit(c);
    }
  };
  const para = (p: XNode) => {
    const r = runText(p);
    const ppr = kid(p, "pPr");
    const sid = attr(kid(ppr, "pStyle") ?? { name: "", attrs: {}, children: [], text: "" }, "val");
    const st = styleOf(sid);
    const ol = kid(ppr, "outlineLvl");
    const level = ol ? Number(attr(ol, "val")) + 1 : (st?.level ?? null);
    const np = kid(ppr, "numPr");
    const numId = np ? attr(kid(np, "numId") ?? np, "val") : st?.numId;
    const ilvl = np && kid(np, "ilvl") ? Number(attr(kid(np, "ilvl")!, "val")) : (st?.ilvl ?? 0);
    const text = r.text.replace(/\s+$/, "");
    if (level !== null && level >= 1 && level <= 9 && text) blocks.push({ kind: "heading", level: Math.min(level, 6), text });
    else if (text || r.holes.length === 0) {
      const lab = numId && numId !== "0" ? label(numId, ilvl) : null;
      blocks.push({ kind: "para", text, ...(lab !== null ? { list: { level: ilvl, label: lab } } : {}) });
    }
    for (const what of r.holes) blocks.push({ kind: "placeholder", what });
  };
  visit(body);
  return blocks;
}

/** 문단 글과 못 그리는 것들 */
function runText(p: XNode): { text: string; holes: string[] } {
  let text = "";
  const holes: string[] = [];
  const go = (n: XNode) => {
    for (const c of n.children) {
      const l = local(c.name);
      if (l === "t") text += c.text;
      else if (l === "tab") text += "\t";
      else if (l === "br" || l === "cr") text += "\n";
      else if (l === "noBreakHyphen") text += "-";
      else if (l === "del" || l === "delText" || l === "instrText" || l === "pPr" || l === "rPr") continue;
      else if (l === "drawing" || l === "pict" || l === "object") holes.push(placeholderOf(c));
      else if (l === "AlternateContent") {
        const ch = kid(c, "Choice") ?? kid(c, "Fallback");
        if (ch) holes.push(placeholderOf(ch));
      } else go(c);
    }
  };
  go(p);
  return { text, holes };
}
function placeholderOf(n: XNode): string {
  for (const c of walk(n)) {
    const l = local(c.name);
    if (l === "chart") return tr("session.filesOfficeChart");
    if (l === "txbxContent") return tr("session.filesOfficeTextBox");
  }
  return tr("session.filesOfficePicture");
}
function tableRows(t: XNode): string[][] {
  return kids(t, "tr").map((tr) =>
    kids(tr, "tc").map((tc) =>
      kids(tc, "p")
        .map((p) => runText(p).text)
        .join("\n")
        .trim(),
    ),
  );
}
