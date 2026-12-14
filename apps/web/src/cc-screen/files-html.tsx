// 파일 탭 HTML 미리보기와 HTML 글자 편집(O-24, 명세 5.2·5.4·6절).
// - 칸: <iframe sandbox="allow-scripts" referrerpolicy="no-referrer"> — allow-same-origin 은 절대 같이 주지 않는다(5.3).
//   주소는 열쇠 보기 <machine 출처>/v/<열쇠>/<경로>(otto-api, Access 없음 — 열쇠만이 자격). 칸을 열기 전에 Range: bytes=0-0 으로 열리는지 먼저 본다(칸은 다른 출처라 응답을 못 읽는다).
// - 편집: 넓은 화면(>860px)에서만. [편집] → 글 조각 표(edit-map) → 칸을 ?otto-edit=1#<쪽> 으로 다시 연다.
//   칸 메시지는 편집을 켠 동안에만, event.source === 칸 창이고 parseFrameMessage 를 통과한 것만 받는다. 칸의 save 로는 저장하지 않는다(단추에 포커스만).
//   저장은 [저장]·Ctrl/⌘+S 로만: flush(1.5초 기다림) → POST edit. 409 changed 면 띠 + [새로 읽기(내 바뀐 곳 N개 다시 적용)]·[내 바뀐 곳 보기].
// - 저장하지 않은 바뀐 곳은 이 창 안 기억(pendingEdits)에도 둔다 — 주소 이동으로 칸이 사라져도 같은 파일로 돌아오면 다시 적용할 수 있게.
import { useCallback, useEffect, useRef, useState } from "react";
import { EDIT_MSG_TYPE, parseFrameMessage, reapplyEdits, type EditItem, type ParentMsg } from "@otto/shared/html-edit-msg";
import { WordLink } from "../design/index.ts";
import { toast } from "../ui/index.ts";
import { useT } from "../i18n.ts";
import { FilesError, filesApi, keyViewUrl, precheckKeyView, viewTokenFor, type EditMap } from "./files-api.ts";

/** 저장하지 않은 바뀐 곳(이 창 안) — 파일마다 */
const pendingEdits = new Map<string, EditItem[]>();
/** 지금 편집 중인 칸이 있으면 그 떠나기 확인(다른 파일·탭·새로 읽기 전에 부른다). 바뀐 곳이 없으면 true */
let leaveGuard: (() => boolean) | null = null;
export function confirmLeaveFiles(): boolean {
  return leaveGuard ? leaveGuard() : true;
}

const FLUSH_WAIT_MS = 1500;
type ParentBody = ParentMsg extends infer M ? (M extends ParentMsg ? Omit<M, "type" | "v"> : never) : never;
const post = (w: Window | null | undefined, m: ParentBody) =>
  // 칸은 불투명 출처라 대상 출처는 '*'(칸 쪽이 부모 창에서 온 것만 받는다)
  w?.postMessage({ type: EDIT_MSG_TYPE, v: 1, ...m }, "*");

type Phase = { kind: "wait" } | { kind: "ok"; url: string } | { kind: "fail"; message: string };

