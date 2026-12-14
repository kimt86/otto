// 세션 「메모」 지면(J1-3 에서 「오늘호」 꼴로 새로 짬: 위 메모 이름 낱말 줄 · 「쓰기 · 읽기」 · 명조 글쓰기 지면 폭 640 · 아래 caption 한 줄과 낱말 — 상자·아이콘 없음).
// (처음: 2026-11-26 「메모 기능은 독립 탭 — 마크다운 편집기, 로컬에 파일 저장, 여러 메모를 탭으로」 — 예전 정보 칸의 세션 메모장을 대신한다).
// 메모 하나 = 맥의 <저장소>/.momo/memos/<이름>.md(relay 가 다룸, api ccMemo*). 같은 저장소의 세션들이 같은 메모를 본다.
//   - 맨 위 메모 탭 줄(만든 순서) + 「새 메모」. 고른 메모는 저장소마다 기억한다(이 앱을 띄운 동안).
//   - 편집 · 미리보기(파일 탭과 같은 마크다운 그리기). 서식 단추·⌘B·⌘I·⌘K, ⌘S 바로 저장.
//   - 저장은 멈추고 1초 뒤 저절로(그리고 탭을 옮기거나 닫을 때). 불러온 때 sha256 과 디스크가 다르면 쓰지 않고 「다른 곳에서 바뀜」 →
//     디스크 판 불러오기 · 내 글로 덮어쓰기. 저장 안 된 글은 이 브라우저에 남겨 두었다가(drafts) 다시 열면 되살린다.
//   - 「세션에 보내기」: 고른 글(없으면 메모 전체)을 확인 창에서 보인 뒤 입력창과 같은 길(api.ccPrompt)로. 질문·권한 창이 떠 있으면 막는다.
//   - 이름 바꾸기 · 휴지통(.momo/memos/.trash 로 옮김 — 지우지 않음).
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { MEMO_MAX } from "@otto/shared/cc-memo";
import { api, AuthError, ConflictError, NotFoundError, type CcSession, type MemoItem } from "../api.ts";
import { drafts } from "../drafts.ts";
import { SessionLabel } from "../sessions.tsx";
import { toast, useBusy } from "../ui/index.ts";
import { Button, EmptyLine, Field, Icon, LensRail, Sheet, WordLink } from "../design/index.ts";
import { MarkdownView } from "./files-viewers.tsx";
import { applyFormat, checkCount, formatKey, memoSendBlock, memoTitle, newMemoName, saveLabel, toMemoName, type Format, type SaveState } from "./memo-model.ts";
import "./memo.css";
import { DictateButton } from "../dictate-button.tsx";
import { t as tr, useT } from "../i18n.ts";

/** 멈춘 뒤 저절로 저장할 때까지 */
export const AUTOSAVE_MS = 1000;

/** 저장소(호스트·세션 폴더)마다 마지막으로 본 메모 */
const lastMemo = new Map<string, string>();
/** 편집·미리보기(앱 전체에서 하나) */
let lastMode: "edit" | "view" = "edit";

type ListSt = { kind: "loading" } | { kind: "fail"; title: string; body: string; retry: boolean } | { kind: "ok"; items: MemoItem[] };
type Doc = { name: string; text: string; saved: string; base: string; state: SaveState; disk?: { text: string; sha256: string } | undefined; restored?: boolean };

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** 저장 안 된 글을 남겨 둘 자리(이 브라우저) */
const backupKey = (host: string, cwd: string, name: string) => `memo:${host}:${cwd}:${name}`;
function readBackup(key: string): { base: string; text: string } | null {
  try {
    const v = JSON.parse(drafts.get(key) || "null") as { base?: unknown; text?: unknown } | null;
    return v && typeof v.base === "string" && typeof v.text === "string" ? { base: v.base, text: v.text } : null;
  } catch {
    return null;
  }
}

function failOf(e: unknown): { title: string; body: string; retry: boolean } {
  if (e instanceof NotFoundError) return { title: tr("session.memoTabNeedUpdate"), body: tr("session.memoTabNeedUpdateBody"), retry: false };
  if (e instanceof ConflictError) return { title: tr("session.memoTabCantOpen"), body: errText(e), retry: true };
  return { title: tr("session.memoTabLoadFailed"), body: errText(e), retry: true };
}

