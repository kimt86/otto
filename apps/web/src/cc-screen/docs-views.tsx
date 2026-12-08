// 문서 탭(3차 D) 보기들: 마크다운(안전한 부분집합 → React DOM, 원문 HTML 은 그리지 않음), NOTES·CURRENT·worklog·research 폴더,
// 그림(크게 보기)·PDF(새 탭)·소리·영상(재생기)·글 파일(코드 블록), 내려받기. 장비 글은 모두 React 글자 마디로만 넣는다(HTML 문자열로 넣지 않음).
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import { MD_PLUGINS } from "../markdown-links.ts";
import { isAudioExt, isImageExt, isMarkdownExt, isPdfExt, isVideoExt } from "@otto/shared/cc-docs";
import { docRawUrl, type DocItem } from "../api.ts";
import { CodeBlock } from "../code-block.tsx";
import { docsHash } from "../nav.ts";
import { Badge, Banner, btnClass, Count, Icon, LinkButton } from "../ui/index.ts";
import {
  baseOf,
  canDownload,
  evidenceParts,
  filterNotes,
  headingId,
  imageTarget,
  isExternal,
  langOf,
  linkTarget,
  NOTES_LINE_LIMIT,
  parseCurrent,
  parseNotes,
  parseWorklog,
  sizeText,
  tooBig,
  withoutOneLine,
  withoutTitle,
  type CurrentDoc,
  type NotesDoc,
  type ResearchFolder,
} from "./docs-model.ts";

export interface DocCtx {
  host: string;
  sessionId: string;
}

/** 자식 글(머리글 id 용) */
function textOf(n: ReactNode): string {
  if (typeof n === "string" || typeof n === "number") return String(n);
  if (Array.isArray(n)) return n.map(textOf).join("");
  if (n && typeof n === "object" && "props" in n) return textOf((n as { props: { children?: ReactNode } }).props.children);
  return "";
}

/** 그림 크게 보기: Esc·배경 누름으로 닫고, 내려받기 버튼 */
export function Lightbox({ src, alt, download, onClose }: { src: string; alt: string; download: string | null; onClose: () => void }) {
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
    <div className="lightbox doc-lightbox" role="dialog" aria-modal="true" aria-label={`그림 크게 보기: ${alt || "그림"}`} onClick={onClose}>
      <div className="doc-lightbox__bar" onClick={(e) => e.stopPropagation()}>
        {download && (
          <LinkButton size="sm" icon="download" href={download} download>
            내려받기
          </LinkButton>
        )}
        <button ref={closeRef} type="button" className={btnClass({ size: "sm" })} onClick={onClose}>
          <span className="ui-btn__in">
            <Icon name="x" size={15} />
            <span className="ui-btn__label">닫기</span>
          </span>
        </button>
      </div>
      <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
    </div>
  );
}

/**
 * 마크다운 → React DOM. 원문 HTML 은 글로도 그리지 않는다(react-markdown 기본: HTML 마디를 버림).
 * 링크: 레포 안 문서면 문서 탭 주소로, http·https·mailto 면 새 탭으로, 그 밖(javascript: 등)은 글자만.
 * 그림: 레포 안 그림이면 원본 주소로 그리고 누르면 크게, 레포 밖·http·data 는 그리지 않고 링크(또는 글자)만.
 */
