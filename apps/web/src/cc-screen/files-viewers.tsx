// 파일 탭 뷰어(명세 4.1·4.2 — decisions O-24). 파일 글은 React 글자 마디로만 넣는다(HTML 로 해석하지 않음). 마크다운도 원시 HTML 을 버린다.
//
// 실패 약속(부르는 쪽이 지킬 것): 형식을 못 읽을 수 있는 뷰어(JsonView·NotebookView·XlsxView·DocxView)는 throw 하지 않고
// `fallback(reason)` 이 돌려준 것을 그 자리에 그린다. fallback 을 주지 않으면 Unviewable(단추 없이 까닭만)을 그린다.
// 부르는 쪽은 보통 `fallback={(r) => <Unviewable reason={r} onCode={…} downloadHref={…} />}` 를 넘긴다.
// CsvView 는 실패하지 않는다(모든 글이 표가 된다). CodeView 는 줄 번호가 파일보다 크면 onLineMissing(줄 수)을 부른다(그리기 뒤 한 번).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import { FILES_JSONL_LINES, FILES_NB_OUTPUT_MAX } from "@otto/shared/files";
import { MD_PLUGINS } from "../markdown-links.ts";
import { CodeBlock } from "../code-block.tsx";
import { filesHash } from "../nav.ts";
import { LensRail } from "../design/index.ts";
import { filesRawUrl } from "./files-api.ts";
import { baseOf, imageTarget, isExternal, lineCountOf, linkTarget, parseCsv, stripAnsi } from "./files-md-model.ts";
import { OfficeError, parseDocx, parseXlsx, type DocxBlock, type Xlsx } from "./files-office.ts";
import { t as tr, useT } from "../i18n.ts";
import "./files-viewers.css";

export type Fallback = (reason: string) => ReactNode;
const defaultFallback: Fallback = (reason) => <Unviewable reason={reason} />;

// ── 못 그림 ──
/** 「이 형식으로 보여 줄 수 없습니다」 + 까닭 + [코드로 보기]·[내려받기] */
export function Unviewable({ reason, onCode, downloadHref }: { reason: string; onCode?: (() => void) | undefined; downloadHref?: string | undefined }) {
  useT();
  return (
    <div className="files-unviewable" role="note">
      <p className="t-body files-unviewable__line">{tr("session.filesViewersUnviewable")}</p>
      <p className="t-caption files-unviewable__why">{reason}</p>
      {(onCode || downloadHref) && (
        <p className="d-words files-unviewable__acts">
          {onCode && (
            <button type="button" className="d-word" onClick={onCode}>
              <span className="d-word__text">{tr("session.filesViewersViewAsCode")}</span>
            </button>
          )}
          {onCode && downloadHref && (
            <span className="d-words__sep" aria-hidden="true">
              ·
            </span>
          )}
          {downloadHref && <DownloadWord href={downloadHref} />}
        </p>
      )}
    </div>
  );
}

/** 「내려받기」 낱말(design WordLink 는 download 를 받지 않아 여기 따로) */
export function DownloadWord({ href, label, name }: { href: string; label?: string; name?: string }) {
  useT();
  return (
    <a className="d-word" href={href} download={name ?? ""}>
      <span className="d-word__text">{label ?? tr("session.filesViewersDownload")}</span>
    </a>
  );
}

// ── 코드 보기 ──
/**
 * 줄 번호 코드 보기: 줄 번호는 글 마디 하나("1\n2\n…" — 큰 파일도 빠르게), 번호와 글이 한 스크롤 칸 안에서 함께 굴러간다.
 * line(1부터)이면 그 줄에 띠를 두르고 가운데로 굴린다. 파일보다 크면 onLineMissing(줄 수).
 */
/** el 이나 그 위에서 실제로 굴러가는 첫 칸(없으면 el) */
function scrollerOf(el: HTMLElement): HTMLElement {
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return el;
}