/** 서식 낱말(아이콘 없이 낱말로 — docs/design.md §2.6) */
export const FORMATS: { f: Format; label: string; key?: string }[] = [
  { f: "h2", get label() { return tr("session.memoTabFmtHeading"); } },
  { f: "bold", get label() { return tr("session.memoTabFmtBold"); }, key: "⌘B" },
  { f: "italic", get label() { return tr("session.memoTabFmtItalic"); }, key: "⌘I" },
  { f: "list", get label() { return tr("session.memoTabFmtList"); } },
  { f: "check", get label() { return tr("session.memoTabFmtCheck"); } },
  { f: "quote", get label() { return tr("session.memoTabFmtQuote"); } },
  { f: "code", get label() { return tr("session.memoTabFmtCode"); } },
  { f: "link", get label() { return tr("session.memoTabFmtLink"); }, key: "⌘K" },
];

export function MemoTab({ s, waitingCards, onSent, onError }: { s: CcSession; waitingCards: number; onSent: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const host = s.host;
  const sessionId = s.sessionId;
  const folderKey = `${host}\n${s.cwd ?? sessionId}`;
  const [list, setList] = useState<ListSt>({ kind: "loading" });
  const [cur, setCur] = useState<string | null>(() => lastMemo.get(folderKey) ?? null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [mode, setModeSt] = useState<"edit" | "view">(lastMode);
  const [sheet, setSheet] = useState<null | "rename" | "trash" | { send: string }>(null);
  const [tick, setTick] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const docRef = useRef<Doc | null>(null);
  docRef.current = doc;
  const setMode = (m: "edit" | "view") => {
    lastMode = m;
    setModeSt(m);
  };
  const fail = useCallback(
    (what: string) => (e: unknown) => {
      if (e instanceof AuthError) onError(e);
      else toast(what, { tone: "error", body: errText(e) });
    },
    [onError],
  );

  // 목록
  useEffect(() => {
    let alive = true;
    api
      .ccMemos(host, sessionId)
      .then((r) => {
        if (!alive) return;
        if (r.status === "ok") setList({ kind: "ok", items: r.items });
        else setList({ kind: "fail", title: t("session.memoTabCantOpen"), body: r.status === "denied" ? r.reason : t("session.memoTabNoFolder"), retry: true });
      })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof AuthError) onError(e);
        else setList({ kind: "fail", ...failOf(e) });
      });
    return () => {
      alive = false;
    };
  }, [host, sessionId, tick, onError]);

  const items = list.kind === "ok" ? list.items : [];
  // 고른 메모가 목록에 없으면(지웠거나 처음) 첫 메모
  const shown = cur && items.some((i) => i.name === cur) ? cur : (items[0]?.name ?? null);
  useEffect(() => {
    if (shown) lastMemo.set(folderKey, shown);
  }, [folderKey, shown]);

  // 메모 하나 불러오기
  useEffect(() => {
    if (!shown) {
      setDoc(null);
      return;
    }
    let alive = true;
    setDoc((d) => (d?.name === shown ? d : null));
    api
      .ccMemo(host, sessionId, shown)
      .then((r) => {
        if (!alive) return;
        if (r.status !== "ok") {
          setDoc(null);
          if (r.status === "denied") toast(tr("session.memoTabCantOpen"), { tone: "error", body: r.reason });
          else setTick((n) => n + 1);
          return;
        }
        const b = readBackup(backupKey(host, s.cwd ?? "", shown));
        // 저장 안 된 글: 디스크가 그때 그대로면 되살린다(달라졌으면 버린다 — 디스크가 새것)
        if (b && b.base === r.sha256 && b.text !== r.text) setDoc({ name: shown, text: b.text, saved: r.text, base: r.sha256, state: "dirty", restored: true });
        else {
          if (b) drafts.set(backupKey(host, s.cwd ?? "", shown), "");
          setDoc({ name: shown, text: r.text, saved: r.text, base: r.sha256, state: "saved" });
        }
      })
      .catch((e) => alive && fail(tr("session.memoTabLoadFailed"))(e));
    return () => {
      alive = false;
    };
  }, [host, sessionId, shown, s.cwd, fail]);

  const save = useCallback(
    async (overwrite?: string) => {
      const d = docRef.current;
      if (!d || d.state === "saving" || (d.text === d.saved && overwrite === undefined)) return;
      if (d.state === "conflict" && overwrite === undefined) return;
      const text = d.text;
      const base = overwrite ?? d.base;
      setDoc((x) => (x && x.name === d.name ? { ...x, state: "saving" } : x));
      try {
        const r = await api.ccMemoWrite(host, sessionId, d.name, text, base);
        if (r.status === "ok") {
          drafts.set(backupKey(host, s.cwd ?? "", d.name), "");
          setDoc((x) => (x && x.name === d.name ? { ...x, saved: text, base: r.sha256, state: x.text === text ? "saved" : "dirty", disk: undefined, restored: false } : x));
        } else if (r.status === "conflict") {
          // 디스크 판을 받아 둔다(「디스크 판 불러오기」에 쓴다)
          const disk = await api.ccMemo(host, sessionId, d.name).catch(() => null);
          setDoc((x) => (x && x.name === d.name ? { ...x, state: "conflict", disk: disk?.status === "ok" ? { text: disk.text, sha256: disk.sha256 } : undefined } : x));
        } else {
          setDoc((x) => (x && x.name === d.name ? { ...x, state: "error" } : x));
          toast(tr("session.memoTabSaveFailed"), { tone: "error", body: r.status === "denied" ? r.reason : tr("session.memoTabFileGoneReload") });
          if (r.status === "missing") setTick((n) => n + 1);
        }
      } catch (e) {
        setDoc((x) => (x && x.name === d.name ? { ...x, state: "error" } : x));
        fail(tr("session.memoTabSaveFailed"))(e);
      }
    },
    [host, sessionId, s.cwd, fail],
  );

  // 멈추면 1초 뒤 저절로 저장 + 저장 안 된 글은 이 브라우저에 남긴다
  useEffect(() => {
    if (!doc || doc.state !== "dirty") return;
    drafts.set(backupKey(host, s.cwd ?? "", doc.name), JSON.stringify({ base: doc.base, text: doc.text }));
    const timer = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(timer);
  }, [doc, host, s.cwd, save]);
  // 탭을 떠나거나 메모를 바꾸기 전에 저장
  useEffect(() => () => void save(), [save, shown]);

  const change = (text: string) => setDoc((d) => (d ? { ...d, text, state: d.state === "conflict" ? "conflict" : text === d.saved ? "saved" : "dirty" } : d));

  const format = (f: Format) => {
    const el = area.current;
    if (!el || !doc) return;
    const next = applyFormat({ text: doc.text, start: el.selectionStart, end: el.selectionEnd }, f);
    change(next.text);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.start, next.end);
    });
  };
  const onKey = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    const k = formatKey(e);
    if (!k) return;
    e.preventDefault();
    if (k === "save") void save();
    else format(k);
  };

  const create = async () => {
    const name = newMemoName(items.map((i) => i.name));
    try {
      const r = await api.ccMemoWrite(host, sessionId, name, `# ${memoTitle(name)}\n\n`, null);
      if (r.status === "ok") {
        setCur(name);
        setMode("edit");
        setTick((n) => n + 1);
      } else if (r.status === "exists") setTick((n) => n + 1);
      else toast(t("session.memoTabCreateFailed"), { tone: "error", body: r.status === "denied" ? r.reason : t("session.memoTabNoFolder") });
    } catch (e) {
      fail(t("session.memoTabCreateFailed"))(e);
    }
  };

  const openSend = () => {
    if (!doc) return;
    const el = area.current;
    const sel = mode === "edit" && el && el.selectionEnd > el.selectionStart ? doc.text.slice(el.selectionStart, el.selectionEnd) : "";
    const text = (sel || doc.text).trim();
    if (!text) return void toast(t("session.memoTabNothingToSend"), { tone: "info", timeout: 2500 });
    setSheet({ send: text });
  };

  const checks = useMemo(() => (doc ? checkCount(doc.text) : { done: 0, all: 0 }), [doc]);
  const bytes = doc ? new TextEncoder().encode(doc.text).length : 0;

  const pick = (name: string) => {
    if (name === shown) return;
    void save();
    setCur(name);
  };
  const newWord = (
    <button type="button" className="d-word smemo-new" onClick={() => void create()}>
      <Icon name="plus" size={16} />
      <span className="d-word__text">{t("session.memoTabNew")}</span>
    </button>
  );

  if (list.kind === "loading")
    return (
      <div className="smemo">
        <div className="smemo__in">
          <div className="smemo-wait" role="status" aria-label={t("session.memoTabLoading")} />
        </div>
      </div>
    );
  if (list.kind === "fail")
    return (
      <div className="smemo">
        <div className="smemo__in">
          <EmptyLine sentence={`${list.title}. ${list.body}`} action={list.retry ? <WordLink label={t("session.memoTabRetry")} onClick={() => setTick((n) => n + 1)} /> : undefined} />
        </div>
      </div>
    );

  if (items.length === 0)
    return (
      <div className="smemo">
        <div className="smemo__in">
          <EmptyLine
            sentence={t("session.memoTabEmpty")}
            sub={t("session.memoTabEmptySub")}
            action={<Button onClick={() => void create()}>{t("session.memoTabFirst")}</Button>}
          />
        </div>
      </div>
    );

  const unsaved = !!doc && (doc.state === "dirty" || doc.state === "saving");
  const stateTone = doc && (doc.state === "conflict" || doc.state === "error") ? " t-seal" : "";
  const sep = (
    <span className="d-words__sep" aria-hidden="true">
      ·
    </span>
  );
  return (
    <div className="smemo">
      <div className="smemo__in">
        <div className="smemo-names">
          <LensRail label={t("session.memoTabMemo")} items={items.map((i) => ({ id: i.name, label: memoTitle(i.name), dot: i.name === shown && unsaved }))} value={shown ?? ""} onChange={pick} />
          {newWord}
        </div>

        {!doc ? (
          <div className="smemo-wait" role="status" aria-label={t("session.memoTabLoading")} />
        ) : (
          <>
            <div className="smemo-bar">
              <p className="d-words smemo-mode" role="group" aria-label={t("session.memoTabViewMode")}>
                <WordLink label={t("session.memoTabWrite")} current={mode === "edit"} onClick={() => setMode("edit")} />
                <span className="d-words__item">
                  {sep}
                  <WordLink label={t("session.memoTabRead")} current={mode === "view"} onClick={() => setMode("view")} />
                </span>
              </p>
              <span className={`t-caption smemo-state smemo-state--${doc.state}${stateTone}`} role="status">
                {saveLabel[doc.state]}
              </span>
            </div>

            {mode === "edit" && (
              <div className="smemo-fmt" role="toolbar" aria-label={t("session.memoTabFormat")}>
                {FORMATS.map((x) => (
                  <button key={x.f} type="button" className="smemo-fmt__w" title={x.key ? `${x.label} (${x.key})` : x.label} onMouseDown={(e) => e.preventDefault()} onClick={() => format(x.f)}>
                    {x.label}
                  </button>
                ))}
                <DictateButton target={() => area.current} size="sm" className="smemo-fmt__mic" />
              </div>
            )}

            {doc.restored && doc.state === "dirty" && (
              <p className="t-caption smemo-note">
                <span className="t-label">{t("session.memoTabRestored")}</span>{t("session.memoTabRestoredBody")}
              </p>
            )}
            {doc.state === "conflict" && (
              <div className="smemo-note">
                <p className="t-caption">
                  <span className="t-label t-seal">{t("session.memoTabCheck")}</span>{t("session.memoTabConflictBody")}
                </p>
                <p className="d-words">
                  <WordLink label={t("session.memoTabLoadDisk")} disabled={!doc.disk} onClick={() => doc.disk && setDoc({ name: doc.name, text: doc.disk.text, saved: doc.disk.text, base: doc.disk.sha256, state: "saved" })} />
                  <span className="d-words__item">
                    {sep}
                    <WordLink label={t("session.memoTabOverwrite")} seal disabled={!doc.disk} onClick={() => doc.disk && void save(doc.disk.sha256)} />
                  </span>
                </p>
              </div>
            )}

            {mode === "edit" ? (
              <textarea
                ref={area}
                className="t-lead smemo-edit"
                value={doc.text}
                onChange={(e) => change(e.target.value)}
                onKeyDown={onKey}
                onBlur={() => void save()}
                spellCheck={false}
                aria-label={t("session.memoTabEditLabel", { name: memoTitle(doc.name) })}
              />
            ) : (
              <div className="smemo-view">
                {doc.text.trim() ? (
                  <MarkdownView text={doc.text} path={`.momo/memos/${doc.name}`} host={host} sessionId={sessionId} />
                ) : (
                  <EmptyLine sentence={t("session.memoTabBlank")} action={<WordLink label={t("session.memoTabWrite")} onClick={() => setMode("edit")} />} />
                )}
              </div>
            )}

            <div className="smemo-foot">
              <span className="t-caption smemo-foot__meta">
                {checks.all > 0 && (
                  <>
                    {t("session.memoTabTodo")}<span className="sdoc-num">{checks.done}/{checks.all}</span>
                    {" · "}
                  </>
                )}
                {bytes > MEMO_MAX ? <span className="t-seal">{t("session.memoTabTooBig")}</span> : t("session.memoTabChars", { count: doc.text.length, n: doc.text.length.toLocaleString() })}
              </span>
              <p className="d-words smemo-foot__acts">
                <WordLink label={t("session.memoTabRename")} onClick={() => setSheet("rename")} />
                <span className="d-words__item">
                  {sep}
                  <WordLink label={t("session.memoTabTrash")} onClick={() => setSheet("trash")} />
                </span>
                <span className="d-words__item">
                  {sep}
                  <WordLink label={t("session.memoTabSend")} seal onClick={openSend} ariaLabel={t("session.memoTabSendAria")} />
                </span>
              </p>
            </div>

            <RenameSheet
              open={sheet === "rename"}
              name={doc.name}
              onClose={() => setSheet(null)}
              onRename={async (to) => {
                await save();
                const r = await api.ccMemoRename(host, sessionId, doc.name, to);
                if (r.status === "ok") {
                  setCur(r.name);
                  setTick((n) => n + 1);
                  setSheet(null);
                  return null;
                }
                return r.status === "exists" ? t("session.memoTabNameTaken") : r.status === "denied" ? r.reason : t("session.memoTabFileGone");
              }}
            />
            <TrashSheet
              open={sheet === "trash"}
              name={doc.name}
              onClose={() => setSheet(null)}
              onTrash={async () => {
                const r = await api.ccMemoTrash(host, sessionId, doc.name).catch((e: unknown) => (fail(t("session.memoTabTrashFailed"))(e), null));
                if (!r) return;
                if (r.status === "denied") return void toast(t("session.memoTabTrashFailed"), { tone: "error", body: r.reason });
                drafts.set(backupKey(host, s.cwd ?? "", doc.name), "");
                toast(t("session.memoTabTrashed"), { tone: "success", body: t("session.memoTabTrashedBody"), timeout: 4000 });
                setCur(null);
                setSheet(null);
                setTick((n) => n + 1);
              }}
            />
            <MemoSendSheet
              text={typeof sheet === "object" && sheet ? sheet.send : null}
              s={s}
              block={memoSendBlock(s, waitingCards)}
              onClose={() => setSheet(null)}
              onSend={async (text) => {
                try {
                  await api.ccPrompt(s.host, s.sessionId, text);
                } catch (e) {
                  fail(t("session.memoTabSendFailed"))(e);
                  return;
                }
                setSheet(null);
                toast(t("session.memoTabSent"), { tone: "success", body: text.length > 60 ? `${text.slice(0, 60)}…` : text, timeout: 5000 });
                onSent();
              }}
            />
          </>
        )}
      </div>
    </div>
  );
}

