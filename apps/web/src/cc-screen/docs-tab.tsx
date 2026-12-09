// 세션 「문서」 지면(J1-3 — docs/design.md 「오늘호」 꼴로 새로 짬). 문서 논리(docs-model.ts·use-docs.ts)는 그대로 쓴다.
// 목차: 위에 이 저장소의 「지금」(CURRENT 요약 인용) → 묶음마다 label 머리 + 줄(제목 + mono 경로·날짜). 맨 아래 「모든 파일」 폴더 줄.
// 읽기: 위 한 줄 낱말(← 목록 · 이전 · 다음 · 고치기 · 받기) → mono 경로 → 명조 표제 → 본문(폭 640). 상자·배지·아이콘(←·찾기 밖) 없음.
// 좁은 칸(≤559px — 폰·세 칸 배치의 오른쪽 칸)은 한 장씩: 목차에서 고르면 읽기, 「← 목록」으로 돌아온다. 넓으면 목차 | 읽기 두 단(목차는 접을 수 있다).
// 고른 문서는 주소에 남는다: #/workshop/session/<호스트>/<세션>/docs/<레포 기준 경로>(nav.ts docsHash). research 폴더 경로면 그 폴더 보기.
// 키보드: 목차는 WAI-ARIA tree(↑↓ Home End → ←, roving tabindex), `/` 로 찾기 칸, Esc 로 비움.
// 폰은 세션 머리·보기 줄(lead)을 읽기 칸 맨 위에 품어 글과 함께 밀려 올라가고, 「← 목록」이 위로 나가면 한 줄 「← 목록 · 문서 이름」이 붙는다.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { DOC_RAW_MAX, isAudioExt, isImageExt, isMediaExt, isPdfExt, isVideoExt, researchFolderOf } from "@otto/shared/cc-docs";
import type { CcSession, DirEntry, DocItem } from "../api.ts";
import { docsHash } from "../nav.ts";
import { WordLink } from "../design/index.ts";
import {
  baseOf,
  buildTree,
  canDownload,
  canEditFile,
  crumbsOf,
  draftKey,
  editDrafts,
  FIND_MAX,
  findDocs,
  groupDocs,
  MORE_KEY,
  NOTES_LINE_LIMIT,
  revealNeeds,
  siblingsOf,
  sizeText,
  treeKey,
  treeKeys,
  worklogRow,
  type DocGroups,
  type TreeKeyRow,
  type TreeNode,
  type TreeSection,
} from "./docs-model.ts";
import { BackWord, BinaryNote, currentSummary, DirView, DownloadWord, FolderView, ImageView, MediaView, PdfView, Quiet, TextDoc, type DocCtx } from "./docs-views.tsx";
import { FileEditor, type Saved } from "./docs-edit.tsx";
import { cachedEntry, resetDirCache, useDir, useDocsList, useDocTails, useDocText, type DocsFail, type DocTails } from "./use-docs.ts";
import "./docs.css";

const TREE_KEY = "otto.docs.treeHidden";
/** 목차를 접어 두었나(이 브라우저 — 막혀 있으면 펼친 채) */
export function loadTreeHidden(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(TREE_KEY) === "1";
  } catch {
    return false;
  }
}
function saveTreeHidden(v: boolean): void {
  try {
    if (v) localStorage.setItem(TREE_KEY, "1");
    else localStorage.removeItem(TREE_KEY);
  } catch {
    /* 저장이 막힌 브라우저: 이 화면에서만 */
  }
}

/** 못 읽은 까닭을 한 문장으로(붉은 상자 없이) */
export function failSentence(f: DocsFail, host: string): string {
  if (f.why === "old") return `${host} 의 relay 가 옛 판이라 문서를 못 읽어요. relay 를 새 판으로 다시 띄우면 보여요.`;
  if (f.why === "offline") return `${host} 와 연결이 끊겨 문서를 못 읽어요. 다시 붙으면 보여요.`;
  if (f.why === "missing") return "이 OTTO 서버가 아직 문서 지면을 몰라요.";
  return `문서를 아직 못 읽었어요 — ${f.message}`;
}

const NO_TAILS: DocTails = { current: null, notes: null };

/** 줄 꼬리: CURRENT 「답 N」·오래됨, NOTES 「N/100」. 못 읽었으면 null */
function tailOf(it: DocItem, t: DocTails): { text: string; hot: boolean } | null {
  if (it.path === "CURRENT.md" && t.current) {
    const parts = [t.current.ask > 0 ? `답 ${t.current.ask}` : null, t.current.stale ? "오래됨" : null].filter(Boolean);
    return parts.length ? { text: parts.join(" · "), hot: t.current.ask > 0 || t.current.stale } : null;
  }
  if (it.path === "NOTES.md" && t.notes) return { text: `${t.notes.lines}/${NOTES_LINE_LIMIT}`, hot: t.notes.lines > NOTES_LINE_LIMIT };
  return null;
}

/** 묶음 이름(목차 label) */
const GROUP_LABEL: Record<TreeSection["id"], string> = { main: "기준 문서", worklog: "작업 일지", research: "조사", other: "그 밖", find: "찾은 문서" };

