// 도구 「원격 접속」 화면(O-115). 첫 화면은 맥마다 판 하나(이름 · 상태 · 화면 보기 · 터미널).
// 「화면 보기」는 창 전체를 덮는 판 — 위에 한 줄(뒤로 · 이름 · 상태 · 단축키), 아래는 그 맥의 호스트가 내는 화면을 틀에 끼운 것.
// 영상과 입력은 core 를 거치지 않는다: 틀 안의 화면이 테일스케일로 그 맥에 바로 붙는다.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type RemoteMachine } from "../../api.ts";
import { Icon } from "../../design/icon.tsx";
import { Field } from "../../design/field.tsx";
import { Page } from "../../design/page.tsx";
import { Button, EmptyLine, WordLink } from "../../design/words.tsx";
import { useT } from "../../i18n.ts";
import type { ToolScreenProps } from "../registry.ts";
import { toast } from "../../ui/toast.tsx";
import { connectedFrom, loadRightOption, machineHash, machineState, remoteHash, remoteKeys, saveRightOption, toFrame, viewOfPath, type ToFrame } from "./model.ts";
import "./remote.css";

const ShellView = lazy(() => import("../../shell-view.tsx").then((m) => ({ default: m.ShellView })));

/** 이만큼 지나도 안 이어지면 테일스케일을 보라고 알린다 */
const STUCK_MS = 8_000;
/** 맥 → 이 앱에서 연 셸 ID(앱을 띄운 동안만). 죽은 셸이면 core 가 새로 연다 */
const shellsOf = new Map<string, string>();

const goHome = () => {
  location.hash = remoteHash;
};

function UserName({ m, onSaved }: { m: RemoteMachine; onSaved: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null)
    return (
      <p className="t-caption rm-user">
        <span>{`ssh ${m.sshUser}@${m.id}`}</span>
        <WordLink label={t("tools.rmUserEdit")} onClick={() => setDraft(m.sshUser)} />
      </p>
    );
  const save = () =>
    void api.remoteUser(m.id, draft.trim()).then(
      () => {
        setDraft(null);
        onSaved();
      },
      () => toast(t("tools.rmUserBad")),
    );
  return (
    <div className="rm-user rm-user--edit">
      <Field label={t("tools.rmUser")} value={draft} onChange={setDraft} onSubmit={save} autoFocus />
      <WordLink label={t("tools.save")} onClick={save} />
    </div>
  );
}

/** 맥 하나(순수에 가깝게 — 시험이 그린다) */
export function MachineCard({ m, onSaved }: { m: RemoteMachine; onSaved: () => void }) {
  const t = useT();
  return (
    <li className="rm-card" data-on={m.online || undefined}>
      <div className="rm-card__head">
        <h2 className="t-title rm-card__name">{m.name}</h2>
        {m.self && <span className="t-caption rm-card__here">{t("tools.rmHere")}</span>}
      </div>
      <p className="t-body rm-card__state">{machineState(m)}</p>
      {m.self && m.screen && <p className="t-caption rm-card__how">{t("tools.rmSelfHow")}</p>}
      {m.online && !m.screen && <p className="t-caption rm-card__how">{t("tools.rmNoHostHow")}</p>}
      {m.online && (
        <div className="rm-card__acts">
          {m.screen && m.screenUrl && <Button onClick={() => (location.hash = machineHash(m.id, "screen"))}>{t("tools.rmScreen")}</Button>}
          <WordLink label={t("tools.rmSsh")} href={machineHash(m.id, "ssh")} />
        </div>
      )}
      {m.online && !m.self && <UserName m={m} onSaved={onSaved} />}
    </li>
  );
}

