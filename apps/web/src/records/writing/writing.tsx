// 일기·메모 전체 화면 지면(D2-5, docs/design.md §5.3 「고치기」): 읽기 지면 ↔ 글쓰기 지면.
// 지면 = 명조 lead(19/31), 읽는 폭 640. 조작은 위 한 줄뿐(← 닫기 · 날짜 · 고치기/다 썼어요). 상자·테두리 없음.
// 글쓰기는 멈추면 0.9초 뒤 저절로 저장(바뀐 칸만), 닫을 때도 남은 것을 저장한다. 지우기는 위 한 줄에서 한 번 더 묻는다.
// 도구 「유튜브 → 글」(O-39, tools/youtube)의 글 읽기도 같은 지면을 쓴다(ReadingSurface — 본문 마크다운만).
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../design/icon.tsx";
import { WordLink } from "../../design/words.tsx";
import { ReadingMarkdown } from "./reading-md.tsx";
import { fileOf, fromMarkdown, mediaOf, type Block } from "../doc-blocks.ts";
import { dayLabel, longDayLabel } from "./lens-kit.ts";
import { charCount, saveWriting, type WritingDoc } from "./writing-model.ts";
import { language, t as tr, useT } from "../../i18n.ts";
import "./writing.css";

const NOUN: Record<WritingDoc["app"], string> = {
  get diary() {
    return tr("records.writingDiary");
  },
  get memo() {
    return tr("records.writingMemo");
  },
};
const SAVE_WAIT = 900;

type SaveState = "saved" | "dirty" | "saving" | "failed";

