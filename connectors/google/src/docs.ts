// Google Docs v1 — 탭과 서식(2026-10-27, 나날로그 가이드 문서처럼 앱 하나 = 탭 하나).
// https://developers.google.com/workspace/docs/api/reference/rest/v1/documents
// 범위: documents.get·batchUpdate 는 documents·drive·drive.file 중 하나면 된다(각 메서드 문서의 Authorization scopes) — 이미 받은 drive 로.
// Cloud 프로젝트에서 Docs API 를 켜야 한다(꺼져 있으면 403 SERVICE_DISABLED → docsApiHint).
//
// 탭: documents.get?includeTabsContent=true 면 document.tabs(중첩은 childTabs)에 탭마다 documentTab.body 가 오고 옛 document.body 는 비어 있다.
// 쓰기는 Location·Range·EndOfSegmentLocation·TableCellLocation 의 tabId 로 그 탭에(없으면 첫 탭). 탭 더하기 addDocumentTab(답에 새 tabId),
// 지우기 deleteTab, 이름 바꾸기 updateDocumentTabProperties(fields "title").
//
// 서식 넣기(blocksToRequests): 블록마다 같은 자리(at)에 뒤에서부터 넣는다 — 앞 블록을 나중에 넣으므로 이미 넣은 블록의 위치 계산이 흔들리지 않는다.
// 넣은 글은 그 자리 문단의 서식(제목·글머리·테두리·굵게 등)을 이어받으므로, 블록마다 문단 서식과 글자 서식을 먼저 기본값으로 되돌린 뒤 입힌다
// (field mask 에 이름을 넣고 값을 비우면 기본값 — UpdateParagraphStyle/UpdateTextStyle 의 fields 설명).
// 구분선 요청은 API 에 없어 빈 문단의 아래 테두리로 그린다. 표는 insertTable 뒤 칸마다 글을 넣는다(칸 위치는 tableCellIndex).
// 위치 단위는 UTF-16 — JS 문자열 길이와 같다.
import type { GoogleApi } from "./http.ts";
import { t as tr } from "./i18n.ts";

const BASE = "https://docs.googleapis.com/v1/documents";
const enc = encodeURIComponent;

// ── 문서 모양(받는 쪽, 필요한 칸만) ──

export interface TabProperties {
  tabId: string;
  title?: string;
  parentTabId?: string;
  index?: number;
  nestingLevel?: number;
}
interface TextRun {
  content?: string;
  textStyle?: { link?: { url?: string } };
}
interface ParagraphElement {
  startIndex?: number;
  endIndex?: number;
  textRun?: TextRun;
  horizontalRule?: unknown;
}
interface Paragraph {
  elements?: ParagraphElement[];
  paragraphStyle?: { namedStyleType?: string };
  bullet?: { listId?: string; nestingLevel?: number };
}
export interface StructuralElement {
  startIndex?: number;
  endIndex?: number;
  paragraph?: Paragraph;
  table?: { rows?: number; columns?: number; tableRows?: { tableCells?: { content?: StructuralElement[] }[] }[] };
  sectionBreak?: unknown;
  tableOfContents?: { content?: StructuralElement[] };
}
export interface Tab {
  tabProperties: TabProperties;
  childTabs?: Tab[];
  documentTab?: { body?: { content?: StructuralElement[] }; lists?: Record<string, { listProperties?: { nestingLevels?: { glyphType?: string; glyphSymbol?: string }[] } }> };
}
export interface Document {
  documentId: string;
  title?: string;
  revisionId?: string;
  tabs?: Tab[];
}

/** Docs 문서 ID: 주소(docs.google.com/document/d/<id>/…)나 ID 그대로. 아니면 null */
export function documentIdOf(ref: string): string | null {
  const s = ref.trim();
  const m = /docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,})/.exec(s);
  if (m) return m[1]!;
  return /^[A-Za-z0-9_-]{25,}$/.test(s) ? s : null;
}

export const getDocument = (api: GoogleApi, id: string) => api.get<Document>(`${BASE}/${enc(id)}`, { query: { includeTabsContent: true } });

export async function createDocument(api: GoogleApi, title: string): Promise<Document> {
  return api.request<Document>("POST", BASE, { json: { title } });
}