export function DocMarkdown({ text, docPath, ctx, ids = false }: { text: string; docPath: string; ctx: DocCtx; ids?: boolean }) {
  const [zoom, setZoom] = useState<{ path: string; alt: string } | null>(null);
  const components = useMemo<Components>(() => {
    const heading =
      (Tag: "h1" | "h2" | "h3" | "h4") =>
      ({ node: _n, children }: { node?: unknown; children?: ReactNode }) => <Tag {...(ids ? { id: headingId(textOf(children)) } : {})}>{children}</Tag>;
    return {
      pre: CodeBlock,
      h1: heading("h1"),
      h2: heading("h2"),
      h3: heading("h3"),
      h4: heading("h4"),
      a: ({ node: _n, href, children }) => {
        const h = href ?? "";
        const inside = linkTarget(h, docPath);
        if (inside) return <a href={docsHash(ctx.host, ctx.sessionId, inside)}>{children}</a>;
        if (isExternal(h))
          return (
            <a href={h} target="_blank" rel="noreferrer noopener">
              {children}
            </a>
          );
        return <span className="doc-md__deadlink">{children}</span>;
      },
      img: ({ node: _n, src, alt }) => {
        const s = typeof src === "string" ? src : "";
        const target = imageTarget(s, docPath);
        const label = alt || baseOf(s) || "그림";
        if (target)
          return (
            <button type="button" className="doc-md__img" onClick={() => setZoom({ path: target, alt: alt ?? "" })} aria-label={`그림 크게 보기: ${label}`}>
              <img src={docRawUrl(ctx.host, ctx.sessionId, target)} alt={alt ?? ""} loading="lazy" />
            </button>
          );
        // 레포 밖·주소 꼴: 그리지 않고 링크(http·https)나 글자만
        return isExternal(s) ? (
          <a className="doc-md__imglink" href={s} target="_blank" rel="noreferrer noopener">
            <Icon name="image" size={13} />
            그림: {label}
          </a>
        ) : (
          <span className="doc-md__imglink">
            <Icon name="image" size={13} />
            그림(열 수 없는 주소): {label}
          </span>
        );
      },
    };
  }, [docPath, ctx.host, ctx.sessionId, ids]);
  return (
    <>
      <div className="doc-md sd__reply">
        {/* 주소 검사는 위 a·img 가 한다(그래서 기본 주소 바꾸기는 끈다 — data: 그림도 링크 글로 보이게) */}
        <Markdown remarkPlugins={MD_PLUGINS} urlTransform={(u) => u} components={components}>
          {text}
        </Markdown>
      </div>
      {zoom && <Lightbox src={docRawUrl(ctx.host, ctx.sessionId, zoom.path)} alt={zoom.alt} download={docRawUrl(ctx.host, ctx.sessionId, zoom.path, true)} onClose={() => setZoom(null)} />}
    </>
  );
}

/** 한 줄 글(항목 안 굵게·코드 정도) */
function InlineMd({ text, docPath, ctx }: { text: string; docPath: string; ctx: DocCtx }) {
  return (
    <span className="doc-inline">
      <Markdown
        remarkPlugins={MD_PLUGINS}
        urlTransform={(u) => u}
        allowedElements={["p", "strong", "em", "code", "a", "del"]}
        unwrapDisallowed
        components={{
          p: ({ children }) => <>{children}</>,
          a: ({ node: _n, href, children }) => {
            const inside = linkTarget(href ?? "", docPath);
            if (inside) return <a href={docsHash(ctx.host, ctx.sessionId, inside)}>{children}</a>;
            return isExternal(href ?? "") ? (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            ) : (
              <>{children}</>
            );
          },
        }}
      >
        {text}
      </Markdown>
    </span>
  );
}

const NOTE_LABEL = { decisions: "결정", baselines: "기준값", traps: "함정" } as const;

