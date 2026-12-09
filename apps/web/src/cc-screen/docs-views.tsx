// 세션 「문서」 지면의 읽기 보기들(J1-3 — docs/design.md 「오늘호」 꼴로 새로 짬).
// 읽기 지면: 명조 표제 아래 본문(첫 문단 lead 명조, 나머지 body 고딕), 폭 640, 상자·배지·아이콘 없이 여백과 1px 괘선만.
// 마크다운은 안전한 부분집합 → React DOM(원문 HTML 은 그리지 않음). 장비 글은 모두 React 글자 마디로만 넣는다(HTML 문자열로 넣지 않음).
// 종류별 보기: CURRENT(요약 인용 + 칸), NOTES(칸별 줄 + 찾기), worklog(한 줄 답 + 바로가기), research 폴더, 그림·PDF·소리/영상·글 파일.
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import { MD_PLUGINS } from "../markdown-links.ts";
import { headingIs, isAudioExt, isMarkdownExt, isVideoExt, mdSections, SECTION_NAMES } from "@otto/shared/cc-docs";
import { docRawUrl, type DocItem } from "../api.ts";
import { CodeBlock } from "../code-block.tsx";
import { docsHash } from "../nav.ts";
import { EmptyLine, Icon } from "../design/index.ts";
import { useDir } from "./use-docs.ts";
import {
  baseOf,
  canDownload,
  evidenceParts,
  filterNotes,
  headingId,
  imageTarget,
  isExternal,
  itemCount,
  langOf,
  linkTarget,
  NOTES_LINE_LIMIT,
  parseCurrent,
  parseNotes,
  parseWorklog,
  plain,
  sizeText,
  tooBig,
  withoutOneLine,
  withoutTitle,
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

/** 낱말 링크(주소·내려받기·새 탭). design WordLink 와 같은 꼴(.d-word) — 그쪽은 download·target 을 받지 않아 여기 따로 */
export function Word({ label, href, download, newTab = false, seal = false, title, onClick }: { label: ReactNode; href: string; download?: string; newTab?: boolean; seal?: boolean; title?: string; onClick?: () => void }) {
  return (
    <a
      className={`d-word${seal ? " d-word--seal" : ""}`}
      href={href}
      download={download}
      title={title}
      onClick={onClick}
      {...(newTab ? { target: "_blank", rel: "noreferrer noopener" } : {})}
    >
      <span className="d-word__text">{label}</span>
    </a>
  );
}

/** 「받기」 낱말(받을 수 있는 형식·20MB 안만) */
export function DownloadWord({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  if (!canDownload(item)) return null;
  return <Word label="받기" href={docRawUrl(ctx.host, ctx.sessionId, item.path, true)} download={baseOf(item.path)} title={`${baseOf(item.path)} 내려받기`} />;
}

/** 그림 크게 보기: 어두운 판 위 그림 하나 + 위 한 줄 「받기 · 닫기」. Esc·바깥 누름으로 닫는다 */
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
    <div className="sdoc-zoom" role="dialog" aria-modal="true" aria-label={`그림 크게 보기: ${alt || "그림"}`} onClick={onClose}>
      <p className="sdoc-zoom__bar d-words" onClick={(e) => e.stopPropagation()}>
        <span className="t-caption sdoc-zoom__name">{alt}</span>
        {download && <Word label="받기" href={download} download={alt || "그림"} />}
        <button ref={closeRef} type="button" className="d-word" onClick={onClose}>
          <span className="d-word__text">닫기</span>
        </button>
      </p>
      <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
    </div>
  );
}

/**
 * 마크다운 → React DOM(읽기 지면 글꼴). 원문 HTML 은 글로도 그리지 않는다(react-markdown 기본: HTML 마디를 버림).
 * 링크: 레포 안 문서면 문서 지면 주소로, http·https·mailto 면 새 탭으로, 그 밖(javascript: 등)은 글자만.
 * 그림: 레포 안 그림이면 원본 주소로 그리고 누르면 크게, 레포 밖·http·data 는 그리지 않고 링크(또는 글자)만.
 * lead: 첫 문단을 명조 lead 로(읽기 지면 맨 위 글).
 */
