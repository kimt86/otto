// 문서 지면 고치기(11-12 「편집할 수 있는 파일 형식은 편집 가능하게」, J1-3 에서 「오늘호」 꼴로 새로 짬): 읽기 범위와 같은 글 파일(잘리지 않은 256KB 이하·UTF-8)만.
// 꼴: 위 한 줄(상태 caption + 낱말 「그만 · 저장」), 알림은 caption 한 줄(인주 label), 확인은 아래에서 오르는 시트. 상자·배지 없음.
// core 가 writable 을 준 때(relay 가 쓰기를 앎)만 읽기 지면 위 줄에 「고치기」. 저장은 사용자가 직접 누르는 것이라 승인 카드 없음(core 감사 로그에 경로·바이트·해시만).
// 불러온 때 sha256(base)을 함께 보내 그사이 디스크가 바뀌었으면(세션이 고쳤을 수 있음) 저장을 거절 → 「다시 불러오기」: 새 판을 기준으로 바꾸되 편집 칸의 내 글은 그대로.
// 저장 안 한 글은 파일마다 기억하고(editDrafts), 링크로 나가려 하면 묻고, 창을 닫으려 하면 브라우저가 묻는다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { isMarkdownExt } from "@otto/shared/cc-docs";
import { api, AuthError } from "../api.ts";
import { toast } from "../ui/index.ts";
import { Button, Sheet } from "../design/index.ts";
import { draftKey, editDrafts, fromEditor, sizeText, toEditor } from "./docs-model.ts";
import { DictateButton } from "../dictate-button.tsx";

export interface Saved {
  text: string;
  sha256: string;
  size: number;
  mtime: string;
}

type St =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "conflict" }
  | { kind: "reloading" }
  | { kind: "reloaded"; disk: string }
  | { kind: "error"; message: string };

