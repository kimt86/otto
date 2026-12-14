// 마이크 출처 하나로(O-25 — 2026-12-10 사용자 「안경이든 어떤 기기든 마이크가 연결이 되면 그 이후 화면이나 기능은 동일, 서버에서 연결된 마이크를 선택」).
//   들은 것 첫 화면 듣기 단추 아래 「마이크」 줄: 연결된 마이크(안경·브라우저·바깥 마이크) + 상태 점, 하나를 누르면 그것만 듣는다(자동으로 되돌리기).
//   연결 요청(4자리 번호)은 이 줄에 바로 「허용」으로 뜬다(푸시 알림의 「허용」 단추와 같은 일).
//   「마이크 연결하기」 시트: 종류별 안내(안경 · 폰·다른 브라우저 · 바깥 마이크) + 기다리는 연결 + 연결된 마이크 이름 바꾸기·끊기.
// 자료: core api/g2.ts — GET /api/g2/mics · POST /api/g2/mics/select · POST /api/g2/mics/:id/approve · PUT /api/g2/mics/:id · DELETE /api/g2/devices/:id.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, call } from "../api.ts";
import { Field, Sheet, WordLink, WordLinks } from "../design/index.ts";
import { HEARD_HASH } from "../nav.ts";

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
};
export type MicsApi = typeof micsApi;

export const KIND_LABEL: Record<MicKind, string> = { glasses: "안경", phone: "브라우저", external: "바깥 마이크" };

import { thisMicId } from "../mic-id.ts";
export { browserName, thisMicId } from "../mic-id.ts";

// ───────── 글(순수) ─────────

