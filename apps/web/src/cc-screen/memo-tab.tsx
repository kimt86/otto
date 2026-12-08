// 세션 「메모」 탭(2026-11-26 「메모 기능은 독립 탭 — 마크다운 편집기, 로컬에 파일 저장, 여러 메모를 탭으로」 — 예전 정보 칸의 세션 메모장을 대신한다).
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
import { Banner, Button, Callout, Empty, Icon, Sheet, Skeleton, toast, useBusy, type IconName } from "../ui/index.ts";
import { DocMarkdown } from "./docs-views.tsx";
import { applyFormat, checkCount, formatKey, memoSendBlock, memoTitle, newMemoName, saveLabel, toMemoName, type Format, type SaveState } from "./memo-model.ts";
import "./memo.css";
import { DictateButton } from "../dictate-button.tsx";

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
  if (e instanceof NotFoundError) return { title: "OTTO 서버 업데이트가 필요합니다", body: "이 OTTO 서버(core)가 메모 파일을 아직 모릅니다.", retry: false };
  if (e instanceof ConflictError) return { title: "메모를 열 수 없습니다", body: errText(e), retry: true };
  return { title: "메모를 불러오지 못했습니다", body: errText(e), retry: true };
}

const FORMATS: { f: Format; icon?: IconName; label: string; text?: string; key?: string }[] = [
  { f: "h2", label: "제목", text: "H" },
  { f: "bold", label: "굵게", text: "B", key: "⌘B" },
  { f: "italic", label: "기울임", text: "I", key: "⌘I" },
  { f: "list", icon: "listTodo", label: "목록" },
  { f: "check", icon: "checkCircle", label: "할 일 상자" },
  { f: "quote", icon: "chat", label: "인용" },
  { f: "code", icon: "code", label: "코드" },
  { f: "link", icon: "link", label: "링크", key: "⌘K" },
];

