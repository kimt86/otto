// 문서 탭(3차 D) 순수 함수: 목록 묶기, NOTES·CURRENT·worklog 칸 읽기, 근거 경로 링크, 마크다운 그림·링크 주소 바꾸기, 코드 언어.
// 규칙: research/2026-10-26-cc-진행표시/원문-지시문.md 6.1·6.3절, 계획.md 「3차 D」. 머리글 견주기·칸 나누기는 shared cc-docs.ts 와 같은 함수.
import {
  DOC_RAW_MAX,
  docExt,
  docPathShape,
  docRawType,
  fenceMask,
  headingIs,
  isImageExt,
  mdSections,
  researchFolderOf,
  SECTION_NAMES,
  type DocItem,
} from "@otto/shared/cc-docs";

export const baseOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);
/** 목록에 보일 이름: 마크다운 첫 머리글, 없으면 파일 이름 */
export const docLabel = (it: Pick<DocItem, "path" | "title">) => it.title ?? baseOf(it.path);

export interface ResearchFolder {
  /** research/<폴더> */
  path: string;
  name: string;
  date: string | null;
  items: DocItem[];
}
export interface DocGroups {
  /** 상태·노트·규칙(CURRENT → NOTES → CLAUDE) */
  main: DocItem[];
  worklog: DocItem[];
  research: ResearchFolder[];
  /** 기타(HANDOFF·README) */
  other: DocItem[];
}

const MAIN_ORDER = ["CURRENT.md", "NOTES.md", "CLAUDE.md"];

/** worklog 틀(worklog/TEMPLATE.md)은 보고가 아니라 목록·찾기에서 뺀다(A안 범위 3) */
export const isWorklogTemplate = (p: string) => /^worklog\/TEMPLATE\.md$/i.test(p);

/** 목록 → 묶음(목록 순서를 지킨다 — relay 가 정한 순서) */
export function groupDocs(items: readonly DocItem[]): DocGroups {
  const g: DocGroups = { main: [], worklog: [], research: [], other: [] };
  const folders = new Map<string, ResearchFolder>();
  for (const it of items) {
    if (it.kind === "worklog") {
      if (!isWorklogTemplate(it.path)) g.worklog.push(it);
    } else if (it.kind === "research") {
      const f = researchFolderOf(it.path);
      if (!f) continue;
      let fo = folders.get(f);
      if (!fo) {
        fo = { path: f, name: baseOf(f), date: it.date && baseOf(f).includes(it.date) ? it.date : dateIn(baseOf(f)), items: [] };
        folders.set(f, fo);
        g.research.push(fo);
      }
      fo.items.push(it);
    } else if (it.kind === "other") g.other.push(it);
    else g.main.push(it);
  }
  g.main.sort((a, b) => MAIN_ORDER.indexOf(a.path) - MAIN_ORDER.indexOf(b.path));
  return g;
}
const dateIn = (s: string) => /\d{4}-\d{2}-\d{2}/.exec(s)?.[0] ?? null;

// ── 사이드바 트리(A안: research/2026-10-26-문서탭-ux/계획.md 범위 1~6) ──

/** worklog 묶음에 처음 보이는 수(나머지는 「모두 보기」) */
export const WORKLOG_RECENT = 7;
/** 찾기 결과로 그리는 최대 행 수(넘으면 「더 좁혀 찾기」 안내) */
export const FIND_MAX = 200;

/** YYYY-MM-DD → MM-DD */
export const shortDate = (d: string | null) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d.slice(5) : null);

/** worklog 한 줄: 「MM-DD 제목」. 제목 끝의 날짜(「(2026-10-26)」 「— 2026-10-26」 등)는 지운다. 제목이 없으면 파일 이름에서 앞 날짜·확장자를 뗀다 */
export function worklogRow(it: Pick<DocItem, "path" | "title" | "date">): { date: string | null; name: string } {
  const base = baseOf(it.path);
  const date = it.date ?? dateIn(base);
  const strip = (s: string) =>
    s
      .replace(/\s*[(（[]\s*\d{4}-\d{2}-\d{2}\s*[)）\]]\s*$/, "")
      .replace(/\s*[—–\-·,:]?\s*\d{4}-\d{2}-\d{2}\s*$/, "")
      .trim();
  const fromName = base.replace(/\.[^.]+$/, "").replace(/^\d{4}-\d{2}-\d{2}[-_ ]?/, "");
  const name = (it.title ? strip(it.title) : "") || fromName || base;
  return { date: shortDate(date), name };
}

