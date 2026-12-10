// 「듣기 설정」 시트 — docs/design.md §5.5. 힌트·소리·장소·목소리·기기·받아쓴 원문을 한 곳에.
// 위 낱말 줄로 갈래에 뛰고, 갈래마다 장(label 머리) + 줄. 상자·표·칩 없이 줄과 낱말만.
// 예전 주소(#/heard/device·hints·sounds·voices·talks/raw)는 이 시트를 그 갈래에 열어 둔다.
// 자료(core api/g2.ts 그대로): GET /api/g2 · POST /api/g2/pairings/:code/approve · DELETE /api/g2/devices/:id · GET /api/g2/hints · POST /api/g2/hints/score ·
//   GET /api/g2/sounds·places?day= · GET·PUT /api/g2/voices(/:id) · GET /api/g2/conversations(?day=)·/:id.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, AuthError, type G2PlaceDay, type G2SoundDay, type G2Status, type G2Voices, type HintRecord, type HintScore, type HintSettings, type ListenConversation, type ListenSegment } from "../api.ts";
import { Field, Sheet, WordLink, WordLinks } from "../design/index.ts";
import { kindText, modeText, SCORE_LABEL, SCORES, SHOWN_LABEL } from "../hints.ts";
import { daySummary, songText, SOUND_LABEL, stayText, visibleRuns } from "../sounds.ts";

export type SettingsPart = "device" | "hints" | "sounds" | "voices" | "raw";
export const SETTINGS_PARTS: { id: SettingsPart; label: string }[] = [
  { id: "device", label: "마이크" },
  { id: "hints", label: "힌트" },
  { id: "sounds", label: "소리·장소" },
  { id: "voices", label: "목소리" },
  { id: "raw", label: "받아쓴 원문" },
];