const ago = (iso: string | null, now: number) => {
  if (!iso) return "";
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 1 ? "방금" : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`;
};

/** 마이크 한 줄 아래 caption: 「안경 · 듣는 중 · 배터리 72%」 */
export function micLine(m: MicView, now: number): string {
  const kind = KIND_LABEL[m.kind];
  const bat = m.battery !== null ? `배터리 ${m.battery}%` : "";
  const st =
    m.state === "heard"
      ? "듣는 중"
      : m.state === "standby"
        ? "연결됨 · 소리 옴"
        : m.state === "quiet"
          ? "연결됨 · 소리 없음"
          : m.state === "pending"
            ? `번호 ${m.code ?? "—"} · 허용을 기다려요`
            : m.lastSeenAt
              ? `꺼짐 · ${ago(m.lastSeenAt, now)}`
              : "아직 연결한 적 없음";
  return [kind, st, bat].filter(Boolean).join(" · ");
}

/** 듣기 단추 아래 한 줄(쉬는 중) */
export function micGuide(o: { data: MicsData | null; browserOk: boolean; thisId: string; preview?: boolean }): string {
  if (o.preview) return "미리 보기예요. 누르면 지어낸 대화가 자막으로 흘러요.";
  const ms = o.data?.mics ?? [];
  const pin = o.data?.selection.pinned ?? null;
  const pinned = pin ? ms.find((m) => m.id === pin) : undefined;
  if (pinned && pinned.id !== o.thisId && !pinned.connected) return `${pinned.name}을(를) 골랐어요. 켜면 바로 그 소리를 들어요.`;
  const on = ms.find((m) => m.connected && m.id !== o.thisId);
  if (on) return o.browserOk ? `${on.name}이(가) 연결돼 있어요. 소리가 오면 바로 들어요 — 단추는 이 브라우저 마이크로.` : `${on.name}이(가) 연결돼 있어요. 소리가 오면 바로 들어요.`;
  if (o.browserOk) return "누르면 이 브라우저 마이크로 들어요. 안경·다른 마이크는 아래에서 이어요.";
  return "이 브라우저에서는 마이크를 쓸 수 없어요. 아래 「마이크 연결하기」에서 다른 마이크를 이어 주세요.";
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
  return { name: m?.name ?? (browserOk ? thisName : "없음"), pending: ms.some((x) => x.state === "pending") };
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
  return (
    <section className={`heard-mics${open ? " is-open" : ""}`} aria-label="마이크" data-block="mics">
      <h2 className="heard-mics__title">
        <button type="button" className="heard-mics__sum" aria-expanded={open} aria-controls="heard-mics-body" onClick={() => setToggled(!open)}>
          <span className="t-label">마이크</span>
          <span className="t-ui heard-mics__now">
            <span aria-hidden="true">· </span>
            {sum.name}
          </span>
          {sum.pending && <span className="t-label t-seal heard-mics__wait">허용 기다림</span>}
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
              고른 것만 듣는 중 · <WordLink label="자동으로" onClick={p.onAuto} />
            </>
          ) : (
            "자동 · 가장 나중에 켠 마이크"
          )}
        </span>
      </div>
      {ms.length === 0 ? (
        <p className="t-caption heard-mics__empty">아직 연결된 마이크가 없어요.</p>
      ) : (
        <ul className="heard-mics__list" role="radiogroup" aria-label="들을 마이크">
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
                  <WordLink label="허용" seal disabled={p.busy === m.id} onClick={() => p.onApprove(m)} ariaLabel={`${m.name} 연결 허용`} />
                </li>
              );
            return (
              <li key={m.id} className="heard-mic" data-mic={m.id} data-state={m.state}>
                <button type="button" role="radio" aria-checked={checked} className="heard-mic__pick" disabled={p.busy === m.id} onClick={() => p.onPick(m)}>
                  <span className="heard-mic__dot" aria-hidden="true" />
                  <span className="heard-mic__text">
                    <span className="t-ui heard-mic__name">
                      {m.name}
                      {mine && <span className="t-caption heard-mic__mine"> · 이 브라우저</span>}
                    </span>
                    <span className="t-caption heard-mic__line">{mine && !m.connected ? "브라우저 · 누르면 이 마이크로 들어요" : micLine(m, p.now)}</span>
                  </span>
                  {/* 듣는 줄은 인주 점과 caption 「듣는 중」으로 — 오른쪽 낱말은 고른 상태(자동 아님)일 때만 */}
                  {pin === m.id && <span className="t-label heard-mic__chosen">고름</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <WordLinks className="heard-mics__foot" items={[{ label: "마이크 연결하기", onClick: p.onConnect }]} />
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
}

/** 「바깥 마이크」 실행 줄(맥 — ffmpeg) */
export const EXT_COMMAND = 'ffmpeg -loglevel error -f avfoundation -i ":0" -ac 1 -ar 16000 -f s16le - | node otto-mic.mjs';

/** 시트 몸(상태 없음): 기다리는 연결 → 종류별 안내 셋 → 연결된 마이크(이름 바꾸기·끊기) */
export function ConnectBody(p: ConnectBodyProps) {
  const ms = p.data?.mics ?? [];
  const pending = ms.filter((m) => m.state === "pending");
  const paired = ms.filter((m) => m.state !== "pending");
  const url = `${p.origin}/${HEARD_HASH}`;
  return (
    <div className="heard-set heard-connect">
      <p className="t-body heard-connect__lede">어떤 마이크든 연결하면 받아쓰기·대화 정리·힌트·기록은 똑같이 돌아요. 안경만 안경 화면(HUD)이 더 있어요.</p>

      {pending.length > 0 && (
        <section className="heard-set__part" aria-label="기다리는 연결" data-part="pending">
          <h3 className="t-label heard-set__head">기다리는 연결</h3>
          {pending.map((m) => (
            <div key={m.id} className="heard-set__row heard-set__row--seal" data-pending={m.id}>
              <span className="heard-set__name">
                <span className="t-body-strong">{m.name}</span>
                <span className="t-caption">
                  {KIND_LABEL[m.kind]} · 번호 {m.code} · {ago(m.requestedAt ?? null, p.now)}
                </span>
              </span>
              <WordLink label="허용" seal disabled={p.busy === m.id} onClick={() => p.onApprove(m)} ariaLabel={`${m.name} 연결 허용`} />
            </div>
          ))}
          <p className="t-caption heard-set__foot">기기에 뜬 번호와 같은지 보고 허용하세요. 알림의 「허용」 단추도 같은 일을 해요.</p>
        </section>
      )}

      <section className="heard-set__part" aria-label="연결하는 법" data-part="how">
        <h3 className="t-label heard-set__head">연결하는 법</h3>
        <ol className="heard-connect__ways">
          <li className="heard-connect__way" data-way="glasses">
            <span className="t-body-strong">안경(Even G2)</span>
            <span className="t-body">폰의 Even 앱에서 OTTO 를 설치하고 연다 → 안경에 네 자리 번호가 뜬다 → 위 「기다리는 연결」이나 알림에서 허용.</span>
            <span className="t-caption">한 번 허용하면 다음부터는 OTTO 를 열기만 하면 이어져요.</span>
          </li>
          <li className="heard-connect__way" data-way="browser">
            <span className="t-body-strong">폰 · 다른 컴퓨터의 브라우저</span>
            <span className="t-body">그 기기에서 이 주소를 열고(로그인) 들은 것의 「듣기」를 누른 뒤 마이크를 허용.</span>
            <span className="heard-connect__copy">
              <code className="heard-connect__code">{url}</code>
              <WordLink label="주소 복사" onClick={() => p.onCopy(url)} />
            </span>
            <span className="t-caption">로그인이 곧 인증이라 번호가 없어요. 브라우저마다 따로 목록에 생겨요.</span>
          </li>
          <li className="heard-connect__way" data-way="external">
            <span className="t-body-strong">바깥 마이크(컴퓨터에 꽂은 마이크·녹음 도구)</span>
            <span className="t-body">저장소의 docs/external-mic/otto-mic.mjs 를 그 컴퓨터에서 실행 → 터미널에 네 자리 번호 → 여기서 허용.</span>
            <span className="heard-connect__copy">
              <code className="heard-connect__code">{EXT_COMMAND}</code>
              <WordLink label="명령 복사" onClick={() => p.onCopy(EXT_COMMAND)} />
            </span>
          </li>
        </ol>
      </section>

      <section className="heard-set__part" aria-label="연결된 마이크" data-part="paired">
        <h3 className="t-label heard-set__head">연결된 마이크</h3>
        {paired.length === 0 && <p className="t-caption heard-set__quiet">아직 없어요.</p>}
        {paired.map((m) => (
          <div key={m.id} className="heard-set__row" data-paired={m.id}>
            {p.editing?.id === m.id ? (
              <span className="heard-connect__edit">
                <Field label={`${m.name} 이름`} hideLabel value={p.editing.name} autoFocus onChange={(v) => p.onEdit({ id: m.id, name: v })} onSubmit={(v) => p.onRename(m.id, v)} />
                <WordLinks
                  items={[
                    { label: "저장", seal: true, onClick: () => p.onRename(m.id, p.editing!.name) },
                    { label: "그만", onClick: () => p.onEdit(null) },
                  ]}
                />
              </span>
            ) : (
              <>
                <span className="heard-set__name">
                  <span className="t-body">
                    {m.name}
                    {m.id === p.thisId ? " · 이 브라우저" : ""}
                  </span>
                  <span className="t-caption">{micLine(m, p.now)}</span>
                </span>
                <span className="heard-set__value">
                  {p.confirming === m.id ? (
                    <WordLinks
                      items={[
                        { label: "끊기", seal: true, onClick: () => p.onRevoke(m) },
                        { label: "그만", onClick: () => p.onAskRevoke(null) },
                      ]}
                    />
                  ) : (
                    <WordLinks
                      items={[
                        { label: "이름", onClick: () => p.onEdit({ id: m.id, name: m.name }), ariaLabel: `${m.name} 이름 바꾸기` },
                        { label: "끊기", onClick: () => p.onAskRevoke(m.id), ariaLabel: `${m.name} 끊기` },
                      ]}
                    />
                  )}
                </span>
              </>
            )}
          </div>
        ))}
        {paired.length > 0 && <p className="t-caption heard-set__foot">끊은 마이크는 다시 연결할 때 번호부터 새로 받아요(브라우저는 「듣기」를 누르면 다시 생겨요).</p>}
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
  const run = (id: string, f: () => Promise<unknown>) => {
    setBusy(id);
    void f()
      .then(reload)
      .catch(onError)
      .finally(() => setBusy(null));
  };
  return (
    <Sheet open={open} onClose={onClose} title="마이크 연결하기" detent="full">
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
        onCopy={(t) => {
          void navigator.clipboard?.writeText(t).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
      />
      {copied && (
        <p className="t-caption heard-connect__copied" role="status">
          복사했어요.
        </p>
      )}
    </Sheet>
  );
}
