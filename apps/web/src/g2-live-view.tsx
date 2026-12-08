// 지금 듣는 중 #/heard/live — 앱에서 안경 실시간 보기(2026-11-12, 모델·받기는 g2-live.ts). 보기만(누르는 기능은 써 본 뒤 — 사용자 11-12 「추천대로」).
// 넓은 화면: 위 상태 줄 · 왼쪽 넓게 자막 흐름(지금 대화 전체, 말하는 중 글은 흐리게, 화자 그림, 외국어는 번역 나란히) ·
//            오른쪽 힌트(근거·종류·안경에 뜬 때, 차례 기다림) + 요점·지금 상황·곡.
// 폰: 같은 순서로 위아래(자막 칸은 높이를 정해 그 안에서 넘김). 「화면 켜 두기」(Wake Lock — 안 되는 브라우저면 숨김).
// 화면이 안 보이면(다른 탭·폰 잠금) 받기를 닫고, 다시 보이면 새로 붙어 스냅숏부터 받는다 — 아무도 안 보면 core 는 내보내지 않는다.
import { SpeakerFace } from "./talk-refs.tsx";
import { LiveNotesPanel } from "./g2-live-notes.tsx";
import { PhoneMicButton, usePhoneMic } from "./phone-mic-button.tsx";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import {
  applyEvent,
  applyStates,
  dueText,
  fromSnapshot,
  G2_LIVE_URL,
  hintLabel,
  listedHints,
  hm,
  isForeign,
  isTurn,
  micText,
  needsResync,
  notesName,
  shownText,
  statusParts,
  type LiveCaption,
  type LiveEvent,
  type LiveModel,
  type LiveSnapshot,
  type LiveState,
} from "./g2-live.ts";
import { HEARD_HASH } from "./nav.ts";
import { api } from "./api.ts";
import { Icon } from "./ui/icon.tsx";
import { toast } from "./ui/index.ts";
import { Skeleton } from "./ui/notice.tsx";
import "./g2-live.css";

type Action = { t: "snapshot"; s: LiveSnapshot } | { t: "live"; e: LiveEvent } | { t: "state"; devices: LiveState[] };

function reduce(m: LiveModel | null, a: Action): LiveModel | null {
  if (a.t === "snapshot") return fromSnapshot(a.s);
  if (!m) return m;
  return a.t === "live" ? applyEvent(m, a.e) : applyStates(m, a.devices);
}

/** 맨 아래에서 이만큼 안이면 「따라 내려가는 중」으로 본다 */
const STICK_PX = 80;

function CaptionRow({ c, prev, interim, ko }: { c: LiveCaption; prev: LiveCaption | undefined; interim?: boolean; ko?: string | undefined }) {
  const turn = isTurn(prev, c);
  const tr = ko ?? c.ko;
  return (
    <li className={`glv-cap${turn ? " glv-cap--turn" : ""}${interim ? " glv-cap--interim" : ""}`}>
      {turn ? <SpeakerFace speaker={c.speaker} /> : <span className="glv-who glv-who--cont" aria-hidden="true" />}
      <div className="glv-cap__body">
        {turn && <time className="glv-cap__at num">{hm(c.at)}</time>}
        <p className="glv-cap__text" lang={c.lang}>
          {c.text}
          {interim && <span className="glv-cap__dots" aria-hidden="true" />}
        </p>
        {isForeign(c) && tr && <p className="glv-cap__ko">▷ {tr}</p>}
      </div>
    </li>
  );
}