const KST = 9 * 3600_000;
const hm = (iso: string) => new Date(Date.parse(iso) + KST).toISOString().slice(11, 16);
const todayKst = () => new Date(Date.now() + KST).toISOString().slice(0, 10);
const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  return m < 1 ? "방금" : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.floor(m / 60)}시간 전` : `${Math.floor(m / 1440)}일 전`;
};

/** 목소리 이름 고르기의 기본 낱말 */
export const BASE_NAMES = ["나", "모름"];
/** 목소리 무리 머리 글 */
export const groupLabel = (g: string, n: number) => (g === "check" ? "확인 — 다른 대화에서 고른 조각" : g === "etc" ? "작은 무리·안 묶인 것" : `무리 ${g.slice(1)} · 조각 ${n}개`);

/** 기기 이름: core 가 적은 이름(O-25) → 없으면 ID 로 짐작(옛 core) */
export const deviceName = (id: string, name?: string) =>
  name ?? (id === "web-phone-mic" ? "이 앱의 폰 마이크" : id.startsWith("web-") ? "브라우저 마이크" : /^(ext|theo)-/.test(id) ? "바깥 마이크" : "안경");

/** 붙은 안경 한 줄: 배터리·착용·마지막 소리 */
export function liveLine(l: G2Status["live"][number], now: number): string {
  const s = l.stat;
  return [
    typeof s?.battery === "number" ? `배터리 ${s.battery}%${s.charging ? " 충전 중" : ""}` : "",
    s?.wearing === undefined ? "" : s.wearing ? "쓰고 있음" : "벗음",
    s?.micOn === false ? (s.micHold === "case" ? "케이스 안이라 마이크 멈춤" : "마이크 멈춤") : "",
    l.lastFrameAt ? `마지막 소리 ${ago(l.lastFrameAt, now)}` : "아직 소리 없음",
  ]
    .filter(Boolean)
    .join(" · ");
}

function useLoad<T>(f: () => Promise<T>, deps: unknown[], onError: (e: unknown) => void): [T | null, string | null, () => void] {
  const [v, setV] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [k, setK] = useState(0);
  const err = useRef(onError);
  err.current = onError;
  useEffect(() => {
    let live = true;
    f()
      .then((x) => live && (setV(x), setProblem(null)))
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof AuthError) err.current(e);
        else setProblem(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, k]);
  return [v, problem, () => setK((x) => x + 1)];
}

const Quiet = ({ children }: { children: string }) => <p className="t-caption heard-set__quiet">{children}</p>;

// ───────── 기기 ─────────

export function DeviceBody({ st, now, confirming, onApprove, onAskRevoke, onRevoke }: { st: G2Status; now: number; confirming: string | null; onApprove: (code: string) => void; onAskRevoke: (id: string | null) => void; onRevoke: (id: string) => void }) {
  const lives = new Map(st.live.map((l) => [l.deviceId, l]));
  const settings = [st.screenSec !== undefined ? `누르면 화면 ${st.screenSec}초` : "", st.translate.available ? `영어 번역 ${st.translate.on ? "켬" : "끔"}` : ""].filter(Boolean).join(" · ");
  return (
    <>
      {st.pending.map((p) => (
        <div key={p.code} className="heard-set__row heard-set__row--seal">
          <span className="heard-set__name">
            <span className="t-body-strong">{deviceName(p.deviceId, p.name)}이(가) 연결을 기다려요</span>
            <span className="t-caption">
              번호 {p.code} · {ago(p.at, now)}
            </span>
          </span>
          <WordLink label="허용" seal onClick={() => onApprove(p.code)} />
        </div>
      ))}
      <Quiet>마이크 고르기·연결하기·끊기는 들은 것 첫 화면의 「마이크」 줄과 「마이크 연결하기」에서도 해요.</Quiet>
      {st.devices.length === 0 && st.pending.length === 0 && <Quiet>안경에서 OTTO 를 열면 네 자리 번호가 떠요. 그 번호가 여기에 오면 허용해 주세요.</Quiet>}
      {st.devices.map((d) => {
        const l = lives.get(d.id);
        return (
          <div key={d.id} className="heard-set__row">
            <span className="heard-set__name">
              <span className="t-body">{deviceName(d.id, d.name)}</span>
              <span className="t-caption">{l ? liveLine(l, now) : d.lastSeenAt ? `마지막 연결 ${ago(d.lastSeenAt, now)}` : "아직 연결한 적 없음"}</span>
              {l?.outdated && <span className="t-caption heard-set__seal">새 플러그인이 있어요. 폰에서 다시 설치해 주세요.</span>}
            </span>
            <span className="heard-set__value">
              {confirming === d.id ? (
                <WordLinks
                  items={[
                    { label: "해제", seal: true, onClick: () => onRevoke(d.id) },
                    { label: "그만", onClick: () => onAskRevoke(null) },
                  ]}
                />
              ) : (
                <>
                  <span className={`t-ui ${d.connected ? "heard-set__on" : "heard-set__off"}`}>{d.connected ? "이어짐" : "끊김"}</span>
                  <WordLink label="해제" onClick={() => onAskRevoke(d.id)} ariaLabel={`${deviceName(d.id, d.name)} 해제`} />
                </>
              )}
            </span>
          </div>
        );
      })}
      {settings && <p className="t-caption heard-set__foot">안경 설정 · {settings}. 바꾸는 곳은 폰의 Even 앱 → OTTO 예요.</p>}
    </>
  );
}

function DevicePart({ onError }: { onError: (e: unknown) => void }) {
  const [st, problem, reload] = useLoad(() => api.g2(), [], onError);
  const [confirming, setConfirming] = useState<string | null>(null);
  const run = (f: () => Promise<unknown>) =>
    void f()
      .then(reload)
      .catch(onError);
  if (!st) return problem ? <Quiet>{`기기 상태를 아직 못 읽었어요 · ${problem}`}</Quiet> : null;
  return (
    <DeviceBody
      st={st}
      now={Date.now()}
      confirming={confirming}
      onApprove={(code) => run(() => api.g2Approve(code))}
      onAskRevoke={setConfirming}
      onRevoke={(id) => {
        setConfirming(null);
        run(() => api.g2Revoke(id));
      }}
    />
  );
}

// ───────── 힌트 ─────────

export function HintsBody({ hints, settings, onScore }: { hints: HintRecord[]; settings: HintSettings | null; onScore: (id: number, s: HintScore | null) => void }) {
  return (
    <>
      {settings && <p className="t-caption heard-set__lede">{modeText(settings)}. 띄우기·빈도는 폰의 Even 앱 → OTTO 에서 바꿔요.</p>}
      {hints.length === 0 && <Quiet>아직 띄운 힌트가 없어요.</Quiet>}
      <ul className="heard-set__list">
        {hints.map((h) => (
          <li key={h.id} className="heard-set__row heard-set__row--stack">
            <span className="heard-set__name">
              <span className="t-body">{h.title}</span>
              <span className="t-caption">
                {hm(h.saidAt)} · {h.scene === "keypoint" ? "요점" : kindText(h)}
                {h.shown ? ` · ${SHOWN_LABEL[h.shown]}` : ""}
                {h.acceptedAt ? " · 눌러 담음" : ""}
              </span>
            </span>
            <span className="heard-set__score" role="group" aria-label="이 힌트 점수">
              {SCORES.map((s) => (
                <button key={s} type="button" className={`heard-set__word t-ui${h.score === s ? " heard-set__word--on" : ""}`} aria-pressed={h.score === s} onClick={() => onScore(h.id, h.score === s ? null : s)}>
                  {SCORE_LABEL[s]}
                </button>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

function HintsPart({ onError }: { onError: (e: unknown) => void }) {
  const [r, problem, reload] = useLoad(() => api.g2Hints(), [], onError);
  const [local, setLocal] = useState<Record<number, HintScore | null>>({});
  if (!r) return problem ? <Quiet>{`힌트를 아직 못 읽었어요 · ${problem}`}</Quiet> : null;
  const hints = r.hints.slice(0, 20).map((h) => (h.id in local ? { ...h, score: local[h.id]! } : h));
  return (
    <HintsBody
      hints={hints}
      settings={r.settings}
      onScore={(id, s) => {
        setLocal((m) => ({ ...m, [id]: s }));
        api
          .g2ScoreHints([id], s)
          .then(reload)
          .catch(onError);
      }}
    />
  );
}

// ───────── 소리·장소 ─────────

export function SoundsBody({ sounds, places, all }: { sounds: G2SoundDay | null; places: G2PlaceDay | null; all: boolean }) {
  const runs = sounds ? visibleRuns(sounds.runs, all ? { hideNoise: false, minMinutes: 1 } : { hideNoise: true, minMinutes: 2 }) : [];
  return (
    <>
      {sounds && !sounds.on && <Quiet>소리 분류가 꺼져 있어요.</Quiet>}
      {sounds && sounds.runs.length > 0 && <p className="t-lead heard-set__summary">{daySummary(sounds.runs) || "잡음과 조용함뿐이었어요."}</p>}
      {sounds && sounds.runs.length === 0 && sounds.on && <Quiet>오늘 나눈 소리가 아직 없어요.</Quiet>}
      {runs.length > 0 && (
        <ul className="heard-set__list">
          {runs.map((r) => (
            <li key={r.from} className="heard-set__row heard-set__row--thin">
              <span className="t-caption heard-set__at">
                {hm(r.from)}–{hm(r.to)}
              </span>
              <span className="t-body">{SOUND_LABEL[r.main] ?? r.main}</span>
              <span className="t-caption heard-set__num">{r.minutes}분</span>
            </li>
          ))}
        </ul>
      )}
      {sounds?.songs && sounds.songs.length > 0 && (
        <>
          <p className="t-label heard-set__sub">들은 노래</p>
          <ul className="heard-set__list">
            {sounds.songs.map((s) => (
              <li key={s.at} className="heard-set__row heard-set__row--thin t-body">
                {songText(s)}
              </li>
            ))}
          </ul>
        </>
      )}
      {places && (
        <>
          <p className="t-label heard-set__sub">머문 곳</p>
          {places.stays.length === 0 ? (
            <Quiet>{places.points ? "5분 넘게 머문 곳은 없어요." : "오늘 받은 위치가 없어요."}</Quiet>
          ) : (
            <ul className="heard-set__list">
              {places.stays.map((s) => (
                <li key={s.from} className="heard-set__row heard-set__row--thin t-body">
                  {stayText(s).replace(/, /g, " · ")}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function SoundsPart({ onError }: { onError: (e: unknown) => void }) {
  const day = todayKst();
  const [sounds] = useLoad(() => api.g2Sounds(day), [day], onError);
  const [places] = useLoad(() => api.g2Places(day).catch(() => null as unknown as G2PlaceDay), [day], () => {});
  const [all, setAll] = useState(false);
  return (
    <>
      <SoundsBody sounds={sounds} places={places} all={all} />
      {sounds && sounds.runs.length > 0 && <WordLinks className="heard-set__more" items={[{ label: all ? "짧은 것 숨기기" : "잡음·짧은 것도 보기", onClick: () => setAll((v) => !v) }]} />}
    </>
  );
}

// ───────── 목소리 ─────────

function NameWords({ names, value, onPick }: { names: string[]; value: string | null; onPick: (n: string | null) => void }) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const add = () => {
    const n = text.trim();
    if (n) onPick(n);
    setText("");
    setAdding(false);
  };
  return (
    <span className="heard-set__names" role="group" aria-label="누구 목소리">
      {names.map((n) => (
        <button key={n} type="button" className={`heard-set__word t-ui${value === n ? " heard-set__word--on" : ""}`} aria-pressed={value === n} onClick={() => onPick(value === n ? null : n)}>
          {n}
        </button>
      ))}
      {adding ? (
        <span className="heard-set__newname">
          <Field label="새 이름" hideLabel autoFocus value={text} onChange={setText} onSubmit={add} />
        </span>
      ) : (
        <button type="button" className="heard-set__word t-ui" onClick={() => setAdding(true)}>
          + 이름
        </button>
      )}
    </span>
  );
}

/** 목소리 조각 길이: 소수 한 자리(2.6999… → 「2.7초」, 3 → 「3초」) */
export function secText(sec: number): string {
  return `${Number((Math.round(sec * 10) / 10).toFixed(1))}초`;
}

export function VoicesBody({ data, onName }: { data: G2Voices; onName: (ids: string[], n: string | null) => void }) {
  const groups: [string, G2Voices["samples"]][] = [];
  for (const s of data.samples) {
    const g = groups.find(([k]) => k === s.group);
    if (g) g[1].push(s);
    else groups.push([s.group, [s]]);
  }
  const names = [...new Set([...BASE_NAMES, ...data.names])];
  const done = data.samples.filter((s) => s.name).length;
  if (!data.samples.length) return <Quiet>아직 들어 볼 목소리 조각이 없어요.</Quiet>;
  return (
    <>
      <p className="t-caption heard-set__lede">
        들어 보고 누구인지 골라 주세요. 고르면 바로 남아요 · {done}/{data.samples.length}
      </p>
      {groups.map(([g, ss]) => (
        <div key={g} className="heard-set__group">
          <p className="t-label heard-set__sub">{groupLabel(g, ss[0]!.groupSize)}</p>
          <ul className="heard-set__list">
            {ss.map((s) => (
              <li key={s.id} className="heard-set__row heard-set__row--stack">
                <span className="heard-set__name">
                  {s.text && <span className="t-body">「{s.text}…」</span>}
                  <span className="t-caption">
                    {hm(new Date(s.at).toISOString())} · {secText(s.dur)}
                  </span>
                </span>
                <audio className="heard-set__audio" controls preload="none" src={`/api/g2/voices/${s.id}/audio`} />
                <NameWords names={names} value={s.name} onPick={(n) => onName([s.id], n)} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

function VoicesPart({ onError }: { onError: (e: unknown) => void }) {
  const [data, problem] = useLoad(() => api.g2Voices(), [], onError);
  const [local, setLocal] = useState<G2Voices | null>(null);
  const v = local ?? data;
  if (!v) return problem ? <Quiet>{`목소리를 아직 못 읽었어요 · ${problem}`}</Quiet> : null;
  return (
    <VoicesBody
      data={v}
      onName={(ids, name) => {
        setLocal({ samples: v.samples.map((s) => (ids.includes(s.id) ? { ...s, name } : s)), names: name && !v.names.includes(name) ? [...v.names, name] : v.names });
        Promise.all(ids.map((id) => api.g2VoiceName(id, name))).catch(onError);
      }}
    />
  );
}

// ───────── 받아쓴 원문 ─────────

function RawPart({ onError }: { onError: (e: unknown) => void }) {
  const day = todayKst();
  const [r, problem] = useLoad(() => api.g2Conversations(day), [day], onError);
  const [open, setOpen] = useState<number | null>(null);
  const [segs, setSegs] = useState<ListenSegment[] | null>(null);
  const toggle = useCallback(
    (c: ListenConversation) => {
      if (open === c.id) {
        setOpen(null);
        return;
      }
      setOpen(c.id);
      setSegs(null);
      api
        .g2Conversation(c.id)
        .then((x) => setSegs(x.segments))
        .catch(onError);
    },
    [open, onError],
  );
  if (!r) return problem ? <Quiet>{`원문을 아직 못 읽었어요 · ${problem}`}</Quiet> : null;
  if (!r.conversations.length) return <Quiet>오늘 받아쓴 말이 아직 없어요.</Quiet>;
  return (
    <ul className="heard-set__list">
      {r.conversations.map((c) => (
        <li key={c.id} className="heard-set__raw">
          <button type="button" className="heard-set__row heard-set__row--button" aria-expanded={open === c.id} onClick={() => toggle(c)}>
            <span className="heard-set__name">
              <span className="t-caption">
                {hm(c.startedAt)}–{hm(c.endedAt)} · {c.segments}문장{c.decision === "discard" ? " · 버림" : ""}
                {c.status === "open" ? " · 이어지는 중" : ""}
              </span>
              <span className="t-body heard-set__preview">{c.preview ?? ""}</span>
            </span>
          </button>
          {open === c.id && (
            <ol className="heard-set__segs">
              {(segs ?? []).map((s) => (
                <li key={s.id} className="t-body">
                  <span className="t-caption heard-set__at">{hm(s.startAt)}</span>
                  {s.speaker && <span className="t-label heard-set__who">화자 {s.speaker}</span>}
                  {s.text}
                </li>
              ))}
            </ol>
          )}
        </li>
      ))}
    </ul>
  );
}

// ───────── 시트 ─────────

export function ListenSettings({ open, part, onClose, onError }: { open: boolean; part: SettingsPart | null; onClose: () => void; onError: (e: unknown) => void }) {
  const body = useRef<HTMLDivElement>(null);
  const jump = (id: SettingsPart) => body.current?.querySelector(`[data-part="${id}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  useEffect(() => {
    if (!open || !part) return;
    const t = setTimeout(() => body.current?.querySelector(`[data-part="${part}"]`)?.scrollIntoView({ block: "start" }), 60);
    return () => clearTimeout(t);
  }, [open, part]);
  return (
    <Sheet open={open} onClose={onClose} title="듣기 설정" detent="full">
      <div className="heard-set" ref={body}>
        <WordLinks className="heard-set__index" items={SETTINGS_PARTS.map((p) => ({ label: p.label, current: p.id === part, onClick: () => jump(p.id) }))} />
        {open &&
          SETTINGS_PARTS.map((p) => (
            <section key={p.id} className="heard-set__part" data-part={p.id} aria-label={p.label}>
              <h3 className="t-label heard-set__head">{p.label}</h3>
              {p.id === "device" ? (
                <DevicePart onError={onError} />
              ) : p.id === "hints" ? (
                <HintsPart onError={onError} />
              ) : p.id === "sounds" ? (
                <SoundsPart onError={onError} />
              ) : p.id === "voices" ? (
                <VoicesPart onError={onError} />
              ) : (
                <RawPart onError={onError} />
              )}
            </section>
          ))}
      </div>
    </Sheet>
  );
}
