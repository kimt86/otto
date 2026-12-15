// 마이크 출처 하나로(O-25 — 2026-12-10 사용자 「안경이든 어떤 기기든 마이크가 연결이 되면 그 이후 화면이나 기능은 동일, 서버에서 연결된 마이크를 선택」).
//   들은 것 첫 화면 듣기 단추 아래 「마이크」 줄: 연결된 마이크(안경·브라우저·바깥 마이크) + 상태 점, 하나를 누르면 그것만 듣는다(자동으로 되돌리기).
//   연결 요청(4자리 번호)은 이 줄에 바로 「허용」으로 뜬다(푸시 알림의 「허용」 단추와 같은 일).
//   「마이크 연결하기」 시트: 종류별 안내(안경 · 폰·다른 브라우저 · 바깥 마이크) + 기다리는 연결 + 연결된 마이크 이름 바꾸기·끊기.
// 자료: core api/g2.ts — GET /api/g2/mics · POST /api/g2/mics/select · POST /api/g2/mics/:id/approve · PUT /api/g2/mics/:id · DELETE /api/g2/devices/:id.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, call } from "../api.ts";
import { Field, Sheet, WordLink, WordLinks } from "../design/index.ts";
import { HEALTH_INGEST_ORIGIN } from "../health-ingest-api.ts";
import { HEARD_HASH } from "../nav.ts";
import { t as tr, useT } from "../i18n.ts";

export type MicKind = "glasses" | "phone" | "external";
export interface MicView {
  id: string;
  kind: MicKind;
  name: string;
  state: "heard" | "standby" | "quiet" | "offline" | "pending";
  connected: boolean;
  heard: boolean;
  lastSoundAt: string | null;
  lastSeenAt: string | null;
  connectedAt: string | null;
  battery: number | null;
  code?: string;
  requestedAt?: string;
}
export interface MicSelection {
  pinned: string | null;
  heard: string | null;
}
export interface MicsData {
  mics: MicView[];
  selection: MicSelection;
}