export function DocMarkdown({ text, docPath, ctx, ids = false, lead = false }: { text: string; docPath: string; ctx: DocCtx; ids?: boolean; lead?: boolean }) {
  const [zoom, setZoom] = useState<{ path: string; alt: string } | null>(null);
  const components = useMemo<Components>(() => {
    const heading =
      (Tag: "h1" | "h2" | "h3" | "h4") =>
      ({ node: _n, children }: { node?: unknown; children?: ReactNode }) => <Tag {...(ids ? { id: headingId(textOf(children)) } : {})}>{children}</Tag>;
    return {
      pre: DocCodeBlock,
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
        return <span className="sdoc-md__deadlink">{children}</span>;
      },
      img: ({ node: _n, src, alt }) => {
        const s = typeof src === "string" ? src : "";
        const target = imageTarget(s, docPath);
        const label = alt || baseOf(s) || "그림";
        if (target)
          return (
            <button type="button" className="sdoc-md__img" onClick={() => setZoom({ path: target, alt: alt ?? "" })} aria-label={`그림 크게 보기: ${label}`}>
              <img src={docRawUrl(ctx.host, ctx.sessionId, target)} alt={alt ?? ""} loading="lazy" />
            </button>
          );
        // 레포 밖·주소 꼴: 그리지 않고 링크(http·https)나 글자만
        return isExternal(s) ? (
          <a className="sdoc-md__imglink" href={s} target="_blank" rel="noreferrer noopener">
            그림: {label}
          </a>
        ) : (
          <span className="sdoc-md__imglink">그림(열 수 없는 주소): {label}</span>
        );
      },
    };
  }, [docPath, ctx.host, ctx.sessionId, ids]);
  return (
    <>
      <div className={`sdoc-md${lead ? " sdoc-md--lead" : ""}`}>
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
  );
}

/** 「2026-10-15」 → 「10.15」(올해가 아니면 「2025.10.15」) */
export function dotDate(d: string, now = Date.now()): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  if (!m) return d;
  const md = `${Number(m[2])}.${Number(m[3])}`;
  return Number(m[1]) === new Date(now).getFullYear() ? md : `${m[1]}.${md}`;
}

/** 위로 굴려 그 머리글로(주소는 바꾸지 않는다 — 해시가 문서 주소라서) */
function jumpTo(id: string) {
  document.getElementById(id)?.scrollIntoView({ block: "start", behavior: "smooth" });
}

const NOTE_LABEL = { decisions: "결정", baselines: "기준값", traps: "함정" } as const;

