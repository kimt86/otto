// 세션 상세 「파일」 탭(3차 D 「문서」 탭 → 2026-10-28 「프로젝트 경로의 모든 파일」): 문서 묶음 아래 「모든 파일」 폴더 트리(폴더를 펼 때 그 폴더만 읽음).
// 고른 파일은 형식대로: 마크다운·코드/글·그림·PDF·소리/영상, 그 밖은 크기 + 내려받기. `.git`·비밀 파일(.env·키)은 relay 가 목록·열기 모두 뺀다.
// (원래 「문서」 탭 3차 D, 원문 6.3절): 왼쪽 목록 | 오른쪽 보기. 좁은 칸(폰·세 칸 배치의 가운데)은 한 칸씩 — 목록에서 고르면 보기, 「‹ 목록」으로 돌아온다.
// 고른 문서는 주소에 남는다: #/workshop/session/<호스트>/<세션>/docs/<레포 기준 경로>(nav.ts docsHash). research 폴더 경로면 그 폴더의 파일 목록.
// 목록 묶음: 상태·노트·규칙 / worklog / research(폴더별, 접기) / 기타. 목록은 60초 기억하고 「새로고침」으로 다시 읽는다.
// 상태 안내: 문서 체계 없음(빈 목록) · 장비 오프라인 · 옛 relay · 잘림(256KB) · 20MB 넘음.
// 사이드바 A안(research/2026-10-26-문서탭-ux/계획.md 범위 1~7·9):
//   한 줄 행(핵심 꼬리 상태, worklog 「MM-DD 제목」 최근 7개 + 모두 보기, research 는 바로 아래 파일 + 하위 폴더 요약), 찾기 칸(`/`·Esc),
//   묶음·폴더 머리 붙이기(sticky), 키보드 트리(role=tree, roving tabindex), 고른 문서를 늘 보이게(자동으로 편 폴더는 접지 않음),
//   보기 머리 경로 조각·이전/다음, 폰은 세션 머리·칩 줄·탭을 보기 칸 맨 위에 두어 글과 함께 굴리고, 보기 머리가 나가면 「‹ 목록 · 문서 이름」 한 줄(lead·onLead).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { DOC_RAW_MAX, isAudioExt, isImageExt, isMediaExt, isPdfExt, isVideoExt, researchFolderOf } from "@otto/shared/cc-docs";
import type { CcSession, DirEntry, DocItem } from "../api.ts";
import { docsHash } from "../nav.ts";
import { Badge, Banner, Button, Empty, Icon, LinkButton, Skeleton } from "../ui/index.ts";
import {
  baseOf,
  buildTree,
  canEditFile,
  crumbsOf,
  docLabel,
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
  WORKLOG_RECENT,
  worklogRow,
  type DocGroups,
  type TreeKeyRow,
  type TreeNode,
  type TreeSection,
} from "./docs-model.ts";
import { DownloadButton, fileIcon, FolderView, ImageView, MediaView, PdfView, TextDoc, TooBig, type DocCtx } from "./docs-views.tsx";
import { FileEditor, type Saved } from "./docs-edit.tsx";
import { cachedEntry, resetDirCache, useDir, useDocsList, useDocTails, useDocText, type DocsFail, type DocTails } from "./use-docs.ts";
import "./docs.css";

const TREE_KEY = "otto.docs.treeHidden";
/** 파일 목록을 접어 두었나(이 브라우저 — 막혀 있으면 펼친 채) */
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

function failText(f: DocsFail, host: string): { tone: "amber" | "red"; title: string; body: string } {
  if (f.why === "old") return { tone: "amber", title: "relay 업데이트가 필요합니다", body: `${host} 의 relay 가 옛 버전이라 문서를 읽지 못합니다. relay 를 새 버전으로 다시 시작하면 보입니다.` };
  if (f.why === "offline") return { tone: "amber", title: "장비가 오프라인입니다", body: `${host} relay 가 연결되어 있지 않아 문서를 읽지 못합니다. 다시 붙으면 보입니다.` };
  if (f.why === "missing") return { tone: "amber", title: "core 업데이트가 필요합니다", body: "이 OTTO 서버(core)가 문서 탭을 아직 모릅니다." };
  return { tone: "red", title: "문서를 읽지 못했습니다", body: f.message };
}