export function HtmlPreview({
  host,
  sessionId,
  path,
  canEdit,
  editBlockedWhy,
  onOpenWindow,
}: {
  host: string;
  sessionId: string;
  path: string;
  /** 편집 단추를 보일까(html·htm, 넓은 화면, 비밀 이름 아님) */
  canEdit: boolean;
  /** 편집을 못 하는 까닭(좁은 화면 등) — 있으면 [편집] 대신 이 글 */
  editBlockedWhy?: string | null;
  onOpenWindow?: (() => void) | undefined;
}) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const saveBtn = useRef<HTMLButtonElement>(null);
  const [base, setBase] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "wait" });
  const [reload, setReload] = useState(0);
  // 편집
  const [editing, setEditing] = useState(false);
  const [map, setMap] = useState<EditMap | null>(null);
  const [edits, setEdits] = useState<EditItem[]>([]);
  const [hash, setHash] = useState("");
  const [saving, setSaving] = useState(false);
  const [changed, setChanged] = useState(false);
  const [showMine, setShowMine] = useState(false);
  const [failed, setFailed] = useState<EditItem[]>([]);
  const [enterHint, setEnterHint] = useState(false);
  const fileKey = `${host}/${sessionId}/${path}`;
  const [stored, setStored] = useState<EditItem[] | null>(() => pendingEdits.get(fileKey) ?? null);
  const mismatch = useRef(0);
  const reapply = useRef<EditItem[] | null>(null);
  const flushWait = useRef<{ id: string; done: (e: EditItem[]) => void } | null>(null);
  const editsRef = useRef(edits);
  editsRef.current = edits;
  const dirty = editing && edits.length > 0;

  // 열쇠 받기 + 열리는지 먼저 보기(404 면 열쇠를 한 번만 새로)
  useEffect(() => {
    let alive = true;
    setPhase({ kind: "wait" });
    void (async () => {
      try {
        let t = await viewTokenFor(host, sessionId);
        let url = keyViewUrl(t.base, path, editing);
        let pre = await precheckKeyView(url);
        if (!pre.ok && pre.status === 404) {
          t = await viewTokenFor(host, sessionId, true);
          url = keyViewUrl(t.base, path, editing);
          pre = await precheckKeyView(url);
        }
        if (!alive) return;
        setBase(t.base);
        setPhase(pre.ok ? { kind: "ok", url } : { kind: "fail", message: pre.message });
      } catch (e) {
        if (alive) setPhase({ kind: "fail", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      alive = false;
    };
  }, [host, sessionId, path, editing, reload]);

  // 바뀐 곳을 창 안 기억에도(주소 이동으로 칸이 사라져도 돌아오면 다시 적용)
  useEffect(() => {
    if (!editing) return;
    if (edits.length) pendingEdits.set(fileKey, edits);
    else pendingEdits.delete(fileKey);
  }, [editing, edits, fileKey]);

  const stopEditing = useCallback(() => {
    setEditing(false);
    setMap(null);
    setEdits([]);
    setChanged(false);
    setFailed([]);
    setShowMine(false);
    mismatch.current = 0;
    reapply.current = null;
  }, []);

  const startEditing = useCallback(
    async (again?: EditItem[]) => {
      try {
        const m = await filesApi.editMap(host, sessionId, path);
        mismatch.current = 0;
        reapply.current = again && again.length ? again : null;
        setMap(m);
        setEdits([]);
        setChanged(false);
        setFailed([]);
        setEditing(true);
        setReload((n) => n + 1);
      } catch (e) {
        toast(t("session.filesHtmlEditStartFailed"), { tone: "error", body: e instanceof Error ? e.message : String(e) });
      }
    },
    [host, sessionId, path],
  );

  // 칸 메시지: 편집을 켠 동안에만
  useEffect(() => {
    if (!editing || !map) return;
    const on = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return;
      const m = parseFrameMessage(e.data);
      if (!m) return;
      if (m.kind === "ready") {
        setHash(m.hash);
        if (m.sha256 !== map.sha256) {
          mismatch.current++;
          if (mismatch.current > 2) {
            toast(t("session.filesHtmlKeepsChanging"), { tone: "error", body: t("session.filesHtmlKeepsChangingBody") });
            stopEditing();
            return;
          }
          void filesApi.editMap(host, sessionId, path).then((n) => {
            setMap(n);
            setReload((x) => x + 1);
          });
          return;
        }
        const mine = reapply.current;
        if (mine) {
          reapply.current = null;
          const r = reapplyEdits(mine, map.pieces);
          setFailed(r.failed);
          if (r.applied.length) post(frame.current.contentWindow, { kind: "set", edits: r.applied.map(({ i, text }) => ({ i, text })) });
        }
        return;
      }
      if (m.kind === "edits") {
        setEdits(m.edits);
        setHash(m.hash);
        const w = flushWait.current;
        if (m.flush && w && w.id === m.flush) {
          flushWait.current = null;
          w.done(m.edits);
        }
        return;
      }
      if (m.kind === "nav") {
        setHash(m.hash);
        return;
      }
      // save: 칸 안 Ctrl/⌘+S — 덱 스크립트도 보낼 수 있어 저장하지 않고 단추에 포커스만
      saveBtn.current?.focus();
      setEnterHint(true);
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [editing, map, host, sessionId, path, stopEditing]);

  const save = useCallback(async () => {
    if (!map || saving) return;
    setSaving(true);
    setEnterHint(false);
    try {
      // 고치는 중인 글까지 받는다(1.5초 안에 답이 없으면 받아 둔 것)
      const id = Math.random().toString(36).slice(2);
      const got = await new Promise<EditItem[]>((resolve) => {
        const timer = setTimeout(() => {
          flushWait.current = null;
          resolve(editsRef.current);
        }, FLUSH_WAIT_MS);
        flushWait.current = {
          id,
          done: (e) => {
            clearTimeout(timer);
            resolve(e);
          },
        };
        post(frame.current?.contentWindow, { kind: "flush", id });
      });
      if (!got.length) {
        toast(t("session.filesHtmlNothingChanged"));
        return;
      }
      const r = await filesApi.edit(host, sessionId, path, map.sha256, got);
      if ("unchanged" in r) {
        toast(t("session.filesHtmlNothingChanged"));
        return;
      }
      toast(t("session.filesHtmlSaved"), { tone: "success" });
      pendingEdits.delete(fileKey);
      setStored(null);
      await startEditing();
    } catch (e) {
      if (e instanceof FilesError && e.status === 409 && e.code === "changed") setChanged(true);
      else toast(t("session.filesHtmlSaveFailed"), { tone: "error", body: t("session.filesHtmlSaveFailedBody", { error: e instanceof Error ? e.message : String(e) }) });
    } finally {
      setSaving(false);
    }
  }, [map, saving, host, sessionId, path, fileKey, startEditing]);

  // Ctrl/⌘+S(화면 쪽) — 사람의 동작
  useEffect(() => {
    if (!editing) return;
    const on = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [editing, save]);

  // 떠나기 확인: 브라우저 닫기·다른 파일·탭
  useEffect(() => {
    if (!dirty) return;
    const msg = t("session.filesHtmlLeaveConfirm", { count: edits.length });
    const before = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", before);
    leaveGuard = () => window.confirm(msg);
    // 주소 이동(뒤로 가기·다른 링크): 같은 파일의 쪽만 바뀐 것이 아니면 묻고, 머무르면 주소를 되돌린다. 바뀐 곳은 창 안 기억에 남아 있다
    let skip = false;
    const onHash = (e: HashChangeEvent) => {
      if (skip) {
        skip = false;
        return;
      }
      const same = (u: string) => u.split("#")[1]?.split("?")[0];
      if (same(e.oldURL) === same(e.newURL)) return;
      if (!window.confirm(msg)) {
        skip = true;
        location.hash = e.oldURL.split("#")[1] ?? "";
      }
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener("beforeunload", before);
      window.removeEventListener("hashchange", onHash);
      leaveGuard = null;
    };
  }, [dirty, edits.length, t]);

  const revertAll = () => {
    if (!edits.length) return;
    if (!window.confirm(t("session.filesHtmlRevertConfirm", { count: edits.length }))) return;
    post(frame.current?.contentWindow, { kind: "revert" });
  };
  const endEditing = () => {
    if (dirty && !window.confirm(t("session.filesHtmlEndConfirm", { count: edits.length }))) return;
    pendingEdits.delete(fileKey);
    setStored(null);
    stopEditing();
  };
  const reloadAndReapply = () => {
    const mine = edits;
    setChanged(false);
    void startEditing(mine);
  };

  const src = phase.kind === "ok" ? `${phase.url}${editing && hash ? (hash.startsWith("#") ? hash : `#${hash}`) : ""}` : null;
  const newTab = base ? keyViewUrl(base, path) : null;

  return (
    <div className="files-html">
      <p className="files-html__note t-label">{t("session.filesHtmlSandboxNote")}</p>
      <p className="files-html__acts">
        <WordLink label={t("session.filesHtmlFocusFrame")} onClick={() => frame.current?.focus()} disabled={!src} />
        <span aria-hidden="true"> · </span>
        <WordLink label={t("session.filesHtmlNewTab")} onClick={() => newTab && window.open(newTab, "_blank", "noopener,noreferrer")} disabled={!newTab} />
        {onOpenWindow && (
          <>
            <span aria-hidden="true"> · </span>
            <WordLink label={t("session.filesHtmlNewWindow")} onClick={onOpenWindow} />
          </>
        )}
        {!editing && canEdit && (
          <>
            <span aria-hidden="true"> · </span>
            <WordLink label={t("session.filesHtmlEdit")} onClick={() => void startEditing()} />
          </>
        )}
        {!editing && !canEdit && editBlockedWhy && <span className="files-html__why"> {editBlockedWhy}</span>}
      </p>
      {!editing && stored && stored.length > 0 && canEdit && (
        <p className="files-band" role="status">
          {t("session.filesHtmlStoredLeft", { count: stored.length })}{" "}
          <WordLink label={t("session.filesHtmlReapply")} onClick={() => void startEditing(stored)} />
          <span aria-hidden="true"> · </span>
          <WordLink
            label={t("session.filesHtmlDiscard")}
            onClick={() => {
              pendingEdits.delete(fileKey);
              setStored(null);
            }}
          />
        </p>
      )}
      {editing && (
        <div className="files-editbar" role="toolbar" aria-label={t("session.filesHtmlEditBarAria")}>
          <span className="files-editbar__count">{t("session.filesHtmlEditCount", { count: edits.length })}</span>
          <button ref={saveBtn} type="button" className="files-editbar__save" onClick={() => void save()} disabled={saving}>
            {saving ? t("session.filesHtmlSaving") : t("session.filesHtmlSave")}
          </button>
          {enterHint && <span className="files-editbar__hint">{t("session.filesHtmlEnterHint")}</span>}
          <WordLink label={t("session.filesHtmlRevertAll")} onClick={revertAll} disabled={!edits.length} />
          <WordLink label={t("session.filesHtmlShowMine")} onClick={() => setShowMine((v) => !v)} disabled={!edits.length && !failed.length} />
          <WordLink label={t("session.filesHtmlEndEdit")} onClick={endEditing} />
        </div>
      )}
      {changed && (
        <p className="files-band files-band--warn" role="alert">
          {t("session.filesHtmlChangedMeanwhile")}{" "}
          <WordLink label={t("session.filesHtmlReloadReapply", { count: edits.length })} onClick={reloadAndReapply} />
        </p>
      )}
      {failed.length > 0 && (
        <div className="files-band files-band--warn" role="status">
          <p>{t("session.filesHtmlReapplyFailed", { count: failed.length })}</p>
          <ul className="files-mine">
            {failed.map((f) => (
              <li key={f.i}>
                <span className="files-mine__old">{f.old}</span> → <span className="files-mine__new">{f.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {showMine && edits.length > 0 && (
        <ul className="files-mine" aria-label={t("session.filesHtmlMineAria")}>
          {edits.map((f) => (
            <li key={f.i}>
              <span className="files-mine__old">{f.old}</span> → <span className="files-mine__new">{f.text}</span>
            </li>
          ))}
        </ul>
      )}
      {phase.kind === "wait" && <p className="files-wait">{t("session.filesHtmlOpening")}</p>}
      {phase.kind === "fail" && (
        <div className="files-unviewable">
          <p className="files-unviewable__line">{t("session.filesHtmlCantOpen")}</p>
          <p className="files-unviewable__why">{phase.message}</p>
          <p className="files-unviewable__acts">
            <WordLink label={t("session.filesHtmlRetry")} onClick={() => setReload((n) => n + 1)} />
          </p>
        </div>
      )}
      {src && (
        <iframe
          key={`${reload}:${editing ? "e" : "v"}`}
          ref={frame}
          className="files-html__frame"
          title={t("session.filesHtmlFrameTitle", { path })}
          src={src}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
        />
      )}
    </div>
  );
}