export interface BatchReply {
  addDocumentTab?: { tabProperties?: TabProperties };
}
export async function batchUpdate(api: GoogleApi, id: string, requests: unknown[], requiredRevisionId?: string): Promise<{ replies?: BatchReply[]; writeControl?: { requiredRevisionId?: string } }> {
  return api.request("POST", `${BASE}/${enc(id)}:batchUpdate`, { json: { requests, ...(requiredRevisionId ? { writeControl: { requiredRevisionId } } : {}) } });
}

/** 탭을 차례대로 펼친다(하위 탭 포함, 깊이 순) */
export function flattenTabs(doc: Pick<Document, "tabs">): Tab[] {
  const out: Tab[] = [];
  const walk = (ts: Tab[] | undefined) => {
    for (const t of ts ?? []) {
      out.push(t);
      walk(t.childTabs);
    }
  };
  walk(doc.tabs);
  return out;
}

/** 탭 고르기: tabId, 또는 이름(같은 이름 먼저, 없으면 대소문자·앞뒤 공백 무시). 없으면 첫 탭. 못 찾으면 오류(있는 탭 이름과 함께) */
export function pickTab(doc: Pick<Document, "tabs">, ref?: string): Tab {
  const tabs = flattenTabs(doc);
  if (!tabs.length) throw new Error("문서에 탭이 없음"); // i18n-ignore 모델 글
  const want = ref?.trim();
  if (!want) return tabs[0]!;
  const t =
    tabs.find((x) => x.tabProperties.tabId === want) ??
    tabs.find((x) => x.tabProperties.title === want) ??
    tabs.find((x) => (x.tabProperties.title ?? "").trim().toLowerCase() === want.toLowerCase());
  if (!t) throw new Error(`탭이 없음: ${want} (있는 탭: ${tabs.map((x) => x.tabProperties.title).join(", ")})`); // i18n-ignore 모델 글
  return t;
}

/** 탭 본문의 끝(마지막 문단 줄바꿈 앞). 빈 탭이면 1 */
export function tabEnd(tab: Tab): number {
  const content = tab.documentTab?.body?.content ?? [];
  const end = content.at(-1)?.endIndex ?? 2;
  return Math.max(1, end - 1);
}

const HEADING: Record<string, string> = { TITLE: "# ", SUBTITLE: "## ", HEADING_1: "# ", HEADING_2: "## ", HEADING_3: "### ", HEADING_4: "#### ", HEADING_5: "##### ", HEADING_6: "###### " };