function Notice({ fail, host, onRetry }: { fail: DocsFail; host: string; onRetry?: (() => void) | undefined }) {
  const t = failText(fail, host);
  return (
    <Banner
      tone={t.tone}
      action={
        onRetry ? (
          <Button size="sm" icon="refresh" onClick={onRetry}>
            다시
          </Button>
        ) : undefined
      }
    >
      <b>{t.title}</b> — {t.body}
    </Banner>
  );
}

const NO_TAILS: DocTails = { current: null, notes: null };

/** 핵심 묶음 꼬리: CURRENT 「답 N」·오래됨, NOTES 「N/100」. 못 읽었으면 null(꼬리 비움) */
function tailOf(it: DocItem, t: DocTails): { text: string; hot: boolean } | null {
  if (it.path === "CURRENT.md" && t.current) {
    const parts = [t.current.ask > 0 ? `답 ${t.current.ask}` : null, t.current.stale ? "오래됨" : null].filter(Boolean);
    return parts.length ? { text: parts.join(", "), hot: t.current.ask > 0 || t.current.stale } : null;
  }
  if (it.path === "NOTES.md" && t.notes) return { text: `${t.notes.lines}/${NOTES_LINE_LIMIT}`, hot: t.notes.lines > NOTES_LINE_LIMIT };
  return null;
}

/** 한 행에 보일 글: 날짜(worklog)·이름·덧글(research 제목·찾기 경로)·꼬리 */
function rowText(n: Extract<TreeNode, { t: "doc" }>, section: TreeSection["id"], tails: DocTails, folder: string | null) {
  const it = n.item;
  const base = baseOf(it.path);
  if (section === "find") {
    // 같은 이름(계획.md 여럿)을 가르는 폴더를 파일 이름 앞에 둔다(research/ 는 빼고). 좁으면 폴더 앞쪽부터 줄이고 이름은 남긴다(A2 다듬기 5)
    const full = it.path.includes("/") ? it.path.slice(0, it.path.lastIndexOf("/")) : "";
    const dir = full.startsWith("research/") ? full.slice("research/".length) : full;
    return { date: null, dir: dir || null, name: base, sub: it.title, tail: null, tip: [it.path, it.title, it.summary].filter(Boolean).join("\n") };
  }
  if (section === "worklog") {
    const w = worklogRow(it);
    return { date: w.date, dir: null, name: w.name, sub: it.binary ? sizeText(it.size) : null, tail: null, tip: [it.path, it.summary].filter(Boolean).join("\n") };
  }
  if (section === "research") {
    // 이름 순으로 보이므로 파일 이름을 앞에, 제목은 뒤에 흐리게(하위 폴더 파일은 폴더 안 경로)
    const name = folder ? it.path.slice(folder.length + 1) : base;
    return { date: null, dir: null, name, sub: it.title, tail: null, tip: [it.path, it.title].filter(Boolean).join("\n") };
  }
  return { date: null, dir: null, name: base, sub: null, tail: tailOf(it, tails), tip: [it.path, it.title].filter(Boolean).join("\n") };
}

interface TreeCtx {
  ctx: DocCtx;
  selected: string;
  current: string;
  roving: string;
  tails: DocTails;
  onToggle: (key: string) => void;
  /** 「모든 파일」: 편 폴더(레포 기준 경로), 다시 읽기 신호 */
  fsOpen: ReadonlySet<string>;
  reloadKey: number;
  onError: (e: unknown) => void;
}

// ── 「모든 파일」(파일 탭): 행 key 는 문서 묶음과 겹치지 않게 폴더 `dir:<경로>`, 파일 `fs:<경로>` ──
const FS_DIR = "dir:";
const FS_FILE = "fs:";
const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const fsIcon = (name: string) => (isImageExt(name) ? "image" : isMediaExt(name) ? "file" : /\.(md|markdown|txt)$/i.test(name) ? "file" : "code");

