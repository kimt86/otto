// 「연결」 묶음의 펼친 자리 — docs/design.md §5.7. Google 캘린더 · Claude Code 호스트 · Aside · 안경·마이크 · 건강 가져오기 · MCP · 푸시.
// 상자·배지·색 점 없이 caption·낱말 링크로만. 되돌리기 어려운 일(끊기·지우기)은 그 줄 안에서 한 번 더 묻는다(먹색 낱말).
// 토큰 값은 만든 그 순간 이 컴포넌트 상태에만 둔다(저장소·로그 없음).
import { useEffect, useState } from "react";
import { api, AuthError, type CcHost, type McpTokens, type PushState, type Settings } from "../api.ts";
import {
  countsLine,
  expiryWhen,
  notificationLine,
  PHONE_NOTIFY_STEPS,
  resultLabel,
  roomLine,
  SHARE_STEPS,
  phoneNotifyApi,
  phoneNotifyUrl,
  type NotifyExpiry,
  type NotifyReadsState,
  type NotifyRoomView,
  type PhoneNotifyState,
} from "../phone-notify-api.ts";
import { closeHealthIngest, HEALTH_STEPS, healthIngestApi, healthIngestUrl, makeHealthToken, type HealthIngestState } from "../health-ingest-api.ts";
import { cannotDo, googlePhase, scopeLabels, startWaiting, WAIT_LIMIT_MS, WAIT_POLL_MS, WAIT_TOAST, waitOutcome, type Waiting } from "../settings-google.ts";
import { Field } from "../design/field.tsx";
import { OttoDot } from "../design/otto-dot.tsx";
import { WordLink, WordLinks } from "../design/words.tsx";
import { toast } from "../ui/toast.tsx";
import { OnceValue, Pairs, RowSay } from "./setting-row.tsx";
import { shortWhen } from "./me-model.ts";
import { t as tr, useT } from "../i18n.ts";

/** Google 연결 시작 주소(core: 302 → Google 동의 → /api/google/callback → /#/settings/connect?google=…) */
export const GOOGLE_CONNECT = "/api/google/connect";

const ok = (title: string, body?: string) => toast(title, { tone: "success", ...(body ? { body } : {}) });
const fail = (title: string, e: unknown) => toast(title, { tone: "error", body: e instanceof Error ? e.message : String(e) });
const copy = (text: string, what: string) =>
  void navigator.clipboard.writeText(text).then(
    () => ok(tr("me.copied", { what })),
    () => toast(tr("me.copyFailed"), { tone: "error", body: tr("me.copyFailedBody") }),
  );

/** 그 줄 안에서 한 번 더 묻기(되돌리기 어려운 일) */
function Confirm({ text, act, onAct, onCancel, busy }: { text: string; act: string; onAct: () => void; onCancel: () => void; busy?: boolean }) {
  const t = useT();
  return (
    <p className="me-ask t-ui">
      <span>{text}</span>
      <WordLink label={act} seal onClick={onAct} disabled={!!busy} />
      <WordLink label={t("me.cancel")} onClick={onCancel} />
    </p>
  );
}

// ── Google ───────────────────────────────────────

function ClientForm({ onSaved, onCancel }: { onSaved: (g: NonNullable<Settings["google"]>) => void; onCancel?: () => void }) {
  const t = useT();
  const [id, setId] = useState("");
  const [secret, setSecret] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.setGoogleClient(id.trim(), secret.trim()));
      setSecret("");
      ok(t("me.clientSaved"), t("me.clientSavedBody"));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="me-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <RowSay>{t("me.clientSay")}</RowSay>
      <Field label={t("me.clientId")} value={id} onChange={setId} />
      <Field label={t("me.clientSecret")} type="password" value={secret} onChange={setSecret} note={error ? <span className="t-seal">{t("me.needsCheckWith", { error })}</span> : undefined} />
      <WordLinks items={[{ label: busy ? t("me.saving") : t("me.save"), seal: true, onClick: () => void save(), disabled: busy || !id.trim() || !secret.trim() }, ...(onCancel ? [{ label: t("me.cancel"), onClick: onCancel }] : [])]} />
    </form>
  );
}