const post = (body: unknown = {}) => ({ method: "POST", body: JSON.stringify(body) }) as const;
export const micsApi = {
  list: () => call<MicsData>("/api/g2/mics"),
  select: (id: string | null) => call<MicsData>("/api/g2/mics/select", post({ id })),
  approve: (id: string) => call<{ ok: true }>(`/api/g2/mics/${encodeURIComponent(id)}/approve`, post()),
  rename: (id: string, name: string) => call<{ ok: true }>(`/api/g2/mics/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ name }) }),
  revoke: (id: string) => api.g2Revoke(id),
  omi: () => call<{ deviceId: string; token: string; path: string }>("/api/g2/omi", post()),
};
export type MicsApi = typeof micsApi;
/** Omi 기기 ID(core OMI_MIC_ID) */
export const OMI_ID = "omi-wearable";

// 읽을 때마다 지금 언어(getter)
export const KIND_LABEL: Record<MicKind, string> = {
  get glasses() { return tr("heard.micGlasses"); },
  get phone() { return tr("heard.browser"); },
  get external() { return tr("heard.micExternal"); },
};

import { thisMicId } from "../mic-id.ts";
export { browserName, thisMicId } from "../mic-id.ts";

// ───────── 글(순수) ─────────

const ago = (iso: string | null, now: number) => {
  if (!iso) return "";
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 1 ? tr("heard.agoNow") : m < 60 ? tr("heard.agoMins", { n: m }) : m < 1440 ? tr("heard.agoHours", { n: Math.floor(m / 60) }) : tr("heard.agoDays", { n: Math.floor(m / 1440) });
};

/** 마이크 한 줄 아래 caption: 「안경 · 듣는 중 · 배터리 72%」 */
export function micLine(m: MicView, now: number): string {
  const kind = KIND_LABEL[m.kind];
  const bat = m.battery !== null ? tr("heard.battery", { n: m.battery }) : "";
  const st =
    m.state === "heard"
      ? tr("heard.listening")
      : m.state === "standby"
        ? tr("heard.micStandby")
        : m.state === "quiet"
          ? tr("heard.micQuiet")
          : m.state === "pending"
            ? tr("heard.micPending", { code: m.code ?? "—" })
            : m.lastSeenAt
              ? tr("heard.micOffAgo", { ago: ago(m.lastSeenAt, now) })
              : tr("heard.neverConnected");
  return [kind, st, bat].filter(Boolean).join(" · ");
}

/** 듣기 단추 아래 한 줄(쉬는 중) */
export function micGuide(o: { data: MicsData | null; browserOk: boolean; thisId: string; preview?: boolean }): string {
  if (o.preview) return tr("heard.guidePreview");
  const ms = o.data?.mics ?? [];
  const pin = o.data?.selection.pinned ?? null;
  const pinned = pin ? ms.find((m) => m.id === pin) : undefined;
  if (pinned && pinned.id !== o.thisId && !pinned.connected) return tr("heard.guidePinned", { name: pinned.name });
  const on = ms.find((m) => m.connected && m.id !== o.thisId);
  if (on) return o.browserOk ? tr("heard.guideOnBrowser", { name: on.name }) : tr("heard.guideOn", { name: on.name });
  if (o.browserOk) return tr("heard.guideBrowser");
  return tr("heard.guideNoMic");
}

/** 목록에 「이 브라우저」 줄을 더한다(아직 짝이 없으면 — 누르면 켬). 마이크를 못 쓰는 브라우저면 그대로 */
export function withThisBrowser(ms: readonly MicView[], thisId: string, name: string, browserOk: boolean): MicView[] {
  if (!browserOk || ms.some((m) => m.id === thisId)) return [...ms];
  const mine: MicView = { id: thisId, kind: "phone", name, state: "offline", connected: false, heard: false, lastSoundAt: null, lastSeenAt: null, connectedAt: null, battery: null };
  const firstOffline = ms.findIndex((m) => m.state === "offline");
  const out = [...ms];
  out.splice(firstOffline < 0 ? out.length : firstOffline, 0, mine);
  return out;
}

/** 접힌 마이크 줄 한 줄 「마이크 · 안경」에 놓을 이름(O-48): 고른 것 → 듣는 것 → 연결된 것 → 이 브라우저 → 「없음」.
 *  허용을 기다리는 연결이 있으면 pending — 줄을 펼쳐 둔다(「허용」을 놓치지 않게) */
export function micSummary(data: MicsData | null, thisName: string, browserOk: boolean): { name: string; pending: boolean } {
  const ms = data?.mics ?? [];
  const by = (id: string | null | undefined) => (id ? ms.find((m) => m.id === id && m.state !== "pending") : undefined);
  const m = by(data?.selection.pinned) ?? by(data?.selection.heard) ?? ms.find((x) => x.connected);
  return { name: m?.name ?? (browserOk ? thisName : tr("heard.none")), pending: ms.some((x) => x.state === "pending") };
}

// ───────── 마이크 줄 ─────────

export interface MicListProps {
  data: MicsData | null;
  now: number;
  thisId: string;
  thisName: string;
  browserOk: boolean;
  /** 지금 바뀌는 중인 기기 ID(누른 줄) */
  busy?: string | null;
  onPick: (m: MicView) => void;
  onAuto: () => void;
  onApprove: (m: MicView) => void;
  onConnect: () => void;
  /** 처음부터 펼침(시험·미리 보기). 없으면 접고, 허용 기다림이 있으면 펼친다 */
  defaultOpen?: boolean;
}

export function MicList(p: MicListProps) {
  const ms = withThisBrowser(p.data?.mics ?? [], p.thisId, p.thisName, p.browserOk);
  const pin = p.data?.selection.pinned ?? null;
  const heard = p.data?.selection.heard ?? null;
  const sum = micSummary(p.data, p.thisName, p.browserOk);
  // 처음엔 한 줄로 접는다(폰에서 마이크 칸이 190pt 를 먹었다). 허용 기다림이 있으면 펼쳐 둔다. 누르면 사용자 뜻대로
  const [toggled, setToggled] = useState<boolean | null>(p.defaultOpen ?? null);
  const open = toggled ?? sum.pending;
  useT();
  return (
    <section className={`heard-mics${open ? " is-open" : ""}`} aria-label={tr("heard.mic")} data-block="mics">
      <h2 className="heard-mics__title">
        <button type="button" className="heard-mics__sum" aria-expanded={open} aria-controls="heard-mics-body" onClick={() => setToggled(!open)}>
          <span className="t-label">{tr("heard.mic")}</span>
          <span className="t-ui heard-mics__now">
            <span aria-hidden="true">· </span>
            {sum.name}
          </span>
          {sum.pending && <span className="t-label t-seal heard-mics__wait">{tr("heard.awaitingApproval")}</span>}
          <span className="heard-mics__chev" aria-hidden="true">
            ›
          </span>
        </button>
      </h2>
      {open && (
      <div className="heard-mics__body" id="heard-mics-body">
      <div className="heard-mics__head">
        <span className="t-caption heard-mics__mode">
          {pin ? (
            <>
              {tr("heard.pinnedOnly")}<WordLink label={tr("heard.auto")} onClick={p.onAuto} />
            </>
          ) : (
            tr("heard.autoMode")
          )}
        </span>
      </div>
      {ms.length === 0 ? (
        <p className="t-caption heard-mics__empty">{tr("heard.micsEmpty")}</p>
      ) : (
        <ul className="heard-mics__list" role="radiogroup" aria-label={tr("heard.micToHear")}>
          {ms.map((m) => {
            const mine = m.id === p.thisId;
            const checked = pin ? pin === m.id : heard === m.id;
            if (m.state === "pending")
              return (
                <li key={`p:${m.id}`} className="heard-mic heard-mic--pending" data-mic={m.id} data-state="pending">
                  <span className="heard-mic__dot" aria-hidden="true" />
                  <span className="heard-mic__text">
                    <span className="t-ui heard-mic__name">{m.name}</span>
                    <span className="t-caption heard-mic__line">{micLine(m, p.now)}</span>
                  </span>
                  <WordLink label={tr("heard.approve")} seal disabled={p.busy === m.id} onClick={() => p.onApprove(m)} ariaLabel={tr("heard.approveName", { name: m.name })} />
                </li>
              );
            return (
              <li key={m.id} className="heard-mic" data-mic={m.id} data-state={m.state}>
                <button type="button" role="radio" aria-checked={checked} className="heard-mic__pick" disabled={p.busy === m.id} onClick={() => p.onPick(m)}>
                  <span className="heard-mic__dot" aria-hidden="true" />
                  <span className="heard-mic__text">
                    <span className="t-ui heard-mic__name">
                      {m.name}
                      {mine && <span className="t-caption heard-mic__mine">{tr("heard.thisBrowserTail")}</span>}
                    </span>
                    <span className="t-caption heard-mic__line">{mine && !m.connected ? tr("heard.browserTapToUse") : micLine(m, p.now)}</span>
                  </span>
                  {/* 듣는 줄은 인주 점과 caption 「듣는 중」으로 — 오른쪽 낱말은 고른 상태(자동 아님)일 때만 */}
                  {pin === m.id && <span className="t-label heard-mic__chosen">{tr("heard.chosen")}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <WordLinks className="heard-mics__foot" items={[{ label: tr("heard.connectMic"), onClick: p.onConnect }]} />
      </div>
      )}
    </section>
  );
}

// ───────── 자료 훅 ─────────

/** /api/g2/mics 를 읽고, core 이벤트(g2.updated → 「otto:heard」 pane)·15초마다 다시 */
export function useMics(heardEvent: string, onError: (e: unknown) => void): [MicsData | null, () => void, (d: MicsData) => void] {
  const [data, setData] = useState<MicsData | null>(null);
  const err = useRef(onError);
  err.current = onError;
  const load = useCallback(() => {
    void micsApi
      .list()
      .then((d) => setData(d && Array.isArray(d.mics) ? d : { mics: [], selection: { pinned: null, heard: null } }))
      .catch(() => {});
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 15_000);
    const on = () => load();
    window.addEventListener(heardEvent, on);
    return () => {
      clearInterval(t);
      window.removeEventListener(heardEvent, on);
    };
  }, [load, heardEvent]);
  return [data, load, setData];
}

// ───────── 마이크 연결하기 시트 ─────────

export interface ConnectBodyProps {
  data: MicsData | null;
  now: number;
  origin: string;
  thisId: string;
  busy: string | null;
  confirming: string | null;
  editing: { id: string; name: string } | null;
  onApprove: (m: MicView) => void;
  onAskRevoke: (id: string | null) => void;
  onRevoke: (m: MicView) => void;
  onEdit: (e: { id: string; name: string } | null) => void;
  onRename: (id: string, name: string) => void;
  onCopy: (text: string) => void;
  /** Omi(O-56): 막 만든 주소·토큰(한 번만 보임). 없으면 만들기 단추 */
  omi?: { url: string; token: string } | null;
  onOmi?: () => void;
}

/** Omi 앱 Custom STT 에 넣을 주소(machine 리스너 — core g2/omi.ts OMI_PATH) */
export const omiUrl = (path = "/omi/stt"): string => `${HEALTH_INGEST_ORIGIN.replace(/^https:/, "wss:")}${path}`;

/** 「바깥 마이크」 실행 줄(맥 — ffmpeg) */
export const EXT_COMMAND = 'ffmpeg -loglevel error -f avfoundation -i ":0" -ac 1 -ar 16000 -f s16le - | node otto-mic.mjs';

/** 시트 몸(상태 없음): 기다리는 연결 → 종류별 안내 셋 → 연결된 마이크(이름 바꾸기·끊기) */
export function ConnectBody(p: ConnectBodyProps) {
  const ms = p.data?.mics ?? [];
  const pending = ms.filter((m) => m.state === "pending");
  const paired = ms.filter((m) => m.state !== "pending");
  const url = `${p.origin}/${HEARD_HASH}`;
  useT();
  return (
    <div className="heard-set heard-connect">
      <p className="t-body heard-connect__lede">{tr("heard.connectLede")}</p>

      {pending.length > 0 && (
        <section className="heard-set__part" aria-label={tr("heard.pendingConnections")} data-part="pending">
          <h3 className="t-label heard-set__head">{tr("heard.pendingConnections")}</h3>
          {pending.map((m) => (
            <div key={m.id} className="heard-set__row heard-set__row--seal" data-pending={m.id}>
              <span className="heard-set__name">
                <span className="t-body-strong">{m.name}</span>
                <span className="t-caption">
                  {KIND_LABEL[m.kind]} · {tr("heard.pairCode", { code: m.code ?? "", ago: ago(m.requestedAt ?? null, p.now) })}
                </span>
              </span>
              <WordLink label={tr("heard.approve")} seal disabled={p.busy === m.id} onClick={() => p.onApprove(m)} ariaLabel={tr("heard.approveName", { name: m.name })} />
            </div>
          ))}
          <p className="t-caption heard-set__foot">{tr("heard.pendingFoot")}</p>
        </section>
      )}

      <section className="heard-set__part" aria-label={tr("heard.howToConnect")} data-part="how">
        <h3 className="t-label heard-set__head">{tr("heard.howToConnect")}</h3>
        <ol className="heard-connect__ways">
          <li className="heard-connect__way" data-way="glasses">
            <span className="t-body-strong">{tr("heard.wayGlasses")}</span>
            <span className="t-body">{tr("heard.wayGlassesSteps")}</span>
            <span className="t-caption">{tr("heard.wayGlassesNote")}</span>
          </li>
          <li className="heard-connect__way" data-way="browser">
            <span className="t-body-strong">{tr("heard.wayBrowser")}</span>
            <span className="t-body">{tr("heard.wayBrowserSteps")}</span>
            <span className="heard-connect__copy">
              <code className="heard-connect__code">{url}</code>
              <WordLink label={tr("heard.copyUrl")} onClick={() => p.onCopy(url)} />
            </span>
            <span className="t-caption">{tr("heard.wayBrowserNote")}</span>
          </li>
          <li className="heard-connect__way" data-way="external">
            <span className="t-body-strong">{tr("heard.wayExternal")}</span>
            <span className="t-body">{tr("heard.wayExternalSteps")}</span>
            <span className="heard-connect__copy">
              <code className="heard-connect__code">{EXT_COMMAND}</code>
              <WordLink label={tr("heard.copyCommand")} onClick={() => p.onCopy(EXT_COMMAND)} />
            </span>
          </li>
          {p.onOmi && (
            <li className="heard-connect__way" data-way="omi">
              <span className="t-body-strong">{tr("heard.wayOmi")}</span>
              <span className="t-body">{tr("heard.wayOmiSteps")}</span>
              {p.omi ? (
                <>
                  <span className="heard-connect__copy">
                    <code className="heard-connect__code">{p.omi.url}</code>
                    <WordLink label={tr("heard.copyUrl")} onClick={() => p.onCopy(p.omi!.url)} />
                  </span>
                  <span className="heard-connect__copy">
                    <code className="heard-connect__code">{`Authorization: Bearer ${p.omi.token}`}</code>
                    <WordLink label={tr("heard.omiCopyToken")} onClick={() => p.onCopy(`Bearer ${p.omi!.token}`)} />
                  </span>
                  <span className="t-caption">{tr("heard.omiOnce")}</span>
                </>
              ) : (
                <WordLink
                  label={p.data?.mics.some((m) => m.id === OMI_ID) ? tr("heard.omiRemake") : tr("heard.omiMake")}
                  disabled={p.busy === OMI_ID}
                  onClick={p.onOmi}
                />
              )}
              <span className="t-caption">{tr("heard.wayOmiNote")}</span>
            </li>
          )}
        </ol>
      </section>

      <section className="heard-set__part" aria-label={tr("heard.pairedMics")} data-part="paired">
        <h3 className="t-label heard-set__head">{tr("heard.pairedMics")}</h3>
        {paired.length === 0 && <p className="t-caption heard-set__quiet">{tr("heard.noneYet")}</p>}
        {paired.map((m) => (
          <div key={m.id} className="heard-set__row" data-paired={m.id}>
            {p.editing?.id === m.id ? (
              <span className="heard-connect__edit">
                <Field label={tr("heard.micNameLabel", { name: m.name })} hideLabel value={p.editing.name} autoFocus onChange={(v) => p.onEdit({ id: m.id, name: v })} onSubmit={(v) => p.onRename(m.id, v)} />
                <WordLinks
                  items={[
                    { label: tr("heard.save"), seal: true, onClick: () => p.onRename(m.id, p.editing!.name) },
                    { label: tr("heard.never"), onClick: () => p.onEdit(null) },
                  ]}
                />
              </span>
            ) : (
              <>
                <span className="heard-set__name">
                  <span className="t-body">
                    {m.name}
                    {m.id === p.thisId ? tr("heard.thisBrowserTail") : ""}
                  </span>
                  <span className="t-caption">{micLine(m, p.now)}</span>
                </span>
                <span className="heard-set__value">
                  {p.confirming === m.id ? (
                    <WordLinks
                      items={[
                        { label: tr("heard.disconnect"), seal: true, onClick: () => p.onRevoke(m) },
                        { label: tr("heard.never"), onClick: () => p.onAskRevoke(null) },
                      ]}
                    />
                  ) : (
                    <WordLinks
                      items={[
                        { label: tr("heard.rename"), onClick: () => p.onEdit({ id: m.id, name: m.name }), ariaLabel: tr("heard.renameName", { name: m.name }) },
                        { label: tr("heard.disconnect"), onClick: () => p.onAskRevoke(m.id), ariaLabel: tr("heard.disconnectName", { name: m.name }) },
                      ]}
                    />
                  )}
                </span>
              </>
            )}
          </div>
        ))}
        {paired.length > 0 && <p className="t-caption heard-set__foot">{tr("heard.pairedFoot")}</p>}
      </section>
    </div>
  );
}

/** 마이크 연결하기 시트(훅) */
export function MicConnect({ open, onClose, data, reload, onError }: { open: boolean; onClose: () => void; data: MicsData | null; reload: () => void; onError: (e: unknown) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [omi, setOmi] = useState<{ url: string; token: string } | null>(null);
  useT();
  const run = (id: string, f: () => Promise<unknown>) => {
    setBusy(id);
    void f()
      .then(reload)
      .catch(onError)
      .finally(() => setBusy(null));
  };
  return (
    <Sheet open={open} onClose={onClose} title={tr("heard.connectMic")} detent="full">
      <ConnectBody
        data={data}
        now={Date.now()}
        origin={typeof location === "undefined" ? "" : location.origin}
        thisId={thisMicId()}
        busy={busy}
        confirming={confirming}
        editing={editing}
        onApprove={(m) => run(m.id, () => micsApi.approve(m.id))}
        onAskRevoke={setConfirming}
        onRevoke={(m) => {
          setConfirming(null);
          run(m.id, () => micsApi.revoke(m.id));
        }}
        onEdit={setEditing}
        onRename={(id, name) => {
          setEditing(null);
          run(id, () => micsApi.rename(id, name));
        }}
        omi={omi}
        onOmi={() =>
          run(OMI_ID, async () => {
            const r = await micsApi.omi();
            setOmi({ url: omiUrl(r.path), token: r.token });
          })
        }
        onCopy={(t) => {
          void navigator.clipboard?.writeText(t).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      />
      {copied && (
        <p className="t-caption heard-connect__copied" role="status">
          {tr("heard.copied")}
        </p>
      )}
    </Sheet>
  );
}
