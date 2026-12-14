// 「연결」 묶음의 펼친 자리 — docs/design.md §5.7. Google 캘린더 · Claude Code 호스트 · Aside · 안경·마이크 · 건강 가져오기 · MCP · 푸시.
// 상자·배지·색 점 없이 caption·낱말 링크로만. 되돌리기 어려운 일(끊기·지우기)은 그 줄 안에서 한 번 더 묻는다(먹색 낱말).
// 토큰 값은 만든 그 순간 이 컴포넌트 상태에만 둔다(저장소·로그 없음).
import { useEffect, useState } from "react";
import { api, AuthError, type CcHost, type McpTokens, type PushState, type Settings } from "../api.ts";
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
  const [name, setName] = useState("테오");
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<{ name: string; token: string; url: string } | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const make = async () => {
    setBusy(true);
    try {
      const r = await api.mcpCreateToken(name.trim());
      setIssued({ name: r.name, token: r.token, url: r.url });
      ok("토큰을 만들었어요", `${r.name} — 지금 한 번만 보여요`);
      reload();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail("토큰을 만들지 못했어요", e);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id: string, n: string) => {
    try {
      await api.mcpDeleteToken(id);
      ok("토큰을 지웠어요", `${n} — 지금부터 막혀요`);
      setAsking(null);
      reload();
    } catch (e) {
      fail("토큰을 지우지 못했어요", e);
    }
  };
  return (
    <div className="me-link">
      <RowSay>바깥 에이전트가 실시간 자막·번역·회의록·지난 대화를 읽게 해요. 읽기만 열어요.</RowSay>
      <p className="t-caption">주소 <code className="me-code">{m.url}</code></p>
      {m.tokens.length > 0 && (
        <ul className="me-sublist">
          {m.tokens.map((t) => (
            <li key={t.id} className="me-subrow">
              <span className="me-subrow__name t-body">{t.name}</span>
              <span className="t-ui t-ink-2">{t.lastUsedAt ? `${shortWhen(t.lastUsedAt)} 에 읽음` : "아직 안 씀"}</span>
              {asking === t.id ? (
                <Confirm text={`${t.name} 토큰을 지울까요?`} act="지우기" onAct={() => void remove(t.id, t.name)} onCancel={() => setAsking(null)} />
              ) : (
                <WordLink label="지우기" onClick={() => setAsking(t.id)} />
              )}
            </li>
          ))}
        </ul>
      )}
      {issued ? (
        <OnceValue
          label={`${issued.name} 토큰`}
          value={issued.token}
          actions={
            <WordLinks
              items={[
                { label: "토큰 복사", seal: true, onClick: () => copy(issued.token, "토큰") },
                { label: "헤더 복사", onClick: () => copy(`Authorization: Bearer ${issued.token}`, "헤더") },
                { label: "Claude Code 명령 복사", onClick: () => copy(mcpAddCommand(issued.url, issued.token), "명령") },
                { label: "다 했어요", onClick: () => setIssued(null) },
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
          <Field label="새 토큰 이름" value={name} onChange={setName} />
          <WordLink label={busy ? "만드는 중…" : "토큰 만들기"} onClick={() => void make()} disabled={busy || !name.trim() || m.tokens.length >= 20} />
        </form>
      )}
    </div>
  );
}

// ── 건강 가져오기 ───────────────────────────────────

export function HealthPanel({ s, reload, onError }: { s: HealthIngestState; reload: () => void; onError: (e: unknown) => void }) {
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
        ok("토큰을 만들었어요", "지금 한 번만 보여요");
        reload();
      }
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail("토큰을 만들지 못했어요", e);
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
      ok("입구를 닫았어요", "지금부터 단축어가 보내도 받지 않아요");
      reload();
    } catch (e) {
      fail("닫지 못했어요", e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="me-link">
      <RowSay>워치·건강 앱의 운동을 단축어가 밤마다 보내면 기록의 「몸」에 들어가요.</RowSay>
      {issued && (
        <OnceValue
          label="건강 가져오기 토큰"
          value={issued}
          actions={
            <WordLinks
              items={[
                { label: "토큰 복사", seal: true, onClick: () => copy(issued, "토큰") },
                { label: "헤더 복사", onClick: () => copy(`Authorization: Bearer ${issued}`, "헤더") },
                { label: "다 했어요", onClick: () => setIssued(null) },
              ]}
            />
          }
        />
      )}
      {asking === "remake" ? (
        <Confirm text="다시 만들면 지금 토큰은 바로 막혀요." act="다시 만들기" busy={busy} onAct={() => void make(true)} onCancel={() => setAsking(null)} />
      ) : asking === "close" ? (
        <Confirm text="입구를 닫을까요? 토큰을 지워요." act="닫기" busy={busy} onAct={() => void close()} onCancel={() => setAsking(null)} />
      ) : (
        !issued && (
          <WordLinks
            items={[
              { label: s.configured ? "토큰 다시 만들기" : "토큰 만들기", seal: !s.configured, onClick: () => void make(false), disabled: busy },
              { label: "주소 복사", onClick: () => copy(url, "주소") },
              { label: steps ? "순서 접기" : "단축어 만드는 순서", onClick: () => setSteps(!steps) },
              ...(s.configured ? [{ label: "닫기", onClick: () => setAsking("close") }] : []),
            ]}
          />
        )
      )}
      {steps && (
        <ol className="me-steps">
          {HEALTH_STEPS.map((t, i) => (
            <li key={t} className="t-caption">
              <span className="me-steps__n">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
      )}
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
  const device = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Macintosh/.test(ua) ? "Mac" : /Android/.test(ua) ? "Android" : "기기";
  return `${device}${matchMedia("(display-mode: standalone)").matches ? " 홈 화면 앱" : " 브라우저"}`;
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
  const [busy, setBusy] = useState(false);
  const supported = pushSupported();
  const on = !!mine && state.devices.some((d) => d.endpoint === mine);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      if (e instanceof AuthError) onError(e);
      else fail("알림을 바꾸지 못했어요", e);
    } finally {
      setBusy(false);
    }
  };
  const enable = () =>
    run(async () => {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        toast("알림이 허용되지 않았어요", { tone: "warn", body: "아이폰 설정 › 알림 › OTTO 에서 켤 수 있어요" });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(state.publicKey) }));
      await api.pushSubscribe(sub.toJSON(), deviceLabel());
      onMine(sub.endpoint);
      ok("이 기기에서 알림을 켰어요");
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
      ok("이 기기의 알림을 껐어요");
      reload();
    });
  return (
    <div className="me-link">
      <RowSay>OTTO 가 허락을 물을 때와 세션이 승인을 물을 때 알려요.</RowSay>
      {!supported ? (
        <p className="t-caption">아이폰은 Safari 에서 홈 화면에 더한 OTTO 로 열어야 켤 수 있어요.</p>
      ) : (
        <WordLinks
          items={[
            on ? { label: "이 기기 알림 끄기", onClick: () => void disable(), disabled: busy } : { label: "이 기기 알림 켜기", seal: true, onClick: () => void enable(), disabled: busy },
            ...(state.devices.length ? [{ label: "시험 알림", onClick: () => void run(async () => {
              const r = await api.pushTest();
              if (r.sent > 0) ok("시험 알림을 보냈어요", `기기 ${r.sent}대`);
              else toast("알림을 켠 기기가 없어요", { tone: "warn" });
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
        <span className="me-switch__text">세션이 일을 마치면 알림</span>
        <span className="me-switch__word">{state.sessionDone ? "알림" : "안 함"}</span>
      </button>
      {state.devices.length > 0 && (
        <p className="t-caption">켠 기기 · {state.devices.map((d) => `${d.label || "기기"}${d.endpoint === mine ? "(이 기기)" : ""}`).join(" · ")}</p>
      )}
    </div>
  );
}