/** 탭 내용 → 읽을 글(마크다운 비슷하게: 제목 #, 글머리 -, 표 | 칸 |, 구분선 ---) */
export function tabText(tab: Tab): string {
  const out: string[] = [];
  const para = (p: Paragraph): string => {
    if (p.elements?.some((e) => e.horizontalRule)) return "---";
    const text = (p.elements ?? [])
      .map((e) => {
        const t = e.textRun?.content ?? "";
        const url = e.textRun?.textStyle?.link?.url;
        const body = t.replace(/\n$/, "");
        return url && body.trim() ? `[${body}](${url})` : body;
      })
      .join("");
    if (!text.trim()) return "";
    const head = HEADING[p.paragraphStyle?.namedStyleType ?? ""] ?? "";
    const bullet = p.bullet ? `${"  ".repeat(p.bullet.nestingLevel ?? 0)}- ` : "";
    return `${head}${bullet}${text}`;
  };
  const walk = (els: StructuralElement[] | undefined) => {
    for (const el of els ?? []) {
      if (el.paragraph) out.push(para(el.paragraph));
      else if (el.table) {
        for (const row of el.table.tableRows ?? []) {
          const cells = (row.tableCells ?? []).map((c) =>
            (c.content ?? [])
              .map((x) => (x.paragraph ? para(x.paragraph) : ""))
              .filter(Boolean)
              .join(" ")
              .replace(/\|/g, "\\|"),
          );
          out.push(`| ${cells.join(" | ")} |`);
        }
        out.push("");
      } else if (el.tableOfContents) out.push("(목차)"); // i18n-ignore 모델 글
    }
  };
  walk(tab.documentTab?.body?.content);
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Docs API 가 Cloud 프로젝트에서 꺼져 있을 때 사용자에게 보일 안내 */
export function docsApiHint(e: unknown): string | null {
  const m = e instanceof Error ? e.message : String(e);
  if (!/Docs API has not been used|docs\.googleapis\.com.*disabled|SERVICE_DISABLED/i.test(m)) return null;
  const project = /project (\d+)/.exec(m)?.[1];
  return tr("connectors.docsApiOff", { url: `https://console.developers.google.com/apis/api/docs.googleapis.com/overview${project ? `?project=${project}` : ""}` });
}

// ── 서식 블록(모모가 주는 것) ──

/** 글 조각: 굵게·기울임·밑줄·취소선·글자색·배경색(#rrggbb)·글꼴·크기(pt)·링크 */
export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string;
  background?: string;
  font?: string;
  size?: number;
  link?: string;
}
export type Inline = string | Span[];
export type Align = "left" | "center" | "right" | "justify";
export interface ParaOpts {
  align?: Align;
  /** 문단 위·아래 간격(pt) */
  spaceAbove?: number;
  spaceBelow?: number;
  /** 줄 간격(%) — 100 이 보통 */
  lineSpacing?: number;
}
export type Block =
  | ({ type: "title" | "subtitle"; text: Inline } & ParaOpts)
  | ({ type: "heading"; level: 1 | 2 | 3 | 4; text: Inline } & ParaOpts)
  | ({ type: "paragraph"; text: Inline } & ParaOpts)
  | { type: "bullets"; items: Inline[]; ordered?: boolean }
  | { type: "table"; rows: Inline[][]; header?: boolean; headerColor?: string; headerTextColor?: string }
  | { type: "divider"; color?: string };

export const LIMITS = { blocks: 400, tableCells: 400, chars: 60_000 };

const HEX = /^#?([0-9a-f]{6})$/i;
export function rgb(hex: string): { color: { rgbColor: { red: number; green: number; blue: number } } } {
  const m = HEX.exec(hex.trim());
  if (!m) throw new Error(`색은 #rrggbb 로: ${hex}`); // i18n-ignore 모델 글
  const n = parseInt(m[1]!, 16);
  const c = (v: number) => Math.round((v / 255) * 1000) / 1000;
  return { color: { rgbColor: { red: c((n >> 16) & 255), green: c((n >> 8) & 255), blue: c(n & 255) } } };
}

const spansOf = (t: Inline): Span[] => (typeof t === "string" ? [{ text: t }] : t);
/** 줄바꿈은 문단을 나누므로 글 안에서는 빈칸으로 */
const flat = (s: string) => s.replace(/\r?\n/g, " ");
const inlineText = (t: Inline) => spansOf(t).map((s) => flat(s.text)).join("");

/** 넣은 블록들이 지키는지: 개수·글자 수·표 칸 수·색·링크 */
export function checkBlocks(blocks: Block[]): string | null {
  if (!blocks.length) return "넣을 내용이 없음"; // i18n-ignore 모델 글
  if (blocks.length > LIMITS.blocks) return `블록이 너무 많음(${blocks.length}, 상한 ${LIMITS.blocks}) — 나눠서`; // i18n-ignore 모델 글
  let chars = 0;
  let cells = 0;
  const spans: Span[] = [];
  for (const b of blocks) {
    if (b.type === "bullets") b.items.forEach((i) => spans.push(...spansOf(i)));
    else if (b.type === "table") {
      if (!b.rows.length || !b.rows[0]!.length) return "빈 표"; // i18n-ignore 모델 글
      cells += b.rows.length * Math.max(...b.rows.map((r) => r.length));
      b.rows.forEach((r) => r.forEach((c) => spans.push(...spansOf(c))));
      for (const c of [b.headerColor, b.headerTextColor]) if (c && !HEX.test(c)) return `색은 #rrggbb 로: ${c}`; // i18n-ignore 모델 글
    } else if (b.type === "divider") {
      if (b.color && !HEX.test(b.color)) return `색은 #rrggbb 로: ${b.color}`; // i18n-ignore 모델 글
    } else spans.push(...spansOf(b.text));
  }
  for (const s of spans) {
    chars += s.text.length;
    for (const c of [s.color, s.background]) if (c && !HEX.test(c)) return `색은 #rrggbb 로: ${c}`; // i18n-ignore 모델 글
    if (s.link && !/^(https?:\/\/|mailto:)/i.test(s.link)) return `링크는 http(s)·mailto 만: ${s.link}`; // i18n-ignore 모델 글
    if (s.size !== undefined && !(s.size >= 6 && s.size <= 96)) return `글자 크기는 6~96pt: ${s.size}`; // i18n-ignore 모델 글
  }
  if (cells > LIMITS.tableCells) return `표 칸이 너무 많음(${cells}, 상한 ${LIMITS.tableCells})`; // i18n-ignore 모델 글
  if (chars > LIMITS.chars) return `글이 너무 김(${chars}자, 상한 ${LIMITS.chars}) — 나눠서`; // i18n-ignore 모델 글
  return null;
}