/** 화면 켜 두기(Wake Lock) — 회의 중 폰·노트북에 띄워 둘 때. 안 되는 브라우저면 단추를 안 그린다 */
function useWakeLock(): { supported: boolean; on: boolean; toggle: () => void } {
  const supported = typeof navigator !== "undefined" && "wakeLock" in navigator;
  const [on, setOn] = useState(false);
  const lock = useRef<{ release: () => Promise<void> } | null>(null);
  const acquire = useCallback(async () => {
    try {
      lock.current = await (navigator as unknown as { wakeLock: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock.request("screen");
    } catch {
      lock.current = null;
    }
  }, []);
  useEffect(() => {
    if (!on) {
      void lock.current?.release().catch(() => {});
      lock.current = null;
      return;
    }
    void acquire();
    // 화면이 숨겨지면 브라우저가 풀어 버린다 — 다시 보이면 다시 잡는다
    const onVis = () => document.visibilityState === "visible" && void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      void lock.current?.release().catch(() => {});
      lock.current = null;
    };
  }, [on, acquire]);
  return { supported, on, toggle: () => setOn((v) => !v) };
}

/** /api/g2/live 받기: 보이는 동안만 붙고, 끊기면 3초 뒤 다시(새 스냅숏) */
function useLiveStream(dispatch: (a: Action) => void): { linked: boolean; resync: () => void } {
  const [linked, setLinked] = useState(false);
  const [gen, setGen] = useState(0);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState === "visible");
  useEffect(() => {
    const onVis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    if (!visible) return;
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const es = new EventSource(G2_LIVE_URL);
    const parse = <T,>(ev: MessageEvent): T | null => {
      try {
        return JSON.parse(String(ev.data)) as T;
      } catch {
        return null;
      }
    };
    es.addEventListener("snapshot", (ev) => {
      const s = parse<LiveSnapshot>(ev as MessageEvent);
      if (s) dispatch({ t: "snapshot", s });
      setLinked(true);
    });
    es.addEventListener("live", (ev) => {
      const e = parse<LiveEvent>(ev as MessageEvent);
      if (e) dispatch({ t: "live", e });
    });
    es.addEventListener("state", (ev) => {
      const s = parse<{ devices: LiveState[] }>(ev as MessageEvent);
      if (s) dispatch({ t: "state", devices: s.devices });
    });
    es.onerror = () => {
      setLinked(false);
      // 서버가 오류 코드로 답하면(재시작 중 502 등) EventSource 가 스스로 안 붙는다 — 그때만 손으로
      if (es.readyState === EventSource.CLOSED && !closed) retry = setTimeout(() => setGen((g) => g + 1), 3000);
    };
    return () => {
      closed = true;
      clearTimeout(retry);
      es.close();
    };
  }, [visible, gen, dispatch]);
  return { linked, resync: useCallback(() => setGen((g) => g + 1), []) };
}