export function CodeView({ text, line, onLineMissing }: { text: string; line?: number | null | undefined; onLineMissing?: ((lineCount: number) => void) | undefined }) {
  useT();
  const count = useMemo(() => Math.max(1, lineCountOf(text)), [text]);
  const nums = useMemo(() => {
    let s = "";
    for (let k = 1; k <= count; k++) s += k === count ? `${k}` : `${k}\n`;
    return s;
  }, [count]);
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLPreElement>(null);
  const [band, setBand] = useState<{ top: number; height: number } | null>(null);
  const want = line && line > 0 ? line : null;
  useLayoutEffect(() => {
    if (!want || want > count) {
      setBand(null);
      return;
    }
    const pre = textRef.current;
    const box = boxRef.current;
    if (!pre || !box) return;
    // 줄 높이는 잰 값으로(글꼴·글자 크기 설정이 바뀌어도 맞게)
    const cs = getComputedStyle(pre);
    const lh = parseFloat(cs.lineHeight) || pre.scrollHeight / count;
    const top = pre.offsetTop + (parseFloat(cs.paddingTop) || 0) + (want - 1) * lh;
    setBand({ top, height: lh });
    // 굴릴 칸: 코드 상자가 높이 제한 없이 다 펼쳐지면(파일 탭 보기 칸) 위쪽의 굴러가는 칸
    // 처음 그릴 때는 바깥 칸 높이가 아직 안 잡혀 있을 수 있어 다음 그림 틀에서 한 번 더
    const go = () => {
      const sc = scrollerOf(box);
      const at = sc === box ? top : box.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop + top;
      sc.scrollTop = Math.max(0, at - sc.clientHeight / 2 + lh / 2);
    };
    go();
    const raf = requestAnimationFrame(go);
    return () => cancelAnimationFrame(raf);
  }, [want, count, text]);
  useEffect(() => {
    if (want && want > count) onLineMissing?.(count);
    // onLineMissing 은 바뀌어도 다시 부르지 않는다(줄·글이 바뀔 때만)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want, count]);
  return (
    <div className="files-code" ref={boxRef} tabIndex={0} aria-label={tr("session.filesViewersCodeAria")}>
      <div className="files-code__grid">
        {/* 띠는 글 밑에 깔린다(글이 뒤에 그려져 위에 온다) */}
        {band && <div className="files-code__band" style={{ top: band.top, height: band.height }} aria-hidden="true" />}
        <pre className="files-code__nums" aria-hidden="true">
          {nums}
        </pre>
        <pre className="files-code__text" ref={textRef}>
          {text}
        </pre>
      </div>
    </div>
  );
}

// ── 그림 크게 보기 ──
/** 그림 크게 보기: 어두운 판 위 그림 하나 + 위 한 줄 「받기 · 닫기」. Esc·바깥 누름으로 닫는다 */
export function Lightbox({ src, alt, download, onClose }: { src: string; alt: string; download: string | null; onClose: () => void }) {
  useT();
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="files-zoom" role="dialog" aria-modal="true" aria-label={tr("session.filesViewersZoomAria", { name: alt || tr("session.filesViewersImage") })} onClick={onClose}>
      <p className="files-zoom__bar d-words" onClick={(e) => e.stopPropagation()}>
        <span className="t-caption files-zoom__name">{alt}</span>
        {download && <DownloadWord href={download} label={tr("session.filesViewersSave")} name={alt || tr("session.filesViewersImage")} />}
        <button ref={closeRef} type="button" className="d-word" onClick={onClose}>
          <span className="d-word__text">{tr("session.filesViewersClose")}</span>
        </button>
      </p>
      <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
    </div>
  );
}

/** 그림(누르면 크게) */
export function ImageView({ src, alt, downloadHref }: { src: string; alt: string; downloadHref?: string | undefined }) {
  useT();
  const [zoom, setZoom] = useState(false);
  return (
    <figure className="files-figure">
      <button type="button" className="files-figure__btn" onClick={() => setZoom(true)} aria-label={tr("session.filesViewersZoomAria", { name: alt })}>
        <img src={src} alt={alt} />
      </button>
      <figcaption className="t-caption">{tr("session.filesViewersTapToZoom")}</figcaption>
      {zoom && <Lightbox src={src} alt={alt} download={downloadHref ?? null} onClose={() => setZoom(false)} />}
    </figure>
  );
}

/** 소리·영상 재생기(원본 길 — Range 를 받는다). 브라우저가 못 트는 형식이면 까닭과 내려받기 */
export function MediaView({ src, kind, downloadHref }: { src: string; kind: "audio" | "video"; downloadHref?: string | undefined }) {
  useT();
  const [bad, setBad] = useState(false);
  if (bad) return <Unviewable reason={tr("session.mediaCantPlay")} downloadHref={downloadHref} />;
  return (
    <figure className="files-figure">
      {kind === "video" ? <video src={src} controls playsInline preload="metadata" onError={() => setBad(true)} onLoadedMetadata={(e) => e.currentTarget.videoWidth === 0 && setBad(true)} /> : <audio src={src} controls preload="metadata" onError={() => setBad(true)} />}
      <figcaption className="t-caption">{tr("session.filesViewersMediaHint")}</figcaption>
    </figure>
  );
}

// ── 마크다운 ──
function MdCodeBlock(props: ComponentProps<typeof CodeBlock>) {
  return <CodeBlock {...props} copyAs="word" />;
}

/**
 * 마크다운 → React DOM. 원문 HTML 은 그리지 않는다(react-markdown 기본: HTML 마디를 버림).
 * 링크: 레포 안 파일이면 파일 탭 주소로(.git 안·비밀 이름은 글자만), http·https·mailto 면 새 탭, 그 밖은 글자만.
 * 그림: 레포 안 그림이면 원본 주소로 그리고 누르면 크게. 레포 밖·http·data 는 그리지 않고 링크(또는 글자)만.
 * host 가 비면(레포를 모르는 자리) 레포 그림·링크도 글자만.
 */
export function MarkdownView({ text, path, host, sessionId, lead = false }: { text: string; path: string; host: string; sessionId: string; lead?: boolean }) {
  useT();
  const [zoom, setZoom] = useState<{ path: string; alt: string } | null>(null);
  const repo = !!host && !!sessionId;
  const components = useMemo<Components>(
    () => ({
      pre: MdCodeBlock,
      a: ({ node: _n, href, children }) => {
        const h = href ?? "";
        const inside = repo ? linkTarget(h, path) : null;
        if (inside) return <a href={filesHash(host, sessionId, inside)}>{children}</a>;
        if (isExternal(h))
          return (
            <a href={h} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          );
        return <span className="files-md__deadlink">{children}</span>;
      },
      img: ({ node: _n, src, alt }) => {
        const s = typeof src === "string" ? src : "";
        const target = repo ? imageTarget(s, path) : null;
        const label = alt || baseOf(s) || tr("session.filesViewersImage");
        if (target)
          return (
            <button type="button" className="files-md__img" onClick={() => setZoom({ path: target, alt: alt ?? "" })} aria-label={tr("session.filesViewersZoomAria", { name: label })}>
              <img src={filesRawUrl(host, sessionId, target)} alt={alt ?? ""} loading="lazy" />
            </button>
          );
        return isExternal(s) ? (
          <a className="files-md__imglink" href={s} target="_blank" rel="noreferrer noopener">
            {tr("session.filesViewersImageLink", { name: label })}
          </a>
        ) : (
          <span className="files-md__imglink">{tr("session.filesViewersImageBadLink", { name: label })}</span>
        );
      },
    }),
    [path, host, sessionId, repo],
  );
  return (
    <>
      <div className={`files-md${lead ? " files-md--lead" : ""}`}>
        {/* 주소 검사는 위 a·img 가 한다(그래서 기본 주소 바꾸기는 끈다 — data: 그림도 링크 글로 보이게) */}
        <Markdown remarkPlugins={MD_PLUGINS} urlTransform={(u) => u} components={components}>
          {text}
        </Markdown>
      </div>
      {zoom && <Lightbox src={filesRawUrl(host, sessionId, zoom.path)} alt={zoom.alt} download={filesRawUrl(host, sessionId, zoom.path, true)} onClose={() => setZoom(null)} />}
    </>
  );
}

// ── CSV·TSV ──
const colName = (i: number) => {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
};

function Grid({ rows, label }: { rows: string[][]; label: string }) {
  const width = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return (
    <div className="files-grid" tabIndex={0} aria-label={label}>
      <table className="files-grid__table">
        <thead>
          <tr>
            <th className="files-grid__corner" />
            {Array.from({ length: width }, (_, i) => (
              <th key={i} scope="col">
                {colName(i)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, ri) => (
            <tr key={ri}>
              <th scope="row" className="files-grid__rownum">
                {ri + 1}
              </th>
              {Array.from({ length: width }, (_, ci) => (
                <td key={ci}>{r[ci] ?? ""}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** CSV·TSV 표(5,000행 × 100열, 넘으면 잘렸다는 글) */
export function CsvView({ text, tsv }: { text: string; tsv: boolean }) {
  useT();
  const csv = useMemo(() => parseCsv(text, tsv ? "\t" : ","), [text, tsv]);
  return (
    <div className="files-csv">
      {csv.cut && <p className="t-caption files-cut">{tr("session.filesViewersCsvCut")}</p>}
      <Grid rows={csv.rows} label={tsv ? tr("session.filesViewersTsvTable") : tr("session.filesViewersCsvTable")} />
    </div>
  );
}

// ── JSON ──
type JsonParsed = { ok: true; roots: { value: unknown; line?: number }[]; cut: boolean } | { ok: false; reason: string };
export function parseJsonView(text: string, lines: boolean): JsonParsed {
  if (!lines) {
    try {
      return { ok: true, roots: [{ value: JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) }], cut: false };
    } catch (e) {
      return { ok: false, reason: tr("session.filesViewersJsonFailed", { error: e instanceof Error ? e.message : String(e) }) };
    }
  }
  const roots: { value: unknown; line: number }[] = [];
  const ls = text.split(/\r?\n/);
  let cut = false;
  for (let k = 0; k < ls.length; k++) {
    const s = ls[k]!.trim();
    if (!s) continue;
    if (roots.length >= FILES_JSONL_LINES) {
      cut = true;
      break;
    }
    try {
      roots.push({ value: JSON.parse(s), line: k + 1 });
    } catch (e) {
      return { ok: false, reason: tr("session.filesViewersJsonLineFailed", { line: k + 1, error: e instanceof Error ? e.message : String(e) }) };
    }
  }
  return { ok: true, roots, cut };
}

/** 한 마디에서 펼쳐 보이는 자식 수(그 밖은 「… N개 더」) */
const JSON_CHILD_MAX = 2000;

function JsonLeaf({ v }: { v: unknown }) {
  if (v === null) return <span className="files-json__null">null</span>;
  if (typeof v === "string") return <span className="files-json__str">{JSON.stringify(v)}</span>;
  if (typeof v === "number") return <span className="files-json__num">{String(v)}</span>;
  if (typeof v === "boolean") return <span className="files-json__bool">{String(v)}</span>;
  return <span>{String(v)}</span>;
}

function JsonNode({ k, v, depth }: { k: string | null; v: unknown; depth: number }) {
  useT();
  const key = k !== null ? <span className="files-json__key">{k}: </span> : null;
  if (v === null || typeof v !== "object")
    return (
      <div className="files-json__row">
        {key}
        <JsonLeaf v={v} />
      </div>
    );
  const arr = Array.isArray(v);
  const entries: [string, unknown][] = arr ? (v as unknown[]).map((x, i) => [String(i), x]) : Object.entries(v as Record<string, unknown>);
  const sum = arr ? `[${entries.length}]` : `{${entries.length}}`;
  if (!entries.length)
    return (
      <div className="files-json__row">
        {key}
        <span className="files-json__sum">{arr ? "[]" : "{}"}</span>
      </div>
    );
  return (
    <details className="files-json__node" open={depth < 2}>
      <summary className="files-json__row">
        {key}
        <span className="files-json__sum">{sum}</span>
      </summary>
      <div className="files-json__kids">
        {entries.slice(0, JSON_CHILD_MAX).map(([ck, cv]) => (
          <JsonNode key={ck} k={ck} v={cv} depth={depth + 1} />
        ))}
        {entries.length > JSON_CHILD_MAX && <p className="t-caption files-json__more">{tr("session.filesViewersJsonMore", { count: entries.length - JSON_CHILD_MAX, n: (entries.length - JSON_CHILD_MAX).toLocaleString("en-US") })}</p>}
      </div>
    </details>
  );
}

/** JSON 접는 나무(lines: .jsonl·.ndjson — 줄마다 뿌리, 5,000줄) */
export function JsonView({ text, lines, fallback = defaultFallback }: { text: string; lines: boolean; fallback?: Fallback }) {
  useT();
  const p = useMemo(() => parseJsonView(text, lines), [text, lines]);
  if (!p.ok) return <>{fallback(p.reason)}</>;
  return (
    <div className="files-json">
      {p.cut && <p className="t-caption files-cut">{tr("session.filesViewersJsonlCut", { n: FILES_JSONL_LINES.toLocaleString("en-US") })}</p>}
      {p.roots.map((r, i) => (
        <JsonNode key={i} k={r.line !== undefined ? tr("session.filesViewersJsonlRow", { line: r.line }) : null} v={r.value} depth={lines ? 1 : 0} />
      ))}
    </div>
  );
}

// ── 노트북 ──
type NbOutput = { kind: "text"; text: string; cut: boolean; error?: boolean } | { kind: "image"; src: string } | { kind: "md"; text: string };
type NbCell = { kind: "markdown" | "code" | "raw"; source: string; count: number | null; outputs: NbOutput[] };

const joinSrc = (s: unknown): string => (Array.isArray(s) ? s.map((x) => (typeof x === "string" ? x : "")).join("") : typeof s === "string" ? s : "");
const capOut = (t: string): { text: string; cut: boolean } => (t.length > FILES_NB_OUTPUT_MAX ? { text: t.slice(0, FILES_NB_OUTPUT_MAX), cut: true } : { text: t, cut: false });
const B64_RE = /^[A-Za-z0-9+/=\s]+$/;

export function parseNotebook(text: string): { ok: true; cells: NbCell[] } | { ok: false; reason: string } {
  let nb: unknown;
  try {
    nb = JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: tr("session.filesViewersNbJsonFailed", { error: e instanceof Error ? e.message : String(e) }) };
  }
  const cells = (nb as { cells?: unknown })?.cells;
  if (!Array.isArray(cells)) return { ok: false, reason: tr("session.filesViewersNbNoCells") };
  const out: NbCell[] = [];
  for (const c of cells as Record<string, unknown>[]) {
    const kind = c?.cell_type === "markdown" ? "markdown" : c?.cell_type === "code" ? "code" : "raw";
    const outputs: NbOutput[] = [];
    for (const o of Array.isArray(c?.outputs) ? (c.outputs as Record<string, unknown>[]) : []) {
      const t = o?.output_type;
      if (t === "stream") outputs.push({ kind: "text", ...capOut(joinSrc(o.text)), ...(o.name === "stderr" ? { error: true } : {}) });
      else if (t === "error") outputs.push({ kind: "text", ...capOut(stripAnsi(Array.isArray(o.traceback) ? joinSrc((o.traceback as unknown[]).map((x) => `${String(x)}\n`)) : `${String(o.ename)}: ${String(o.evalue)}`)), error: true });
      else if (t === "execute_result" || t === "display_data") {
        const d = (o.data ?? {}) as Record<string, unknown>;
        const img = (["image/png", "image/jpeg"] as const).find((m) => typeof joinSrc(d[m]) === "string" && joinSrc(d[m]).length > 0);
        if (img) {
          const b = joinSrc(d[img]).replace(/\s+/g, "");
          if (B64_RE.test(b) && b.length <= 8 * 1024 * 1024) outputs.push({ kind: "image", src: `data:${img};base64,${b}` });
          else outputs.push({ kind: "text", text: tr("session.filesViewersNbBadImage"), cut: false });
        } else if (d["text/markdown"] !== undefined) outputs.push({ kind: "md", text: capOut(joinSrc(d["text/markdown"])).text });
        else if (d["text/plain"] !== undefined) outputs.push({ kind: "text", ...capOut(joinSrc(d["text/plain"])) });
        else outputs.push({ kind: "text", text: tr("session.filesViewersNbUnknownOutput", { kinds: Object.keys(d).join(", ") || tr("session.filesViewersNbNone") }), cut: false });
      }
    }
    const ec = c?.execution_count;
    out.push({ kind, source: joinSrc(c?.source), count: typeof ec === "number" ? ec : null, outputs });
  }
  return { ok: true, cells: out };
}

/** 노트북 셀(마크다운 셀은 안전한 마크다운, 코드 셀은 원문 + 출력 — 출력 하나 20,000자) */
export function NotebookView({ text, path = "", host = "", sessionId = "", fallback = defaultFallback }: { text: string; path?: string; host?: string; sessionId?: string; fallback?: Fallback }) {
  useT();
  const p = useMemo(() => parseNotebook(text), [text]);
  if (!p.ok) return <>{fallback(p.reason)}</>;
  if (!p.cells.length) return <p className="t-caption files-cut">{tr("session.filesViewersNbEmpty")}</p>;
  return (
    <div className="files-nb">
      {p.cells.map((c, i) => (
        <section key={i} className={`files-nb__cell files-nb__cell--${c.kind}`}>
          {c.kind === "markdown" ? (
            <MarkdownView text={c.source} path={path} host={host} sessionId={sessionId} />
          ) : (
            <>
              <p className="t-label files-nb__count">{c.kind === "code" ? `In [${c.count ?? " "}]` : "raw"}</p>
              <pre className="files-nb__src">{c.source}</pre>
              {c.outputs.map((o, k) =>
                o.kind === "image" ? (
                  <img key={k} className="files-nb__img" src={o.src} alt={tr("session.filesViewersNbOutputImage", { n: k + 1 })} />
                ) : o.kind === "md" ? (
                  <MarkdownView key={k} text={o.text} path={path} host={host} sessionId={sessionId} />
                ) : (
                  <div key={k} className="files-nb__out">
                    <pre className={`files-nb__text${o.error ? " files-nb__text--err" : ""}`}>{o.text}</pre>
                    {o.cut && <p className="t-caption files-cut">{tr("session.filesViewersNbOutputCut", { n: FILES_NB_OUTPUT_MAX.toLocaleString("en-US") })}</p>}
                  </div>
                ),
              )}
            </>
          )}
        </section>
      ))}
    </div>
  );
}

// ── xlsx·docx ──
type Loaded<T> = { kind: "loading" } | { kind: "ok"; v: T } | { kind: "fail"; reason: string };
function useParsed<T>(bytes: ArrayBuffer, parse: (b: ArrayBuffer) => Promise<T>): Loaded<T> {
  const [st, setSt] = useState<Loaded<T>>({ kind: "loading" });
  useEffect(() => {
    let live = true;
    setSt({ kind: "loading" });
    parse(bytes).then(
      (v) => live && setSt({ kind: "ok", v }),
      (e: unknown) => live && setSt({ kind: "fail", reason: e instanceof OfficeError ? e.message : tr("session.filesViewersUnpackFailed", { error: e instanceof Error ? e.message : String(e) }) }),
    );
    return () => {
      live = false;
    };
  }, [bytes, parse]);
  return st;
}


/** xlsx 시트 표(시트 고르기 — 시트당 2,000행 × 100열) */
export function XlsxView({ bytes, fallback = defaultFallback }: { bytes: ArrayBuffer; fallback?: Fallback }) {
  useT();
  const st = useParsed<Xlsx>(bytes, parseXlsx);
  const [pick, setPick] = useState("0");
  if (st.kind === "loading") return <p className="t-caption files-wait">{tr("session.filesViewersXlsxLoading")}</p>;
  if (st.kind === "fail") return <>{fallback(st.reason)}</>;
  return <XlsxSheets x={st.v} pick={pick} onPick={setPick} />;
}
/** 푼 결과 그리기(시험에서 바로 부른다) */
export function XlsxSheets({ x, pick, onPick }: { x: Xlsx; pick: string; onPick: (id: string) => void }) {
  useT();
  const idx = Math.min(Number(pick) || 0, x.sheets.length - 1);
  const sheet = x.sheets[idx]!;
  return (
    <div className="files-xlsx">
      {x.sheets.length > 1 && <LensRail<string> label={tr("session.filesViewersSheet")} items={x.sheets.map((s, i) => ({ id: String(i), label: s.name }))} value={String(idx)} onChange={onPick} />}
      {sheet.truncated && <p className="t-caption files-cut">{tr("session.filesViewersXlsxCut")}</p>}
      {sheet.rows.length ? <Grid rows={sheet.rows} label={tr("session.filesViewersSheetLabel", { name: sheet.name })} /> : <p className="t-caption files-cut">{tr("session.filesViewersSheetEmpty")}</p>}
      <p className="t-caption files-office__note">{tr("session.filesViewersOfficeNote")}</p>
    </div>
  );
}

/** docx 글(제목·번호 목록·표, 못 그리는 것은 자리만) */
export function DocxView({ bytes, fallback = defaultFallback }: { bytes: ArrayBuffer; fallback?: Fallback }) {
  useT();
  const st = useParsed<DocxBlock[]>(bytes, parseDocx);
  if (st.kind === "loading") return <p className="t-caption files-wait">{tr("session.filesViewersDocxLoading")}</p>;
  if (st.kind === "fail") return <>{fallback(st.reason)}</>;
  return <DocxBlocks blocks={st.v} />;
}
export function DocxBlocks({ blocks }: { blocks: DocxBlock[] }) {
  useT();
  return (
    <div className="files-docx">
      <p className="t-caption files-office__note">{tr("session.filesViewersOfficeNote")}</p>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "heading": {
            const H = (`h${Math.min(6, b.level + 1)}` as "h2" | "h3" | "h4" | "h5" | "h6");
            return (
              <H key={i} className={`files-docx__h files-docx__h--${Math.min(b.level, 4)}`}>
                {b.text}
              </H>
            );
          }
          case "para":
            return b.list ? (
              <p key={i} className={`files-docx__p files-docx__li files-docx__li--${Math.min(b.list.level, 8)}`}>
                <span className="files-docx__label">{b.list.label}</span>
                {b.text}
              </p>
            ) : b.text ? (
              <p key={i} className="files-docx__p">
                {b.text}
              </p>
            ) : null;
          case "table":
            return (
              <div key={i} className="files-grid files-docx__table" tabIndex={0} aria-label={tr("session.filesViewersTable")}>
                <table className="files-grid__table">
                  <tbody>
                    {b.rows.map((r, ri) => (
                      <tr key={ri}>
                        {r.map((c, ci) => (
                          <td key={ci}>{c}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "placeholder":
            return (
              <p key={i} className="t-caption files-docx__hole">
                {tr("session.filesViewersDocxHole", { what: b.what })}
              </p>
            );
        }
      })}
    </div>
  );
}