/** 본문 블록을 지면 글로(제목 단계·목록·사진·잠긴 블록은 원문 caption) */
export function DocBody({ md, imgSrc = (s) => s }: { md: string; imgSrc?: (src: string) => string }) {
  const blocks = fromMarkdown(md);
  const out: ReactNode[] = [];
  let bullets: Block[] = [];
  const flush = () => {
    if (!bullets.length) return;
    out.push(
      <ul className="writing-body__list t-lead" key={`u${out.length}`}>
        {bullets.map((b, i) => (
          <li key={i}>{b.kind === "text" ? b.text : null}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  blocks.forEach((b, i) => {
    if (b.kind === "text" && b.bullet) {
      bullets.push(b);
      return;
    }
    flush();
    if (b.kind === "text") {
      if (!b.text.trim()) return;
      const media = mediaOf(b);
      const file = fileOf(b);
      // #t=0.001 — iOS 는 재생 전에 첫 장면을 그리지 않아 빈 칸으로 보인다
      if (media?.kind === "video") out.push(<video key={i} className="writing-body__video" src={`${media.src}#t=0.001`} aria-label={media.name} controls playsInline preload="metadata" />);
      else if (media) out.push(<audio key={i} className="writing-body__audio" src={media.src} aria-label={media.name} controls preload="none" />);
      else if (file)
        out.push(
          <p key={i} className="t-lead writing-body__p">
            <a href={file.src} target="_blank" rel="noreferrer">
              {file.name}
            </a>
          </p>,
        );
      else if (b.style.startsWith("HEADING")) out.push(<h2 key={i} className="t-title writing-body__head">{b.text}</h2>);
      else
        out.push(
          <p key={i} className="t-lead writing-body__p">
            {b.text}
          </p>,
        );
    } else if (b.kind === "image") out.push(<img key={i} className="writing-body__img" src={imgSrc(b.src)} alt={b.alt} loading="lazy" />);
    else out.push(<pre key={i} className="t-caption writing-body__raw">{b.raw}</pre>);
  });
  flush();
  return <div className="writing-body">{out}</div>;
}

/** 위 한 줄 + 지면. 포털로 body 에 붙어 데스크·자리 줄을 덮는다 */
function Surface({ label, top, children, onClose }: { label: string; top: ReactNode; children: ReactNode; onClose: () => void }) {
  const close = useRef(onClose);
  close.current = onClose;
  const scroller = useRef<HTMLDivElement>(null);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    document.documentElement.dataset.writing = "open";
    return () => {
      window.removeEventListener("keydown", onKey);
      delete document.documentElement.dataset.writing;
    };
  }, []);
  const node = (
    <div className="writing" role="dialog" aria-modal="true" aria-label={label} ref={scroller} onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 8)}>
      <div className={`writing-top${scrolled ? " writing-top--ruled" : ""}`}>{top}</div>
      <div className="writing-sheet">{children}</div>
    </div>
  );
  return typeof document === "undefined" ? node : createPortal(node, document.body);
}

function TopBack({ onClose, back: given }: { onClose: () => void; back?: string }) {
  const t = useT();
  const back = given ?? t("records.writingBack");
  return (
    <button type="button" className="writing-top__back" onClick={onClose} aria-label={t("records.writingClose")}>
      <Icon name="back" size={20} />
      <span className="t-ui">{back}</span>
    </button>
  );
}

/** 읽기 전용 지면(도구 「유튜브 → 글」의 글 등). back = 위 한 줄 뒤로 낱말(기본 「기록」) */
export function ReadingSurface({ eyebrow, title, meta, md, imgSrc, onClose, actions, back, figure }: { eyebrow: string; title: string; meta?: string; md: string; imgSrc?: (s: string) => string; onClose: () => void; actions?: ReactNode; back?: string; figure?: ReactNode }) {
  return (
    <Surface
      label={title}
      onClose={onClose}
      top={
        <>
          <TopBack onClose={onClose} {...(back ? { back } : {})} />
          <span className="writing-top__mid t-caption">{eyebrow}</span>
          <span className="writing-top__acts">{actions}</span>
        </>
      }
    >
      <p className="t-label writing-eyebrow">{eyebrow}</p>
      <h1 className="t-display writing-title">{title}</h1>
      {meta && <p className="t-caption writing-meta">{meta}</p>}
      {figure}
      <ReadingMarkdown md={md} {...(imgSrc ? { imgSrc } : {})} />
    </Surface>
  );
}

/**
 * 일기·메모 지면. start="read" 면 읽기 지면으로 열고 「고치기」로 글쓰기. 새 글(id null)은 바로 글쓰기.
 * onSaved 는 저장될 때마다(흐름이 다시 읽게), onDelete 는 「지우기」를 확인한 뒤.
 */
export function WritingSurface({
  doc,
  start = "read",
  onClose,
  onSaved,
  onDelete,
  save = saveWriting,
}: {
  doc: WritingDoc;
  start?: "read" | "write";
  onClose: () => void;
  onSaved?: (d: WritingDoc) => void;
  onDelete?: (d: WritingDoc) => Promise<void> | void;
  save?: typeof saveWriting;
}) {
  const t = useT();
  const [mode, setMode] = useState<"read" | "write">(doc.id === null ? "write" : start);
  const [draft, setDraft] = useState(doc);
  const [state, setState] = useState<SaveState>("saved");
  const [asking, setAsking] = useState(false);
  const saved = useRef(doc);
  const latest = useRef(doc);
  latest.current = draft;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inflight = useRef<Promise<void> | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);

  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (inflight.current) await inflight.current;
    const before = saved.current;
    const after = latest.current;
    if (before.title === after.title && before.body === after.body && before.date === after.date && before.id !== null) {
      setState("saved");
      return;
    }
    setState("saving");
    const run = (async () => {
      try {
        const next = await save(before, after);
        saved.current = next;
        if (next.id !== latest.current.id) setDraft((d) => ({ ...d, id: next.id }));
        setState(latest.current.title === next.title && latest.current.body === next.body ? "saved" : "dirty");
        if (next.id !== null) onSaved?.(next);
      } catch {
        setState("failed");
      }
    })();
    inflight.current = run;
    await run;
    inflight.current = null;
  }, [save, onSaved]);

  const change = (patch: Partial<WritingDoc>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setState("dirty");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), SAVE_WAIT);
  };
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  // 본문 칸은 글을 따라 자란다
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [draft.body, mode]);

  const close = async () => {
    if (mode === "write" && state !== "saved") await flush();
    onClose();
  };
  const done = async () => {
    await flush();
    if (latest.current.id === null) onClose();
    else setMode("read");
  };
  const noun = NOUN[doc.app];
  const stateText = state === "saving" ? t("records.writingSaving") : state === "dirty" ? t("records.writingDirty") : state === "failed" ? t("records.writingFailed") : draft.id === null ? "" : t("records.writingSaved");

  const top = asking ? (
    <>
      <span className="writing-top__ask t-ui">{t("records.writingDeleteAsk", { noun })}</span>
      <span className="writing-top__acts">
        <WordLink
          label={t("records.writingDelete")}
          seal
          onClick={async () => {
            await onDelete?.(latest.current);
            onClose();
          }}
        />
        <span className="d-words__sep" aria-hidden="true">
          ·
        </span>
        <WordLink label={t("records.writingCancel")} onClick={() => setAsking(false)} />
      </span>
    </>
  ) : (
    <>
      <TopBack onClose={() => void close()} />
      <span className="writing-top__mid t-caption">{mode === "write" ? dayLabel(draft.date) : longDayLabel(draft.date)}</span>
      <span className="writing-top__acts">
        {mode === "read" ? (
          <>
            {onDelete && draft.id !== null && <WordLink label={t("records.writingDelete")} onClick={() => setAsking(true)} />}
            {onDelete && draft.id !== null && (
              <span className="d-words__sep" aria-hidden="true">
                ·
              </span>
            )}
            <WordLink label={t("records.writingEdit")} onClick={() => setMode("write")} />
          </>
        ) : (
          <>
            {(stateText || draft.body.trim()) && (
              <span className="t-caption writing-top__state">
                {stateText && (
                  <span className={state === "failed" ? "t-seal" : undefined} role="status">
                    {stateText}
                  </span>
                )}
                {stateText && draft.body.trim() ? " · " : ""}
                {draft.body.trim() && <span className="writing-top__count">{t("records.writingChars", { count: charCount(draft.body).toLocaleString(language() === "en" ? "en-US" : "ko-KR") })}</span>}
              </span>
            )}
            <WordLink label={t("records.writingDone")} onClick={() => void done()} />
          </>
        )}
      </span>
    </>
  );

  return (
    <Surface label={`${noun} — ${longDayLabel(draft.date)}`} top={top} onClose={() => void close()}>
      {mode === "read" ? (
        <article className="writing-read">
          <p className="t-label writing-eyebrow">
            {noun}
            {doc.time ? ` · ${doc.time}` : ""}
          </p>
          {draft.title && <h1 className="t-display writing-title">{draft.title}</h1>}
          {doc.meta && <p className="t-caption writing-meta">{doc.meta}</p>}
          {draft.body.trim() ? <DocBody md={draft.body} /> : <p className="t-lead t-ink-3">{t("records.writingNoBody")}</p>}
        </article>
      ) : (
        <div className="writing-write">
          <p className="t-label writing-eyebrow">{draft.id === null ? t("records.writingNew", { noun }) : noun}</p>
          <input
            className="t-title writing-write__title"
            value={draft.title}
            placeholder={t("records.writingTitle")}
            aria-label={t("records.writingTitle")}
            onChange={(e) => change({ title: e.target.value })}
          />
          <textarea
            ref={body}
            className="t-lead writing-write__body"
            value={draft.body}
            placeholder={doc.app === "diary" ? t("records.writingDiaryHint") : t("records.writingMemoHint")}
            aria-label={t("records.cellDoc")}
            autoFocus={doc.id === null || start === "write"}
            onChange={(e) => change({ body: e.target.value })}
          />
          <div className="writing-write__rest" aria-hidden="true" onClick={() => body.current?.focus()} />
        </div>
      )}
    </Surface>
  );
}