/** NOTES 보기: 칸별 수, N/100줄, 날짜 배지, 근거 경로 링크, 찾기 */
export function NotesView({ doc, docPath, ctx }: { doc: NotesDoc; docPath: string; ctx: DocCtx }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => filterNotes(doc.sections, q), [doc, q]);
  const over = doc.lines > NOTES_LINE_LIMIT;
  const found = shown.reduce((n, s) => n + s.entries.length, 0);
  return (
    <div className="doc-notes">
      <div className="doc-notes__head">
        <ul className="doc-notes__counts" aria-label="칸별 항목 수">
          {doc.sections.map((s) => (
            <li key={s.key}>
              <a
                href={`#${headingId(s.title)}`}
                onClick={(e) => {
                  e.preventDefault();
                  document.getElementById(headingId(s.title))?.scrollIntoView({ block: "start" });
                }}
              >
                {NOTE_LABEL[s.key]} <b>{s.entries.length}</b>
              </a>
            </li>
          ))}
        </ul>
        <span className={`doc-notes__lines${over ? " doc-notes__lines--over" : ""}`} title="NOTES.md 는 100줄 상한">
          {doc.lines}/{NOTES_LINE_LIMIT}줄
        </span>
        {over && <Badge tone="amber">100줄 넘음</Badge>}
      </div>
      <label className="doc-search">
        <Icon name="search" size={15} />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="칸 안에서 찾기" aria-label="NOTES 칸 안에서 찾기" />
      </label>
      {q.trim() && (
        <p className="doc-muted" role="status">
          「{q.trim()}」 {found}개
        </p>
      )}
      {doc.intro && <p className="doc-muted">{doc.intro}</p>}
      {shown.map((s) => (
        <section key={s.key} className="doc-notes__sec" aria-labelledby={headingId(s.title)}>
          <h3 id={headingId(s.title)} className="doc-notes__title">
            {s.title} <Count n={s.entries.length} />
          </h3>
          {s.entries.length === 0 ? (
            <p className="doc-muted">{q.trim() ? "맞는 항목이 없습니다" : "항목이 없습니다"}</p>
          ) : (
            <ul className="doc-notes__list">
              {s.entries.map((e, i) => (
                <li key={i} className="doc-note">
                  {e.date && <span className="doc-date">{e.date}</span>}
                  <span className="doc-note__text">
                    <InlineMd text={e.text} docPath={docPath} ctx={ctx} />
                  </span>
                  {e.evidence && (
                    <span className="doc-note__ev">
                      <span className="doc-note__evlabel">근거</span>
                      {evidenceParts(e.evidence).map((p, j) =>
                        p.target ? (
                          <a key={j} className="doc-note__evlink" href={docsHash(ctx.host, ctx.sessionId, p.target)}>
                            {p.text}
                          </a>
                        ) : (
                          <span key={j}>{p.text}</span>
                        ),
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

const CURRENT_ICON = { doing: "clock", now: "info", left: "check", ask: "question" } as const;

/** CURRENT 보기: 네 칸 카드, 「사용자가 답해야 하는 것」 강조·개수, 3일 넘으면 오래됨 */
export function CurrentView({ doc, docPath, ctx }: { doc: CurrentDoc; docPath: string; ctx: DocCtx }) {
  return (
    <div className="doc-current">
      <div className="doc-current__head">
        <span className="doc-muted">마지막 갱신 {doc.updated ?? "모름"}</span>
        {doc.stale && <Badge tone="amber">오래됨</Badge>}
        {doc.askCount > 0 && (
          <Badge tone="amber" icon="question">
            답해야 할 것 {doc.askCount}개
          </Badge>
        )}
      </div>
      <div className="doc-current__cards">
        {doc.cards.map((c) => (
          <section key={c.key} className={`ui-card doc-ccard doc-ccard--${c.key}${c.key === "ask" && c.count > 0 ? " doc-ccard--hot" : ""}`} aria-label={c.title}>
            <h3 className="doc-ccard__title">
              <Icon name={CURRENT_ICON[c.key]} size={15} />
              {c.title}
              {c.key === "ask" ? <Count n={c.count} label={`답해야 할 것 ${c.count}개`} /> : <span className="doc-ccard__n" aria-label={`항목 ${c.count}개`}>{c.count}</span>}
            </h3>
            <div className="doc-ccard__body">{c.body ? <DocMarkdown text={c.body} docPath={docPath} ctx={ctx} /> : <p className="doc-muted">비어 있음</p>}</div>
          </section>
        ))}
      </div>
    </div>
  );
}

/** worklog 보기: 「한 줄 답」 상자 + 끝내는 기준·알아낸 것 바로가기 + 본문. 본문 첫 `#` 이 보기 머리 제목(title)과 같으면 숨긴다(A안 범위 7) */
export function WorklogView({ text, docPath, ctx, title = null }: { text: string; docPath: string; ctx: DocCtx; title?: string | null }) {
  const w = useMemo(() => parseWorklog(text), [text]);
  const rest = useMemo(() => withoutTitle(w.oneLine ? withoutOneLine(text) : text, title), [w, text, title]);
  return (
    <div className="doc-worklog">
      {w.oneLine && (
        <div className="doc-oneline" role="note" aria-label="한 줄 답">
          <span className="doc-oneline__label">한 줄 답</span>
          <DocMarkdown text={w.oneLine} docPath={docPath} ctx={ctx} />
        </div>
      )}
      {(w.toc.length > 0 || (w.decision && w.decision.count > 0)) && (
        <nav className="doc-toc" aria-label="바로가기">
          {w.toc.map((t) => (
            <a
              key={t.id}
              className="doc-toc__link"
              href={`#${t.id}`}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(t.id)?.scrollIntoView({ block: "start" });
              }}
            >
              {t.title}
            </a>
          ))}
          {w.decision && w.decision.count > 0 && (
            <a
              className="doc-toc__link doc-toc__link--hot"
              href={`#${headingId(w.decision.title)}`}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(headingId(w.decision!.title))?.scrollIntoView({ block: "start" });
              }}
            >
              {w.decision.title} {w.decision.count}
            </a>
          )}
        </nav>
      )}
      <DocMarkdown text={rest} docPath={docPath} ctx={ctx} ids />
    </div>
  );
}

/** 파일 한 줄 아이콘 */
export const fileIcon = (it: Pick<DocItem, "path" | "binary">) => (isImageExt(it.path) ? "image" : isPdfExt(it.path) ? "file" : it.binary ? "file" : isMarkdownExt(it.path) ? "file" : "code");

/** research 폴더 보기: 폴더 안 파일 목록 */
export function FolderView({ folder, ctx }: { folder: ResearchFolder; ctx: DocCtx }) {
  const prefix = `${folder.path}/`;
  return (
    <div className="doc-folder">
      <p className="doc-muted">
        파일 {folder.items.length}개{folder.items.length >= 100 ? " (앞 100개까지 — 얕은 것·이름 순)" : ""}
      </p>
      <ul className="doc-files">
        {folder.items.map((it) => (
          <li key={it.path}>
            <a className="doc-file" href={docsHash(ctx.host, ctx.sessionId, it.path)}>
              <Icon name={fileIcon(it)} size={15} />
              <span className="doc-file__name">{it.path.slice(prefix.length)}</span>
              <span className="doc-file__size">{sizeText(it.size)}</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 내려받기 버튼(받을 수 있는 형식·20MB 안만) */
export function DownloadButton({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  if (!canDownload(item)) return null;
  return (
    <LinkButton size="sm" icon="download" className="doc-dl" href={docRawUrl(ctx.host, ctx.sessionId, item.path, true)} download={baseOf(item.path)}>
      내려받기
    </LinkButton>
  );
}

/** 그림 보기(크게 보기·내려받기) */
export function ImageView({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  const [zoom, setZoom] = useState(false);
  if (tooBig(item)) return <TooBig />;
  const src = docRawUrl(ctx.host, ctx.sessionId, item.path);
  return (
    <div className="doc-image">
      <button type="button" className="doc-image__btn" onClick={() => setZoom(true)} aria-label={`그림 크게 보기: ${baseOf(item.path)}`}>
        <img src={src} alt={baseOf(item.path)} />
      </button>
      {zoom && <Lightbox src={src} alt={baseOf(item.path)} download={docRawUrl(ctx.host, ctx.sessionId, item.path, true)} onClose={() => setZoom(false)} />}
    </div>
  );
}

export function TooBig() {
  return (
    <Banner tone="amber" icon="alert">
      20MB 를 넘는 파일이라 받을 수 없습니다. 장비에서 직접 여세요.
    </Banner>
  );
}

/** PDF: 새 탭에서 열기 + 내려받기 */
export function PdfView({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  if (tooBig(item)) return <TooBig />;
  return (
    <div className="doc-pdf">
      <Icon name="file" size={28} />
      <p>PDF 는 새 탭에서 엽니다.</p>
      <LinkButton variant="primary" icon="external" href={docRawUrl(ctx.host, ctx.sessionId, item.path)} target="_blank" rel="noopener">
        새 탭에서 열기
      </LinkButton>
    </div>
  );
}

/** 소리·영상(파일 탭): 브라우저 재생기 + 내려받기. 재생은 브라우저가 그 형식을 아는 때만 된다 */
export function MediaView({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  if (tooBig(item)) return <TooBig />;
  const src = docRawUrl(ctx.host, ctx.sessionId, item.path);
  return (
    <div className="doc-media">
      {isVideoExt(item.path) ? <video src={src} controls playsInline preload="metadata" /> : isAudioExt(item.path) ? <audio src={src} controls preload="metadata" /> : null}
      <p className="doc-muted">재생이 안 되면 내려받아 여세요.</p>
    </div>
  );
}

/** 글 파일(마크다운이 아닌 것): 확장자로 언어를 붙인 코드 블록 */
export function CodeView({ text, path }: { text: string; path: string }) {
  const lang = langOf(path);
  return (
    <div className="doc-code sd__reply">
      <CodeBlock>
        <code className={`language-${lang}`}>{text}</code>
      </CodeBlock>
    </div>
  );
}

/**
 * 글 문서를 종류에 맞는 보기로. title: 보기 머리에 보인 제목 — 본문 첫 `#` 이 이것과 같으면 숨긴다
 * (worklog 는 A안 범위 7, research 등 그 밖의 마크다운은 A2 다듬기 2 — 제목이 두 번 보이지 않게)
 */
export function TextDoc({ path, text, ctx, now, title = null }: { path: string; text: string; ctx: DocCtx; now: number; title?: string | null }) {
  const notes = useMemo(() => (path === "NOTES.md" ? parseNotes(text) : null), [path, text]);
  const current = useMemo(() => (path === "CURRENT.md" ? parseCurrent(text, now) : null), [path, text, now]);
  const md = isMarkdownExt(path);
  const rest = useMemo(() => (md ? withoutTitle(text, title) : text), [md, text, title]);
  if (notes) return <NotesView doc={notes} docPath={path} ctx={ctx} />;
  if (current) return <CurrentView doc={current} docPath={path} ctx={ctx} />;
  if (!md) return <CodeView text={text} path={path} />;
  if (path.startsWith("worklog/")) return <WorklogView text={text} docPath={path} ctx={ctx} title={title} />;
  return <DocMarkdown text={rest} docPath={path} ctx={ctx} ids />;
}
