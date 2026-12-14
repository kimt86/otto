// 세션 화면 「파일」 탭(O-24 — Teo 파일 탭 방식, 명세 docs/ref/teo-files-tab.md 3·4·8절).
// 왼쪽(좁으면 위) 지연 트리 + 이름 찾기, 오른쪽(좁으면 아래) 고른 파일 보기. 아무것도 고르지 않으면 개요(레포 이름·맨 위 수·README).
// 고른 파일은 주소에 남는다: #/workshop/session/<호스트>/<세션>/files/<경로>?l=<줄>(nav.ts filesHash).
// 트리 키보드: ↑↓ 줄 이동, → 펼치기, ← 접기(Home·End 도). Tab·Enter 는 단추 기본 동작.
// 배치: 칸 폭 > 560px 면 좌우(트리 접기는 이 브라우저에 기억), 그 아래면 위아래(파일을 고르면 목록을 접는다).
// 명세는 860px 이지만 OTTO 파일 탭은 옆 판(폭 상한 860px) 안에 있어 860 이면 늘 위아래가 된다 — 옛 문서 탭과 같은 560 으로(open-items).
// 파일 글은 React 글 노드로만 넣는다(HTML 로 해석하지 않음). 마크다운 렌더러는 원시 HTML 을 요소로 만들지 않는다.
// 스크래치 파일(O-50): 경로가 Claude Code 스크래치 절대 경로(/tmp/claude-<uid>/…)면 트리 없이 그 파일 하나만 읽기로 보인다(ScratchPane).
//   목록을 받지 않으므로 종류는 확장자로 정하고(그림·PDF·그 밖은 글), HTML·SVG 는 원문, 소리·영상은 내려받기만(바로 보기·열쇠 보기 길이 스크래치를 받지 않는다).
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { FILES_NARROW_PX, FILES_RAW_MAX, FULL_VIEWS, TEXT_VIEWS, extOf, isHtmlPath, isScratchPath, isSecretFile, sizeText, viewKindOf, type FileEntry, type FilesList, type ViewKind } from "@otto/shared/files";
import { filesHash } from "../nav.ts";
import { WordLink } from "../design/index.ts";
import { toast } from "../ui/index.ts";
import { FilesError, fetchRaw, filesApi, filesRawUrl, filesViewUrl, type FileRead, type FindResult } from "./files-api.ts";
import { confirmLeaveFiles, HtmlPreview } from "./files-html.tsx";
import {
  agoText,
  ancestorsOf,
  cachedDir,
  failView,
  fileWindowHash,
  fileWindowName,
  forgetDirs,
  lineCountOf,
  loadTreeHidden,
  overviewOf,
  parentOf,
  rememberDir,
  saveTreeHidden,
  treeKey,
  treeRows,
  type FailView,
} from "./files-model.ts";
import { CodeView, CsvView, DocxView, DownloadWord, ImageView, JsonView, MarkdownView, MediaView, NotebookView, Unviewable, XlsxView } from "./files-viewers.tsx";
import "./files.css";

const KIND_LABEL: Record<ViewKind, string> = {
  locked: "잠금",
  html: "HTML",
  svg: "SVG",
  text: "글",
  audio: "소리",
  video: "영상",
  xlsx: "엑셀",
  docx: "워드",
  pdf: "PDF",
  image: "그림",
  binary: "이진",
  csv: "표",
  json: "JSON",
  ipynb: "노트북",
  markdown: "마크다운",
};
/** 트리 | 보기 좌우로 둘 칸 폭(이보다 좁으면 위아래) */
const SIDE_BY_SIDE_PX = 560;
/** 보기 ↔ 코드 전환이 있는 종류 */
const TOGGLE: ReadonlySet<ViewKind> = new Set(["html", "svg", "csv", "json", "ipynb", "markdown"]);