/** research 폴더를 펴면: 바로 아래 파일(이름 순)과 하위 폴더 요약(폴더 수·그 안 파일 수) */
export function folderParts(f: ResearchFolder): { files: DocItem[]; dirs: number; deepFiles: number; deep: DocItem[] } {
  const prefix = `${f.path}/`;
  const files: DocItem[] = [];
  const deep: DocItem[] = [];
  const dirs = new Set<string>();
  for (const it of f.items) {
    const rel = it.path.slice(prefix.length);
    const cut = rel.indexOf("/");
    if (cut < 0) files.push(it);
    else {
      deep.push(it);
      dirs.add(rel.slice(0, cut));
    }
  }
  // 보이는 글(파일 이름)과 같은 기준(코드 포인트 순 — relay 와 같음)
  files.sort((a, b) => cmp(baseOf(a.path), baseOf(b.path)));
  return { files, dirs: dirs.size, deepFiles: deep.length, deep };
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** 트리 한 행. key 는 DOM data-key·roving tabindex 에 쓴다 */
export type TreeNode =
  | { t: "doc"; key: string; level: 1 | 2; item: DocItem; parent: string | null; deep?: boolean }
  | { t: "folder"; key: string; level: 1; folder: ResearchFolder; open: boolean; children: TreeNode[] }
  | { t: "more"; key: string; level: 1; hidden: number; open: boolean }
  | { t: "sub"; key: string; level: 2; parent: string; dirs: number; files: number };
export interface TreeSection {
  id: "main" | "worklog" | "research" | "other" | "find";
  /** 묶음 머리(원문 6.3 묶음 이름) */
  title: string;
  count: number | null;
  nodes: TreeNode[];
}
export const MORE_KEY = "more:worklog";
export const subKey = (folder: string) => `sub:${folder}`;

/** 묶음 → 트리. open: 편 폴더, wlAll: worklog 「모두 보기」. 고른 문서가 하위 폴더 안이면 그 폴더 목록에 그 행만 더한다(늘 보이게) */
export function buildTree(g: DocGroups, o: { open: ReadonlySet<string>; wlAll: boolean; selected: string }): TreeSection[] {
  const out: TreeSection[] = [];
  const doc = (item: DocItem, level: 1 | 2 = 1, parent: string | null = null, deep = false): TreeNode => ({ t: "doc", key: item.path, level, item, parent, ...(deep ? { deep } : {}) });
  if (g.main.length) out.push({ id: "main", title: "상태·노트·규칙", count: null, nodes: g.main.map((i) => doc(i)) });
  if (g.worklog.length) {
    const many = g.worklog.length > WORKLOG_RECENT;
    const shown = many && !o.wlAll ? g.worklog.slice(0, WORKLOG_RECENT) : g.worklog;
    const nodes = shown.map((i) => doc(i));
    if (many) nodes.push({ t: "more", key: MORE_KEY, level: 1, hidden: g.worklog.length - WORKLOG_RECENT, open: o.wlAll });
    out.push({ id: "worklog", title: "worklog", count: g.worklog.length, nodes });
  }
  if (g.research.length)
    out.push({
      id: "research",
      title: "research",
      count: g.research.length,
      nodes: g.research.map((f) => {
        const open = o.open.has(f.path);
        const children: TreeNode[] = [];
        if (open) {
          const p = folderParts(f);
          for (const it of p.files) children.push(doc(it, 2, f.path));
          const sel = p.deep.find((i) => i.path === o.selected);
          if (sel) children.push(doc(sel, 2, f.path, true));
          if (p.dirs) children.push({ t: "sub", key: subKey(f.path), level: 2, parent: f.path, dirs: p.dirs, files: p.deepFiles });
        }
        return { t: "folder", key: f.path, level: 1, folder: f, open, children };
      }),
    });
  if (g.other.length) out.push({ id: "other", title: "기타", count: null, nodes: g.other.map((i) => doc(i)) });
  return out;
}

/** 트리를 위에서 아래로 편 key 들(roving tabindex 기본값용) */
export function treeKeys(sections: readonly TreeSection[]): string[] {
  const out: string[] = [];
  const walk = (ns: readonly TreeNode[]) => {
    for (const n of ns) {
      out.push(n.key);
      if (n.t === "folder") walk(n.children);
    }
  };
  for (const s of sections) walk(s.nodes);
  return out;
}

/** 고른 문서를 보이게 하려면: 펴야 할 research 폴더(그 폴더 안 파일이거나 폴더 자체), worklog 「모두 보기」가 필요한가 */
export function revealNeeds(g: DocGroups, selected: string): { folder: string | null; wlAll: boolean } {
  if (!selected) return { folder: null, wlAll: false };
  const folder = researchFolderOf(selected);
  const wi = g.worklog.findIndex((i) => i.path === selected);
  return { folder: folder && g.research.some((f) => f.path === folder) ? folder : null, wlAll: wi >= WORKLOG_RECENT };
}

/** 찾기: 낱말(띄어쓰기로 나눔)이 모두 경로나 제목에 든 문서. 파일 이름에 든 것 → 제목 → 경로 순, 같으면 최근 것 먼저. 878개 전체에서 거른다 */
export function findDocs(items: readonly DocItem[], q: string): DocItem[] {
  const words = q.normalize("NFC").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { it: DocItem; s: number }[] = [];
  for (const it of items) {
    if (isWorklogTemplate(it.path)) continue;
    const path = it.path.normalize("NFC").toLowerCase();
    const title = (it.title ?? "").normalize("NFC").toLowerCase();
    if (!words.every((w) => path.includes(w) || title.includes(w))) continue;
    const base = baseOf(path);
    const s = words.every((w) => base.includes(w)) ? 0 : words.every((w) => base.includes(w) || title.includes(w)) ? 1 : 2;
    scored.push({ it, s });
  }
  return scored.sort((a, b) => a.s - b.s || cmp(b.it.mtime, a.it.mtime) || cmp(a.it.path, b.it.path)).map((x) => x.it);
}

/** 트리 키보드(WAI-ARIA tree): ↑↓ Home End 로 옮기고, → 는 접힌 것을 펴거나 첫 자식으로, ← 는 편 것을 접거나 부모로. Enter 는 링크가 스스로 연다 */
export interface TreeKeyRow {
  key: string;
  level: number;
  /** 펴고 접는 행이면 true/false, 아니면 null */
  expanded: boolean | null;
  parent: string | null;
}
export function treeKey(rows: readonly TreeKeyRow[], cur: number, key: string): { focus?: number; toggle?: string } | null {
  if (!rows.length) return null;
  const at = Math.max(0, Math.min(cur, rows.length - 1));
  const r = rows[at]!;
  switch (key) {
    case "ArrowDown":
      return { focus: Math.min(rows.length - 1, cur < 0 ? 0 : at + 1) };
    case "ArrowUp":
      return { focus: cur < 0 ? 0 : Math.max(0, at - 1) };
    case "Home":
      return { focus: 0 };
    case "End":
      return { focus: rows.length - 1 };
    case "ArrowRight":
      if (r.expanded === false) return { toggle: r.key };
      if (r.expanded === true && rows[at + 1] && rows[at + 1]!.level > r.level) return { focus: at + 1 };
      return {};
    case "ArrowLeft":
      if (r.expanded === true) return { toggle: r.key };
      if (r.parent) {
        const p = rows.findIndex((x) => x.key === r.parent);
        if (p >= 0) return { focus: p };
      }
      return {};
    default:
      return null;
  }
}

// ── 보기 머리(범위 7) ──

/** 경로 조각: 누르면 갈 곳(target). 맨 위 묶음(worklog·research)은 목록의 그 묶음, research 폴더·그 아래 폴더는 폴더 보기, 마지막은 지금 문서(null) */
export interface Crumb {
  label: string;
  /** 문서 탭 경로(폴더 보기 등). null 이면 지금 자리 */
  target: string | null;
  /** 맨 위 묶음이면 목록의 그 묶음으로 */
  group: "worklog" | "research" | null;
}
export function crumbsOf(path: string): Crumb[] {
  const parts = path.split("/").filter(Boolean);
  return parts.map((label, i) => {
    if (i === parts.length - 1) return { label, target: null, group: null };
    if (i === 0 && (label === "worklog" || label === "research")) return { label, target: "", group: label };
    // research/<폴더>/<하위…>: 하위 폴더 보기가 따로 없어 그 research 폴더 보기로
    return { label, target: researchFolderOf(parts.slice(0, i + 1).join("/")) ?? parts.slice(0, i + 1).join("/"), group: null };
  });
}

/** 같은 폴더 안 이전·다음 파일(목록에 보이는 순서). worklog 는 목록 순(최근 먼저), research 는 폴더 바로 아래 파일 이름 순(하위 폴더 파일이면 폴더 보기 순) */
export function siblingsOf(g: DocGroups, path: string): { prev: DocItem | null; next: DocItem | null } {
  let list: readonly DocItem[] = [];
  if (path.startsWith("worklog/")) list = g.worklog;
  else {
    const f = g.research.find((x) => x.path === researchFolderOf(path));
    if (f && f.path !== path) {
      const p = folderParts(f);
      list = p.files.some((i) => i.path === path) ? p.files : f.items;
    }
  }
  const i = list.findIndex((x) => x.path === path);
  if (i < 0) return { prev: null, next: null };
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null };
}