const ALIGN: Record<Align, string> = { left: "START", center: "CENTER", right: "END", justify: "JUSTIFIED" };
const pt = (n: number) => ({ magnitude: n, unit: "PT" });
const TEXT_FIELDS = "bold,italic,underline,strikethrough,foregroundColor,backgroundColor,weightedFontFamily,fontSize,link";
const PARA_FIELDS = "namedStyleType,alignment,spaceAbove,spaceBelow,lineSpacing,borderBottom,indentStart,indentFirstLine";

/** 글 조각 서식 → textStyle + fields */
function spanStyle(s: Span): { textStyle: Record<string, unknown>; fields: string } | null {
  const st: Record<string, unknown> = {};
  const f: string[] = [];
  if (s.bold) (st.bold = true), f.push("bold");
  if (s.italic) (st.italic = true), f.push("italic");
  if (s.underline) (st.underline = true), f.push("underline");
  if (s.strike) (st.strikethrough = true), f.push("strikethrough");
  if (s.color) (st.foregroundColor = rgb(s.color)), f.push("foregroundColor");
  if (s.background) (st.backgroundColor = rgb(s.background)), f.push("backgroundColor");
  if (s.font) (st.weightedFontFamily = { fontFamily: s.font }), f.push("weightedFontFamily");
  if (s.size) (st.fontSize = pt(s.size)), f.push("fontSize");
  if (s.link) (st.link = { url: s.link }), f.push("link");
  return f.length ? { textStyle: st, fields: f.join(",") } : null;
}

/**
 * 블록 → batchUpdate 요청. at: 넣을 자리(문단 시작 — 빈 탭이면 1, 끝에 붙이면 tabEnd). 블록은 뒤에서부터 같은 자리에 넣는다.
 * 넣은 범위마다 먼저 문단 서식·글머리·글자 서식을 기본으로 되돌리고(이어받기 막기) 그 블록 서식을 입힌다.
 */