/** NOTES 보기: 위 한 줄 「결정 3 · 기준값 2 · 함정 1 · 64/100줄」(누르면 그 칸으로), 밑줄 찾기 칸, 칸마다 줄(글 + 날짜·근거 경로) */
export function NotesView({ doc, docPath, ctx }: { doc: NotesDoc; docPath: string; ctx: DocCtx }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => filterNotes(doc.sections, q), [doc, q]);
  const over = doc.lines > NOTES_LINE_LIMIT;
  const found = shown.reduce((n, s) => n + s.entries.length, 0);
  const query = q.trim();
  return (
    <div className="sdoc-notes">
      <p className="sdoc-notes__counts d-words" aria-label="칸별 줄 수">
        {doc.sections.map((s, i) => (
          <span key={s.key} className="d-words__item">
            {i > 0 && (
              <span className="d-words__sep" aria-hidden="true">
                ·
              </span>
            )}
            <a
              className="d-word"
              href={`#${headingId(s.title)}`}
              onClick={(e) => {
                e.preventDefault();
                jumpTo(headingId(s.title));
              }}
            >
              <span className="d-word__text">
                {NOTE_LABEL[s.key]} <span className="sdoc-num">{s.entries.length}</span>
              </span>
            </a>
          </span>
        ))}
        <span className={`t-caption sdoc-notes__lines${over ? " t-seal" : ""}`} title="NOTES.md 는 100줄까지">
          {doc.lines}/{NOTES_LINE_LIMIT}줄{over ? " — 넘음" : ""}
        </span>
      </p>
      <label className="sdoc-find sdoc-find--inline">
        <span className="d-sr">NOTES 안에서 찾기</span>
        <input type="search" className="t-body" value={q} onChange={(e) => setQ(e.target.value)} placeholder="이 안에서 찾기" />
        {query && (
          <span className="t-caption sdoc-find__n" role="status">
            {found}줄
          </span>
        )}
      </label>
      {doc.intro && !query && <p className="t-lead sdoc-notes__intro">{doc.intro}</p>}
      {query && found === 0 && <p className="t-lead sdoc-quiet">「{query}」이 든 줄이 없어요.</p>}
      {shown
        .filter((s) => s.entries.length > 0)
        .map((s) => (
          <section key={s.key} className="sdoc-sec" aria-labelledby={headingId(s.title)}>
            <h2 id={headingId(s.title)} className="t-label sdoc-sec__head">
              {NOTE_LABEL[s.key]} <span className="sdoc-num">{s.entries.length}</span>
            </h2>
            <ol className="sdoc-lines">
              {s.entries.map((e, i) => (
                <li key={i} className="sdoc-note">
                  <p className="t-body sdoc-note__text">
                    <InlineMd text={e.text} docPath={docPath} ctx={ctx} />
                  </p>
                  {(e.date || e.evidence) && (
                    <p className="t-caption sdoc-note__meta">
                      {e.date && (
                        <time className="sdoc-note__date" dateTime={e.date}>
                          {dotDate(e.date)}
                        </time>
                      )}
                      {e.date && e.evidence && " · "}
                      {e.evidence && (
                        <span className="sdoc-note__ev">
                          {evidenceParts(e.evidence).map((p, j) =>
                            p.target ? (
                              <a key={j} className="sdoc-path" href={docsHash(ctx.host, ctx.sessionId, p.target)}>
                                {p.text}
                              </a>
                            ) : (
                              <span key={j} className="sdoc-path sdoc-path--plain">
                                {p.text}
                              </span>
                            ),
                          )}
                        </span>
                      )}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        ))}
    </div>
  );
}

/** CURRENT 칸 이름을 짧게(진행 중 · 지금 상태 · 남은 일 · 답할 것). 모르는 칸은 문서의 머리글 그대로 */
const CURRENT_LABEL = { doing: "진행 중", now: "지금 상태", left: "남은 일", ask: "답할 것" } as const;
type CurKey = keyof typeof CURRENT_LABEL;
const keyOfHeading = (title: string): CurKey | null => (Object.keys(CURRENT_LABEL) as CurKey[]).find((k) => headingIs(title, ...SECTION_NAMES.current[k])) ?? null;

/** CURRENT 의 `## 요약` 칸 → 문장들(목록 기호·꾸밈 뺌) */
export function currentSummary(text: string): string[] {
  const sec = mdSections(text).find((x) => x.level === 2 && headingIs(x.title, "요약"));
  if (!sec) return [];
  return sec.lines
    .map((l) => plain(l.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, "")).trim())
    .filter((l) => l && !/^<!--/.test(l));
}

/** CURRENT 를 2단계 칸들로(요약은 뺌). 칸 몸통에는 그 아래 3단계 이하 머리글과 글이 함께 든다. 빈 칸은 뺀다 */
export function currentParts(text: string): { key: CurKey | null; title: string; body: string; count: number }[] {
  const secs = mdSections(text);
  const out: { key: CurKey | null; title: string; body: string; count: number }[] = [];
  for (let i = 0; i < secs.length; i++) {
    const s = secs[i]!;
    if (s.level !== 2 || headingIs(s.title, "요약")) continue;
    const lines = [...s.lines];
    let subs = 0;
    for (let j = i + 1; j < secs.length && secs[j]!.level > 2; j++) {
      lines.push(`${"#".repeat(secs[j]!.level)} ${secs[j]!.title}`, ...secs[j]!.lines);
      if (secs[j]!.level === 3) subs++;
    }
    const body = lines.join("\n").trim();
    const count = itemCount(s.lines) + subs;
    if (!body || (count === 0 && /^\(?없음\)?[.。]?$/.test(plain(body.replace(/^[-*+]\s+/, ""))))) continue;
    out.push({ key: keyOfHeading(s.title), title: s.title, body, count });
  }
  return out;
}

/**
 * CURRENT 보기: 맨 위 요약을 인용문으로(lead 명조, 왼쪽 2px 먹 세로선 — 프로젝트 방과 같은 꼴),
 * 그 아래 caption 한 줄(갱신 날짜 · 오래됨 · 답할 것), 칸마다 label 머리 + 본문. 「답할 것」은 인주 머리 「내 차례」.
 */
export function CurrentView({ text, docPath, ctx, now }: { text: string; docPath: string; ctx: DocCtx; now: number }) {
  const cur = useMemo(() => parseCurrent(text, now), [text, now]);
  const summary = useMemo(() => currentSummary(text), [text]);
  const parts = useMemo(() => currentParts(text), [text]);
  const ask = cur?.askCount ?? 0;
  const meta = [cur?.updated ? `${dotDate(cur.updated, now)} 갱신` : null].filter(Boolean);
  return (
    <div className="sdoc-current">
      {summary.length > 0 && <blockquote className="t-lead sdoc-quote">{summary.join(" ")}</blockquote>}
      {(meta.length > 0 || cur?.stale || ask > 0) && (
        <p className="t-caption sdoc-current__meta">
          {meta.join(" · ")}
          {cur?.stale && <span className="t-seal">{meta.length ? " · " : ""}오래됨</span>}
          {ask > 0 && (
            <>
              {meta.length || cur?.stale ? " · " : ""}
              <a
                className="t-seal sdoc-current__ask"
                href={`#${headingId("답할 것")}`}
                onClick={(e) => {
                  e.preventDefault();
                  jumpTo(headingId("답할 것"));
                }}
              >
                답할 것 {ask}
              </a>
            </>
          )}
        </p>
      )}
      {parts.map((p) => {
        const label = p.key ? CURRENT_LABEL[p.key] : p.title;
        const hot = p.key === "ask";
        return (
          <section key={p.title} className={`sdoc-sec${hot ? " sdoc-sec--mine" : ""}`} aria-labelledby={headingId(label)}>
            <h2 id={headingId(label)} className={`t-label sdoc-sec__head${hot ? " t-seal" : ""}`}>
              {hot ? `내 차례 · ${label}` : label}
              {p.count > 0 && <span className="sdoc-num"> {p.count}</span>}
            </h2>
            <DocMarkdown text={p.body} docPath={docPath} ctx={ctx} />
          </section>
        );
      })}
    </div>
  );
}

/** worklog 보기: 맨 위 「한 줄 답」(label + lead 명조), 바로가기 낱말 줄, 본문. 본문 첫 `#` 이 지면 표제와 같으면 숨긴다 */
export function WorklogView({ text, docPath, ctx, title = null }: { text: string; docPath: string; ctx: DocCtx; title?: string | null }) {
  const w = useMemo(() => parseWorklog(text), [text]);
  const rest = useMemo(() => withoutTitle(w.oneLine ? withoutOneLine(text) : text, title), [w, text, title]);
  const links = [...w.toc.map((t) => ({ id: t.id, label: t.title, hot: false })), ...(w.decision && w.decision.count > 0 ? [{ id: headingId(w.decision.title), label: `${w.decision.title} ${w.decision.count}`, hot: true }] : [])];
  return (
    <div className="sdoc-worklog">
      {w.oneLine && (
        <div className="sdoc-answer" role="note" aria-label="한 줄 답">
          <p className="t-label sdoc-answer__label">한 줄 답</p>
          <div className="sdoc-answer__text">
            <DocMarkdown text={w.oneLine} docPath={docPath} ctx={ctx} />
          </div>
        </div>
      )}
      {links.length > 0 && (
        <nav className="sdoc-toc d-words" aria-label="바로가기">
          {links.map((l, i) => (
            <span key={l.id} className="d-words__item">
              {i > 0 && (
                <span className="d-words__sep" aria-hidden="true">
                  ·
                </span>
              )}
              <a
                className={`d-word${l.hot ? " d-word--seal" : ""}`}
                href={`#${l.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  jumpTo(l.id);
                }}
              >
                <span className="d-word__text">{l.label}</span>
              </a>
            </span>
          ))}
        </nav>
      )}
      <DocMarkdown text={rest} docPath={docPath} ctx={ctx} ids />
    </div>
  );
}

/** research 폴더 보기: 폴더 안 파일 줄(이름 + mono 경로·크기) */
export function FolderView({ folder, ctx }: { folder: ResearchFolder; ctx: DocCtx }) {
  const prefix = `${folder.path}/`;
  return (
    <div className="sdoc-folder">
      <p className="t-caption sdoc-folder__meta">
        파일 {folder.items.length}
        {folder.items.length >= 100 ? " — 얕은 것부터 이름 순으로 100개까지" : ""}
      </p>
      <ul className="sdoc-lines">
        {folder.items.map((it) => (
          <li key={it.path}>
            <a className="sdoc-row" href={docsHash(ctx.host, ctx.sessionId, it.path)}>
              <span className="sdoc-row__main">
                <span className="t-body sdoc-row__title">{it.title ?? it.path.slice(prefix.length)}</span>
                <span className="t-caption sdoc-row__meta">
                  <span className="sdoc-path sdoc-path--plain">{it.path.slice(prefix.length)}</span> · {sizeText(it.size)}
                </span>
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 레포 폴더 하나(문서 묶음 밖 — 「모든 파일」의 폴더를 주소로 열 때, 예: worklog/ · apps/web): 항목을 줄로.
 * 폴더도 파일도 아니면 한 문장 + 「목록으로」.
 */
export function DirView({ path, ctx, listHash, reloadKey, onError }: { path: string; ctx: DocCtx; listHash: string; reloadKey: number; onError: (e: unknown) => void }) {
  const dir = path.replace(/\/+$/, "");
  const st = useDir(ctx.host, ctx.sessionId, dir, reloadKey, onError);
  if (st.kind === "loading") return <div className="sdoc-wait sdoc-wait--body" role="status" aria-label="불러오는 중" />;
  const entries = st.kind === "ok" && st.dir.status === "ok" ? st.dir.entries : [];
  if (!entries.length) return <Quiet sentence="지금은 레포에 없는 파일이에요. 지워졌거나 이름이 바뀌었을 수 있어요." action={<Word label="목록으로" href={listHash} />} />;
  return (
    <div className="sdoc-folder">
      <p className="t-caption sdoc-folder__meta">폴더 · 항목 {entries.length}</p>
      <ul className="sdoc-lines">
        {entries.map((e) => {
          const p = dir ? `${dir}/${e.name}` : e.name;
          return (
            <li key={`${e.dir ? "d" : "f"}:${e.name}`}>
              <a className="sdoc-row" href={docsHash(ctx.host, ctx.sessionId, p)}>
                <span className="sdoc-row__main">
                  <span className="t-body sdoc-row__title">{e.dir ? `${e.name}/` : e.name}</span>
                </span>
                {!e.dir && <span className="t-caption sdoc-row__tail">{sizeText(e.size)}</span>}
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 그림 보기(누르면 크게) */
export function ImageView({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  const [zoom, setZoom] = useState(false);
  if (tooBig(item)) return <TooBig />;
  const src = docRawUrl(ctx.host, ctx.sessionId, item.path);
  return (
    <figure className="sdoc-figure">
      <button type="button" className="sdoc-figure__btn" onClick={() => setZoom(true)} aria-label={`그림 크게 보기: ${baseOf(item.path)}`}>
        <img src={src} alt={baseOf(item.path)} />
      </button>
      <figcaption className="t-caption">누르면 크게 봐요.</figcaption>
      {zoom && <Lightbox src={src} alt={baseOf(item.path)} download={docRawUrl(ctx.host, ctx.sessionId, item.path, true)} onClose={() => setZoom(false)} />}
    </figure>
  );
}

export function TooBig() {
  return <EmptyLine sentence="20MB 를 넘는 파일이라 여기서는 열지 않아요." sub="장비에서 직접 여세요." />;
}

/** PDF: 새 탭에서 열기 */
export function PdfView({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  if (tooBig(item)) return <TooBig />;
  return <EmptyLine sentence="PDF 는 새 탭에서 펼쳐 읽어요." action={<Word label="새 탭에서 열기" href={docRawUrl(ctx.host, ctx.sessionId, item.path)} newTab seal />} />;
}

/** 소리·영상: 브라우저 재생기. 재생은 브라우저가 그 형식을 아는 때만 된다 */
export function MediaView({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  if (tooBig(item)) return <TooBig />;
  const src = docRawUrl(ctx.host, ctx.sessionId, item.path);
  return (
    <figure className="sdoc-figure">
      {isVideoExt(item.path) ? <video src={src} controls playsInline preload="metadata" /> : isAudioExt(item.path) ? <audio src={src} controls preload="metadata" /> : null}
      <figcaption className="t-caption">재생이 안 되면 받아서 여세요.</figcaption>
    </figure>
  );
}

/** 문서 지면의 코드 블록: 복사는 낱말 */
function DocCodeBlock(props: ComponentProps<typeof CodeBlock>) {
  return <CodeBlock {...props} copyAs="word" />;
}

/** 글 파일(마크다운이 아닌 것): 확장자로 언어를 붙인 코드 블록 */
export function CodeView({ text, path }: { text: string; path: string }) {
  const lang = langOf(path);
  return (
    <div className="sdoc-code">
      <CodeBlock copyAs="word">
        <code className={`language-${lang}`}>{text}</code>
      </CodeBlock>
    </div>
  );
}

/** 지면 위 조용한 한 문장(+ 행동 하나) — 오류·빈 자리 */
export function Quiet({ sentence, action }: { sentence: ReactNode; action?: ReactNode }) {
  return <EmptyLine sentence={sentence} action={action} />;
}

/** 글이 아닌 파일 */
export function BinaryNote({ item, ctx }: { item: Pick<DocItem, "path" | "size">; ctx: DocCtx }) {
  if (tooBig(item)) return <TooBig />;
  return <EmptyLine sentence="글이 아닌 파일이라 여기서는 펼치지 않아요." action={canDownload(item) ? <Word label={`받아서 열기 · ${sizeText(item.size)}`} href={docRawUrl(ctx.host, ctx.sessionId, item.path, true)} download={baseOf(item.path)} seal /> : undefined} />;
}

/**
 * 글 문서를 종류에 맞는 보기로. title: 지면 표제로 보인 제목 — 본문 첫 `#` 이 이것과 같으면 숨긴다(제목이 두 번 보이지 않게)
 */
export function TextDoc({ path, text, ctx, now, title = null }: { path: string; text: string; ctx: DocCtx; now: number; title?: string | null }) {
  const notes = useMemo(() => (path === "NOTES.md" ? parseNotes(text) : null), [path, text]);
  const isCurrent = useMemo(() => path === "CURRENT.md" && parseCurrent(text, now) !== null, [path, text, now]);
  const md = isMarkdownExt(path);
  const rest = useMemo(() => (md ? withoutTitle(text, title) : text), [md, text, title]);
  if (notes) return <NotesView doc={notes} docPath={path} ctx={ctx} />;
  if (isCurrent) return <CurrentView text={text} docPath={path} ctx={ctx} now={now} />;
  if (!md) return <CodeView text={text} path={path} />;
  if (path.startsWith("worklog/")) return <WorklogView text={text} docPath={path} ctx={ctx} title={title} />;
  return <DocMarkdown text={rest} docPath={path} ctx={ctx} ids lead />;
}

/** 「← 목록」 낱말 — 아이콘은 한 벌의 back 하나 */
export function BackWord({ href, label, onClick }: { href?: string; label: string; onClick?: () => void }) {
  const body = (
    <>
      <Icon name="back" size={18} />
      <span className="d-word__text">{label}</span>
    </>
  );
  return href !== undefined ? (
    <a className="d-word sdoc-back" href={href} onClick={onClick}>
      {body}
    </a>
  ) : (
    <button type="button" className="d-word sdoc-back" onClick={onClick}>
      {body}
    </button>
  );
}