/** 브라우저 탭 이름: 「<파일 이름> · 문서」(App 이 「 · OTTO」를 붙인다). 고른 문서가 없으면 「문서」 */
export const docTabTitle = (path: string | undefined) => (path ? `${baseOf(path.replace(/\/+$/, ""))} · 파일` : "파일");

/** 본문 첫 `# 머리글`이 보기 머리 제목과 같으면 뺀 글(worklog 보기에서 제목이 두 번 보이지 않게). 코드 블록 안은 보지 않는다 */
export function withoutTitle(text: string, title: string | null): string {
  if (!title) return text;
  const ls = text.split("\n");
  const mask = fenceMask(ls);
  const norm = (s: string) => s.replace(/\s+/g, " ").trim();
  for (let i = 0; i < ls.length; i++) {
    if (mask[i]) continue;
    const l = ls[i]!;
    if (!l.trim()) continue;
    const m = /^ {0,3}#[ \t]+(.*?)[ \t#]*$/.exec(l);
    if (m && norm(m[1]!) === norm(title)) return [...ls.slice(0, i), ...ls.slice(i + 1)].join("\n");
    // 첫 글 줄이 머리글이 아니면 그대로(주석·빈 줄은 건너뜀)
    if (!/^<!--.*-->$/.test(l.trim())) return text;
  }
  return text;
}