export function GooglePanel({ settings, onSettings, reload, flash }: { settings: Settings; onSettings: (s: Settings) => void; reload: () => Promise<Settings | null>; flash: { kind: string; message: string | null } | null }) {
  const t = useT();
  const g = settings.google;
  const [waiting, setWaiting] = useState<Waiting | null>(null);
  const [client, setClient] = useState(false);
  const [asking, setAsking] = useState(false);
  const phase = googlePhase(g, waiting !== null);

  useEffect(() => {
    if (!waiting) return;
    const out = waitOutcome(waiting, g, Date.now());
    if (!out) return;
    setWaiting(null);
    if (out === "gone") return;
    const w = WAIT_TOAST[out];
    toast(out === "connected" ? t("me.googleConnected") : w.title, { tone: w.tone, body: out === "connected" ? (g?.email ?? "") : w.body });
  }, [g, waiting, t]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (Date.now() - waiting.since >= WAIT_LIMIT_MS) {
        setWaiting(null);
        toast(WAIT_TOAST.timeout.title, { tone: "warn", body: WAIT_TOAST.timeout.body });
        return;
      }
      void reload();
    }, WAIT_POLL_MS);
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [waiting, reload]);

  const connect = () => {
    const w = window.open(GOOGLE_CONNECT, "_blank");
    if (w) {
      try {
        w.opener = null;
      } catch {
        // 다른 출처로 넘어간 뒤면 못 바꾼다
      }
    }
    setWaiting(startWaiting(g, Date.now(), !w));
  };
  const disconnect = async () => {
    try {
      const st = await api.disconnectGoogle();
      onSettings({ ...settings, google: st });
      setAsking(false);
      ok(t("me.googleDisconnected"), t("me.googleDisconnectedBody"));
    } catch (e) {
      fail(t("me.disconnectFailed"), e);
    }
  };

  const scopes = g?.connected && g.scopes.length ? scopeLabels(g.scopes) : [];
  const missing = g?.connected ? scopeLabels(g.missingScopes) : [];
  const cannot = cannotDo(settings.actions);

  if (phase === "unconfigured") return <ClientForm onSaved={(st) => onSettings({ ...settings, google: st })} />;
  return (
    <div className="me-link">
      {flash?.kind === "error" && <p className="t-caption"><span className="t-seal">{t("me.needsCheck")}</span> {t("me.couldNotConnect")}{flash.message ? ` · ${flash.message}` : ""}</p>}
      {phase === "waiting" ? (
        <p className="me-wait t-body">
          <OttoDot state="thinking" size={10} label="" />
          <span>{waiting?.blocked ? t("me.waitBlocked") : t("me.waitOpen")}</span>
        </p>
      ) : phase === "connected" ? (
        <Pairs items={[[t("me.account"), g?.email ?? t("me.unknown")], [t("me.lastRead"), shortWhen(g?.lastOkAt) || t("me.notYet")], ...(g?.connectedAt ? ([[t("me.connectedAt"), shortWhen(g.connectedAt)]] as [string, string][]) : [])]} />
      ) : (
        <RowSay>
          {phase === "broken" ? (g?.connectedAt ? t("me.googleBroken") : t("me.googleFailed")) : t("me.googleIntro")}
        </RowSay>
      )}
      {phase === "broken" && g?.lastError && <p className="t-caption me-mono">{g.lastError}</p>}
      {phase === "connected" && g?.lastError && <p className="t-caption"><span className="t-seal">{t("me.recentError")}</span> {g.lastError}</p>}
      {missing.length > 0 && <p className="t-caption"><span className="t-seal">{t("me.missingScopes")}</span> {missing.map((m) => m.text).join(", ")}{t("me.missingScopesTail")}</p>}
      {asking ? (
        <Confirm text={t("me.confirmDisconnect")} act={t("me.disconnect")} onAct={() => void disconnect()} onCancel={() => setAsking(false)} />
      ) : phase === "waiting" ? (
        <WordLinks
          items={[
            { label: waiting?.blocked ? t("me.openConsent") : t("me.reopen"), href: GOOGLE_CONNECT, seal: !!waiting?.blocked },
            { label: t("me.openHere"), href: GOOGLE_CONNECT },
            { label: t("me.cancel"), onClick: () => setWaiting(null) },
          ]}
        />
      ) : (
        <WordLinks
          items={[
            phase === "connected" ? { label: t("me.reconnect"), onClick: connect } : { label: phase === "broken" ? t("me.reconnect") : t("me.connectGoogle"), seal: true, onClick: connect },
            ...(g && (g.connected || g.needsReconnect) ? [{ label: t("me.disconnect"), onClick: () => setAsking(true) }] : []),
            { label: t("me.oauthClient"), onClick: () => setClient(!client) },
          ]}
        />
      )}
      {client && <ClientForm onSaved={(st) => (onSettings({ ...settings, google: st }), setClient(false))} onCancel={() => setClient(false)} />}
      <div className="me-scope">
        {scopes.length > 0 && <p className="t-caption">{t("me.scopesUsed", { list: scopes.map((s) => s.text).join(" · ") })}</p>}
        <p className="t-caption">{t("me.wontDo", { list: [...cannot, t("me.writeWithoutApproval")].join(" · ") })}</p>
      </div>
    </div>
  );
}