export function MemoTab({ s, waitingCards, onSent, onError }: { s: CcSession; waitingCards: number; onSent: () => void; onError: (e: unknown) => void }) {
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
        else setList({ kind: "fail", title: "메모를 열 수 없습니다", body: r.status === "denied" ? r.reason : "메모 폴더를 찾지 못했습니다", retry: true });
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
          if (r.status === "denied") toast("메모를 열 수 없습니다", { tone: "error", body: r.reason });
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
      .catch((e) => alive && fail("메모를 불러오지 못했습니다")(e));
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
          toast("메모를 저장하지 못했습니다", { tone: "error", body: r.status === "denied" ? r.reason : "메모 파일이 없어졌습니다. 목록을 다시 읽습니다." });
          if (r.status === "missing") setTick((n) => n + 1);
        }
      } catch (e) {
        setDoc((x) => (x && x.name === d.name ? { ...x, state: "error" } : x));
        fail("메모를 저장하지 못했습니다")(e);
      }
    },
    [host, sessionId, s.cwd, fail],
  );

  // 멈추면 1초 뒤 저절로 저장 + 저장 안 된 글은 이 브라우저에 남긴다
  useEffect(() => {
    if (!doc || doc.state !== "dirty") return;
    drafts.set(backupKey(host, s.cwd ?? "", doc.name), JSON.stringify({ base: doc.base, text: doc.text }));
    const t = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(t);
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
      else toast("새 메모를 만들지 못했습니다", { tone: "error", body: r.status === "denied" ? r.reason : "메모 폴더를 찾지 못했습니다" });
    } catch (e) {
      fail("새 메모를 만들지 못했습니다")(e);
    }
  };

  const openSend = () => {
    if (!doc) return;
    const el = area.current;
    const sel = mode === "edit" && el && el.selectionEnd > el.selectionStart ? doc.text.slice(el.selectionStart, el.selectionEnd) : "";
    const text = (sel || doc.text).trim();
    if (!text) return void toast("보낼 글이 없습니다", { tone: "info", timeout: 2500 });
    setSheet({ send: text });
  };

  const checks = useMemo(() => (doc ? checkCount(doc.text) : { done: 0, all: 0 }), [doc]);
  const bytes = doc ? new TextEncoder().encode(doc.text).length : 0;

  if (list.kind === "loading") return <div className="ccm"><Skeleton height={160} label="메모 불러오는 중" /></div>;
  if (list.kind === "fail")
    return (
      <div className="ccm">
        <Banner
          tone="amber"
          action={
            list.retry ? (
              <Button size="sm" icon="refresh" onClick={() => setTick((n) => n + 1)}>
                다시
              </Button>
            ) : undefined
          }
        >
          <b>{list.title}</b> {list.body}
        </Banner>
      </div>
    );

  return (
    <div className="ccm">
      <div className="ccm-tabs" role="tablist" aria-label="메모">
        {items.map((i) => (
          <button
            key={i.name}
            type="button"
            role="tab"
            aria-selected={i.name === shown}
            className={`ccm-tab${i.name === shown ? " ccm-tab--on" : ""}`}
            title={i.name}
            onClick={() => {
              if (i.name === shown) return;
              void save();
              setCur(i.name);
            }}
          >
            <Icon name="note" size={13} />
            <span className="ccm-tab__name">{memoTitle(i.name)}</span>
            {i.name === shown && doc && (doc.state === "dirty" || doc.state === "saving") && <span className="ccm-tab__dot" aria-label="저장 안 됨" />}
          </button>
        ))}
        <button type="button" className="ccm-tab ccm-tab--new" onClick={() => void create()} title="새 메모" aria-label="새 메모">
          <Icon name="plus" size={14} />
          {items.length === 0 && <span>새 메모</span>}
        </button>
      </div>

      {items.length === 0 ? (
        <Empty
          icon="note"
          title="아직 메모가 없습니다"
          actions={
            <Button variant="primary" icon="plus" onClick={() => void create()}>
              새 메모
            </Button>
          }
        >
          메모는 맥의 이 저장소 <code>.momo/memos/</code> 에 마크다운 파일로 저장됩니다. 같은 저장소의 다른 세션도 함께 봅니다.
        </Empty>
      ) : !doc ? (
        <Skeleton height={160} label="메모 불러오는 중" />
      ) : (
        <>
          <div className="ccm-bar">
            <div className="ccm-mode" role="group" aria-label="보기">
              <button type="button" aria-pressed={mode === "edit"} className={mode === "edit" ? "on" : ""} onClick={() => setMode("edit")}>
                편집
              </button>
              <button type="button" aria-pressed={mode === "view"} className={mode === "view" ? "on" : ""} onClick={() => setMode("view")}>
                미리보기
              </button>
            </div>
            {mode === "edit" && (
              <div className="ccm-fmt" role="toolbar" aria-label="서식">
                {FORMATS.map((x) => (
                  <button key={x.f} type="button" className={`ccm-fmt__b ccm-fmt__b--${x.f}`} title={x.key ? `${x.label} (${x.key})` : x.label} aria-label={x.label} onMouseDown={(e) => e.preventDefault()} onClick={() => format(x.f)}>
                    {x.icon ? <Icon name={x.icon} size={15} /> : x.text}
                  </button>
                ))}
                <DictateButton target={() => area.current} size="sm" className="ccm-fmt__mic" />
              </div>
            )}
            <span className={`ccm-state ccm-state--${doc.state}`} role="status">
              {saveLabel[doc.state]}
            </span>
          </div>

          {doc.restored && doc.state === "dirty" && (
            <Callout>지난번에 저장하지 못한 글을 이 브라우저에서 되살렸습니다. 잠시 뒤 저장됩니다.</Callout>
          )}
          {doc.state === "conflict" && (
            <Banner
              tone="amber"
              action={
                <span className="ccm-conflict__acts">
                  <Button
                    size="sm"
                    disabled={!doc.disk}
                    onClick={() => doc.disk && setDoc({ name: doc.name, text: doc.disk.text, saved: doc.disk.text, base: doc.disk.sha256, state: "saved" })}
                  >
                    디스크 판 불러오기
                  </Button>
                  <Button size="sm" variant="primary" disabled={!doc.disk} onClick={() => doc.disk && void save(doc.disk.sha256)}>
                    내 글로 덮어쓰기
                  </Button>
                </span>
              }
            >
              그사이 다른 곳(세션·다른 기기)에서 이 메모가 바뀌어 저장하지 않았습니다.
            </Banner>
          )}

          {mode === "edit" ? (
            <textarea
              ref={area}
              className="ccm-edit"
              value={doc.text}
              onChange={(e) => change(e.target.value)}
              onKeyDown={onKey}
              onBlur={() => void save()}
              spellCheck={false}
              aria-label={`메모 ${memoTitle(doc.name)}`}
              placeholder="마크다운으로 적습니다. # 제목, - 목록, - [ ] 할 일"
            />
          ) : (
            <div className="ccm-view">
              {doc.text.trim() ? <DocMarkdown text={doc.text} docPath={`.momo/memos/${doc.name}`} ctx={{ host, sessionId }} /> : <p className="ccm-view__empty">빈 메모입니다</p>}
            </div>
          )}

          <div className="ccm-foot">
            <span className="ccm-foot__meta">
              {checks.all > 0 && `할 일 ${checks.done}/${checks.all}, `}
              {bytes > MEMO_MAX ? <b className="ccm-foot__over">256KB 넘음 — 저장 안 됨</b> : `${doc.text.length.toLocaleString()}자`}
            </span>
            <Button size="sm" variant="ghost" icon="pencil" onClick={() => setSheet("rename")}>
              이름
            </Button>
            <Button size="sm" variant="ghost" icon="trash" onClick={() => setSheet("trash")}>
              휴지통
            </Button>
            <Button size="sm" icon="up" onClick={openSend} title="고른 글(없으면 메모 전체)을 이 세션에 보냅니다">
              세션에 보내기
            </Button>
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
              return r.status === "exists" ? "같은 이름의 메모가 있습니다" : r.status === "denied" ? r.reason : "메모 파일이 없어졌습니다";
            }}
          />
          <TrashSheet
            open={sheet === "trash"}
            name={doc.name}
            onClose={() => setSheet(null)}
            onTrash={async () => {
              const r = await api.ccMemoTrash(host, sessionId, doc.name).catch((e: unknown) => (fail("휴지통으로 옮기지 못했습니다")(e), null));
              if (!r) return;
              if (r.status === "denied") return void toast("휴지통으로 옮기지 못했습니다", { tone: "error", body: r.reason });
              drafts.set(backupKey(host, s.cwd ?? "", doc.name), "");
              toast("휴지통으로 옮겼습니다", { tone: "success", body: `.momo/memos/.trash/ 에 남아 있습니다.`, timeout: 4000 });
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
                fail("보내지 못했습니다")(e);
                return;
              }
              setSheet(null);
              toast("메모 글을 보냈습니다", { tone: "success", body: text.length > 60 ? `${text.slice(0, 60)}…` : text, timeout: 5000 });
              onSent();
            }}
          />
        </>
      )}
    </div>
  );
}