export function FileEditor({
  host,
  sessionId,
  path,
  text: loaded,
  sha256,
  onSaved,
  onClose,
  onError,
}: {
  host: string;
  sessionId: string;
  path: string;
  /** 불러온 원래 글과 그 sha256 */
  text: string;
  sha256: string;
  onSaved: (s: Saved) => void;
  onClose: () => void;
  onError: (e: unknown) => void;
}) {
  const key = draftKey(host, sessionId, path);
  const [init] = useState(() => editDrafts.get(key));
  const [raw, setRaw] = useState(init?.raw ?? loaded);
  const [original, setOriginal] = useState(init?.original ?? toEditor(loaded));
  const [base, setBase] = useState(init?.base ?? sha256);
  const [text, setText] = useState(init?.text ?? toEditor(loaded));
  const [st, setSt] = useState<St>({ kind: "idle" });
  /** 「새 판으로 바꾸기」 앞의 내 글(되돌리기) */
  const [mine, setMine] = useState<string | null>(null);
  const [ask, setAsk] = useState<{ kind: "cancel" } | { kind: "leave"; href: string } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const dirty = text !== original;
  const busy = st.kind === "saving" || st.kind === "reloading";

  // 바뀐 글은 파일마다 기억(나갔다 와도 이어서), 같아지면 지운다
  useEffect(() => {
    if (dirty) editDrafts.set(key, { text, original, raw, base });
    else editDrafts.delete(key);
  }, [key, dirty, text, original, raw, base]);

  useEffect(() => {
    areaRef.current?.focus({ preventScroll: true });
  }, []);

  // 저장 안 한 채: 창 닫기는 브라우저가 묻고, 앱 안 링크는 먼저 묻는다
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!(a instanceof HTMLAnchorElement) || rootRef.current?.contains(a) || a.target === "_blank" || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") ?? "";
      if (!href.startsWith("#") || href === location.hash) return;
      e.preventDefault();
      e.stopPropagation();
      setAsk({ kind: "leave", href });
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);

  const save = async () => {
    if (busy || !dirty) return;
    setSt({ kind: "saving" });
    const out = fromEditor(text, raw);
    try {
      const r = await api.ccDocWrite(host, sessionId, path, out, base);
      if (r.status === "ok") {
        editDrafts.delete(key);
        toast("저장했어요", { tone: "success", body: `${path} · ${sizeText(r.size)}`, timeout: 2500 });
        onSaved({ text: out, sha256: r.sha256, size: r.size, mtime: r.mtime });
        return;
      }
      if (r.status === "conflict") return setSt({ kind: "conflict" });
      setSt({ kind: "error", message: r.status === "missing" ? "파일이 없어졌습니다(지워졌거나 이름이 바뀜). 고친 글은 편집 칸에 그대로 있습니다." : r.reason });
    } catch (e) {
      if (e instanceof AuthError) return onError(e);
      setSt({ kind: "error", message: `저장하지 못했습니다 — ${e instanceof Error ? e.message : String(e)}. 저장됐는지 모르면 「다시 불러오기」로 확인하세요(고친 글은 그대로 있습니다).` });
    }
  };

  /** 디스크의 지금 판을 기준으로 다시: 편집 칸의 내 글은 그대로 */
  const reload = async () => {
    setSt({ kind: "reloading" });
    try {
      const f = await api.ccDocFile(host, sessionId, path);
      if (f.status !== "ok" || f.truncated || !f.sha256 || !f.writable)
        return setSt({ kind: "error", message: f.status === "missing" ? "파일이 없어졌습니다. 고친 글은 편집 칸에 그대로 있습니다." : f.status === "denied" ? f.reason : "지금 판은 편집할 수 없는 상태입니다(256KB 넘음 등). 고친 글은 편집 칸에 그대로 있습니다." });
      setRaw(f.text);
      setOriginal(toEditor(f.text));
      setBase(f.sha256);
      setSt({ kind: "reloaded", disk: toEditor(f.text) });
    } catch (e) {
      if (e instanceof AuthError) return onError(e);
      setSt({ kind: "error", message: `다시 불러오지 못했습니다 — ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  /** 확인 창에서 나가기: drop 이면 고친 글을 버린다 */
  const leave = (drop: boolean) => {
    const href = ask?.kind === "leave" ? ask.href : "";
    setAsk(null);
    if (drop) {
      editDrafts.delete(key);
      setText(original);
    }
    if (href) location.hash = href;
  };

  const discard = () => {
    editDrafts.delete(key);
    onClose();
  };

  const note = (label: string, body: ReactNode, action?: ReactNode) => (
    <p className="t-caption sdoc-edit__note">
      <span className="t-label t-seal">{label}</span> {body}
      {action && <span className="sdoc-edit__act">{action}</span>}
    </p>
  );
  const word = (label: string, onClick: () => void, o: { seal?: boolean; disabled?: boolean; title?: string } = {}) => (
    <button type="button" className={`d-word${o.seal ? " d-word--seal" : ""}`} onClick={onClick} disabled={o.disabled} title={o.title}>
      <span className="d-word__text">{label}</span>
    </button>
  );

  return (
    <div className="sdoc-edit" ref={rootRef}>
      <div className="sdoc-edit__bar" role="toolbar" aria-label="편집">
        <span className={`t-caption sdoc-edit__state${dirty ? " sdoc-edit__state--dirty" : ""}`} aria-live="polite">
          {st.kind === "saving" ? "저장하는 중" : st.kind === "reloading" ? "지금 판을 읽는 중" : dirty ? "고침, 저장 안 함" : "바뀐 것 없음"}
        </span>
        <span className="sdoc-edit__acts">
          <DictateButton target={() => areaRef.current} size="sm" disabled={busy} />
          {word("그만", () => (dirty ? setAsk({ kind: "cancel" }) : discard()), { disabled: busy })}
          {word("저장", () => void save(), { seal: true, disabled: !dirty || busy || st.kind === "conflict", title: "저장(⌘S)" })}
        </span>
      </div>
      {init && st.kind === "idle" && dirty && note("이어서", "저장하지 않은 글이 있어 이어서 엽니다.")}
      {st.kind === "conflict" &&
        note("확인 필요", "그사이 디스크의 파일이 바뀌어 저장하지 않았어요. 세션이 고쳤을 수 있어요. 내 글은 그대로 있어요.", word("지금 판 다시 불러오기", () => void reload()))}
      {st.kind === "reloaded" && (
        <div className="sdoc-edit__disk">
          {note("지금 판", "지금 판을 불러왔어요. 칸에는 내 글이 그대로 있고, 저장하면 지금 판을 덮어써요.")}
          <details>
            <summary className="t-ui">지금 디스크 판 보기</summary>
            <pre className="sdoc-edit__diskbody">{st.disk}</pre>
            <p className="d-words">
              {word("칸을 지금 판으로 바꾸기", () => {
                setMine(text);
                setText(st.disk);
              })}
              {mine !== null &&
                word("내 글로 되돌리기", () => {
                  setText(mine);
                  setMine(null);
                })}
            </p>
          </details>
        </div>
      )}
      {st.kind === "error" && note("확인 필요", st.message, word("다시 불러오기", () => void reload()))}
      <textarea
        ref={areaRef}
        className={`sdoc-edit__area ${isMarkdownExt(path) ? "t-body" : "sdoc-edit__area--code"}`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "s") {
            e.preventDefault();
            void save();
          }
        }}
        aria-label={`${path} 편집`}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        wrap="soft"
        readOnly={st.kind === "saving"}
      />
      <Sheet open={ask !== null} onClose={() => setAsk(null)} detent="peek" eyebrow="고친 글" title={ask?.kind === "cancel" ? "고친 글을 버릴까요?" : "저장하지 않은 글이 있어요"}>
        {ask?.kind === "cancel" ? (
          <div className="sdoc-ask">
            <p className="t-lead">저장하지 않은 고침이 사라져요.</p>
            <p className="sdoc-ask__acts">
              <Button onClick={() => setAsk(null)}>계속 고치기</Button>
              {word("버리기", discard)}
            </p>
          </div>
        ) : (
          <div className="sdoc-ask">
            <p className="t-lead">나가도 이 창을 닫기 전까지 고친 글을 기억했다가, 이 파일을 다시 열면 이어서 보여 줘요.</p>
            <p className="sdoc-ask__acts">
              <Button onClick={() => setAsk(null)}>계속 고치기</Button>
              {word("나가기", () => leave(false))}
              {word("버리고 나가기", () => leave(true))}
            </p>
          </div>
        )}
      </Sheet>
    </div>
  );
}