/** 내려받기 버튼을 보일 형식인가(svg·html·모르는 형식은 아님) */
export const canDownload = (it: Pick<DocItem, "path" | "size">) => docRawType(it.path) !== null && it.size <= DOC_RAW_MAX;
/** 20MB 를 넘어 받을 수 없는가 */
export const tooBig = (it: Pick<DocItem, "size">) => it.size > DOC_RAW_MAX;

/** 크기 글(바이트 → KB·MB) */
export function sizeText(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${Math.round(n / 102.4) / 10}KB`;
  return `${Math.round(n / 1024 / 102.4) / 10}MB`;
}

// ── NOTES ──

export type NoteKey = "decisions" | "baselines" | "traps";
export interface NoteEntry {
  date: string | null;
  text: string;
  /** 근거(— 뒤). 없으면 null */
  evidence: string | null;
}
export interface NoteSection {
  key: NoteKey;
  title: string;
  entries: NoteEntry[];
}
export interface NotesDoc {
  /** 칸 앞 글(머리말) */
  intro: string;
  sections: NoteSection[];
  /** 전체 줄 수(끝 빈 줄 빼고) */
  lines: number;
}
export const NOTES_LINE_LIMIT = 100;

/** 글의 줄 수(끝의 빈 줄은 세지 않는다) */
export function lineCount(text: string): number {
  const ls = text.replace(/\r/g, "").split("\n");
  while (ls.length && ls[ls.length - 1]!.trim() === "") ls.pop();
  return ls.length;
}

const ENTRY_RE = /^[-*+]\s+(?:\[(\d{4}-\d{2}-\d{2})\]\s*)?(.*)$/;

/** NOTES.md → 결정·기준값·함정 칸. 맞는 칸이 하나도 없으면 null(일반 마크다운으로) */
export function parseNotes(text: string): NotesDoc | null {
  const secs = mdSections(text);
  const out: NoteSection[] = [];
  for (const s of secs) {
    if (s.level < 2) continue;
    const key: NoteKey | null = headingIs(s.title, ...SECTION_NAMES.notes.decisions)
      ? "decisions"
      : headingIs(s.title, ...SECTION_NAMES.notes.baselines)
        ? "baselines"
        : headingIs(s.title, ...SECTION_NAMES.notes.traps)
          ? "traps"
          : null;
    if (!key) continue;
    const entries: NoteEntry[] = [];
    const mask = fenceMask(s.lines);
    s.lines.forEach((l, i) => {
      if (mask[i]) return;
      const m = ENTRY_RE.exec(l);
      if (!m) {
        // 들여 쓴 이어지는 줄은 앞 항목에 붙인다
        const last = entries[entries.length - 1];
        if (last && /^\s+\S/.test(l)) last.text = `${last.text} ${l.trim()}`;
        return;
      }
      const body = m[2]!.trim();
      const cut = body.lastIndexOf(" — ");
      entries.push({ date: m[1] ?? null, text: cut > 0 ? body.slice(0, cut).trim() : body, evidence: cut > 0 ? body.slice(cut + 3).trim() || null : null });
    });
    out.push({ key, title: s.title, entries });
  }
  if (!out.length) return null;
  const intro = secs[0]!.level === 0 ? secs[0]!.lines.join("\n").trim() : "";
  return { intro, sections: out, lines: lineCount(text) };
}

/** 근거 글 조각: target 이 있으면 문서 탭에서 열 경로(research 폴더면 폴더) */
export interface EvidencePart {
  text: string;
  target: string | null;
}

/** 근거 글 → 조각들. 경로처럼 생긴 것(문서 범위 안 파일, research 폴더)만 링크 */
export function evidenceParts(evidence: string): EvidencePart[] {
  const out: EvidencePart[] = [];
  for (const tok of evidence.split(/(\s+)/)) {
    if (!tok) continue;
    if (/^\s+$/.test(tok)) {
      out.push({ text: tok, target: null });
      continue;
    }
    // 끝의 문장 부호는 떼어 둔다
    const m = /^(.*?)([),.;:]*)$/.exec(tok)!;
    const core = m[1]!;
    const target = evidenceTarget(core);
    if (target) {
      out.push({ text: core, target });
      if (m[2]) out.push({ text: m[2], target: null });
    } else out.push({ text: tok, target: null });
  }
  // 이웃한 글 조각은 합친다
  return out.reduce<EvidencePart[]>((acc, p) => {
    const last = acc[acc.length - 1];
    if (last && !last.target && !p.target) last.text += p.text;
    else acc.push({ ...p });
    return acc;
  }, []);
}

/** 근거 경로 하나 → 열 문서 경로(#앵커는 뗀다) */
export function evidenceTarget(raw: string): string | null {
  let p = raw.replace(/^`|`$/g, "").replace(/^\.\//, "");
  const hash = p.indexOf("#");
  if (hash >= 0) p = p.slice(0, hash);
  p = p.replace(/\/+$/, "");
  if (!p) return null;
  if (docPathShape(p).ok) return p;
  const parts = p.split("/");
  if (parts[0] === "research" && parts.length === 2 && researchFolderOf(p) === p) return p;
  // research/<폴더>/<4단계 넘음> 등은 그 폴더로
  if (parts[0] === "research" && parts.length > 2) return researchFolderOf(p);
  return null;
}

/** 칸 안 찾기: 글·근거·날짜에 q 가 들어 있는 항목 */
export function filterNotes(sections: readonly NoteSection[], q: string): NoteSection[] {
  const t = q.trim().toLowerCase();
  if (!t) return sections.map((s) => ({ ...s }));
  return sections.map((s) => ({ ...s, entries: s.entries.filter((e) => `${e.date ?? ""} ${e.text} ${e.evidence ?? ""}`.toLowerCase().includes(t)) }));
}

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

// ── worklog ──

export interface WorklogDoc {
  /** 「한 줄 답」 몸통(마크다운). 없으면 null */
  oneLine: string | null;
  /** 바로가기(끝내는 기준·알아낸 것) — id 는 머리글 id(headingId) */
  toc: { id: string; title: string }[];
  /** 「사용자 결정이 필요한 것」 칸이 있고 비어 있지 않음 */
  decision: { title: string; count: number } | null;
}

/** 머리글 id(문서 안 바로가기). 같은 글이면 같은 id */
export const headingId = (title: string) => `doc-h-${title.replace(/[\s\p{P}\p{S}]+/gu, "-").replace(/^-|-$/g, "").toLowerCase()}`;

export function parseWorklog(text: string): WorklogDoc {
  const secs = mdSections(text);
  const one = secs.find((s) => s.level >= 2 && headingIs(s.title, ...SECTION_NAMES.oneLine));
  const toc: WorklogDoc["toc"] = [];
  for (const want of [SECTION_NAMES.criteria, SECTION_NAMES.found]) {
    const s = secs.find((x) => x.level >= 2 && headingIs(x.title, ...want));
    if (s) toc.push({ id: headingId(s.title), title: s.title });
  }
  const dec = secs.find((s) => s.level >= 2 && headingIs(s.title, ...SECTION_NAMES.userDecision));
  const oneBody = one ? one.lines.join("\n").replace(/<!--[\s\S]*?-->/g, "").trim() : "";
  return { oneLine: oneBody || null, toc, decision: dec ? { title: dec.title, count: itemCount(dec.lines) } : null };
}

/** 「한 줄 답」 칸을 뺀 글(위 상자에 따로 보이므로) */
export function withoutOneLine(text: string): string {
  const ls = text.split("\n");
  const mask = fenceMask(ls);
  let start = -1;
  let level = 0;
  for (let i = 0; i < ls.length; i++) {
    if (mask[i]) continue;
    const m = /^ {0,3}(#{2,6})[ \t]+(.*?)[ \t#]*$/.exec(ls[i]!);
    if (!m) continue;
    if (start < 0 && headingIs(m[2]!, ...SECTION_NAMES.oneLine)) {
      start = i;
      level = m[1]!.length;
    } else if (start >= 0 && m[1]!.length <= level) return [...ls.slice(0, start), ...ls.slice(i)].join("\n");
  }
  return start >= 0 ? ls.slice(0, start).join("\n") : text;
}

// ── 주소 바꾸기 ──

/** 문서 안 상대 주소 → 레포 기준 경로. 레포 밖으로 넘치거나 주소 꼴(http:·data:·//·/)이면 null */
export function resolveRelative(src: string, docPath: string): string | null {
  const s = src.trim();
  if (!s || /^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith("//") || s.startsWith("/") || s.startsWith("#") || s.includes("\\")) return null;
  let rel = s.split("#")[0]!.split("?")[0]!;
  try {
    rel = decodeURI(rel);
  } catch {
    return null;
  }
  const base = docPath.includes("/") ? docPath.slice(0, docPath.lastIndexOf("/")).split("/") : [];
  const out = [...base];
  for (const seg of rel.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(seg);
  }
  return out.length ? out.join("/") : null;
}

/** 마크다운 그림 주소 → 원본으로 받을 수 있는 레포 경로(그림 형식만). 아니면 null(링크로만 보인다) */
export function imageTarget(src: string, docPath: string): string | null {
  const p = resolveRelative(src, docPath);
  return p && docPathShape(p).ok && isImageExt(p) ? p : null;
}

/** 마크다운 링크 → 문서 탭 안 경로(범위 안 문서·research 폴더). 아니면 null */
export function linkTarget(href: string, docPath: string): string | null {
  const p = resolveRelative(href, docPath);
  if (!p) return null;
  return docPathShape(p).ok ? p : evidenceTarget(p);
}

/** 바깥 링크로 열어도 되는 주소(http·https·mailto 만) */
export const isExternal = (href: string) => /^(https?:|mailto:)/i.test(href.trim());

/** 코드 블록 언어(확장자로) */
export function langOf(path: string): string {
  const e = docExt(path);
  const map: Record<string, string> = { ts: "typescript", tsx: "tsx", mts: "typescript", js: "javascript", mjs: "javascript", cjs: "javascript", py: "python", sh: "bash", zsh: "bash", yml: "yaml", md: "markdown", jsonl: "json", rs: "rust", kt: "kotlin", rb: "ruby", txt: "text", log: "text" };
  return map[e] ?? (e || "text");
}

// ── 파일 탭 편집(11-12 「편집할 수 있는 파일 형식은 편집 가능하게」) ──
// 편집 칸(textarea)은 줄바꿈을 LF 로 바꾼다 — 원래 파일의 줄바꿈이 모두 CRLF 면 저장 글도 CRLF 로 되돌린다(섞인 파일은 LF 로).

/** 편집 단추를 보이나: core 가 writable(relay 가 쓰기를 앎)을 주고, 잘리지 않은 글 전체(sha256)일 때만 */
export const canEditFile = (f: { writable?: boolean; truncated?: boolean; sha256?: string }) => !!f.writable && !f.truncated && !!f.sha256;

/** 원래 글의 줄바꿈: 모든 줄바꿈이 CRLF 일 때만 CRLF */
export function eolOf(text: string): "\r\n" | "\n" {
  const lf = text.split("\n").length - 1;
  const crlf = text.split("\r\n").length - 1;
  return crlf > 0 && crlf === lf ? "\r\n" : "\n";
}
/** 편집 칸에 넣을 글(CRLF → LF) */
export const toEditor = (text: string) => text.replace(/\r\n/g, "\n");
/** 편집 칸 글 → 저장할 글(원래가 CRLF 면 CRLF) */
export function fromEditor(draft: string, original: string): string {
  const lf = draft.replace(/\r\n/g, "\n");
  return eolOf(original) === "\r\n" ? lf.replace(/\n/g, "\r\n") : lf;
}

/**
 * 저장 안 한 편집 글: 파일마다 이 창이 살아 있는 동안 기억한다(다른 파일·탭으로 갔다 와도, 새로고침으로 보기가 다시 그려져도 이어서).
 * raw 는 불러온 원래 글(줄바꿈 판단), original 은 그 글의 편집 칸 모양(바뀌었는지 비교), base 는 불러온 때 sha256.
 */
export interface EditDraft {
  text: string;
  original: string;
  raw: string;
  base: string;
}
const drafts = new Map<string, EditDraft>();
export const draftKey = (host: string, sessionId: string, path: string) => `${host}/${sessionId}\n${path}`;
export const editDrafts = {
  get: (key: string) => drafts.get(key),
  set: (key: string, d: EditDraft) => void drafts.set(key, d),
  delete: (key: string) => void drafts.delete(key),
  /** 시험용 */
  clear: () => drafts.clear(),
};