/** 폴더 하나의 항목들. 펴진 하위 폴더는 그 안에서 다시 FsList */
function FsList({ dir, level, t, first }: { dir: string; level: number; t: TreeCtx; first: boolean }) {
  const st = useDir(t.ctx.host, t.ctx.sessionId, dir, t.reloadKey, t.onError);
  const parent = dir ? `${FS_DIR}${dir}` : undefined;
  const pad = { "--lvl": level - 1 } as CSSProperties;
  if (st.kind === "loading")
    return (
      <li role="none" className="doc-tree__note doc-li--fs" style={pad}>
        불러오는 중…
      </li>
    );
  if (st.kind === "fail")
    return (
      <li role="none" className="doc-tree__note doc-li--fs" style={pad}>
        {st.fail.why === "old" ? "relay 업데이트가 필요합니다 — 옛 relay 는 폴더 목록을 읽지 못합니다" : `폴더를 읽지 못했습니다: ${st.fail.message}`}
      </li>
    );
  const d = st.dir;
  if (d.status !== "ok")
    return (
      <li role="none" className="doc-tree__note doc-li--fs" style={pad}>
        {d.status === "missing" ? "없는 폴더입니다" : d.reason}
      </li>
    );
  if (!d.entries.length)
    return (
      <li role="none" className="doc-tree__note doc-li--fs" style={pad}>
        빈 폴더
      </li>
    );
  return (
    <>
      {d.entries.map((e, i) => (
        <FsRow key={`${e.dir ? "d" : "f"}:${e.name}`} e={e} dir={dir} level={level} parent={parent} t={t} tabbable={first && i === 0 && t.roving === ""} />
      ))}
      {d.truncated && (
        <li role="none" className="doc-tree__note doc-li--fs" style={pad}>
          앞 {d.entries.length}개만 보입니다
        </li>
      )}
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
      <li role="none">
        <button
          type="button"
          role="treeitem"
          aria-level={level}
          aria-expanded={open}
          tabIndex={t.roving === key || tabbable ? 0 : -1}
          data-key={key}
          data-parent={parent}
          className="doc-li doc-li--fs"
          style={pad}
          title={path}
          onClick={() => t.onToggle(key)}
        >
          <Icon name={open ? "chevronDown" : "chevronRight"} size={13} />
          <Icon name="folder" size={15} />
          <span className="doc-li__name">{e.name}</span>
        </button>
        {open && (
          <ul role="group">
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
        className={`doc-li doc-li--fs doc-li--fsfile${on ? " doc-li--on" : ""}`}
        style={pad}
        href={docsHash(t.ctx.host, t.ctx.sessionId, path)}
        title={`${path}, ${sizeText(e.size)}`}
      >
        <Icon name={fsIcon(e.name)} size={15} />
        <span className="doc-li__name">{e.name}</span>
        <span className="doc-li__sub">{sizeText(e.size)}</span>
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
  const r = rowText(n, section, t.tails, n.parent);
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
        className={`doc-li${on ? " doc-li--on" : ""}${section === "worklog" ? " doc-li--wl" : ""}${section === "find" ? " doc-li--find" : ""}`}
        href={docsHash(t.ctx.host, t.ctx.sessionId, n.item.path)}
        title={r.tip}
      >
        <Icon name={fileIcon(n.item)} size={15} />
        {r.date && <time className="doc-li__date" dateTime={n.item.date ?? undefined}>{r.date}</time>}
        {r.dir && <span className="doc-li__dir">{r.dir}/</span>}
        <span className="doc-li__name">{r.name}</span>
        {r.sub && <span className="doc-li__sub">{r.sub}</span>}
        {r.tail && <span className={`doc-li__tail${r.tail.hot ? " doc-li__tail--hot" : ""}`}>{r.tail.text}</span>}
      </a>
    </li>
  );
}

function Node({ n, section, t }: { n: TreeNode; section: TreeSection["id"]; t: TreeCtx }) {
  if (n.t === "doc") return <DocRow n={n} section={section} t={t} />;
  if (n.t === "more")
    return (
      <li role="none">
        <button
          type="button"
          role="treeitem"
          aria-level={1}
          aria-expanded={n.open}
          tabIndex={t.roving === n.key ? 0 : -1}
          data-key={n.key}
          className="doc-li doc-li--more"
          onClick={() => t.onToggle(n.key)}
        >
          <Icon name={n.open ? "chevronUp" : "chevronDown"} size={15} />
          <span className="doc-li__name">{n.open ? `최근 ${WORKLOG_RECENT}개만` : `모두 보기 (${n.hidden + WORKLOG_RECENT})`}</span>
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
          className="doc-li doc-li--sub"
          href={docsHash(t.ctx.host, t.ctx.sessionId, n.parent)}
          title="하위 폴더(측정 출력·캡처 등)는 폴더 보기에서 봅니다"
        >
          <Icon name="folder" size={15} />
          <span className="doc-li__name">
            하위 폴더 {n.dirs}개, 파일 {n.files}개 → 폴더 보기
          </span>
        </a>
      </li>
    );
  // research 폴더: 머리(펴기 단추 + 폴더 보기 링크)는 묶음 머리 아래에 붙는다(sticky)
  const f = n.folder;
  const on = t.selected === f.path;
  return (
    <li role="none" className={`doc-fo${n.open ? " doc-fo--open" : ""}`}>
      <div className="doc-fo__head">
        {/* 마우스용 펴기 단추. 키보드는 트리 행(→ ←)이 같은 일을 한다 — 그래서 Tab 에서 빼고 화면 읽기에서도 숨긴다 */}
        <button
          type="button"
          className="doc-fo__toggle"
          tabIndex={-1}
          aria-hidden="true"
          aria-expanded={n.open}
          aria-label={`${f.name} ${n.open ? "접기" : "펴기"}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => t.onToggle(f.path)}
        >
          <Icon name={n.open ? "chevronDown" : "chevronRight"} size={15} />
        </button>
        <a
          role="treeitem"
          aria-level={1}
          aria-expanded={n.open}
          aria-selected={on}
          aria-current={t.current === f.path ? "page" : undefined}
          tabIndex={t.roving === f.path ? 0 : -1}
          data-key={f.path}
          className={`doc-li doc-fo__link${on ? " doc-li--on" : ""}`}
          href={docsHash(t.ctx.host, t.ctx.sessionId, f.path)}
          title={`${f.path} — 누르면 폴더 보기, → ← 로 펴고 접기`}
        >
          <Icon name="folder" size={15} />
          <span className="doc-li__name">{f.name}</span>
          <span className="doc-li__n">{f.items.length}</span>
        </a>
      </div>
      {n.open && n.children.length > 0 && (
        <ul role="group" className="doc-fo__items">
          {n.children.map((c) => (
            <Node key={c.key} n={c} section={section} t={t} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** 목록 칸(.doc-list) 안에서 행이 묶음·폴더 머리(sticky)에 가리지 않고 보이도록 굴린다 */
function revealRow(row: HTMLElement) {
  const sc = row.closest<HTMLElement>(".doc-list");
  if (!sc || sc.clientHeight === 0) return;
  const r = row.getBoundingClientRect();
  const c = sc.getBoundingClientRect();
  const groupHead = row.closest(".doc-group")?.querySelector<HTMLElement>(".doc-group__title")?.offsetHeight ?? 0;
  const folderHead = row.getAttribute("aria-level") === "2" ? (row.closest(".doc-fo")?.querySelector<HTMLElement>(".doc-fo__head")?.offsetHeight ?? 0) : 0;
  const top = c.top + groupHead + folderHead;
  if (r.top < top) sc.scrollTop -= top - r.top;
  else if (r.bottom > c.bottom - 6) sc.scrollTop += Math.min(r.bottom - (c.bottom - 6), r.top - top);
}

/**
 * 문서 목록 트리. selected: 고른 문서(폰에서 「‹ 목록」으로 왔을 땐 마지막에 본 문서), current: 지금 주소의 문서.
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
  onError = () => {},
}: {
  items: DocItem[];
  ctx: DocCtx;
  selected: string;
  current?: string;
  found?: DocItem[] | null;
  tails?: DocTails;
  jump?: { group: string; n: number } | null;
  reloadKey?: number;
  onError?: (e: unknown) => void;
}) {
  const g = useMemo<DocGroups>(() => groupDocs(items), [items]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [wlAll, setWlAll] = useState(false);
  // 고른 문서를 보이게 하려고 편 폴더·「모두 보기」는 한 번 펴 두면 다른 문서로 가도 접지 않는다(사용자가 편 것과 같게)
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
          title: found.length ? `찾기 결과 ${found.length}개` : "찾기 결과",
          count: null,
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
  // 고른 문서(주소·근거 링크·뒤로 포함)가 바뀌거나 목록이 보이게 되면 그 행을 목록 칸 안으로
  useEffect(() => {
    if (!selected) return;
    const el = rowEl(selected) ?? rowEl(`${FS_FILE}${selected}`);
    if (el) revealRow(el);
  }, [selected, current, found === null, items.length > 0]);
  // 경로 조각(worklog·research) → 그 묶음 머리로 굴리고 첫 행에 초점. 폰은 목록이 보이게 된 뒤에(주소가 목록으로 바뀐 뒤)
  const jumped = useRef(0);
  useEffect(() => {
    if (!jump || jumped.current === jump.n) return;
    const sec = treeRef.current?.querySelector<HTMLElement>(`.doc-group[data-group="${CSS.escape(jump.group)}"]`);
    const sc = sec?.closest<HTMLElement>(".doc-list");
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

  const t: TreeCtx = { ctx, selected, current, roving, tails, onToggle: toggle, fsOpen, reloadKey, onError };
  return (
    <div
      className="doc-tree"
      role="tree"
      aria-label={found ? "찾기 결과" : "문서 목록"}
      ref={treeRef}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const k = (e.target as HTMLElement).dataset?.key;
        if (k) setFocusKey(k);
      }}
    >
      {sections.map((s) => (
        <section key={s.id} className="doc-group" role="group" aria-label={s.title} data-group={s.id}>
          <h3 className="doc-group__title" aria-hidden="true">
            {s.title}
            {s.count !== null && <span className="doc-group__n">{s.count}</span>}
          </h3>
          <ul role="none">
            {s.nodes.map((n) => (
              <Node key={n.key} n={n} section={s.id} t={t} />
            ))}
            {s.id === "find" && found && found.length > FIND_MAX && (
              <li role="none" className="doc-tree__note">
                {found.length - FIND_MAX}개 더 있습니다 — 낱말을 더 넣어 좁히세요
              </li>
            )}
          </ul>
          {s.id === "find" && found && found.length === 0 && <p className="doc-tree__note">맞는 문서가 없습니다. 파일 이름·경로·제목 일부로 찾습니다.</p>}
        </section>
      ))}
      {!found && (
        <section className="doc-group" role="group" aria-label="모든 파일" data-group="files">
          <h3 className="doc-group__title" aria-hidden="true">
            모든 파일
          </h3>
          <ul role="none">
            <FsList dir="" level={1} t={t} first />
          </ul>
        </section>
      )}
    </div>
  );
}

/** 글이 아닌 파일: 크기 + 내려받기 */
function BinaryFile({ path, size, ctx }: { path: string; size: number | null; ctx: DocCtx }) {
  if (size !== null && size > DOC_RAW_MAX) return <TooBig />;
  return (
    <Empty icon="file" title="글이 아닌 파일입니다" actions={<DownloadButton item={{ path, size: size ?? 0 }} ctx={ctx} />}>
      화면에 보이지 않는 형식입니다{size !== null ? `(${sizeText(size)})` : ""}. 내려받아 여세요.
    </Empty>
  );
}

/**
 * 고른 파일 보기. meta: 문서 목록에 없는 파일(「모든 파일」)의 크기·시각 — 부모 폴더 목록에서.
 * 편집(11-12): core 가 writable 을 준 글(잘리지 않음·sha256)만 「편집」. 저장 안 한 글이 있으면 다시 열 때 편집기로 이어서. onSaved: 목록 다시 읽기
 */
function FileView({ path, item, meta, ctx, now, reloadKey, onError, onSaved }: { path: string; item: DocItem | undefined; meta: DirEntry | null; ctx: DocCtx; now: number; reloadKey: number; onError: (e: unknown) => void; onSaved?: () => void }) {
  const binaryItem = isMediaExt(path) || !!item?.binary;
  const text = useDocText(ctx.host, ctx.sessionId, binaryItem ? null : path, reloadKey, onError);
  const [editing, setEditing] = useState(() => !!editDrafts.get(draftKey(ctx.host, ctx.sessionId, path)));
  /** 방금 저장한 글(다시 읽기 전까지 이것을 보인다) */
  const [saved, setSaved] = useState<Saved | null>(null);
  useEffect(() => setSaved(null), [text]);
  const sized = { path, size: item?.size ?? meta?.size ?? 0 };
  if (isImageExt(path)) return <ImageView item={sized} ctx={ctx} />;
  if (isPdfExt(path)) return <PdfView item={sized} ctx={ctx} />;
  if (isAudioExt(path) || isVideoExt(path)) return <MediaView item={sized} ctx={ctx} />;
  if (item?.binary)
    return item.size > DOC_RAW_MAX ? (
      <TooBig />
    ) : (
      <Empty icon="file" title="글이 아닌 파일입니다" actions={<DownloadButton item={item} ctx={ctx} />}>
        이 파일은 화면에 보이지 않습니다. 받을 수 있는 형식이면 내려받기로 엽니다.
      </Empty>
    );
  if (text.kind === "idle" || text.kind === "loading") return <Skeleton lines={8} label="문서 불러오는 중" />;
  if (text.kind === "fail") return <Notice fail={text.fail} host={ctx.host} />;
  const f = text.file;
  if (f.status === "missing")
    return (
      <Empty icon="search" title="없는 파일입니다">
        {path} 이(가) 레포에 없습니다. 지워졌거나 이름이 바뀌었을 수 있습니다.
      </Empty>
    );
  if (f.status === "denied" && f.binary) return <BinaryFile path={path} size={f.size ?? meta?.size ?? null} ctx={ctx} />;
  if (f.status === "denied")
    return (
      <Banner tone="red" icon="lock">
        <b>열 수 없는 파일입니다</b> — {f.reason}
      </Banner>
    );
  const shown = saved ? { ...f, text: saved.text, sha256: saved.sha256 } : f;
  const canEdit = canEditFile(shown);
  if (editing && canEdit)
    return (
      <FileEditor
        host={ctx.host}
        sessionId={ctx.sessionId}
        path={path}
        text={shown.text}
        sha256={shown.sha256!}
        onError={onError}
        onClose={() => setEditing(false)}
        onSaved={(s) => {
          setSaved(s);
          setEditing(false);
          onSaved?.();
        }}
      />
    );
  return (
    <>
      {f.truncated && (
        <Banner tone="amber" action={<DownloadButton item={{ path, size: f.size ?? item?.size ?? 0 }} ctx={ctx} />}>
          <b>잘린 파일입니다</b> — 256KB 를 넘어 앞부분만 보입니다{f.size ? ` (전체 ${sizeText(f.size)})` : ""}. 잘린 파일은 편집하지 않습니다.
        </Banner>
      )}
      {canEdit && (
        <div className="doc-edit__bar">
          <Button size="sm" variant="secondary" icon="pencil" onClick={() => setEditing(true)} title="이 파일 고치기">
            편집
          </Button>
        </div>
      )}
      <TextDoc path={path} text={shown.text} ctx={ctx} now={now} title={item?.title ?? null} />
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
  /** 폰(세션 화면 한 칸): 한 칸 문서 보기에서 세션 머리·칩 줄·탭(lead)을 보기 칸 맨 위에 품는다 */
  compactable?: boolean;
  /** 보기 칸 맨 위에 둘 세션 머리·칩 줄·탭(session-view 가 onLead(true) 를 받은 뒤에 준다) */
  lead?: ReactNode;
  /** lead 를 품을 수 있나(한 칸 배치·문서 고름·보기 칸이 있음)를 알린다 */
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
  const tails = useDocTails(ctx.host, ctx.sessionId, { current: items.some((i) => i.path === "CURRENT.md"), notes: items.some((i) => i.path === "NOTES.md") }, reloadKey, now);
  // 폰에서 「‹ 목록」으로 돌아와도 마지막에 본 문서를 목록에서 표시·보이게
  const lastDoc = useRef("");
  if (docPath) lastDoc.current = docPath;
  const [query, setQuery] = useState("");
  // 파일 목록(트리) 접기(11-26 「파일 탭 파일 트리 부분 접을 수 있게」): 두 칸일 때 고른 파일이 있으면 목록을 접어 보기 칸을 넓힌다. 이 브라우저에 기억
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

  // 문서를 바꾸면 보기 칸을 맨 위로
  const viewRef = useRef<HTMLElement>(null);
  const crumbsRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    viewRef.current?.scrollTo?.({ top: 0 });
    // 폰에서 경로가 한 줄을 넘으면 끝(지금 문서)이 보이게
    const ol = crumbsRef.current;
    if (ol && ol.scrollWidth > ol.clientWidth) ol.scrollLeft = ol.scrollWidth;
  }, [docPath]);

  // `/` 로 찾기 칸(입력칸에 쓰는 중이 아닐 때). 폰에서 보기만 보일 땐 목록으로 가서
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

  // 폰(A안 범위 9, A3): 세션 머리·칩 줄·탭(lead)을 보기 칸 맨 위에 두어 글과 함께 밀려 올라가게 한다 — 배치가 바뀌지 않아 튐·빈 칸이 없다.
  // 보기 머리의 「‹ 목록」이 보기 칸 위로 다 나가면 한 줄 「‹ 목록 · 문서 이름」(.doc-view__mini)을 덮어 붙인다(둘이 함께 보이는 때가 없게).
  // 한 칸인지는 CSS 와 같은 기준(문서 탭 칸 폭 ≤ 559px, @container doctab — 11-26 719px 에서 낮춤)으로 잰다.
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
    const back = v?.querySelector(".doc-view__head > .doc-view__back");
    const on = !!v && !!back && withLead && back.getBoundingClientRect().bottom <= v.getBoundingClientRect().top + 1;
    setMini((m) => (m === on ? m : on));
  };
  useLayoutEffect(syncMini, [withLead, docPath]);

  if (ended)
    return (
      <div className="doc-tab doc-tab--msg">
        <Empty icon="book" title="끝난 세션입니다">
          문서 탭은 지금 도는 세션의 레포만 엽니다.
        </Empty>
      </div>
    );
  if (offline)
    return (
      <div className="doc-tab doc-tab--msg">
        <Notice fail={{ why: "offline", message: "" }} host={ctx.host} />
      </div>
    );
  if (list.kind === "fail")
    return (
      <div className="doc-tab doc-tab--msg">
        <Notice fail={list.fail} host={ctx.host} onRetry={list.fail.why === "error" ? refresh : undefined} />
      </div>
    );

  const listHash = docsHash(ctx.host, ctx.sessionId);
  const viewName = folder ? folder.name : item ? docLabel(item) : baseOf(docPath);
  const sib = docPath && !folder ? siblingsOf(groups, docPath) : { prev: null, next: null };
  const crumbs = docPath ? crumbsOf(docPath) : [];
  const head = docPath ? (
    <div className="doc-view__head">
      {folded && <Button size="sm" variant="ghost" icon="chevronRight" className="doc-view__unfold" title="파일 목록 펴기" aria-expanded={false} aria-controls="doc-side" onClick={() => setTreeHidden(false)} />}
      <a className="doc-view__back" href={listHash}>
        <Icon name="chevronLeft" size={16} />
        목록
      </a>
      <div className="doc-view__title">
        <nav className="doc-view__path doc-crumbs" aria-label="경로">
          <ol ref={crumbsRef}>
            {crumbs.map((c, i) => (
              <li key={i}>
                {c.target === null ? (
                  <span aria-current="location">{c.label}</span>
                ) : c.group ? (
                  <a href={listHash} onClick={() => setJump({ group: c.group!, n: Date.now() })} title={`목록의 ${c.label} 묶음으로`}>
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
        <h2 className="doc-view__name">{viewName}</h2>
        {(item ?? meta) && (
          <p className="doc-view__meta">
            {sizeText((item ?? meta)!.size)}, {new Date((item ?? meta)!.mtime).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </p>
        )}
      </div>
      {(sib.prev || sib.next || ((item || meta) && !folder) || (item && item.size > DOC_RAW_MAX)) && (
        <div className="doc-view__tools">
          {(sib.prev || sib.next) && (
            <span className="doc-view__step" role="group" aria-label="같은 폴더 안 이동">
              {sib.prev ? (
                <LinkButton size="sm" variant="ghost" icon="chevronLeft" className="doc-view__prev" href={docsHash(ctx.host, ctx.sessionId, sib.prev.path)} title={`이전 파일: ${baseOf(sib.prev.path)}`} />
              ) : (
                <Button size="sm" variant="ghost" icon="chevronLeft" className="doc-view__prev" disabled title="이전 파일 없음" />
              )}
              {sib.next ? (
                <LinkButton size="sm" variant="ghost" icon="chevronRight" className="doc-view__next" href={docsHash(ctx.host, ctx.sessionId, sib.next.path)} title={`다음 파일: ${baseOf(sib.next.path)}`} />
              ) : (
                <Button size="sm" variant="ghost" icon="chevronRight" className="doc-view__next" disabled title="다음 파일 없음" />
              )}
            </span>
          )}
          {item && !folder && <DownloadButton item={item} ctx={ctx} />}
          {!item && meta && !folder && <DownloadButton item={{ path: docPath, size: meta.size }} ctx={ctx} />}
          {item && item.size > DOC_RAW_MAX && <Badge tone="amber">20MB 넘음</Badge>}
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className="doc-tab" ref={setRoot}>
      <div className={`doc-tab__grid${docPath ? " doc-tab__grid--doc" : ""}${withLead ? " doc-tab__grid--lead" : ""}${folded ? " doc-tab__grid--folded" : ""}`}>
        <div className="doc-side" id="doc-side">
          <div className="doc-list__bar">
            <label className="doc-find">
              <Icon name="search" size={15} />
              <input
                ref={findRef}
                type="search"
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
                    const first = e.currentTarget.closest(".doc-side")?.querySelector<HTMLElement>('[role="treeitem"]');
                    if (first) {
                      e.preventDefault();
                      first.focus();
                    }
                  } else if (e.key === "Enter" && found && found[0]) {
                    e.preventDefault();
                    location.hash = docsHash(ctx.host, ctx.sessionId, found[0].path);
                  }
                }}
                placeholder={list.kind === "ok" ? `문서 ${items.length}개에서 찾기` : "문서 찾기"}
                aria-label="문서 찾기(파일 이름·경로·제목)"
                aria-keyshortcuts="/"
                enterKeyHint="go"
                autoComplete="off"
                spellCheck={false}
              />
              {!query && (
                <kbd className="doc-find__key" aria-hidden="true">
                  /
                </kbd>
              )}
            </label>
            <Button
              size="sm"
              variant="ghost"
              icon="refresh"
              busy={refreshing}
              title="새로고침"
              onClick={() => {
                refresh();
                resetDirCache();
                setReloadKey((k) => k + 1);
              }}
            />
            {docPath && <Button size="sm" variant="ghost" icon="chevronLeft" className="doc-side__fold" title="파일 목록 접기" aria-expanded aria-controls="doc-side" onClick={() => setTreeHidden(true)} />}
          </div>
          <nav className="doc-list" aria-label="파일 목록">
            {list.kind === "loading" ? (
              <Skeleton lines={6} label="파일 목록 불러오는 중" />
            ) : (
              // 문서 체계가 없는 레포도 「모든 파일」은 보인다
              <DocList items={items} ctx={ctx} selected={docPath || lastDoc.current} current={docPath} found={found} tails={tails} jump={jump} reloadKey={reloadKey} onError={onError} />
            )}
          </nav>
        </div>
        <article className={`doc-view${withLead ? " doc-view--lead" : ""}${mini ? " doc-view--mini" : ""}`} ref={viewRef} aria-label="문서 보기" onScroll={withLead ? syncMini : undefined}>
          {withLead && <div className="doc-view__lead">{lead}</div>}
          {docPath && (
            <div className="doc-view__mini" aria-hidden={!mini}>
              <a className="doc-view__miniback" href={listHash} tabIndex={mini ? 0 : -1}>
                <Icon name="chevronLeft" size={16} />
                목록
              </a>
              <span className="doc-view__mininame">{viewName}</span>
            </div>
          )}
          {head}
          <div className="doc-view__body">
            {!docPath ? (
              <Empty icon="file" title="파일을 고르세요" actions={items.some((i) => i.path === "CURRENT.md") ? <LinkButton href={docsHash(ctx.host, ctx.sessionId, "CURRENT.md")}>CURRENT.md 열기</LinkButton> : undefined}>
                왼쪽 목록에서 문서나 「모든 파일」의 파일을 고르세요. <kbd>/</kbd> 로 문서를 찾습니다.
              </Empty>
            ) : folder ? (
              <FolderView folder={folder} ctx={ctx} />
            ) : (
              <FileView key={docPath} path={docPath} item={item} meta={meta} ctx={ctx} now={now} reloadKey={reloadKey} onError={onError} onSaved={refresh} />
            )}
          </div>
        </article>
      </div>
    </div>
  );
}