export function blocksToRequests(blocks: Block[], tabId: string, at: number): unknown[] {
  const req: unknown[] = [];
  const range = (s: number, e: number) => ({ startIndex: s, endIndex: e, tabId });
  const reset = (s: number, e: number) => {
    req.push({ updateParagraphStyle: { range: range(s, e), paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, fields: PARA_FIELDS } });
    req.push({ deleteParagraphBullets: { range: range(s, e) } });
    req.push({ updateTextStyle: { range: range(s, e), textStyle: {}, fields: TEXT_FIELDS } });
  };
  /**
   * 한 문단 이상(글들 + 줄바꿈)을 넣고 되돌린 뒤 문단 서식 → 조각 서식 차례로 입힌다. 문단마다 [시작, 끝).
   * 문단 서식(namedStyleType)을 글자 서식보다 먼저 — 뒤에 입히면 글자 서식이 지워진다(2026-10-27 실제 문서에서 확인).
   */
  const insertParas = (paras: Inline[], style?: { named: string; o: ParaOpts }): [number, number][] => {
    const texts = paras.map(inlineText);
    const all = texts.map((t) => `${t}\n`).join("");
    req.push({ insertText: { location: { index: at, tabId }, text: all } });
    reset(at, at + all.length);
    if (style) paraStyle(at, at + all.length, style.named, style.o);
    const spans: [number, number][] = [];
    let pos = at;
    paras.forEach((p, i) => {
      let q = pos;
      for (const s of spansOf(p)) {
        const len = flat(s.text).length;
        const st = spanStyle(s);
        if (st && len) req.push({ updateTextStyle: { range: range(q, q + len), ...st } });
        q += len;
      }
      spans.push([pos, pos + texts[i]!.length + 1]);
      pos += texts[i]!.length + 1;
    });
    return spans;
  };
  const paraStyle = (s: number, e: number, named: string, o: ParaOpts) => {
    const ps: Record<string, unknown> = { namedStyleType: named };
    const f = ["namedStyleType"];
    if (o.align) (ps.alignment = ALIGN[o.align]), f.push("alignment");
    if (o.spaceAbove !== undefined) (ps.spaceAbove = pt(o.spaceAbove)), f.push("spaceAbove");
    if (o.spaceBelow !== undefined) (ps.spaceBelow = pt(o.spaceBelow)), f.push("spaceBelow");
    if (o.lineSpacing !== undefined) (ps.lineSpacing = o.lineSpacing), f.push("lineSpacing");
    req.push({ updateParagraphStyle: { range: range(s, e), paragraphStyle: ps, fields: f.join(",") } });
  };

  for (const b of [...blocks].reverse()) {
    switch (b.type) {
      case "title":
      case "subtitle":
      case "heading":
      case "paragraph": {
        const named = b.type === "title" ? "TITLE" : b.type === "subtitle" ? "SUBTITLE" : b.type === "heading" ? `HEADING_${b.level}` : "NORMAL_TEXT";
        insertParas([b.text], { named, o: b });
        break;
      }
      case "bullets": {
        const spans = insertParas(b.items);
        req.push({ createParagraphBullets: { range: range(spans[0]![0], spans.at(-1)![1]), bulletPreset: b.ordered ? "NUMBERED_DECIMAL_ALPHA_ROMAN" : "BULLET_DISC_CIRCLE_SQUARE" } });
        break;
      }
      case "divider": {
        req.push({ insertText: { location: { index: at, tabId }, text: "\n" } });
        reset(at, at + 1);
        req.push({
          updateParagraphStyle: {
            range: range(at, at + 1),
            paragraphStyle: { borderBottom: { color: rgb(b.color ?? "#d0d0d8"), width: pt(1), padding: pt(1), dashStyle: "SOLID" }, spaceBelow: pt(6) },
            fields: "borderBottom,spaceBelow",
          },
        });
        break;
      }
      case "table": {
        const R = b.rows.length;
        const C = Math.max(...b.rows.map((r) => r.length));
        // insertTable 은 표 앞에 줄바꿈 하나를 넣는다 → at 은 그 빈 문단, 표는 at+1 에서 시작
        req.push({ insertTable: { rows: R, columns: C, location: { index: at, tabId } } });
        reset(at, at + 1);
        const tableStart = at + 1;
        // 칸 글은 뒤 칸부터(앞 칸 위치가 흔들리지 않게)
        for (let r = R - 1; r >= 0; r--) {
          for (let c = C - 1; c >= 0; c--) {
            const cell = b.rows[r]![c] ?? "";
            const text = inlineText(cell);
            const i = tableCellIndex(tableStart, C, r, c);
            if (text) req.push({ insertText: { location: { index: i, tabId }, text } });
            // 칸 문단은 표를 넣은 자리 문단(뒤 블록의 제목 등)의 서식을 이어받는다 — 칸마다 되돌린다(실제 문서에서 본문 칸이 굵게 나왔다)
            reset(i, i + text.length + 1);
            let q = i;
            for (const s of spansOf(cell)) {
              const len = flat(s.text).length;
              const head = b.header && r === 0;
              const st = spanStyle({ ...s, ...(head ? { bold: true, ...(b.headerTextColor ? { color: b.headerTextColor } : {}) } : {}) });
              if (st && len) req.push({ updateTextStyle: { range: range(q, q + len), ...st } });
              q += len;
            }
          }
        }
        if (b.header || b.headerColor) {
          req.push({
            updateTableCellStyle: {
              tableRange: { tableCellLocation: { tableStartLocation: { index: tableStart, tabId }, rowIndex: 0, columnIndex: 0 }, rowSpan: 1, columnSpan: C },
              tableCellStyle: { backgroundColor: rgb(b.headerColor ?? "#eef0ff") },
              fields: "backgroundColor",
            },
          });
          req.push({ pinTableHeaderRows: { tableStartLocation: { index: tableStart, tabId }, pinnedHeaderRowsCount: 1 } });
        }
        break;
      }
    }
  }
  return req;
}