function RenameSheet({ open, name, onClose, onRename }: { open: boolean; name: string; onClose: () => void; onRename: (to: string) => Promise<string | null> }) {
  const t = useT();
  const [v, setV] = useState(memoTitle(name));
  const [why, setWhy] = useState<string | null>(null);
  const [busy, run] = useBusy();
  useEffect(() => {
    if (open) {
      setV(memoTitle(name));
      setWhy(null);
    }
  }, [open, name]);
  const go = () =>
    void run(async () => {
      const m = toMemoName(v);
      if (!m.ok) return setWhy(m.why);
      if (m.name === name) return onClose();
      try {
        setWhy(await onRename(m.name));
      } catch (e) {
        setWhy(errText(e));
      }
    });
  const file = toMemoName(v).ok ? `${v.trim().replace(/\.md$/i, "")}.md` : "…";
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} detent="half" eyebrow={t("session.memoTabMemo")} title={t("session.memoTabRename")}>
      <div className="smemo-sheet">
        <Field
          label={t("session.memoTabNewName")}
          value={v}
          autoFocus
          onChange={(x) => {
            setV(x);
            setWhy(null);
          }}
          onSubmit={go}
          note={why ? <span className="t-seal">{why}</span> : t("session.memoTabFileName", { file })}
        />
        <p className="smemo-sheet__acts">
          <Button busy={busy} onClick={go}>
            {t("session.memoTabRenameGo")}
          </Button>
          <WordLink label={t("session.memoTabCancel")} onClick={onClose} disabled={busy} />
        </p>
      </div>
    </Sheet>
  );
}