function RenameSheet({ open, name, onClose, onRename }: { open: boolean; name: string; onClose: () => void; onRename: (to: string) => Promise<string | null> }) {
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
      const t = toMemoName(v);
      if (!t.ok) return setWhy(t.why);
      if (t.name === name) return onClose();
      try {
        setWhy(await onRename(t.name));
      } catch (e) {
        setWhy(errText(e));
      }
    });
  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title="메모 이름 바꾸기"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="primary" busy={busy} onClick={go}>
            바꾸기
          </Button>
        </>
      }
    >
      <input
        className="ccs-input ccm-rename"
        value={v}
        autoFocus
        maxLength={97}
        aria-label="새 이름"
        onChange={(e) => {
          setV(e.target.value);
          setWhy(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) go();
        }}
      />
      <p className="ccm-hint">파일 이름은 「{toMemoName(v).ok ? `${v.trim().replace(/\.md$/i, "")}.md` : "…"}」가 됩니다.</p>
      {why && <Callout tone="amber">{why}</Callout>}
    </Sheet>
  );
}

function TrashSheet({ open, name, onClose, onTrash }: { open: boolean; name: string; onClose: () => void; onTrash: () => Promise<void> }) {
  const [busy, run] = useBusy();
  return (
    <Sheet
      open={open}
      onClose={() => !busy && onClose()}
      size="sm"
      title="이 메모를 휴지통으로 옮길까요?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="primary" icon="trash" busy={busy} onClick={() => void run(onTrash)}>
            휴지통으로
          </Button>
        </>
      }
    >
      <p className="ccs-confirm">
        「{memoTitle(name)}」을 <code>.momo/memos/.trash/</code> 로 옮깁니다. 파일은 지우지 않으니 맥에서 되살릴 수 있습니다.
      </p>
    </Sheet>
  );
}

export function MemoSendSheet({ text, s, block, onClose, onSend }: { text: string | null; s: CcSession; block: string | null; onClose: () => void; onSend: (text: string) => Promise<void> }) {
  const [busy, run] = useBusy();
  return (
    <Sheet
      open={text !== null}
      onClose={() => !busy && onClose()}
      size="sm"
      title="이 글을 세션에 보낼까요?"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            취소
          </Button>
          <Button variant="primary" icon="up" busy={busy} disabled={block !== null} onClick={() => text !== null && void run(() => onSend(text))}>
            보내기
          </Button>
        </>
      }
    >
      <p className="ccs-confirm">
        <b className="ccs-confirm__target">
          <SessionLabel s={s} />
        </b>
        에 아래 글을 그대로 보냅니다.
      </p>
      {text !== null && <pre className="ccm-preview">{text}</pre>}
      {block && <Callout tone="amber">{block}</Callout>}
    </Sheet>
  );
}