// ── Claude Code 호스트 ─────────────────────────────

export function HostsPanel({ hosts, policyError, reload, onError }: { hosts: CcHost[]; policyError: string | null; reload: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [name, setName] = useState("macbook-pro");
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ name: string; token: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    try {
      const r = await api.ccAddHost(name.trim());
      setIssued(r);
      ok(t("me.hostAdded"), t("me.hostAddedBody", { name: r.name }));
      reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail(t("me.hostAddFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (n: string) => {
    try {
      await api.ccRevokeHost(n);
      ok(t("me.hostRemoved"), n);
      setAsking(null);
      if (issued?.name === n) setIssued(null);
      reload();
    } catch (e) {
      fail(t("me.hostRemoveFailed"), e);
    }
  };
  return (
    <div className="me-link">
      {policyError && <p className="t-caption"><span className="t-seal">{t("me.needsCheck")}</span> {t("me.policyError", { error: policyError })}</p>}
      {hosts.length === 0 && <RowSay>{t("me.hostsEmpty")}</RowSay>}
      {hosts.length > 0 && (
        <ul className="me-sublist">
          {hosts.map((h) => (
            <li key={h.name} className="me-subrow">
              <span className="me-subrow__name t-body">{h.name}</span>
              <span className={`t-ui ${h.connected ? "t-ink" : "t-seal"}`}>{h.connected ? t("me.hostOn", { version: h.version ?? "?" }) : t("me.hostOff", { when: h.lastConnectedAt ? shortWhen(h.lastConnectedAt) : t("me.neverJoined") })}</span>
              {asking === h.name ? (
                <Confirm text={t("me.confirmRemoveHost", { name: h.name })} act={t("me.remove")} onAct={() => void revoke(h.name)} onCancel={() => setAsking(null)} />
              ) : (
                <WordLink label={t("me.remove")} onClick={() => setAsking(h.name)} />
              )}
            </li>
          ))}
        </ul>
      )}
      {issued ? (
        <OnceValue
          label={t("me.hostToken", { name: issued.name })}
          value={issued.token}
          actions={
            <>
              <p className="t-caption">{t("me.installBefore")}<code className="me-code">pnpm relay:install {issued.name}</code>{t("me.installAfter")}</p>
              <WordLinks items={[{ label: t("me.copyToken"), seal: true, onClick: () => copy(issued.token, t("me.whatToken")) }, { label: t("me.done"), onClick: () => setIssued(null) }]} />
            </>
          }
        />
      ) : (
        <form
          className="me-form me-form--inline"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <Field label={t("me.newHostName")} value={name} onChange={setName} />
          <WordLink label={busy ? t("me.adding") : t("me.addHost")} onClick={() => void add()} disabled={busy || !name.trim()} />
        </form>
      )}
    </div>
  );
}

// ── 외부 도구(MCP) ─────────────────────────────────

/** Claude Code 에 넣는 명령(토큰 자리는 받은 값) */
export function mcpAddCommand(url: string, token: string): string {
  return `claude mcp add --transport http otto ${url} --header "Authorization: Bearer ${token}"`;
}

export function McpPanel({ m, reload, onError }: { m: McpTokens; reload: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [name, setName] = useState(() => tr("me.mcpDefaultName"));
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ name: string; token: string; url: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [write, setWrite] = useState(false);
  const make = async () => {
    setBusy(true);
    try {
      const r = await api.mcpCreateToken(name.trim(), write);
      setIssued({ name: r.name, token: r.token, url: r.url });
      ok(t("me.tokenMade"), t("me.tokenMadeBody", { name: r.name }));
      reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail(t("me.tokenMakeFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string, n: string) => {
    try {
      await api.mcpDeleteToken(id);
      ok(t("me.tokenRemoved"), t("me.tokenRemovedBody", { name: n }));
      setAsking(null);
      reload();
    } catch (e) {
      fail(t("me.tokenRemoveFailed"), e);
    }
  };
  const disconnect = async (id: string, n: string) => {
    try {
      await api.mcpDeleteGrant(id);
      ok(t("me.grantRemoved"), n);
      setAsking(null);
      reload();
    } catch (e) {
      fail(t("me.disconnectFailed"), e);
    }
  };
  const scopeWord = (s: "read" | "write") => (s === "write" ? t("me.mcpScopeWrite") : t("me.mcpScopeRead"));
  const grants = m.grants ?? [];
  return (
    <div className="me-link">
      <RowSay>{t("me.mcpSay")}</RowSay>
      <p className="t-caption">{t("me.address")} <code className="me-code">{m.url}</code></p>
      {m.tokens.length > 0 && (
        <ul className="me-sublist">
          {m.tokens.map((tk) => (
            <li key={tk.id} className="me-subrow">
              <span className="me-subrow__name t-body">{tk.name}</span>
              <span className="t-ui t-ink-2">
                {tk.legacy ? t("me.mcpScopeLegacy") : scopeWord(tk.scope ?? "read")} · {tk.lastUsedAt ? t("me.usedAt", { when: shortWhen(tk.lastUsedAt) }) : t("me.notUsed")}
              </span>
              {asking === tk.id ? (
                <Confirm text={t("me.confirmRemoveToken", { name: tk.name })} act={t("me.delete")} onAct={() => void remove(tk.id, tk.name)} onCancel={() => setAsking(null)} />
              ) : (
                <WordLink label={t("me.delete")} onClick={() => setAsking(tk.id)} />
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="t-caption">{t("me.mcpOauthSay")}</p>
      {grants.length > 0 && (
        <>
          <p className="t-ui t-ink-2">{t("me.mcpOauthHead")}</p>
          <ul className="me-sublist">
            {grants.map((g) => (
              <li key={g.id} className="me-subrow">
                <span className="me-subrow__name t-body">
                  {g.clientName} <span className="t-ink-2">· {g.redirectHost}</span>
                </span>
                <span className="t-ui t-ink-2">
                  {scopeWord(g.scope)} · {g.lastUsedAt ? t("me.usedAt", { when: shortWhen(g.lastUsedAt) }) : t("me.notUsed")}
                </span>
                {asking === g.id ? (
                  <Confirm text={t("me.confirmRemoveGrant", { name: g.clientName })} act={t("me.disconnect")} onAct={() => void disconnect(g.id, g.clientName)} onCancel={() => setAsking(null)} />
                ) : (
                  <WordLink label={t("me.disconnect")} onClick={() => setAsking(g.id)} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {issued ? (
        <OnceValue
          label={t("me.hostToken", { name: issued.name })}
          value={issued.token}
          actions={
            <WordLinks
              items={[
                { label: t("me.copyToken"), seal: true, onClick: () => copy(issued.token, t("me.whatToken")) },
                { label: t("me.copyHeader"), onClick: () => copy(`Authorization: Bearer ${issued.token}`, t("me.whatHeader")) },
                { label: t("me.copyCcCommand"), onClick: () => copy(mcpAddCommand(issued.url, issued.token), t("me.whatCommand")) },
                { label: t("me.done"), onClick: () => setIssued(null) },
              ]}
            />
          }
        />
      ) : (
        <form
          className="me-form me-form--inline"
          onSubmit={(e) => {
            e.preventDefault();
            void make();
          }}
        >
          <Field label={t("me.newTokenName")} value={name} onChange={setName} />
          <label className="me-check t-ui">
            <input type="checkbox" checked={write} onChange={(e) => setWrite(e.currentTarget.checked)} /> {t("me.mcpWrite")}
          </label>
          <WordLink label={busy ? t("me.making") : t("me.wordMakeToken")} onClick={() => void make()} disabled={busy || !name.trim() || m.tokens.length >= 20} />
        </form>
      )}
    </div>
  );
}

// ── 건강 가져오기 ───────────────────────────────────

export function HealthPanel({ s, reload, onError }: { s: HealthIngestState; reload: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<"remake" | "close" | null>(null);
  const [issued, setIssued] = useState<string | null>(null);
  const [steps, setSteps] = useState(!s.configured);
  const url = healthIngestUrl(s.path);
  const make = async (confirmed: boolean) => {
    setBusy(true);
    try {
      const r = await makeHealthToken(healthIngestApi, { configured: s.configured, confirmed });
      if (r.kind === "confirm") setAsking("remake");
      else {
        setIssued(r.token);
        setAsking(null);
        ok(t("me.tokenMade"), t("me.shownOnce"));
        reload();
      }
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail(t("me.tokenMakeFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  const close = async () => {
    setBusy(true);
    try {
      await closeHealthIngest(healthIngestApi);
      setIssued(null);
      setAsking(null);
      ok(t("me.healthClosed"), t("me.healthClosedBody"));
      reload();
    } catch (e) {
      fail(t("me.closeFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="me-link">
      <RowSay>{t("me.healthSay")}</RowSay>
      {issued && (
        <OnceValue
          label={t("me.healthToken")}
          value={issued}
          actions={
            <WordLinks
              items={[
                { label: t("me.copyToken"), seal: true, onClick: () => copy(issued, t("me.whatToken")) },
                { label: t("me.copyHeader"), onClick: () => copy(`Authorization: Bearer ${issued}`, t("me.whatHeader")) },
                { label: t("me.done"), onClick: () => setIssued(null) },
              ]}
            />
          }
        />
      )}
      {asking === "remake" ? (
        <Confirm text={t("me.remakeAsk")} act={t("me.remake")} busy={busy} onAct={() => void make(true)} onCancel={() => setAsking(null)} />
      ) : asking === "close" ? (
        <Confirm text={t("me.healthCloseAsk")} act={t("me.close")} busy={busy} onAct={() => void close()} onCancel={() => setAsking(null)} />
      ) : (
        !issued && (
          <WordLinks
            items={[
              { label: s.configured ? t("me.remakeToken") : t("me.wordMakeToken"), seal: !s.configured, onClick: () => void make(false), disabled: busy },
              { label: t("me.copyAddress"), onClick: () => copy(url, t("me.whatAddress")) },
              { label: steps ? t("me.stepsHide") : t("me.stepsShow"), onClick: () => setSteps(!steps) },
              ...(s.configured ? [{ label: t("me.close"), onClick: () => setAsking("close") }] : []),
            ]}
          />
        )
      )}
      {steps && (
        <ol className="me-steps">
          {HEALTH_STEPS.map((step, i) => (
            <li key={step} className="t-caption">
              <span className="me-steps__n">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ── iPhone 알림(O-57) ────────────────────────────

/** 방 목록에서 처음 보이는 수(나머지는 「모두 보기」) */
export const ROOMS_SHOWN = 8;

/** 방 한 줄 + 끄기·켜기(O-65 N9). 끈 방은 후보·놓친 것 요약·다시 알림·모델에서 빠진다(원문·가계부는 그대로) */
function RoomRow({ r, onMute }: { r: NotifyRoomView; onMute: (r: NotifyRoomView, muted: boolean) => void }) {
  const t = useT();
  return (
    <li className="me-notify-room" data-room={r.id} data-level={r.level}>
      <span className="t-caption">
        <span className={r.muted ? "me-notify-room__name me-notify-room__name--off" : "me-notify-room__name"}>{roomLine(r)}</span>
        {r.level !== "normal" && <span className="me-notify-room__level"> · {t(`me.notifyLevel_${r.level}` as "me.notifyLevel_high")}</span>}
        {r.voice && <span className="me-notify-room__voice"> · {t("me.notifyVoiceHint", { name: r.voice.name })}</span>}
      </span>
      <WordLink label={r.muted ? t("me.notifyUnmute") : t("me.notifyMute")} onClick={() => onMute(r, !r.muted)} />
    </li>
  );
}

/** 처리 결과(종류별 수)·방 목록(O-65 N9) */
function NotifyReadsPart({ init }: { init: NotifyReadsState }) {
  const t = useT();
  const [reads, setReads] = useState<NotifyReadsState>(init);
  const [all, setAll] = useState(false);
  useEffect(() => setReads(init), [init]);
  const mute = async (r: NotifyRoomView, muted: boolean) => {
    try {
      const next = await phoneNotifyApi.mute(r.id, muted);
      setReads((x) => ({ ...x, rooms: x.rooms.map((y) => (y.id === next.id ? next : y)) }));
      ok(muted ? t("me.notifyMuted", { name: r.name }) : t("me.notifyUnmuted", { name: r.name }));
    } catch (e) {
      fail(t("me.notifyMuteFailed"), e);
    }
  };
  const line = countsLine(reads.counts);
  const rooms = all ? reads.rooms : reads.rooms.slice(0, ROOMS_SHOWN);
  return (
    <>
      <div className="me-notify-reads" data-part="reads">
        <p className="t-label">{t("me.notifyReadsTitle")}</p>
        <p className="t-caption">{line || t("me.notifyReadsNone")}</p>
      </div>
      {reads.rooms.length > 0 && (
        <div className="me-notify-rooms" data-part="rooms">
          <p className="t-label">{t("me.notifyRoomsTitle")}</p>
          <p className="t-caption">{t("me.notifyRoomsSay")}</p>
          <ul className="me-notify-rooms__list">
            {rooms.map((r) => (
              <RoomRow key={r.id} r={r} onMute={(x, m) => void mute(x, m)} />
            ))}
          </ul>
          {reads.rooms.length > ROOMS_SHOWN && <WordLinks items={[{ label: all ? t("me.notifyRoomsFewer") : t("me.notifyRoomsAll", { count: reads.rooms.length }), onClick: () => setAll(!all) }]} />}
        </div>
      )}
    </>
  );
}

/** 곧 끝나는 것(O-65 F): 끝나는 날 차례, 줄마다 「처리함」·「빼기」. 사흘 전에 알림이 간다 */
function ExpiriesPart({ init }: { init: NotifyExpiry[] }) {
  const t = useT();
  const [items, setItems] = useState(init);
  useEffect(() => setItems(init), [init]);
  if (!items.length) return null;
  const close = async (x: NotifyExpiry, op: "done" | "dismiss") => {
    try {
      setItems((await phoneNotifyApi.closeExpiry(x.id, op)).items);
    } catch (e) {
      fail(t("me.expiryCloseFailed"), e);
    }
  };
  return (
    <div className="me-notify-expiries" data-part="expiries">
      <p className="t-label">{t("me.expiriesTitle")}</p>
      <p className="t-caption">{t("me.expiriesSay")}</p>
      <ul className="me-notify-rooms__list">
        {items.map((x) => (
          <li key={x.id} className="me-notify-room" data-expiry={x.id}>
            <span className="t-caption">
              <span className="me-notify-room__name">{x.title}</span>
              <span className="me-notify-room__level"> · {x.source} · {expiryWhen(x)}</span>
            </span>
            <WordLinks
              items={[
                { label: t("me.expiryDone"), onClick: () => void close(x, "done") },
                { label: t("me.expiryDismiss"), onClick: () => void close(x, "dismiss") },
              ]}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PhoneNotifyPanel({
  s,
  reload,
  onError,
  reads,
  expiries,
}: {
  s: PhoneNotifyState;
  reload: () => void;
  onError: (e: unknown) => void;
  reads?: NotifyReadsState | null;
  expiries?: NotifyExpiry[];
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<NotifyReadsState | null>(reads ?? null);
  const [ends, setEnds] = useState<NotifyExpiry[]>(expiries ?? []);
  useEffect(() => {
    if (reads !== undefined || !s.configured) return;
    let live = true;
    phoneNotifyApi.reads().then(
      (r) => live && setResult(r),
      () => {},
    );
    phoneNotifyApi.expiries().then(
      (r) => live && setEnds(r.items),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [reads, s.configured, s.recent.length]);
  const [asking, setAsking] = useState<"remake" | "close" | null>(null);
  const [issued, setIssued] = useState<string | null>(null);
  const [steps, setSteps] = useState(!s.configured);
  const url = phoneNotifyUrl(s.path);
  const make = async (confirmed: boolean) => {
    if (s.configured && !confirmed) return setAsking("remake");
    setBusy(true);
    try {
      const r = await phoneNotifyApi.issue();
      setIssued(r.token);
      setAsking(null);
      ok(t("me.tokenMade"), t("me.shownOnce"));
      reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail(t("me.tokenMakeFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  const close = async () => {
    setBusy(true);
    try {
      await phoneNotifyApi.revoke();
      setIssued(null);
      setAsking(null);
      ok(t("me.phoneNotifyClosed"), t("me.phoneNotifyClosedBody"));
      reload();
    } catch (e) {
      fail(t("me.closeFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="me-link">
      <RowSay>{t("me.phoneNotifySay")}</RowSay>
      {issued && (
        <OnceValue
          label={t("me.phoneNotifyToken")}
          value={issued}
          actions={
            <WordLinks
              items={[
                { label: t("me.copyToken"), seal: true, onClick: () => copy(`Bearer ${issued}`, t("me.whatToken")) },
                { label: t("me.copyAddress"), onClick: () => copy(url, t("me.whatAddress")) },
                { label: t("me.done"), onClick: () => setIssued(null) },
              ]}
            />
          }
        />
      )}
      {asking === "remake" ? (
        <Confirm text={t("me.remakeAsk")} act={t("me.remake")} busy={busy} onAct={() => void make(true)} onCancel={() => setAsking(null)} />
      ) : asking === "close" ? (
        <Confirm text={t("me.phoneNotifyCloseAsk")} act={t("me.close")} busy={busy} onAct={() => void close()} onCancel={() => setAsking(null)} />
      ) : (
        !issued && (
          <WordLinks
            items={[
              { label: s.configured ? t("me.remakeToken") : t("me.wordMakeToken"), seal: !s.configured, onClick: () => void make(false), disabled: busy },
              { label: t("me.copyAddress"), onClick: () => copy(url, t("me.whatAddress")) },
              { label: steps ? t("me.stepsHide") : t("me.stepsShow"), onClick: () => setSteps(!steps) },
              ...(s.configured ? [{ label: t("me.close"), onClick: () => setAsking("close") }] : []),
            ]}
          />
        )
      )}
      {steps && (
        <ol className="me-steps">
          {PHONE_NOTIFY_STEPS.map((step, i) => (
            <li key={step} className="t-caption">
              <span className="me-steps__n">{i + 1}</span>
              {step}
            </li>
          ))}
        </ol>
      )}
      <div className="me-notify-share" data-part="share">
        <p className="t-label">{t("me.shareTitle")}</p>
        <p className="t-caption">{t("me.shareSay")}</p>
        <WordLinks
          items={[
            { label: t("me.copyShareAddress"), onClick: () => copy(phoneNotifyUrl("/ingest/share"), t("me.whatAddress")) },
            { label: t("me.copyVideoShareAddress"), onClick: () => copy(phoneNotifyUrl("/ingest/video"), t("me.whatAddress")) },
          ]}
        />
        {steps && (
          <ol className="me-steps">
            {SHARE_STEPS.map((step, i) => (
              <li key={step} className="t-caption">
                <span className="me-steps__n">{i + 1}</span>
                {step}
              </li>
            ))}
          </ol>
        )}
      </div>
      {s.configured && (
        <div className="me-notify-recent" data-part="recent">
          <p className="t-label">{t("me.phoneNotifyRecent")}</p>
          {s.recent.length === 0 ? (
            <p className="t-caption">{t("me.phoneNotifyNone")}</p>
          ) : (
            <ul className="me-notify-recent__list">
              {s.recent.slice(0, 10).map((n) => {
                const label = resultLabel(result?.recent.find((x) => x.id === n.id));
                return (
                  <li key={n.id} className="t-caption">
                    {notificationLine(n)}
                    {label && <span className="me-notify-recent__result"> → {label}</span>}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {s.configured && ends.length > 0 && <ExpiriesPart init={ends} />}
      {s.configured && result && <NotifyReadsPart init={result} />}
    </div>
  );
}

// ── 푸시 ────────────────────────────────────────

function urlBase64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function deviceLabel(): string {
  const ua = navigator.userAgent;
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Macintosh/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : tr("me.device");
  return `${device}${matchMedia("(display-mode: standalone)").matches ? tr("me.homeScreenApp") : tr("me.browser")}`;
}

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** 이 기기의 구독 endpoint(없으면 null) */
export function useMyPush(): string | null {
  const [mine, setMine] = useState<string | null>(null);
  useEffect(() => {
    if (!pushSupported()) return;
    void navigator.serviceWorker.ready
      .then((r) => r.pushManager.getSubscription())
      .then((sub) => setMine(sub?.endpoint ?? null))
      .catch(() => setMine(null));
  }, []);
  return mine;
}

export function PushPanel({ state, mine, onMine, reload, onError }: { state: PushState; mine: string | null; onMine: (e: string | null) => void; reload: () => void; onError: (e: unknown) => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const supported = pushSupported();
  const on = !!mine && state.devices.some((d) => d.endpoint === mine);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail(t("me.pushChangeFailed"), e);
    } finally {
      setBusy(false);
    }
  };
  const enable = () =>
    run(async () => {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        toast(t("me.pushDenied"), { tone: "warn", body: t("me.pushDeniedBody") });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(state.publicKey) }));
      await api.pushSubscribe(sub.toJSON(), deviceLabel());
      onMine(sub.endpoint);
      ok(t("me.pushOn"));
      reload();
    });
  const disable = () =>
    run(async () => {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api.pushUnsubscribe(sub.endpoint);
        await sub.unsubscribe();
      }
      onMine(null);
      ok(t("me.pushOff"));
      reload();
    });
  return (
    <div className="me-link">
      <RowSay>{t("me.pushSay")}</RowSay>
      {!supported ? (
        <p className="t-caption">{t("me.pushUnsupported")}</p>
      ) : (
        <WordLinks
          items={[
            on ? { label: t("me.pushTurnOff"), onClick: () => void disable(), disabled: busy } : { label: t("me.pushTurnOn"), seal: true, onClick: () => void enable(), disabled: busy },
            ...(state.devices.length ? [{ label: t("me.pushTest"), onClick: () => void run(async () => {
              const r = await api.pushTest();
              if (r.sent > 0) ok(t("me.pushTestSent"), t("me.pushTestDevices", { count: r.sent }));
              else toast(t("me.pushNoDevices"), { tone: "warn" });
            }), disabled: busy }] : []),
          ]}
        />
      )}
      <button
        type="button"
        role="switch"
        aria-checked={state.sessionDone}
        className="me-switch t-ui"
        onClick={() => void api.pushPrefs(!state.sessionDone).then(() => reload(), onError)}
      >
        <span className="me-switch__text">{t("me.pushSessionDone")}</span>
        <span className="me-switch__word">{state.sessionDone ? t("me.pushNotify") : t("me.pushOffWord")}</span>
      </button>
      {state.devices.length > 0 && (
        <p className="t-caption">{t("me.pushDevices", { list: state.devices.map((d) => `${d.label || t("me.device")}${d.endpoint === mine ? t("me.thisDevice") : ""}`).join(" · ") })}</p>
      )}
    </div>
  );
}