export function RemoteStage({ m }: { m: RemoteMachine & { screenUrl: string } }) {
  const t = useT();
  const frame = useRef<HTMLIFrameElement>(null);
  const [connected, setConnected] = useState(false);
  const [stuck, setStuck] = useState(false);
  const [option, setOption] = useState(loadRightOption);
  const optionRef = useRef(option);
  optionRef.current = option;
  const post = useCallback((msg: ToFrame) => frame.current?.contentWindow?.postMessage(toFrame(msg), m.screenUrl), [m.screenUrl]);

  useEffect(() => {
    const on = (e: MessageEvent) => {
      const c = connectedFrom(e, frame.current?.contentWindow, m.screenUrl);
      if (c === null) return;
      setConnected(c);
      // 틀이 말을 걸어 온 때가 받을 준비가 된 때다
      post({ type: "rightOption", on: optionRef.current });
      if (c) {
        frame.current?.focus();
        post({ type: "focus" });
      }
    };
    window.addEventListener("message", on);
    return () => window.removeEventListener("message", on);
  }, [m.screenUrl, post]);
  useEffect(() => {
    setStuck(false);
    if (connected) return;
    const timer = window.setTimeout(() => setStuck(true), STUCK_MS);
    return () => window.clearTimeout(timer);
  }, [connected]);

  const press = (codes: string[]) => {
    frame.current?.focus();
    post({ type: "keys", codes });
  };
  const flip = () => {
    const on = !option;
    setOption(on);
    saveRightOption(on);
    post({ type: "rightOption", on });
  };
  return (
    <div className="rm-stage" role="dialog" aria-label={t("tools.rmFrame", { name: m.name })}>
      <header className="rm-bar">
        <button type="button" className="rm-bar__back" onClick={goHome} aria-label={t("tools.rmBack")}>
          <Icon name="back" size={20} />
          <span className="rm-bar__name">{m.name}</span>
        </button>
        <span className="t-label rm-bar__state" role="status">
          {connected ? t("tools.rmOpen") : t("tools.rmConnecting")}
        </span>
        <div className="rm-bar__keys" role="toolbar" aria-label={t("tools.rmKeys")}>
          {remoteKeys().map((k) => (
            <button key={k.label} type="button" className="rm-key" disabled={!connected} title={k.name} aria-label={`${k.name} ${k.label}`} onMouseDown={(e) => e.preventDefault()} onClick={() => press(k.codes)}>
              {k.label}
            </button>
          ))}
        </div>
        <button type="button" className="rm-key rm-key--toggle" aria-pressed={option} title={t("tools.rmOptionHow")} onMouseDown={(e) => e.preventDefault()} onClick={flip}>
          {t("tools.rmOption")}
        </button>
        <a className="rm-bar__out" href={m.screenUrl} target="_blank" rel="noreferrer">
          {t("tools.rmNewWindow")}
        </a>
      </header>
      {stuck && <p className="t-caption rm-stuck">{t(m.self ? "tools.rmSelfHow" : "tools.rmStuck")}</p>}
      <iframe
        ref={frame}
        className="rm-frame"
        src={`${m.screenUrl}/`}
        title={t("tools.rmFrame", { name: m.name })}
        allow="fullscreen; clipboard-read; clipboard-write; autoplay; screen-wake-lock; local-network-access; local-network"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}

function RemoteShell({ m, onError }: { m: RemoteMachine; onError: (e: unknown) => void }) {
  const t = useT();
  const [first] = useState(() => shellsOf.get(m.id) ?? "new");
  const relay = useRef<string | null>(null);
  const ticket = useCallback(
    async (shellId: string) => {
      const r = await api.remoteTicket(m.id, shellId);
      relay.current = r.host;
      return r;
    },
    [m.id],
  );
  return (
    <div className="rm-stage rm-stage--ssh" role="dialog" aria-label={`${m.name} — ${t("tools.rmSsh")}`}>
      <Suspense fallback={<div className="d-stage d-stage--paper shv" />}>
        <ShellView host={m.name} shellId={first} hidden={false} onShellId={(id) => shellsOf.set(m.id, id)} onMinimize={goHome} backLabel={t("tools.rmBack")} place="side" ticket={ticket} killHost={() => relay.current} onError={onError} />
      </Suspense>
    </div>
  );
}

export default function RemoteScreen({ path, onError }: ToolScreenProps) {
  const t = useT();
  const [machines, setMachines] = useState<RemoteMachine[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(
    () =>
      void api.remoteMachines().then(
        (r) => {
          setMachines(r.machines);
          setFailed(false);
        },
        (e: unknown) => {
          setFailed(true);
          onError(e);
        },
      ),
    [onError],
  );
  useEffect(load, [load]);
  const at = viewOfPath(path);
  const m = at ? machines?.find((x) => x.id === at.id) : undefined;
  const cover = m && at?.view === "ssh" ? <RemoteShell key={m.id} m={m} onError={onError} /> : m?.screenUrl && at?.view === "screen" ? <RemoteStage key={m.id} m={{ ...m, screenUrl: m.screenUrl }} /> : null;
  return (
    <Page eyebrow={t("tools.title")} title={t("tools.rmName")} className="rm">
      {failed ? (
        <EmptyLine sentence={t("tools.rmFailed")} action={<WordLink label={t("tools.rmRetry")} onClick={load} />} />
      ) : machines === null ? (
        <p className="t-caption">{t("tools.reading")}</p>
      ) : machines.length === 0 ? (
        <EmptyLine sentence={t("tools.rmNone")} action={<WordLink label={t("tools.rmRetry")} onClick={load} />} />
      ) : (
        <ul className="rm-list">
          {machines.map((x) => (
            <MachineCard key={x.id} m={x} onSaved={load} />
          ))}
        </ul>
      )}
      {cover && createPortal(cover, document.body)}
    </Page>
  );
}