/** 「12.9」(오늘이면 「14:02」) */
export function whenText(iso: string, now: number): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const n = new Date(now);
  if (d.toDateString() === n.toDateString()) return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return d.getFullYear() === n.getFullYear() ? `${d.getMonth() + 1}.${d.getDate()}` : `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

/** 지면·줄에 보일 문서 이름: 잘 아는 파일은 우리말 이름, 그 밖은 문서 제목(「 — 」 뒤 덧말은 뗌), 없으면 파일 이름 */
export function docTitle(it: Pick<DocItem, "path" | "title">): string {
  if (it.path === "CURRENT.md") return "지금 상태";
  if (it.path === "NOTES.md") return "노트";
  const t = it.title?.split(/\s+[—–-]\s+/)[0]?.trim();
  return t || baseOf(it.path);
}

/** research 폴더 이름에서 앞 날짜를 뗀 이름(「2026-12-06-글꼴」 → 「글꼴」) */
const folderTitle = (name: string) => name.replace(/^\d{4}-\d{2}-\d{2}-?/, "") || name;

/** 한 줄에 보일 글: 제목(본문 글) + mono 경로 + 날짜 + 꼬리 */
function rowText(n: Extract<TreeNode, { t: "doc" }>, section: TreeSection["id"], tails: DocTails, folder: string | null, now: number): { title: string; path: string | null; when: string | null; tail: { text: string; hot: boolean } | null; tip: string } {
  const it = n.item;
  const base = baseOf(it.path);
  const when = it.date ? whenText(`${it.date}T12:00:00`, now) : whenText(it.mtime, now);
  const tip = [it.path, it.title, it.summary].filter(Boolean).join("\n");
  if (section === "worklog") {
    // 작업 일지 줄: 제목 + 날짜 · 한 줄 답(경로는 title 풍선에)
    const w = worklogRow(it);
    return { title: w.name, path: null, when: [when, it.summary].filter(Boolean).join(" · "), tail: null, tip };
  }
  if (section === "research") {
    const rel = folder ? it.path.slice(folder.length + 1) : base;
    return { title: it.title ?? rel, path: rel, when: it.binary ? sizeText(it.size) : null, tail: null, tip };
  }
  if (section === "find") return { title: docTitle(it), path: it.path, when, tail: null, tip };
  return { title: docTitle(it), path: it.path, when, tail: tailOf(it, tails), tip };
}

interface TreeCtx {
  ctx: DocCtx;
  selected: string;
  current: string;
  roving: string;
  tails: DocTails;
  now: number;
  onToggle: (key: string) => void;
  /** 「모든 파일」: 편 폴더(레포 기준 경로), 다시 읽기 신호 */
  fsOpen: ReadonlySet<string>;
  reloadKey: number;
  onError: (e: unknown) => void;
}

// ── 「모든 파일」: 행 key 는 문서 묶음과 겹치지 않게 폴더 `dir:<경로>`, 파일 `fs:<경로>` ──
const FS_DIR = "dir:";
const FS_FILE = "fs:";
const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);

/** 기다리는 자리: 글자 대신 숨 쉬는 괘선 한 줄(화면 읽기에는 「불러오는 중」) */
function Wait({ label, style }: { label: string; style?: CSSProperties }) {
  return (
    <li role="none" className="sdoc-wait" style={style}>
      <span className="d-sr">{label}</span>
    </li>
  );
}

/** 폴더 하나의 항목들. 편 하위 폴더는 그 안에서 다시 FsList */
function FsList({ dir, level, t, first }: { dir: string; level: number; t: TreeCtx; first: boolean }) {
  const st = useDir(t.ctx.host, t.ctx.sessionId, dir, t.reloadKey, t.onError);
  const parent = dir ? `${FS_DIR}${dir}` : undefined;
  const pad = { "--lvl": level - 1 } as CSSProperties;
  if (st.kind === "loading") return <Wait label="불러오는 중" style={pad} />;
  const note = (text: string) => (
    <li role="none" className="t-caption sdoc-tree__note" style={pad}>
      {text}
    </li>
  );
  if (st.kind === "fail") return note(st.fail.why === "old" ? "relay 가 옛 판이라 폴더를 못 읽어요." : `폴더를 못 읽었어요 — ${st.fail.message}`);
  const d = st.dir;
  if (d.status !== "ok") return note(d.status === "missing" ? "지금은 없는 폴더예요." : d.reason);
  if (!d.entries.length) return note("빈 폴더");
  return (
    <>
      {d.entries.map((e, i) => (
        <FsRow key={`${e.dir ? "d" : "f"}:${e.name}`} e={e} dir={dir} level={level} parent={parent} t={t} tabbable={first && i === 0 && t.roving === ""} />
      ))}
      {d.truncated && note(`앞 ${d.entries.length}개까지만 보여요.`)}
    </>
  );
}

function FsRow({ e, dir, level, parent, t, tabbable }: { e: DirEntry; dir: string; level: number; parent: string | undefined; t: TreeCtx; tabbable: boolean }) {
  const path = joinPath(dir, e.name);
  const pad = { "--lvl": level - 1 } as CSSProperties;
  if (e.dir) {
    const key = `${FS_DIR}${path}`;
    const open = t.fsOpen.has(path);
    return (
      <li role="none" className={open ? "sdoc-li--open" : undefined}>
        <button
          type="button"
          role="treeitem"
          aria-level={level}
          aria-expanded={open}
          tabIndex={t.roving === key || tabbable ? 0 : -1}
          data-key={key}
          data-parent={parent}
          className="sdoc-row sdoc-row--fs sdoc-row--dir"
          style={pad}
          title={path}
          onClick={() => t.onToggle(key)}
        >
          <span className="sdoc-row__main">
            <span className="sdoc-row__file">{e.name}/</span>
          </span>
          <span className="t-caption sdoc-row__tail">{open ? "접기" : "펴기"}</span>
        </button>
        {open && (
          <ul role="group" className="sdoc-tree__kids">
            <FsList dir={path} level={level + 1} t={t} first={false} />
          </ul>
        )}
      </li>
    );
  }
  const key = `${FS_FILE}${path}`;
  const on = t.selected === path;
  return (
    <li role="none">
      <a
        role="treeitem"
        aria-level={level}
        aria-selected={on}
        aria-current={t.current === path ? "page" : undefined}
        tabIndex={t.roving === key || tabbable ? 0 : -1}
        data-key={key}
        data-parent={parent}
        className={`sdoc-row sdoc-row--fs${on ? " sdoc-row--on" : ""}`}
        style={pad}
        href={docsHash(t.ctx.host, t.ctx.sessionId, path)}
        title={`${path}, ${sizeText(e.size)}`}
      >
        <span className="sdoc-row__main">
          <span className="sdoc-row__file">{e.name}</span>
        </span>
        <span className="t-caption sdoc-row__tail">{sizeText(e.size)}</span>
      </a>
    </li>
  );
}

/** 고른 파일의 위 폴더들(펴서 보이게) */
export function fsAncestors(path: string): string[] {
  const parts = path.split("/");
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}

function DocRow({ n, section, t }: { n: Extract<TreeNode, { t: "doc" }>; section: TreeSection["id"]; t: TreeCtx }) {
  const on = t.selected === n.key;
  const r = rowText(n, section, t.tails, n.parent, t.now);
  return (
    <li role="none">
      <a
        role="treeitem"
        aria-level={n.level}
        aria-selected={on}
        aria-current={t.current === n.key ? "page" : undefined}
        tabIndex={t.roving === n.key ? 0 : -1}
        data-key={n.key}
        data-parent={n.parent ?? undefined}
        className={`sdoc-row${on ? " sdoc-row--on" : ""}`}
        href={docsHash(t.ctx.host, t.ctx.sessionId, n.item.path)}
        title={r.tip}
      >
        <span className="sdoc-row__main">
          <span className="sdoc-row__title">{r.title}</span>
          <span className="t-caption sdoc-row__meta">
            {r.path !== null && <span className="sdoc-path sdoc-path--plain">{r.path}</span>}
            {r.when && (
              <>
                {r.path !== null && " · "}
                <time dateTime={n.item.date ?? n.item.mtime}>{r.when}</time>
              </>
            )}
          </span>
        </span>
        {r.tail && <span className={`t-caption sdoc-row__tail${r.tail.hot ? " t-seal" : ""}`}>{r.tail.text}</span>}
      </a>
    </li>
  );
}

function Node({ n, section, t }: { n: TreeNode; section: TreeSection["id"]; t: TreeCtx }) {
  if (n.t === "doc") return <DocRow n={n} section={section} t={t} />;
  if (n.t === "more")
    return (
      <li role="none">
        <button type="button" role="treeitem" aria-level={1} aria-expanded={n.open} tabIndex={t.roving === n.key ? 0 : -1} data-key={n.key} className="sdoc-more" onClick={() => t.onToggle(n.key)}>
          <span className="d-word__text">{n.open ? "최근 일곱만" : `${n.hidden}개 더 보기`}</span>
        </button>
      </li>
    );
  if (n.t === "sub")
    return (
      <li role="none">
        <a
          role="treeitem"
          aria-level={2}
          aria-selected={false}
          tabIndex={t.roving === n.key ? 0 : -1}
          data-key={n.key}
          data-parent={n.parent}
          className="sdoc-more sdoc-more--sub"
          href={docsHash(t.ctx.host, t.ctx.sessionId, n.parent)}
          title="하위 폴더(측정 출력·캡처 등)는 폴더 보기에서 봅니다"
        >
          <span className="d-word__text">
            하위 폴더 {n.dirs} · 파일 {n.files} — 폴더 보기
          </span>
        </a>
      </li>
    );
  // research 폴더: 줄을 누르면 폴더 보기, 꼬리 낱말로 펴고 접는다(키보드는 → ←)
  const f = n.folder;
  const on = t.selected === f.path;
  return (
    <li role="none" className={n.open ? "sdoc-li--open" : undefined}>
      <div className="sdoc-folderrow">
        <a
          role="treeitem"
          aria-level={1}
          aria-expanded={n.open}
          aria-selected={on}
          aria-current={t.current === f.path ? "page" : undefined}
          tabIndex={t.roving === f.path ? 0 : -1}
          data-key={f.path}
          className={`sdoc-row${on ? " sdoc-row--on" : ""}`}
          href={docsHash(t.ctx.host, t.ctx.sessionId, f.path)}
          title={`${f.path} — 누르면 폴더 보기, → ← 로 펴고 접기`}
        >
          <span className="sdoc-row__main">
            <span className="sdoc-row__title">{folderTitle(f.name)}</span>
            <span className="t-caption sdoc-row__meta">
              <span className="sdoc-path sdoc-path--plain">{f.path}/</span> · 파일 {f.items.length}
            </span>
          </span>
        </a>
        {/* 마우스·손가락용 펴기 낱말. 키보드는 트리 줄(→ ←)이 같은 일을 한다 — 그래서 Tab 에서 빼고 화면 읽기에서도 숨긴다 */}
        <button type="button" className="t-caption sdoc-folderrow__toggle" tabIndex={-1} aria-hidden="true" onMouseDown={(e) => e.preventDefault()} onClick={() => t.onToggle(f.path)}>
          {n.open ? "접기" : "펴기"}
        </button>
      </div>
      {n.open && n.children.length > 0 && (
        <ul role="group" className="sdoc-tree__kids">
          {n.children.map((c) => (
            <Node key={c.key} n={c} section={section} t={t} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** 목차 칸(.sdoc-side) 안에서 줄이 묶음 머리(sticky)에 가리지 않고 보이도록 굴린다 */
function revealRow(row: HTMLElement) {
  const sc = row.closest<HTMLElement>(".sdoc-side");
  if (!sc || sc.clientHeight === 0) return;
  const r = row.getBoundingClientRect();
  const c = sc.getBoundingClientRect();
  const groupHead = row.closest(".sdoc-group")?.querySelector<HTMLElement>(".sdoc-group__head")?.offsetHeight ?? 0;
  const top = c.top + groupHead;
  if (r.top < top) sc.scrollTop -= top - r.top;
  else if (r.bottom > c.bottom - 6) sc.scrollTop += Math.min(r.bottom - (c.bottom - 6), r.top - top);
}

/**
 * 목차 트리. selected: 고른 문서(폰에서 「← 목록」으로 왔을 땐 마지막에 본 문서), current: 지금 주소의 문서.
 * found: 찾기 결과(null 이면 묶음 트리). jump: 경로 조각으로 묶음 머리에 갈 때.
 */
export function DocList({
  items,
  ctx,
  selected,
  current = selected,
  found = null,
  tails = NO_TAILS,
  jump = null,
  reloadKey = 0,
  now = Date.now(),
  onError = () => {},
  onClearFind,
}: {
  items: DocItem[];
  ctx: DocCtx;
  selected: string;
  current?: string;
  found?: DocItem[] | null;
  tails?: DocTails;
  jump?: { group: string; n: number } | null;
  reloadKey?: number;
  now?: number;
  onError?: (e: unknown) => void;
  /** 찾기 빈 상태의 행동 「찾기 지우기」 — 입력을 비우고 목차로 */
  onClearFind?: () => void;
}) {
  const g = useMemo<DocGroups>(() => groupDocs(items), [items]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [wlAll, setWlAll] = useState(false);
  // 고른 문서를 보이게 하려고 편 폴더·「더 보기」는 한 번 펴 두면 다른 문서로 가도 접지 않는다(사용자가 편 것과 같게)
  const [revealed, setRevealed] = useState<string | null>(null);
  const need = revealNeeds(g, selected);
  const pending = revealed !== selected;
  const openEff = useMemo(() => (pending && need.folder && !open.has(need.folder) ? new Set([...open, need.folder]) : open), [pending, need.folder, open]);
  const wlEff = wlAll || (pending && need.wlAll);
  useEffect(() => {
    if (revealed === selected) return;
    if (need.folder) setOpen((s) => (s.has(need.folder!) ? s : new Set([...s, need.folder!])));
    if (need.wlAll) setWlAll(true);
    setRevealed(selected);
  }, [selected, revealed, need.folder, need.wlAll]);

  // 「모든 파일」: 편 폴더. 문서 묶음에 없는 파일을 주소로 열면 그 위 폴더들을 한 번 편다
  const fsNeed = (sel: string) => (!sel || items.some((i) => i.path === sel) || researchFolderOf(sel) === sel ? [] : fsAncestors(sel));
  const [fsOpen, setFsOpen] = useState<ReadonlySet<string>>(() => new Set(fsNeed(selected)));
  const [fsRevealed, setFsRevealed] = useState<string | null>(selected);
  useEffect(() => {
    if (fsRevealed === selected) return;
    setFsRevealed(selected);
    const need = fsNeed(selected);
    if (need.length) setFsOpen((s) => (need.every((p) => s.has(p)) ? s : new Set([...s, ...need])));
  }, [selected, fsRevealed, items]);

  const sections = useMemo<TreeSection[]>(() => {
    if (found)
      return [
        {
          id: "find",
          title: "찾은 문서",
          count: found.length,
          nodes: found.slice(0, FIND_MAX).map((item) => ({ t: "doc", key: item.path, level: 1, item, parent: null })),
        },
      ];
    return buildTree(g, { open: openEff, wlAll: wlEff, selected });
  }, [found, g, openEff, wlEff, selected]);
  const keys = useMemo(() => treeKeys(sections), [sections]);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const isFsKey = (k: string) => k.startsWith(FS_DIR) || k.startsWith(FS_FILE);
  const roving = focusKey && (keys.includes(focusKey) || isFsKey(focusKey)) ? focusKey : keys.includes(selected) ? selected : (keys[0] ?? "");

  const treeRef = useRef<HTMLDivElement>(null);
  const rowEl = (key: string) => treeRef.current?.querySelector<HTMLElement>(`[role="treeitem"][data-key="${CSS.escape(key)}"]`) ?? null;
  // 고른 문서(주소·근거 링크·뒤로 포함)가 바뀌거나 목차가 보이게 되면 그 줄을 목차 칸 안으로
  // 목록 주소(고른 문서 없음)로 올 때는 맨 위에서 시작 — 켜진 줄 표시만 두고 굴리지 않는다
  useEffect(() => {
    if (!selected || !current) return;
    const el = rowEl(selected) ?? rowEl(`${FS_FILE}${selected}`);
    if (el) revealRow(el);
  }, [selected, current, found === null, items.length > 0]);
  // 경로 조각(worklog·research) → 그 묶음 머리로 굴리고 첫 줄에 초점. 폰은 목차가 보이게 된 뒤에(주소가 목차로 바뀐 뒤)
  const jumped = useRef(0);
  useEffect(() => {
    if (!jump || jumped.current === jump.n) return;
    const sec = treeRef.current?.querySelector<HTMLElement>(`.sdoc-group[data-group="${CSS.escape(jump.group)}"]`);
    const sc = sec?.closest<HTMLElement>(".sdoc-side");
    if (!sec || !sc || sc.clientHeight === 0) return;
    jumped.current = jump.n;
    sc.scrollTop += sec.getBoundingClientRect().top - sc.getBoundingClientRect().top;
    sec.querySelector<HTMLElement>('[role="treeitem"]')?.focus({ preventScroll: true });
  }, [jump, current]);

  const toggle = (key: string) => {
    if (key === MORE_KEY) return setWlAll(!wlEff);
    if (key.startsWith(FS_DIR)) {
      const p = key.slice(FS_DIR.length);
      return setFsOpen((s) => {
        const n = new Set(s);
        if (n.has(p)) n.delete(p);
        else n.add(p);
        return n;
      });
    }
    const isOpen = openEff.has(key);
    setOpen(() => {
      const n = new Set(openEff);
      if (isOpen) n.delete(key);
      else n.add(key);
      return n;
    });
    setRevealed(selected);
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const els = [...(treeRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    const rows: TreeKeyRow[] = els.map((el) => ({
      key: el.dataset.key ?? "",
      level: Number(el.getAttribute("aria-level") ?? 1),
      expanded: el.hasAttribute("aria-expanded") ? el.getAttribute("aria-expanded") === "true" : null,
      parent: el.dataset.parent ?? null,
    }));
    const a = treeKey(rows, els.indexOf(document.activeElement as HTMLElement), e.key);
    if (!a) return;
    e.preventDefault();
    if (a.toggle) toggle(a.toggle);
    if (a.focus !== undefined) {
      const el = els[a.focus];
      if (el) {
        el.focus({ preventScroll: true });
        revealRow(el);
      }
    }
  };

  const t: TreeCtx = { ctx, selected, current, roving, tails, now, onToggle: toggle, fsOpen, reloadKey, onError };
  return (
    <div
      className="sdoc-tree"
      role="tree"
      aria-label={found ? "찾은 문서" : "문서 목차"}
      ref={treeRef}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const k = (e.target as HTMLElement).dataset?.key;
        if (k) setFocusKey(k);
      }}
    >
      {found && found.length === 0 && (
        <div className="sdoc-quiet">
          <p className="t-lead">맞는 문서가 없어요. 파일 이름·경로·제목 한 조각으로 찾아요.</p>
          {onClearFind && (
            <p className="sdoc-quiet__act">
              <WordLink label="찾기 지우기" onClick={onClearFind} />
            </p>
          )}
        </div>
      )}
      {sections
        .filter((s) => s.nodes.length > 0)
        .map((s) => (
          <section key={s.id} className="sdoc-group" role="group" aria-label={GROUP_LABEL[s.id]} data-group={s.id}>
            <h3 className="t-label sdoc-group__head" aria-hidden="true">
              {GROUP_LABEL[s.id]}
              {s.count !== null && <span className="sdoc-num"> {s.count}</span>}
            </h3>
            <ul role="none" className="sdoc-lines">
              {s.nodes.map((n) => (
                <Node key={n.key} n={n} section={s.id} t={t} />
              ))}
              {s.id === "find" && found && found.length > FIND_MAX && (
                <li role="none" className="t-caption sdoc-tree__note">
                  {found.length - FIND_MAX}개 더 있어요. 낱말을 더 넣어 좁혀 보세요.
                </li>
              )}
            </ul>
          </section>
        ))}
      {!found && (
        <section className="sdoc-group" role="group" aria-label="모든 파일" data-group="files">
          <h3 className="t-label sdoc-group__head" aria-hidden="true">
            모든 파일
          </h3>
          <ul role="none" className="sdoc-lines">
            <FsList dir="" level={1} t={t} first />
          </ul>
        </section>
      )}
    </div>
  );
}

/** 목차 맨 위 「지금」: CURRENT 요약을 인용문으로 + caption 한 줄(누르면 CURRENT 읽기) */
function NowQuote({ ctx, reloadKey, tails, onError }: { ctx: DocCtx; reloadKey: number; tails: DocTails; onError: (e: unknown) => void }) {
  const text = useDocText(ctx.host, ctx.sessionId, "CURRENT.md", reloadKey, onError);
  const summary = text.kind === "ok" && text.file.status === "ok" ? currentSummary(text.file.text) : [];
  if (!summary.length) return null;
  const ask = tails.current?.ask ?? 0;
  return (
    <a className="sdoc-now" href={docsHash(ctx.host, ctx.sessionId, "CURRENT.md")} aria-label="지금 상태 — CURRENT.md 읽기">
      <span className="t-label sdoc-now__label">지금</span>
      <span className="t-lead sdoc-quote">{summary.join(" ")}</span>
      <span className="t-caption sdoc-now__meta">
        {ask > 0 && <span className="t-seal">답할 것 {ask} · </span>}
        {tails.current?.stale && <span className="t-seal">오래됨 · </span>}
        <span className="sdoc-now__more">CURRENT 읽기</span>
      </span>
    </a>
  );
}

/**
 * 고른 파일 읽기. meta: 문서 목록에 없는 파일(「모든 파일」)의 크기·시각 — 부모 폴더 목록에서.
 * 고치기: core 가 writable 을 준 글(잘리지 않음·sha256)만 — 그때 onEditable(true) 로 위 줄에 「고치기」가 선다.
 */
function FileView({
  path,
  item,
  meta,
  ctx,
  now,
  reloadKey,
  editing,
  onEditing,
  onEditable,
  onMissing,
  listHash,
  onError,
  onSaved,
}: {
  path: string;
  item: DocItem | undefined;
  meta: DirEntry | null;
  ctx: DocCtx;
  now: number;
  reloadKey: number;
  editing: boolean;
  onEditing: (on: boolean) => void;
  onEditable: (can: boolean) => void;
  /** 파일로는 없음(폴더 주소이거나 지워짐) — 머리의 고침·크기 줄을 거둔다 */
  onMissing?: (missing: boolean) => void;
  listHash: string;
  onError: (e: unknown) => void;
  onSaved?: () => void;
}) {
  const binaryItem = isMediaExt(path) || !!item?.binary;
  const text = useDocText(ctx.host, ctx.sessionId, binaryItem ? null : path, reloadKey, onError);
  /** 방금 저장한 글(다시 읽기 전까지 이것을 보인다) */
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => setSaved(null), [text]);
  const f = text.kind === "ok" ? text.file : null;
  const shown = f && f.status === "ok" ? (saved ? { ...f, text: saved.text, sha256: saved.sha256 } : f) : null;
  const canEdit = !!shown && canEditFile(shown);
  useEffect(() => onEditable(canEdit), [canEdit, onEditable]);
  const missing = text.kind === "ok" && text.file.status === "missing";
  useEffect(() => onMissing?.(missing), [missing, onMissing]);
  const sized = { path, size: item?.size ?? meta?.size ?? 0 };
  if (isImageExt(path)) return <ImageView item={sized} ctx={ctx} />;
  if (isPdfExt(path)) return <PdfView item={sized} ctx={ctx} />;
  if (isAudioExt(path) || isVideoExt(path)) return <MediaView item={sized} ctx={ctx} />;
  if (item?.binary) return <BinaryNote item={item} ctx={ctx} />;
  if (text.kind === "idle" || text.kind === "loading") return <div className="sdoc-wait sdoc-wait--body" role="status" aria-label="문서 불러오는 중" />;
  if (text.kind === "fail") return <Quiet sentence={failSentence(text.fail, ctx.host)} />;
  const file = text.file;
  // 파일로는 없으면 폴더인지 본다(「모든 파일」의 폴더·문서 속 worklog/ 같은 링크)
  if (file.status === "missing") return <DirView path={path} ctx={ctx} listHash={listHash} reloadKey={reloadKey} onError={onError} />;
  if (file.status === "denied" && file.binary) return <BinaryNote item={{ path, size: file.size ?? meta?.size ?? 0 }} ctx={ctx} />;
  if (file.status === "denied") return <Quiet sentence={`열 수 없는 파일이에요 — ${file.reason}`} />;
  const body = shown!;
  if (editing && canEdit)
    return (
      <FileEditor
        host={ctx.host}
        sessionId={ctx.sessionId}
        path={path}
        text={body.text}
        sha256={body.sha256!}
        onError={onError}
        onClose={() => onEditing(false)}
        onSaved={(s) => {
          setSaved(s);
          onEditing(false);
          onSaved?.();
        }}
      />
    );
  return (
    <>
      {file.truncated && (
        <p className="t-caption sdoc-cut">
          <span className="t-label t-seal">앞부분만</span> 256KB 를 넘어 앞부분만 보여요{file.size ? `(전체 ${sizeText(file.size)})` : ""}. 잘린 파일은 고치지 않아요.
        </p>
      )}
      <TextDoc path={path} text={body.text} ctx={ctx} now={now} title={item?.title ?? null} />
    </>
  );
}

const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || !!t.closest(".xterm"));

export function DocsTab({
  session,
  docPath,
  now,
  onError,
  compactable = false,
  lead,
  onLead,
}: {
  session: CcSession;
  docPath: string;
  now: number;
  onError: (e: unknown) => void;
  /** 폰(세션 화면 한 칸): 한 칸 읽기에서 세션 머리·보기 줄(lead)을 읽기 칸 맨 위에 품는다 */
  compactable?: boolean;
  /** 읽기 칸 맨 위에 둘 세션 머리·보기 줄(session-view 가 onLead(true) 를 받은 뒤에 준다) */
  lead?: ReactNode;
  /** lead 를 품을 수 있나(한 칸 배치·문서 고름·읽기 칸이 있음)를 알린다 */
  onLead?: (on: boolean) => void;
}) {
  const ctx: DocCtx = { host: session.host, sessionId: session.sessionId };
  const ended = session.state === "ended";
  const offline = !session.hostConnected;
  const { list, refresh, refreshing } = useDocsList(ctx.host, ctx.sessionId, !ended && !offline, onError);
  const [reloadKey, setReloadKey] = useState(0);
  const items = list.kind === "ok" ? list.items : [];
  const groups = useMemo(() => groupDocs(items), [items]);
  const folder = useMemo(() => {
    if (!docPath || researchFolderOf(docPath) !== docPath) return null;
    return groups.research.find((f) => f.path === docPath) ?? { path: docPath, name: baseOf(docPath), date: null, items: [] };
  }, [groups, docPath]);
  const item = items.find((i) => i.path === docPath);
  // 문서 목록에 없는 파일(「모든 파일」에서 고름): 부모 폴더 목록에서 크기·시각
  const meta = docPath && !item ? cachedEntry(ctx.host, ctx.sessionId, docPath) : null;
  const hasCurrent = items.some((i) => i.path === "CURRENT.md");
  const tails = useDocTails(ctx.host, ctx.sessionId, { current: hasCurrent, notes: items.some((i) => i.path === "NOTES.md") }, reloadKey, now);
  // 폰에서 「← 목록」으로 돌아와도 마지막에 본 문서를 목차에서 표시·보이게
  const lastDoc = useRef("");
  if (docPath) lastDoc.current = docPath;
  const [query, setQuery] = useState("");
  // 목차 접기: 두 단일 때 고른 파일이 있으면 목차를 접어 읽기 단을 넓힌다. 이 브라우저에 기억
  const [treeHidden, setTreeHiddenSt] = useState(loadTreeHidden);
  const setTreeHidden = (v: boolean) => {
    setTreeHiddenSt(v);
    saveTreeHidden(v);
  };
  const folded = treeHidden && !!docPath;
  const found = useMemo(() => (query.trim() ? findDocs(items, query) : null), [items, query]);
  const [jump, setJump] = useState<{ group: string; n: number } | null>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const focusFind = useRef(false);

  // 고치기: 저장 안 한 글이 있으면 다시 열 때 고치는 지면으로 이어서
  const [editing, setEditing] = useState(() => !!docPath && !!editDrafts.get(draftKey(ctx.host, ctx.sessionId, docPath)));
  const [editable, setEditable] = useState(false);
  const [missing, setMissing] = useState(false);
  const seenDoc = useRef(docPath);
  useEffect(() => {
    if (seenDoc.current === docPath) return;
    seenDoc.current = docPath;
    setEditing(!!docPath && !!editDrafts.get(draftKey(ctx.host, ctx.sessionId, docPath)));
    setEditable(false);
    setMissing(false);
  }, [docPath, ctx.host, ctx.sessionId]);

  // 문서를 바꾸면 읽기 칸을 맨 위로. 목록 주소로 오면 목차도 맨 위(「지금」 인용문·기준 문서부터)
  const viewRef = useRef<HTMLElement>(null);
  const sideRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    viewRef.current?.scrollTo?.({ top: 0 });
    if (!docPath) sideRef.current?.scrollTo?.({ top: 0 });
  }, [docPath]);

  // `/` 로 찾기 칸(입력칸에 쓰는 중이 아닐 때). 폰에서 읽기만 보일 땐 목차로 가서
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || isTyping(e.target)) return;
      const el = findRef.current;
      if (!el) return;
      e.preventDefault();
      if (el.offsetParent === null) {
        focusFind.current = true;
        location.hash = docsHash(ctx.host, ctx.sessionId);
        return;
      }
      el.focus();
      el.select();
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [ctx.host, ctx.sessionId]);
  useEffect(() => {
    if (!focusFind.current || docPath) return;
    focusFind.current = false;
    findRef.current?.focus();
  }, [docPath]);

  // 폰: 세션 머리·보기 줄(lead)을 읽기 칸 맨 위에 두어 글과 함께 밀려 올라가게 한다 — 배치가 바뀌지 않아 튐·빈 칸이 없다.
  // 위 줄의 「← 목록」이 읽기 칸 위로 다 나가면 한 줄 「← 목록 · 문서 이름」(.sdoc-mini)을 덮어 붙인다.
  // 한 장인지는 CSS 와 같은 기준(문서 지면 칸 폭 ≤ 559px, @container sdoc)으로 잰다.
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [single, setSingle] = useState(false);
  useLayoutEffect(() => {
    if (!root) return;
    const m = () => setSingle(root.getBoundingClientRect().width <= 559);
    m();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(m);
    ro.observe(root);
    return () => ro.disconnect();
  }, [root]);
  const hostsLead = compactable && single && !!docPath && !ended && !offline && list.kind !== "fail";
  useLayoutEffect(() => {
    onLead?.(hostsLead);
  }, [hostsLead, onLead]);
  useEffect(() => () => onLead?.(false), [onLead]);
  const withLead = hostsLead && !!lead;
  const [mini, setMini] = useState(false);
  const syncMini = () => {
    const v = viewRef.current;
    const back = v?.querySelector(".sdoc-bar");
    const on = !!v && !!back && withLead && back.getBoundingClientRect().bottom <= v.getBoundingClientRect().top + 1;
    setMini((m) => (m === on ? m : on));
  };
  useLayoutEffect(syncMini, [withLead, docPath]);

  if (ended)
    return (
      <div className="sdoc sdoc--msg">
        <Quiet sentence="끝난 세션이라 레포 문서를 열지 않아요." />
      </div>
    );
  if (offline)
    return (
      <div className="sdoc sdoc--msg">
        <Quiet sentence={failSentence({ why: "offline", message: "" }, ctx.host)} />
      </div>
    );
  if (list.kind === "fail")
    return (
      <div className="sdoc sdoc--msg">
        <Quiet sentence={failSentence(list.fail, ctx.host)} action={list.fail.why === "error" ? <WordLink label="다시 읽기" onClick={refresh} /> : undefined} />
      </div>
    );

  const listHash = docsHash(ctx.host, ctx.sessionId);
  const viewName = folder ? folderTitle(folder.name) : item ? docTitle(item) : baseOf(docPath.replace(/\/+$/, ""));
  const sib = docPath && !folder ? siblingsOf(groups, docPath) : { prev: null, next: null };
  const crumbs = docPath ? crumbsOf(docPath) : [];
  const sized = item ?? meta;
  const dl = !folder && !missing && docPath && sized && canDownload({ path: docPath, size: sized.size }) ? { path: docPath, size: sized.size } : null;
  const reload = () => {
    refresh();
    resetDirCache();
    setReloadKey((k) => k + 1);
  };

  // 위 한 줄 낱말: ← 목록(한 장) / 목차 펴기·접기(두 단) · 이전 · 다음 · 고치기 · 받기
  const bar = docPath ? (
    <div className="sdoc-bar">
      <span className="sdoc-bar__start">
        <span className="sdoc-bar__back">
          <BackWord href={listHash} label="목록" />
        </span>
        <span className="sdoc-bar__fold">
          {folded ? (
            <button type="button" className="d-word" aria-expanded={false} aria-controls="sdoc-side" onClick={() => setTreeHidden(false)}>
              <span className="d-word__text">목차 펴기</span>
            </button>
          ) : (
            <button type="button" className="d-word" aria-expanded aria-controls="sdoc-side" onClick={() => setTreeHidden(true)}>
              <span className="d-word__text">목차 접기</span>
            </button>
          )}
        </span>
      </span>
      <span className="sdoc-bar__end d-words" role="group" aria-label="이 문서">
        {sib.prev && <WordLinkHref label="이전" href={docsHash(ctx.host, ctx.sessionId, sib.prev.path)} title={`이전: ${baseOf(sib.prev.path)}`} />}
        {sib.next && <WordLinkHref label="다음" href={docsHash(ctx.host, ctx.sessionId, sib.next.path)} title={`다음: ${baseOf(sib.next.path)}`} />}
        {editable && !editing && !folder && (
          <button type="button" className="d-word" onClick={() => setEditing(true)} title="이 파일 고치기">
            <span className="d-word__text">고치기</span>
          </button>
        )}
        {dl && <DownloadWord item={dl} ctx={ctx} />}
      </span>
    </div>
  ) : null;

  const head = docPath ? (
    <header className="sdoc-head">
      <nav className="t-caption sdoc-crumbs" aria-label="경로">
        <ol>
          {crumbs.map((c, i) => (
            <li key={i}>
              {c.target === null ? (
                <span aria-current="location">{c.label}</span>
              ) : c.group ? (
                <a href={listHash} onClick={() => setJump({ group: c.group!, n: Date.now() })} title={`목차의 ${c.label} 묶음으로`}>
                  {c.label}
                </a>
              ) : (
                <a href={docsHash(ctx.host, ctx.sessionId, c.target)} title={`${c.target} 폴더 보기`}>
                  {c.label}
                </a>
              )}
            </li>
          ))}
        </ol>
      </nav>
      <h1 className="t-display sdoc-title">{viewName}</h1>
      {sized && !folder && !missing && (
        <p className="t-caption sdoc-head__meta">
          {whenText(sized.mtime, now)} 고침 · {sizeText(sized.size)}
          {item && item.size > DOC_RAW_MAX && <span className="t-seal"> · 20MB 넘음</span>}
        </p>
      )}
    </header>
  ) : null;

  const docCount = items.length;
  return (
    <div className="sdoc" ref={setRoot}>
      <div className={`sdoc__grid${docPath ? " sdoc__grid--doc" : ""}${withLead ? " sdoc__grid--lead" : ""}${folded ? " sdoc__grid--folded" : ""}`}>
        <div className="sdoc-side" id="sdoc-side" ref={sideRef}>
          <div className="sdoc-side__in">
            <div className="sdoc-findbar">
              <label className="sdoc-find">
                <span className="d-sr">문서 찾기(파일 이름·경로·제목)</span>
                <input
                  ref={findRef}
                  type="search"
                  className="t-body"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      if (query) {
                        e.preventDefault();
                        e.stopPropagation();
                        setQuery("");
                      } else e.currentTarget.blur();
                    } else if (e.key === "ArrowDown") {
                      const first = e.currentTarget.closest(".sdoc-side")?.querySelector<HTMLElement>('[role="treeitem"]');
                      if (first) {
                        e.preventDefault();
                        first.focus();
                      }
                    } else if (e.key === "Enter" && found && found[0]) {
                      e.preventDefault();
                      location.hash = docsHash(ctx.host, ctx.sessionId, found[0].path);
                    }
                  }}
                  placeholder={list.kind === "ok" && docCount ? `문서 ${docCount}개에서 찾기` : "문서 찾기"}
                  aria-keyshortcuts="/"
                  enterKeyHint="go"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <button type="button" className="d-word sdoc-findbar__reload" onClick={reload} disabled={refreshing} aria-busy={refreshing || undefined}>
                <span className="d-word__text">다시 읽기</span>
              </button>
            </div>
            {!query.trim() && hasCurrent && <NowQuote ctx={ctx} reloadKey={reloadKey} tails={tails} onError={onError} />}
            <nav className="sdoc-toc-nav" aria-label="문서 목차">
              {list.kind === "loading" ? (
                <ul className="sdoc-lines">
                  <Wait label="문서 목록 불러오는 중" />
                  <Wait label="" />
                  <Wait label="" />
                </ul>
              ) : (
                // 문서 체계가 없는 레포도 「모든 파일」은 보인다
                <DocList items={items} ctx={ctx} selected={docPath || lastDoc.current} current={docPath} found={found} tails={tails} jump={jump} reloadKey={reloadKey} now={now} onError={onError}
                  onClearFind={() => setQuery("")}
                />
              )}
            </nav>
          </div>
        </div>
        <article className={`sdoc-view${withLead ? " sdoc-view--lead" : ""}${mini ? " sdoc-view--mini" : ""}`} ref={viewRef} aria-label="문서 읽기" onScroll={withLead ? syncMini : undefined}>
          {withLead && <div className="sdoc-view__lead">{lead}</div>}
          {docPath && (
            <div className="sdoc-mini" aria-hidden={!mini}>
              <a className="d-word sdoc-mini__back" href={listHash} tabIndex={mini ? 0 : -1}>
                <span className="d-word__text">목록</span>
              </a>
              <span className="t-ui sdoc-mini__name">{viewName}</span>
            </div>
          )}
          <div className="sdoc-page">
            {bar}
            {head}
            <div className="sdoc-body">
              {!docPath ? (
                <Quiet sentence="왼쪽 목차에서 읽을 문서를 고르세요." action={hasCurrent ? <WordLinkHref label="지금 상태부터 읽기" href={docsHash(ctx.host, ctx.sessionId, "CURRENT.md")} /> : undefined} />
              ) : folder ? (
                <FolderView folder={folder} ctx={ctx} />
              ) : (
                <FileView
                  key={docPath}
                  path={docPath}
                  item={item}
                  meta={meta}
                  ctx={ctx}
                  now={now}
                  reloadKey={reloadKey}
                  editing={editing}
                  onEditing={setEditing}
                  onEditable={setEditable}
                  onMissing={setMissing}
                  listHash={listHash}
                  onError={onError}
                  onSaved={refresh}
                />
              )}
            </div>
          </div>
        </article>
      </div>
    </div>
  );
}

/** 주소로 가는 낱말 링크(title 을 받는 꼴) */
function WordLinkHref({ label, href, title }: { label: string; href: string; title?: string }) {
  return (
    <a className="d-word" href={href} title={title}>
      <span className="d-word__text">{label}</span>
    </a>
  );
}