/** 칸 폭이 넓은가(ResizeObserver) */
function useWide(ref: React.RefObject<HTMLElement | null>, px: number): boolean {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWide((e?.contentRect.width ?? 0) > px));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, px]);
  return wide;
}
/** 창 폭이 넓은가(편집은 PC 에서만 — 6.2) */
function useViewportWide(): boolean {
  const q = `(min-width: ${FILES_NARROW_PX + 1}px)`;
  const [wide, setWide] = useState(() => typeof matchMedia === "undefined" || matchMedia(q).matches);
  useEffect(() => {
    if (typeof matchMedia === "undefined") return;
    const m = matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, [q]);
  return wide;
}

/** 오류 화면(8절) */
function Fail({ f, onRetry, onReloadList }: { f: FailView; onRetry?: () => void; onReloadList?: () => void }) {
  if (f.kind === "old")
    return (
      <p className="files-band files-band--warn" role="alert">
        relay 를 업데이트해야 합니다 — 장비에서 relay 를 다시 시작하면 파일 탭을 쓸 수 있습니다.
      </p>
    );
  return (
    <div className="files-unviewable">
      <p className="files-unviewable__line">{f.message}</p>
      {f.kind === "denied" && <p className="files-unviewable__why">{f.why}</p>}
      <p className="files-unviewable__acts">
        {f.kind === "offline" && onRetry && <WordLink label="다시 시도" onClick={onRetry} />}
        {f.kind === "missing" && onReloadList && <WordLink label="목록 새로 읽기" onClick={onReloadList} />}
        {f.kind === "other" && onRetry && <WordLink label="다시 시도" onClick={onRetry} />}
      </p>
    </div>
  );
}

// ── 글 받기: 목록의 mtime 이 같으면 다시 받지 않는다 ──
const textCache = new Map<string, { mtime: string; r: FileRead; full?: string }>();
function useText(host: string, sessionId: string, path: string, mtime: string | undefined, want: boolean, full: boolean, nonce: number) {
  const [st, setSt] = useState<{ r: FileRead; full: string | null; fullFailed: boolean } | { fail: FailView } | null>(null);
  useEffect(() => {
    if (!want) return;
    let alive = true;
    const k = `${host}/${sessionId}/${path}`;
    const hit = textCache.get(k);
    const use = async () => {
      let r: FileRead;
      if (hit && mtime && hit.mtime === mtime && nonce === 0) r = hit.r;
      else {
        r = await filesApi.file(host, sessionId, path);
        textCache.set(k, { mtime: r.mtime, r });
        if (textCache.size > 50) textCache.delete(textCache.keys().next().value!);
      }
      if (!alive) return;
      // 뷰어 종류는 잘렸으면 원본(20MB)으로 전체를 다시 받는다
      if (full && r.truncated) {
        setSt({ r, full: null, fullFailed: false });
        try {
          const cached = textCache.get(k)?.full;
          const text = cached ?? new TextDecoder("utf-8", { fatal: true }).decode(await fetchRaw(host, sessionId, path));
          const c = textCache.get(k);
          if (c) c.full = text;
          if (alive) setSt({ r, full: text, fullFailed: false });
        } catch {
          if (alive) setSt({ r, full: null, fullFailed: true });
        }
        return;
      }
      setSt({ r, full: null, fullFailed: false });
    };
    setSt(null);
    use().catch((e: unknown) => {
      if (alive) setSt({ fail: failView(e) });
    });
    return () => {
      alive = false;
    };
  }, [host, sessionId, path, mtime, want, full, nonce]);
  return st;
}

function useBytes(host: string, sessionId: string, path: string, want: boolean, nonce: number) {
  const [st, setSt] = useState<{ bytes: ArrayBuffer } | { fail: FailView } | null>(null);
  useEffect(() => {
    if (!want) return;
    let alive = true;
    setSt(null);
    fetchRaw(host, sessionId, path)
      .then((bytes) => alive && setSt({ bytes }))
      .catch((e: unknown) => alive && setSt({ fail: failView(e) }));
    return () => {
      alive = false;
    };
  }, [host, sessionId, path, want, nonce]);
  return st;
}

const SCRATCH_IMG = new Set(["png", "jpg", "jpeg", "gif", "webp", "avif", "bmp"]);
/** 스크래치 파일 항목(목록 없이 확장자로) */
export function scratchEntry(path: string): FileEntry {
  const x = extOf(path);
  return { name: path.slice(path.lastIndexOf("/") + 1), path, type: "file", kind: SCRATCH_IMG.has(x) ? "image" : x === "pdf" ? "pdf" : "text" };
}
/** 스크래치 파일의 보기 종류: 스크립트·바로 보기가 드는 종류는 원문이나 내려받기로 */
export function scratchViewKind(k: ViewKind): ViewKind {
  if (k === "html" || k === "svg") return "text";
  if (k === "audio" || k === "video") return "binary";
  return k;
}

/** 고른 파일의 목록 항목(목록 기억에서, 없으면 부모 폴더를 받아서). 스크래치 파일은 목록 없이 확장자로 */
function useEntry(host: string, sessionId: string, path: string, nonce: number): { entry: FileEntry } | { fail: FailView } | null {
  const [st, setSt] = useState<{ entry: FileEntry } | { fail: FailView } | null>(() => (isScratchPath(path) ? { entry: scratchEntry(path) } : null));
  useEffect(() => {
    if (isScratchPath(path)) {
      setSt({ entry: scratchEntry(path) });
      return;
    }
    let alive = true;
    const dir = parentOf(path);
    const pick = (l: FilesList) => {
      const e = l.entries.find((x) => x.path === path);
      if (!alive) return;
      if (!e || e.type !== "file") setSt({ fail: { kind: "missing", message: "파일을 찾을 수 없습니다 — 지워졌거나 옮겨졌을 수 있습니다" } });
      else setSt({ entry: e });
    };
    const hit = nonce === 0 ? cachedDir(host, sessionId, dir) : null;
    if (hit) pick(hit);
    else {
      setSt(null);
      filesApi
        .list(host, sessionId, dir, nonce > 0)
        .then((l) => {
          rememberDir(host, sessionId, l);
          pick(l);
        })
        .catch((e: unknown) => alive && setSt({ fail: failView(e) }));
    }
    return () => {
      alive = false;
    };
  }, [host, sessionId, path, nonce]);
  return st;
}

/** 파일 하나 보기(파일 탭 오른쪽 칸·새 창 공통): 머리 줄 + 종류별 보기 */
export function FileView({ host, sessionId, path, line, standalone = false, onReloadList }: { host: string; sessionId: string; path: string; line?: number | undefined; standalone?: boolean; onReloadList?: () => void }) {
  const [nonce, setNonce] = useState(0);
  const got = useEntry(host, sessionId, path, nonce);
  const entry = got && "entry" in got ? got.entry : null;
  const scratch = isScratchPath(path);
  const kind = entry ? (scratch ? scratchViewKind(viewKindOf(entry)) : viewKindOf(entry)) : null;
  // 줄을 가리키면 마크다운도 원문(줄 띠)으로
  const [mode, setMode] = useState<"view" | "code">(line && kind === "markdown" ? "code" : "view");
  useEffect(() => setMode(line ? "code" : "view"), [path, line]);
  const viewportWide = useViewportWide();
  const wantText = !!kind && TEXT_VIEWS.has(kind) && !(kind === "html" && mode === "view") && !(kind === "svg" && mode === "view");
  const text = useText(host, sessionId, path, entry?.mtime, wantText, !!kind && FULL_VIEWS.has(kind) && mode === "view", nonce);
  const tooBig = !!entry?.size && entry.size > FILES_RAW_MAX;
  const bytes = useBytes(host, sessionId, path, (kind === "xlsx" || kind === "docx") && !tooBig, nonce);
  const [lineMissing, setLineMissing] = useState<number | null>(null);
  useEffect(() => setLineMissing(null), [path, line]);
  const now = Date.now();
  const name = path.slice(path.lastIndexOf("/") + 1);
  const rawDownload = filesRawUrl(host, sessionId, path, true);
  const loaded = text && "r" in text ? text.r : null;
  const fullText = text && "r" in text ? (text.full ?? text.r.text) : null;
  const lines = loaded ? lineCountOf(fullText ?? loaded.text) : null;

  const setModeSafe = (m: "view" | "code") => {
    if (m === mode) return;
    if (!confirmLeaveFiles()) return;
    setMode(m);
  };
  const refresh = () => {
    if (!confirmLeaveFiles()) return;
    textCache.delete(`${host}/${sessionId}/${path}`);
    setNonce((n) => n + 1);
  };
  const openWindow = () => {
    const w = window.open(fileWindowHash(host, sessionId, path, line), fileWindowName(host, sessionId, path), "popup,width=1100,height=860");
    if (!w) toast("새 창이 막혔습니다", { tone: "warn", body: "브라우저의 팝업 막기를 풀어 주세요." });
  };
  const copy = async () => {
    if (!fullText) return;
    try {
      await navigator.clipboard.writeText(fullText);
      toast("내용을 복사했습니다", { tone: "success" });
    } catch {
      toast("복사하지 못했습니다", { tone: "error" });
    }
  };

  if (!got) return <p className="files-wait">여는 중…</p>;
  if ("fail" in got) return <Fail f={got.fail} onRetry={() => setNonce((n) => n + 1)} {...(onReloadList ? { onReloadList } : {})} />;
  const k = kind!;

  const fallback = (reason: string) => <Unviewable reason={reason} onCode={TEXT_VIEWS.has(k) ? () => setModeSafe("code") : undefined} downloadHref={rawDownload} />;
  const textBody = (draw: (t: string) => ReactNode) => {
    if (!text) return <p className="files-wait">읽는 중…</p>;
    if ("fail" in text) return <Fail f={text.fail} onRetry={() => setNonce((n) => n + 1)} {...(onReloadList ? { onReloadList } : {})} />;
    const t = text.full ?? text.r.text;
    const cut = text.r.truncated && !text.full;
    return (
      <>
        {cut && (
          <p className="files-band files-band--warn" role="status">
            앞부분만 보여 줍니다{FULL_VIEWS.has(k) && mode === "view" && text.fullFailed ? " — 전체를 받지 못했습니다" : ""}.
          </p>
        )}
        {draw(t)}
      </>
    );
  };
  const code = () =>
    textBody((t) => (
      <>
        {lineMissing !== null && line ? <p className="files-band files-band--warn">이 파일은 {lineMissing}줄이라 {line}번째 줄이 없습니다</p> : null}
        <CodeView text={t} line={line} onLineMissing={setLineMissing} />
      </>
    ));

  let body: ReactNode;
  if (tooBig && k !== "audio" && k !== "video" && k !== "binary" && k !== "pdf") body = <Fail f={{ kind: "too-large", message: "20MB가 넘는 파일은 OTTO에서 받을 수 없습니다. 장비에서 여세요." }} />;
  else
    switch (k) {
      case "locked":
        body = <Unviewable reason="열 수 없는 링크입니다" />;
        break;
      case "html":
        body =
          mode === "code" ? (
            code()
          ) : (
            <HtmlPreview
              host={host}
              sessionId={sessionId}
              path={path}
              canEdit={viewportWide && isHtmlPath(path) && !isSecretFile(path) && (entry?.size ?? 0) <= 5 * 1024 * 1024}
              editBlockedWhy={!viewportWide ? "편집은 넓은 화면(PC)에서 할 수 있습니다" : (entry?.size ?? 0) > 5 * 1024 * 1024 ? "5MB 가 넘는 HTML 은 편집할 수 없습니다" : null}
            />
          );
        break;
      case "svg":
        body = mode === "code" ? code() : <ImageView src={filesViewUrl(host, sessionId, path)} alt={name} downloadHref={rawDownload} />;
        break;
      case "audio":
      case "video":
        body = <MediaView src={filesViewUrl(host, sessionId, path)} kind={k} />;
        break;
      case "xlsx":
      case "docx":
        body = !bytes ? (
          <p className="files-wait">받는 중…</p>
        ) : "fail" in bytes ? (
          <Fail f={bytes.fail} onRetry={() => setNonce((n) => n + 1)} />
        ) : k === "xlsx" ? (
          <XlsxView bytes={bytes.bytes} fallback={fallback} />
        ) : (
          <DocxView bytes={bytes.bytes} fallback={fallback} />
        );
        break;
      case "pdf":
        body = (
          <div className="files-card">
            <p className="files-card__line">PDF 는 화면 안에 그리지 않습니다.</p>
            <p className="files-card__acts">
              <WordLink label="새 탭에서 열기" onClick={() => window.open(filesRawUrl(host, sessionId, path), "_blank", "noopener")} />
              <span aria-hidden="true"> · </span>
              <DownloadWord href={rawDownload} name={name} />
            </p>
          </div>
        );
        break;
      case "image":
        body = <ImageView src={filesRawUrl(host, sessionId, path)} alt={name} downloadHref={rawDownload} />;
        break;
      case "binary":
        body = <Unviewable reason="글이 아닌 파일이라 보여 줄 수 없습니다" downloadHref={rawDownload} />;
        break;
      case "csv":
        body = mode === "code" ? code() : textBody((t) => <CsvView text={t} tsv={extOf(path) === "tsv"} />);
        break;
      case "json":
        body = mode === "code" ? code() : textBody((t) => <JsonView text={t} lines={extOf(path) !== "json"} fallback={fallback} />);
        break;
      case "ipynb":
        body = mode === "code" ? code() : textBody((t) => <NotebookView text={t} path={path} host={host} sessionId={sessionId} fallback={fallback} />);
        break;
      case "markdown":
        body = mode === "code" ? code() : textBody((t) => <MarkdownView text={t} path={path} host={host} sessionId={sessionId} />);
        break;
      case "text":
        body = code();
        break;
    }

  const size = entry?.size ?? (loaded ? loaded.size : undefined);
  const meta = [scratch ? "스크래치(읽기만)" : null, KIND_LABEL[k], size !== undefined ? sizeText(size) : null, lines !== null && TEXT_VIEWS.has(k) ? `${lines.toLocaleString()}줄` : null, agoText(entry?.mtime ?? loaded?.mtime, now)].filter(Boolean);
  return (
    <article className="files-file" aria-label={`파일 ${path}`}>
      <header className="files-file__head">
        <p className="files-file__path t-mono">{path}</p>
        <h3 className="files-file__name">{name}</h3>
        <p className="files-file__meta t-label">{meta.join(" · ")}</p>
        <p className="files-file__acts">
          {TOGGLE.has(k) && (
            <>
              <WordLink label="보기" current={mode === "view"} onClick={() => setModeSafe("view")} />
              <span aria-hidden="true"> · </span>
              <WordLink label={k === "markdown" ? "원문" : "코드"} current={mode === "code"} onClick={() => setModeSafe("code")} />
              <span aria-hidden="true"> · </span>
            </>
          )}
          {k !== "locked" && !tooBig && <DownloadWord href={rawDownload} name={name} />}
          {fullText !== null && (
            <>
              <span aria-hidden="true"> · </span>
              <WordLink label="내용 복사" onClick={() => void copy()} />
            </>
          )}
          <span aria-hidden="true"> · </span>
          <WordLink label="새로 읽기" onClick={refresh} />
          {!standalone && !scratch && (
            <>
              <span aria-hidden="true"> · </span>
              <WordLink label="새 창" onClick={openWindow} />
            </>
          )}
        </p>
      </header>
      <div className={`files-file__body files-file__body--${k}`}>{body}</div>
    </article>
  );
}

/** 개요: 레포 이름·맨 위 수·안내·README */
function Overview({ host, sessionId, root }: { host: string; sessionId: string; root: FilesList }) {
  const o = overviewOf(root);
  const readme = useText(host, sessionId, o.readme ?? "", root.entries.find((e) => e.path === o.readme)?.mtime, !!o.readme, false, 0);
  return (
    <article className="files-overview" aria-label="개요">
      <h3 className="files-overview__name">{o.name}</h3>
      <p className="files-overview__meta t-label">
        맨 위 폴더 {o.dirs}개 · 파일 {o.files}개{root.git ? " · git 레포" : ""}
      </p>
      <p className="files-overview__hint">목록에서 파일을 고르면 여기에 보입니다. 이름 찾기로 경로에 든 글을 찾을 수 있습니다.</p>
      {o.readme && readme && "r" in readme && (
        <div className="files-overview__readme">
          <MarkdownView text={readme.r.text} path={o.readme} host={host} sessionId={sessionId} />
        </div>
      )}
    </article>
  );
}

/** 트리 줄 하나의 아이콘 대신 글 표시(상자·배지 없이) */
const mark = (e: FileEntry, open: boolean) => (e.type === "dir" ? (open ? "▾" : "▸") : e.locked ? "🔒" : "·");
const skippedWhy = (e: FileEntry) => (e.locked ? "열 수 없는 링크입니다" : e.nested ? "따로 된 레포라 훑지 않음" : "너무 커서 훑지 않음");

/** 파일 탭: 스크래치 파일(O-50)이면 그 파일 하나만, 아니면 레포 트리 + 보기 */
export function FilesTab(p: { host: string; sessionId: string; path: string; line?: number | undefined }) {
  return isScratchPath(p.path) ? <ScratchPane {...p} /> : <RepoFilesTab {...p} />;
}

/** 스크래치 파일 하나(트리 없음 — 스크래치 폴더 목록은 열지 않는다) */
function ScratchPane({ host, sessionId, path, line }: { host: string; sessionId: string; path: string; line?: number | undefined }) {
  return (
    <div className="files-tab files-tab--stack files-tab--notree">
      <p className="files-tab__reopen">
        <WordLink label="레포 목록" onClick={() => (location.hash = filesHash(host, sessionId))} />
      </p>
      <div className="files-view">
        <FileView key={path} host={host} sessionId={sessionId} path={path} line={line} />
      </div>
    </div>
  );
}

/** 레포 트리 + 보기 */
function RepoFilesTab({ host, sessionId, path, line }: { host: string; sessionId: string; path: string; line?: number | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const side = useWide(box, SIDE_BY_SIDE_PX);
  const [nonce, setNonce] = useState(0);
  const [root, setRoot] = useState<FilesList | null>(() => cachedDir(host, sessionId, ""));
  const [rootFail, setRootFail] = useState<FailView | null>(null);
  const [lists, setLists] = useState<Map<string, FilesList>>(() => new Map());
  const [open, setOpen] = useState<Set<string>>(() => new Set(ancestorsOf(path)));
  const [focus, setFocus] = useState<string | null>(path || null);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<FindResult | { fail: FailView } | null>(null);
  const [treeHidden, setTreeHidden] = useState(loadTreeHidden);
  const [listOpen, setListOpen] = useState(!path);
  const treeRef = useRef<HTMLUListElement>(null);

  // 뿌리
  useEffect(() => {
    let alive = true;
    const hit = nonce === 0 ? cachedDir(host, sessionId, "") : null;
    if (hit) {
      setRoot(hit);
      return;
    }
    setRootFail(null);
    filesApi
      .list(host, sessionId, "", nonce > 0)
      .then((l) => {
        rememberDir(host, sessionId, l);
        if (alive) setRoot(l);
      })
      .catch((e: unknown) => {
        if (alive) setRootFail(failView(e));
      });
    return () => {
      alive = false;
    };
  }, [host, sessionId, nonce]);

  // 펼친 폴더의 목록(지연)
  useEffect(() => {
    let alive = true;
    for (const d of open) {
      if (lists.has(d)) continue;
      const hit = cachedDir(host, sessionId, d);
      if (hit) {
        setLists((m) => new Map(m).set(d, hit));
        continue;
      }
      filesApi
        .list(host, sessionId, d)
        .then((l) => {
          rememberDir(host, sessionId, l);
          if (alive) setLists((m) => new Map(m).set(d, l));
        })
        .catch(() => {
          // 못 연 폴더는 접는다(까닭은 줄에 보이지 않지만 다시 펼치면 다시 묻는다)
          if (alive) setOpen((s) => new Set([...s].filter((x) => x !== d)));
        });
    }
    return () => {
      alive = false;
    };
  }, [open, lists, host, sessionId]);

  // 고른 파일이 바뀌면 그 위 폴더를 펼친다. 좁은 배치에서는 목록을 접는다
  useEffect(() => {
    if (!path) return;
    setOpen((s) => {
      const need = ancestorsOf(path).filter((a) => !s.has(a));
      return need.length ? new Set([...s, ...need]) : s;
    });
    setFocus(path);
    setListOpen(false);
  }, [path]);

  // 이름 찾기(250ms 쉼)
  useEffect(() => {
    const t = q.trim();
    if (!t) {
      setFound(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      filesApi
        .find(host, sessionId, t)
        .then((r) => alive && setFound(r))
        .catch((e: unknown) => alive && setFound({ fail: failView(e) }));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, host, sessionId, nonce]);

  const rows = useMemo(() => treeRows(root, lists, open), [root, lists, open]);
  // 고른 파일 줄을 목록 안에 보이게(한 번 — 펼친 폴더 목록이 다 온 뒤)
  const shown = useRef("");
  useEffect(() => {
    if (!path || shown.current === path) return;
    const el = treeRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);
    if (!el) return;
    shown.current = path;
    el.scrollIntoView({ block: "nearest" });
  }, [path, rows]);

  const pick = useCallback(
    (p: string) => {
      if (p === path) {
        setListOpen(false);
        return;
      }
      if (!confirmLeaveFiles()) return;
      location.hash = filesHash(host, sessionId, p);
    },
    [host, sessionId, path],
  );
  const toggle = (p: string, to?: boolean) =>
    setOpen((s) => {
      const n = new Set(s);
      const want = to ?? !n.has(p);
      if (want) n.add(p);
      else for (const x of [...n]) if (x === p || x.startsWith(`${p}/`)) n.delete(x);
      return n;
    });
  const refreshAll = () => {
    if (!confirmLeaveFiles()) return;
    forgetDirs(host, sessionId);
    setLists(new Map());
    setNonce((n) => n + 1);
  };
  const onTreeKey = (e: ReactKeyboardEvent) => {
    const mv = treeKey(rows, focus, e.key);
    if (!mv) return;
    e.preventDefault();
    if ("focus" in mv) {
      setFocus(mv.focus);
      requestAnimationFrame(() => treeRef.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(mv.focus)}"]`)?.focus());
    } else toggle(mv.toggle, mv.open);
  };
  const hideTree = (v: boolean) => {
    setTreeHidden(v);
    saveTreeHidden(v);
  };

  if (rootFail) return <div className="files-tab files-tab--fail"><Fail f={rootFail} onRetry={() => setNonce((n) => n + 1)} /></div>;

  const partial = root?.partial || (found && "matches" in found && found.partial);
  const showTree = side ? !treeHidden : listOpen || !path;
  const tree = (
    <nav className="files-tree" aria-label="파일 목록">
      <div className="files-tree__head">
        <input
          className="files-find"
          type="search"
          placeholder="이름 찾기"
          aria-label="파일 이름 찾기"
          value={q}
          maxLength={100}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQ("");
          }}
        />
        <WordLink label="↻" ariaLabel="목록 새로 읽기" onClick={refreshAll} />
        {side && <WordLink label="접기" ariaLabel="목록 접기" onClick={() => hideTree(true)} />}
      </div>
      {partial && (
        <p className="files-band files-band--warn" role="status">
          일부만 보임 — 파일이 5만 개를 넘거나 32단계보다 깊어 그 아래는 훑지 않았습니다. 파일 이름 찾기도 보인 파일 안에서만 찾습니다.
        </p>
      )}
      {q.trim() ? (
        !found ? (
          <p className="files-wait">찾는 중…</p>
        ) : "fail" in found ? (
          <Fail f={found.fail} />
        ) : found.matches.length === 0 ? (
          <p className="files-empty">찾은 파일이 없습니다</p>
        ) : (
          <ul className="files-found">
            {found.matches.map((m) => (
              <li key={m.path}>
                <button type="button" className={`files-row${m.path === path ? " files-row--on" : ""}`} onClick={() => pick(m.path)}>
                  <span className="files-row__name">{m.name}</span>
                  <span className="files-row__dir t-mono">{parentOf(m.path)}</span>
                </button>
              </li>
            ))}
            {found.truncated && <li className="files-empty">200개까지만 보입니다 — 더 좁혀 찾으세요</li>}
          </ul>
        )
      ) : !root ? (
        <p className="files-wait">목록을 읽는 중…</p>
      ) : root.entries.length === 0 ? (
        <p className="files-empty">
          보여 줄 파일이 없습니다 <WordLink label="다시 읽기" onClick={refreshAll} />
        </p>
      ) : (
        <ul className="files-rows" role="tree" aria-label="폴더 트리" ref={treeRef} onKeyDown={onTreeKey}>
          {rows.map((r) => {
            const e = r.entry;
            const on = e.path === path;
            const tab = (focus ?? rows[0]!.entry.path) === e.path ? 0 : -1;
            return (
              <li key={e.path} role="none">
                <button
                  type="button"
                  role="treeitem"
                  aria-level={r.depth + 1}
                  aria-expanded={e.type === "dir" ? r.open : undefined}
                  aria-selected={on}
                  data-path={e.path}
                  tabIndex={tab}
                  className={`files-row files-row--d${Math.min(r.depth, 12)}${on ? " files-row--on" : ""}${e.locked ? " files-row--locked" : ""}`}
                  onFocus={() => setFocus(e.path)}
                  onClick={() => (e.type === "dir" ? toggle(e.path) : pick(e.path))}
                >
                  <span className="files-row__mark" aria-hidden="true">
                    {mark(e, r.open)}
                  </span>
                  <span className="files-row__name">{e.name}</span>
                  {e.type === "file" && e.size !== undefined && <span className="files-row__size t-mono">{sizeText(e.size)}</span>}
                </button>
                {r.open && (e.skipped || e.locked) && <p className={`files-row__why files-row--d${Math.min(r.depth + 1, 12)}`}>{skippedWhy(e)}</p>}
                {r.loading && <p className={`files-row__why files-row--d${Math.min(r.depth + 1, 12)}`}>읽는 중…</p>}
              </li>
            );
          })}
          {root.truncated && <li className="files-empty">이 폴더는 2,000개까지만 보입니다</li>}
        </ul>
      )}
    </nav>
  );

  return (
    <div className={`files-tab${side ? " files-tab--side" : " files-tab--stack"}${showTree ? "" : " files-tab--notree"}`} ref={box}>
      {showTree && tree}
      {!showTree && (
        <p className="files-tab__reopen">
          <WordLink label={side ? "목록 펴기" : "목록"} onClick={() => (side ? hideTree(false) : setListOpen(true))} />
        </p>
      )}
      <div className="files-view">
        {path ? (
          <FileView key={path} host={host} sessionId={sessionId} path={path} line={line} onReloadList={refreshAll} />
        ) : root ? (
          <Overview host={host} sessionId={sessionId} root={root} />
        ) : null}
      </div>
    </div>
  );
}

/** 새 창(목록 없이 파일 하나) — root.tsx 가 #/file-window/… 면 이것만 그린다 */
export function FileWindow({ host, sessionId, path, line }: { host: string; sessionId: string; path: string; line?: number | undefined }) {
  useEffect(() => {
    document.title = `${path.slice(path.lastIndexOf("/") + 1)} — OTTO`;
  }, [path]);
  return (
    <main className="files-window">
      <FileView host={host} sessionId={sessionId} path={path} line={line} standalone />
    </main>
  );
}

export { FilesError };