export function G2Live() {
  /** 이 기기의 폰 마이크로 듣는 중(또는 대체할지 묻는 중)이면 이 화면에도 「멈추기」를 둔다(2026-11-14) */
  const pm = usePhoneMic().kind;
  const phoneMicOn = pm === "on" || pm === "busy";
  /** 자막 칸 자리에 무엇을 볼까: 자막 · 실시간 회의록(대화록) — 2026-11-16 */
  const [pane, setPane] = useState<"caps" | "notes">("caps");
  /** 마지막으로 기록을 본 때의 고친 시각 — 그 뒤 고쳐졌으면 단추에 점 */
  const [notesSeen, setNotesSeen] = useState<string | null>(null);
  const [model, dispatch] = useReducer(reduce, null);
  const { linked, resync } = useLiveStream(dispatch);
  const wake = useWakeLock();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);
  // 스냅숏 땐 붙은 안경이 없었는데 붙었으면 다시 받는다
  const resyncNeeded = !!model && needsResync(model);
  useEffect(() => {
    if (resyncNeeded) resync();
  }, [resyncNeeded, resync]);

  // 자막 따라 내려가기: 맨 아래에 있었으면 새 줄에 따라가고, 위로 올려 읽는 중이면 그대로 두고 「맨 아래로」
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [behind, setBehind] = useState(0);
  const d = model?.device ?? null;
  /** 힌트 칸에 그릴 것 — 영어 답 표현의 안경 카드는 위 칸이 따로 보여 준다 */
  const hints = listedHints(d?.hints ?? []);
  /** 회의록 쓰기 스위치(11-17): 누른 값을 core 상태가 따라올 때까지 먼저 보여 준다. 기능이 없거나 옛 core 면 스위치를 그리지 않는다 */
  const [notesWant, setNotesWant] = useState<boolean | null>(null);
  const [notesBusy, setNotesBusy] = useState(false);
  const notesKnown = typeof d?.liveNotes === "boolean";
  const notesOn = notesWant ?? d?.liveNotes ?? true;
  useEffect(() => {
    if (notesWant !== null && d?.liveNotes === notesWant) setNotesWant(null);
  }, [notesWant, d?.liveNotes]);
  const toggleNotes = () => {
    const next = !notesOn;
    setNotesBusy(true);
    setNotesWant(next);
    api
      .g2Settings({ liveNotes: next })
      .catch(() => {
        setNotesWant(null);
        toast("바꾸지 못했습니다", { tone: "error", body: "core 에 닿지 않았습니다. 잠시 뒤 다시 눌러 주세요." });
      })
      .finally(() => setNotesBusy(false));
  };
  const count = d ? d.captions.length : 0;
  const lastCount = useRef(0);
  const onScroll = () => {
    const el = box.current;
    if (!el) return;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
    if (stick.current) setBehind(0);
  };
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (stick.current) el.scrollTop = el.scrollHeight;
    else if (count > lastCount.current) setBehind((b) => b + (count - lastCount.current));
    lastCount.current = count;
  }, [count, d?.interim?.text, d?.interimKo?.ko]);
  const toBottom = () => {
    const el = box.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    stick.current = true;
    setBehind(0);
  };

  if (!model)
    return (
      <div className="page glv">
        <div className="glv__in">
          <Skeleton lines={4} height={28} label="실시간 자막에 붙는 중" />
        </div>
      </div>
    );

  if (!d)
    return (
      <div className="page glv">
        <div className="glv__in glv__in--empty">
          <p className="glv-empty">
            <Icon name="glasses" size={28} />
            <b>안경이 지금 OTTO에 연결돼 있지 않습니다.</b>
            <span>안경 플러그인이 켜지고 소리가 들어오면 여기에 바로 자막과 힌트가 뜹니다.</span>
            <a href={HEARD_HASH}>들은 것으로</a>
          </p>
          {/* 안경이 없으면 이 기기 마이크로(2026-11-14) — 켜면 곧 이 화면에 자막이 뜬다 */}
          <PhoneMicButton live />
        </div>
      </div>
    );

  const mic = micText(d, now);
  const caps = d.captions;
  const interimShown = d.interim && d.interim.text.trim() ? d.interim : null;
  return (
    <div className="page glv">
      <div className="glv__in">
        <header className="glv-head">
          <span className={`glv-mic glv-mic--${mic.tone}`}>
            <i aria-hidden="true" />
            {mic.text}
          </span>
          {statusParts(d, now).map((p) => (
            <span key={p} className="glv-head__part">
              {p}
            </span>
          ))}
          {!linked && <span className="glv-head__part glv-head__warn">다시 붙는 중…</span>}
          {wake.supported && (
            <button type="button" className={`glv-wake${wake.on ? " glv-wake--on" : ""}`} aria-pressed={wake.on} onClick={wake.toggle} title="이 화면을 보는 동안 화면이 꺼지지 않게">
              <Icon name={wake.on ? "sun" : "moon"} size={16} />
              {wake.on ? "화면 켜 둠" : "화면 켜 두기"}
            </button>
          )}
        </header>
        {phoneMicOn && <PhoneMicButton live />}

        <div className="glv-pane" role="tablist" aria-label="자막과 기록">
          <button type="button" role="tab" aria-selected={pane === "caps"} className={`glv-pane__btn${pane === "caps" ? " glv-pane__btn--on" : ""}`} onClick={() => setPane("caps")}>
            <Icon name="chat" size={15} />
            자막
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={pane === "notes"}
            className={`glv-pane__btn${pane === "notes" ? " glv-pane__btn--on" : ""}`}
            onClick={() => {
              setPane("notes");
              setNotesSeen(d.notes?.at ?? null);
            }}
          >
            <Icon name="file" size={15} />
            {notesName(d.notes?.kind)}
            {pane !== "notes" && d.notes && d.notes.at !== notesSeen && <i className="glv-pane__dot" role="img" aria-label="새로 고쳐 씀" />}
          </button>
        </div>

        <div className="glv-grid">
          {/* 자막·기록 둘 다 늘 그린다 — 넓은 칸(g2-live.css @container glv)에서는 나란히, 좁으면 고른 쪽만(glv-caps--off 를 숨김). 11-17 사용자 「데스크탑에서는 한 화면에서」 */}
          <section className={`glv-caps${pane !== "caps" ? " glv-caps--off" : ""}`} aria-label="자막">
            <div className="glv-caps__scroll" ref={box} onScroll={onScroll}>
              {caps.length === 0 && !interimShown ? (
                <p className="glv-caps__empty">아직 이 대화에서 받아쓴 말이 없습니다. 말이 들리면 여기에 바로 뜹니다.</p>
              ) : (
                <ol className="glv-caps__list">
                  {caps.map((c, i) => (
                    <CaptionRow key={`${c.id}|${c.at}`} c={c} prev={caps[i - 1]} />
                  ))}
                  {interimShown && <CaptionRow c={interimShown} prev={caps[caps.length - 1]} interim ko={d.interimKo?.id === interimShown.id ? d.interimKo.ko : undefined} />}
                </ol>
              )}
            </div>
            {behind > 0 && (
              <button type="button" className="glv-caps__down" onClick={toBottom}>
                <Icon name="chevronDown" size={16} />
                새 말 {behind}줄, 맨 아래로
              </button>
            )}
          </section>
          <section className={`glv-caps glv-caps--notes${pane !== "notes" ? " glv-caps--off" : ""}`} aria-label={notesName(d.notes?.kind)}>
            {notesKnown && (
              <div className="glv-notesbar">
                <b>회의록 쓰기</b>
                <span>{notesOn ? "새 말이 들리면 30초쯤마다 더해 씁니다" : "꺼짐"}</span>
                <button type="button" className={`glv-toggle${notesOn ? " glv-toggle--on" : ""}`} role="switch" aria-checked={notesOn} aria-label="회의록 쓰기" disabled={notesBusy} onClick={toggleNotes} />
              </div>
            )}
            <div className="glv-caps__scroll">
              <LiveNotesPanel notes={d.notes ?? null} off={notesKnown && !notesOn} />
            </div>
          </section>

          <aside className="glv-side">
            {d.phrases && d.phrases.phrases.length > 0 && (
              <section className="glv-box glv-say" aria-label="영어 답 표현">
                <h2 className="glv-box__h">
                  <Icon name="chat" size={16} />
                  영어 답 표현
                  <small className="num">{hm(d.phrases.at)}</small>
                </h2>
                <p className="glv-say__q" lang="en">
                  {d.phrases.question}
                </p>
                {d.phrases.questionKo && <p className="glv-say__qko">{d.phrases.questionKo}</p>}
                <ol className="glv-say__list">
                  {d.phrases.phrases.map((p) => (
                    <li key={p.en}>
                      <b lang="en">{p.en}</b>
                      {p.ko && <span>{p.ko}</span>}
                      {p.example && (
                        <q className="glv-say__ex" lang="en">
                          {p.example}
                        </q>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            )}
            <section className="glv-box" aria-label="힌트">
              <h2 className="glv-box__h">
                <Icon name="bulb" size={16} />
                힌트
                {hints.length > 0 && <small className="num">{hints.length}</small>}
              </h2>
              {hints.length === 0 && d.waits.length === 0 ? (
                <p className="glv-box__empty">이 대화에서 나온 힌트가 아직 없습니다.</p>
              ) : (
                <ul className="glv-hints">
                  {d.waits.map((w) => (
                    <li key={`w-${w.key}`} className="glv-hint glv-hint--wait">
                      <span className="glv-hint__kind">{hintLabel(w)}</span>
                      <b className="glv-hint__title">{w.title}</b>
                      {w.quote && <q className="glv-hint__quote">{w.quote}</q>}
                      <span className="glv-hint__meta">안경 차례 기다리는 중</span>
                    </li>
                  ))}
                  {[...hints].reverse().map((h) => (
                    <li key={h.id} className="glv-hint">
                      <span className="glv-hint__kind">{hintLabel(h)}</span>
                      <b className="glv-hint__title">{h.title}</b>
                      {dueText(h) && <span className="glv-hint__due">{dueText(h)}</span>}
                      {h.quote && <q className="glv-hint__quote">{h.quote}</q>}
                      <span className="glv-hint__meta">
                        <time className="num">{hm(h.saidAt)}</time> 말, {shownText(h)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {(d.situation || d.recap || d.song) && (
              <section className="glv-box" aria-label="지금 상황과 요점">
                {d.situation && (
                  <>
                    <h2 className="glv-box__h">지금 상황</h2>
                    <p className="glv-box__text">{d.situation.text}</p>
                  </>
                )}
                {d.recap && d.recap.lines.length > 0 && (
                  <>
                    <h2 className="glv-box__h">
                      요점 <small className="num">{hm(d.recap.at)}</small>
                    </h2>
                    <ul className="glv-recap">
                      {d.recap.lines.map((l, i) => (
                        <li key={i}>{l}</li>
                      ))}
                    </ul>
                  </>
                )}
                {d.song && <p className="glv-box__song">♪ {d.song}</p>}
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