/**
 * 새로 넣은 빈 표(행 R × 열 C, 표 시작 tableStart)에서 (r, c) 칸 첫 문단 자리.
 * 표 시작 1 · 줄마다 시작 1 · 칸마다 시작 1 + 빈 문단 줄바꿈 1 → 칸 글 자리 = 표 시작 + 1(줄) + 1(칸) + r·(1 + 2C) + 2c + 1
 */
export const tableCellIndex = (tableStart: number, C: number, r: number, c: number) => tableStart + 3 + r * (1 + 2 * C) + 2 * c;

/** 탭 내용 바꾸기: 지금 본문을 지우고(마지막 줄바꿈은 남는다) 처음부터 넣는다 */
export function replaceTabRequests(tab: Tab, blocks: Block[]): unknown[] {
  const tabId = tab.tabProperties.tabId;
  const end = tabEnd(tab);
  const req: unknown[] = [];
  if (end > 1) req.push({ deleteContentRange: { range: { startIndex: 1, endIndex: end, tabId } } });
  // 남은 빈 문단이 지운 글의 서식(제목 등)을 갖고 있지 않게
  req.push({ updateParagraphStyle: { range: { startIndex: 1, endIndex: 2, tabId }, paragraphStyle: { namedStyleType: "NORMAL_TEXT" }, fields: PARA_FIELDS } });
  req.push({ deleteParagraphBullets: { range: { startIndex: 1, endIndex: 2, tabId } } });
  return [...req, ...blocksToRequests(blocks, tabId, 1)];
}

// ── 마크다운 비슷한 글 → 블록 ──
// # 제목1 · ## 제목2 · ### 제목3 · #! 문서 제목 · #? 부제 · - / * 글머리 · 1. 번호 · --- 구분선 · | 표 | (둘째 줄이 |---| 면 머리줄)
// 글 안: **굵게** · *기울임* · ~~취소선~~ · [글](https://…) · `글꼴 고정`. 빈 줄은 문단 나눔.

export function markdownToBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n?/g, "\n").split("\n");
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push({ type: "paragraph", text: inlineMd(para.join(" ")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    const t = l.trim();
    if (!t) {
      flush();
      continue;
    }
    let m: RegExpExecArray | null;
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      flush();
      out.push({ type: "divider" });
    } else if ((m = /^#!\s+(.*)$/.exec(t))) {
      flush();
      out.push({ type: "title", text: inlineMd(m[1]!) });
    } else if ((m = /^#\?\s+(.*)$/.exec(t))) {
      flush();
      out.push({ type: "subtitle", text: inlineMd(m[1]!) });
    } else if ((m = /^(#{1,4})\s+(.*)$/.exec(t))) {
      flush();
      out.push({ type: "heading", level: m[1]!.length as 1 | 2 | 3 | 4, text: inlineMd(m[2]!) });
    } else if (/^([-*+]|\d+[.)])\s+/.test(t)) {
      flush();
      const ordered = /^\d/.test(t);
      const items: Inline[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/).test(lines[i]!)) {
        items.push(inlineMd(lines[i]!.trim().replace(/^([-*+]|\d+[.)])\s+/, "")));
        i++;
      }
      i--;
      out.push({ type: "bullets", items, ordered });
    } else if (t.startsWith("|")) {
      flush();
      const rows: string[][] = [];
      let header = false;
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const cells = splitRow(lines[i]!.trim());
        if (rows.length === 1 && cells.every((c) => /^:?-{2,}:?$/.test(c))) header = true;
        else rows.push(cells);
        i++;
      }
      i--;
      out.push({ type: "table", rows: rows.map((r) => r.map(inlineMd)), header });
    } else para.push(t);
  }
  flush();
  return out;
}

