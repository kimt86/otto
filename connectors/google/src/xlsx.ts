// xlsx(Office Open XML 스프레드시트)를 시트별 CSV 글로. xlsx 도 zip 이라 zip.ts 로 메모리에서 푼다.
// i18n-ignore-file — 첨부 xlsx 읽기 오류·시트 이름 — 모델이 읽는 글. 지시문 정책(decisions O-51 ②-2a)대로 한국어 그대로, 모델이 주인 언어로 옮겨 말한다(O-51 ②-2b).
// 읽는 것: 시트 이름·순서(xl/workbook.xml + rels), 공유 문자열, 셀 값(숫자·글·참거짓·수식 결과), 날짜 서식이면 날짜 글.
// 수식 자체·서식·병합·숨김은 보지 않는다. 암호 걸린 엑셀(CFB 로 싼 EncryptedPackage)은 알아보고 거절한다.
import { listZip, readEntry, ZipError, type ZipLimits, ZIP_LIMITS } from "./zip.ts";

export interface Sheet {
  name: string;
  rows: string[][];
}

/** 엑셀 자체에 암호가 걸린 파일(OLE/CFB 머리 D0 CF 11 E0) */
export const isCfb = (b: Buffer) => b.length >= 8 && b.readUInt32BE(0) === 0xd0cf11e0 && b.readUInt32BE(4) === 0xa1b11ae1;

export function readXlsx(buf: Buffer, limits: ZipLimits = ZIP_LIMITS): Sheet[] {
  if (isCfb(buf)) throw new ZipError("엑셀 파일 자체에 암호가 걸려 있거나 옛 xls 형식입니다 — 아직 읽지 못합니다");
  const entries = listZip(buf, limits);
  const file = (name: string): string | null => {
    const e = entries.find((x) => x.name === name);
    return e ? readEntry(buf, e).toString("utf8") : null;
  };
  const wb = file("xl/workbook.xml");
  if (!wb) throw new ZipError("xlsx 가 아닙니다(xl/workbook.xml 없음)");
  const rels = file("xl/_rels/workbook.xml.rels") ?? "";
  const relTarget = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const id = attr(m[1]!, "Id");
    const target = attr(m[1]!, "Target");
    if (id && target) relTarget.set(id, target.startsWith("/") ? target.slice(1) : `xl/${target}`);
  }
  const date1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(wb);
  const shared = sharedStrings(file("xl/sharedStrings.xml"));
  const dateStyles = dateStyleIndexes(file("xl/styles.xml"));
  const sheets: Sheet[] = [];
  for (const m of wb.matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const name = unescapeXml(attr(m[1]!, "name") ?? `시트${sheets.length + 1}`);
    const rid = attr(m[1]!, "r:id");
    const path = rid ? relTarget.get(rid) : undefined;
    const xml = path ? file(normalize(path)) : null;
    sheets.push({ name, rows: xml ? sheetRows(xml, shared, dateStyles, date1904) : [] });
  }
  return sheets;
}

const attr = (s: string, name: string) => new RegExp(`(?:^|\\s)${name.replace(":", "\\:")}="([^"]*)"`).exec(s)?.[1];

function normalize(p: string): string {
  const out: string[] = [];
  for (const part of p.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

export function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ({ amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" } as Record<string, string>)[e]!,
  );
}

/** <t> 글을 모두 이어 붙인다(서식 있는 글 r 조각 포함, 읽는 법 표시 rPh 는 뺌) */
function textOf(xml: string): string {
  return unescapeXml([...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]!).join(""));
}

function sharedStrings(xml: string | null): string[] {
  if (!xml) return [];
  return [...xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => (m[1] ? textOf(m[1]) : ""));
}

/** 날짜·시각 서식(기본 14~22·45~47, 직접 만든 서식에 y·d·h·s 가 있는 것)을 쓰는 셀 스타일 번호 */
function dateStyleIndexes(xml: string | null): Set<number> {
  const out = new Set<number>();
  if (!xml) return out;
  const custom = new Map<number, string>();
  for (const m of xml.matchAll(/<numFmt\b([^>]*)\/?>/g)) {
    const id = Number(attr(m[1]!, "numFmtId"));
    const code = attr(m[1]!, "formatCode");
    if (code !== undefined) custom.set(id, unescapeXml(code));
  }
  const isDate = (id: number) => {
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    const code = custom.get(id);
    if (!code) return false;
    // 따옴표 글·[색]·\ 이스케이프를 빼고 날짜 글자가 있나
    const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    return /[ydh]/i.test(bare) || (/[ms]/i.test(bare) && !/[0#?]/.test(bare));
  };
  const xfs = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml)?.[1] ?? "";
  [...xfs.matchAll(/<xf\b([^>]*)\/?>/g)].forEach((m, i) => {
    if (isDate(Number(attr(m[1]!, "numFmtId") ?? 0))) out.add(i);
  });
  return out;
}

/** 엑셀 날짜 일련번호 → 「YYYY-MM-DD」(시각이 있으면 「 HH:MM:SS」) — 1900 체계의 1900-02-29 버그는 1900-03-01 뒤만 맞춘다 */
export function serialToDate(v: number, date1904 = false): string {
  const days = date1904 ? v + 1462 : v;
  const ms = Math.round((days - 25569) * 86_400_000);
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  const ymd = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  const hms = d.getUTCHours() || d.getUTCMinutes() || d.getUTCSeconds() ? ` ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}` : "";
  return ymd + hms;
}

/** A1 의 열 글자 → 0부터 */
function colIndex(ref: string): number {
  let n = 0;
  for (const ch of /^[A-Z]+/.exec(ref)?.[0] ?? "") n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetRows(xml: string, shared: string[], dateStyles: Set<number>, date1904: boolean): string[][] {
  const rows: string[][] = [];
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = Number(attr(rm[1]!, "r")) || rows.length + 1;
    const cells: string[] = [];
    let next = 0;
    for (const cm of (rm[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = cm[1]!;
      const ref = attr(a, "r");
      const col = ref ? colIndex(ref) : next;
      next = col + 1;
      const inner = cm[2] ?? "";
      const t = attr(a, "t");
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner)?.[1];
      let val = "";
      if (t === "s") val = v !== undefined ? (shared[Number(v)] ?? "") : "";
      else if (t === "inlineStr") val = textOf(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? "");
      else if (t === "b") val = v === "1" ? "TRUE" : v === "0" ? "FALSE" : "";
      else if (t === "str" || t === "e") val = unescapeXml(v ?? "");
      else if (v !== undefined) {
        const s = Number(attr(a, "s") ?? 0);
        const num = Number(v);
        val = dateStyles.has(s) && Number.isFinite(num) ? serialToDate(num, date1904) : v;
      }
      if (col >= 0 && col < 16_384) cells[col] = val;
    }
    while (rows.length < r - 1) rows.push([]);
    rows[r - 1] = Array.from(cells, (c) => c ?? "");
  }
  return rows;
}

/** 한 줄 CSV(쉼표·따옴표·줄바꿈이 있으면 따옴표로 감쌈) */
export function csvLine(cells: string[]): string {
  return cells.map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",");
}