function TrashSheet({ open, name, onClose, onTrash }: { open: boolean; name: string; onClose: () => void; onTrash: () => Promise<void> }) {
  const t = useT();
  const [busy, run] = useBusy();
  return (
    <Sheet open={open} onClose={() => !busy && onClose()} detent="peek" eyebrow={t("session.memoTabMemo")} title={t("session.memoTabTrashAsk", { name: memoTitle(name) })}>
      <div className="smemo-sheet">
        <p className="t-body t-ink-2">{t("session.memoTabTrashBody")}</p>
        <p className="smemo-sheet__acts">
          <Button busy={busy} onClick={() => void run(onTrash)}>
            {t("session.memoTabTrashGo")}
          </Button>
          <WordLink label={t("session.memoTabCancel")} onClick={onClose} disabled={busy} />
        </p>
      </div>
    </Sheet>
  );
}

/** 보내기 확인의 속(서버 렌더 시험이 바로 부른다): 받는 세션 · 보낼 글 그대로 · 막힌 까닭 · 「보내기」 */
export function MemoSendBody({ text, s, block, busy = false, onClose, onSend }: { text: string; s: CcSession; block: string | null; busy?: boolean; onClose: () => void; onSend: () => void }) {
  const t = useT();
  return (
    <div className="smemo-sheet">
      <p className="t-caption smemo-send__to">
        {t("session.memoTabSendTo")}<SessionLabel s={s} className="smemo-send__name" />
      </p>
      <pre className="smemo-send__text">{text}</pre>
      {block && (
        <p className="t-caption smemo-note">
          <span className="t-label t-seal">{t("session.memoTabCheck")}</span> {block}
        </p>
      )}
      <p className="smemo-sheet__acts">
        <Button busy={busy} disabled={block !== null} onClick={onSend}>
          {t("session.memoTabSendGo")}
        </Button>
        <WordLink label={t("session.memoTabCancel")} onClick={onClose} disabled={busy} />
      </p>
    </div>
  );
}

export function MemoSendSheet({ text, s, block, onClose, onSend }: { text: string | null; s: CcSession; block: string | null; onClose: () => void; onSend: (text: string) => Promise<void> }) {
  const t = useT();
  const [busy, run] = useBusy();
  return (
    <Sheet open={text !== null} onClose={() => !busy && onClose()} detent="half" eyebrow={t("session.memoTabMemo")} title={t("session.memoTabSendAsk")}>
      {text !== null && <MemoSendBody text={text} s={s} block={block} busy={busy} onClose={onClose} onSend={() => void run(() => onSend(text))} />}
    </Sheet>
  );
}