function splitRow(l: string): string[] {
  const body = l.replace(/^\|/, "").replace(/\|$/, "");
  return body.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
}

/** **굵게** *기울임* ~~취소선~~ [글](url) `고정폭` → 조각들. 서식이 없으면 글 그대로 */
export function inlineMd(s: string): Inline {
  const spans: Span[] = [];
  const re = /\*\*(.+?)\*\*|~~(.+?)~~|\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)|`([^`]+)`|\*(.+?)\*/g;
  let last = 0;
  for (let m; (m = re.exec(s)); ) {
    if (m.index > last) spans.push({ text: s.slice(last, m.index) });
    if (m[1] !== undefined) spans.push({ text: m[1], bold: true });
    else if (m[2] !== undefined) spans.push({ text: m[2], strike: true });
    else if (m[3] !== undefined) spans.push({ text: m[3], link: m[4]! });
    else if (m[5] !== undefined) spans.push({ text: m[5], font: "Roboto Mono" });
    else spans.push({ text: m[6]!, italic: true });
    last = m.index + m[0].length;
  }
  if (last < s.length) spans.push({ text: s.slice(last) });
  return spans.length === 1 && Object.keys(spans[0]!).length === 1 ? spans[0]!.text : spans;
}

type BlockKind = "heading" | "paragraph" | "bullets" | "ordered" | "table" | "divider";
const BLOCK_LABEL: Record<BlockKind, () => string> = {
  heading: () => tr("connectors.blockHeading"),
  paragraph: () => tr("connectors.blockParagraph"),
  bullets: () => tr("connectors.blockBullets"),
  ordered: () => tr("connectors.blockOrdered"),
  table: () => tr("connectors.blockTable"),
  divider: () => tr("connectors.blockDivider"),
};

/** 카드에 보일 블록 요약: "제목 2 · 문단 5 · 글머리 3(12줄) · 표 1(4×3) · 구분선 1" + 앞 글 */
export function describeBlocks(blocks: Block[]): string {
  const n: Partial<Record<BlockKind, number>> = {};
  let bulletLines = 0;
  const tables: string[] = [];
  for (const b of blocks) {
    const k: BlockKind = b.type === "title" || b.type === "subtitle" || b.type === "heading" ? "heading" : b.type === "paragraph" ? "paragraph" : b.type === "bullets" ? (b.ordered ? "ordered" : "bullets") : b.type === "table" ? "table" : "divider";
    n[k] = (n[k] ?? 0) + 1;
    if (b.type === "bullets") bulletLines += b.items.length;
    if (b.type === "table") tables.push(`${b.rows.length}×${Math.max(...b.rows.map((r) => r.length))}`);
  }
  const parts = (Object.entries(n) as [BlockKind, number][]).map(([k, v]) => {
    const label = BLOCK_LABEL[k]();
    if (k === "table") return `${label} ${v}(${tables.join(", ")})`;
    return (k === "bullets" || k === "ordered") && bulletLines ? `${label} ${v}(${tr("connectors.blockLines", { count: bulletLines })})` : `${label} ${v}`;
  });
  return parts.join(" · ");
}

/** 카드 본문용 미리보기(블록을 다시 마크다운 비슷하게) */
export function previewBlocks(blocks: Block[]): string {
  return blocks
    .map((b) => {
      if (b.type === "title") return `${tr("connectors.blockPreviewTitle")} ${inlineText(b.text)}`;
      if (b.type === "subtitle") return `${tr("connectors.blockPreviewSubtitle")} ${inlineText(b.text)}`;
      if (b.type === "heading") return `${"#".repeat(b.level)} ${inlineText(b.text)}`;
      if (b.type === "paragraph") return inlineText(b.text);
      if (b.type === "bullets") return b.items.map((x, i) => `${b.ordered ? `${i + 1}.` : "-"} ${inlineText(x)}`).join("\n");
      if (b.type === "table") return b.rows.map((r) => `| ${r.map(inlineText).join(" | ")} |`).join("\n");
      return "---";
    })
    .join("\n\n");
}
