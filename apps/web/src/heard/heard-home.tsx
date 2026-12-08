// 들은 것 첫 화면 #/heard(U44 — docs/frame.md 「들은 것 탭 첫 화면」). 상태·단추 일은 heard-home-model.ts.
//   듣는 중:  「지금 듣는 중」 머리 · 회의록 권함(「회의록 쓸까요?」 한 번 누르면 켬) · 명령 결과와 되돌리기 · 자막(끝 몇 줄) · 요점 · 실시간 전체 보기 링크
//   아닐 때: 켜기(기기 고르기: 안경·폰·바깥 마이크 → 켜기 단추) · 끝난 회의 프로젝트 권함 · 오늘 명령 결과 · 오늘 대화 목록 · 아래 작은 줄 링크
// 몸(HeardHomeBody)은 상태 없다 — 시험은 가짜 SSE 를 heardReduce 로 접은 상태를 넣어 정적 그림으로 본다. 훅은 HeardHome 하나.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import type { GlanceTalk, Today } from "../api.ts";
import { hintLabel, listedHints, type LiveCaption } from "../g2-live.ts";
import { G2_LIVE_HASH, HEARD_HASH, talkHash, TALKS_HASH } from "../nav.ts";
import { PhoneMicButton, usePhoneMic } from "../phone-mic-button.tsx";
import { phoneMic } from "../phone-mic.ts";
import { talkLine, talkWhen } from "../talk-lines.ts";
import { TALK_FOOT_LINKS } from "../talks-day.tsx";
import { Button } from "../ui/button.tsx";
import { Icon } from "../ui/icon.tsx";
import { Skeleton } from "../ui/notice.tsx";
import { CommandRunList, commandActions, commandsApi, type CommandActions } from "./commands.tsx";
import { onCore } from "./core-events.ts";
import {
  heardActions,
  heardApi,
  heardReduce,
  initialHeard,
  isListening,
  kstToday,
  MIC_CHOICES,
  openLiveFeed,
  todayRuns,
  type HeardActions,
  type HeardHomeState,
  type MicChoice,
} from "./heard-home-model.ts";
import "./heard-now.css";
import "../heard-home.css";

/** 듣는 중 화면에 보이는 자막 끝 줄 수(전체는 #/heard/live) */
export const CAPTIONS_SHOWN = 6;

/** 기기마다 켜기 안내 한 줄 */
export const MIC_GUIDE: Record<MicChoice, string> = {
  glasses: "안경에서 OTTO 플러그인을 열면 바로 듣기 시작해요. 연결이 안 되면 기기 칸에서 확인해요.",
  phone: "이 기기의 마이크로 들어요. 화면을 끄거나 다른 앱으로 가면 멈춰요.",
  external: "바깥 마이크 도구를 켜면 들어요. 처음이면 기기 칸에서 연결 번호를 허용해요.",
};

export interface HeardHomeBodyProps {
  s: HeardHomeState;
  listening: boolean;
  now: number;
  choice: MicChoice;
  busy: string | null;
  undoBusy: number | null;
  act: HeardActions;
  cmd: CommandActions;
  onChoose: (c: MicChoice) => void;
  onStart: (c: MicChoice) => void;
  /** 폰 마이크 단추(듣는 중 화면의 멈추기·대체 묻기) — 시험은 비워 둔다 */
  phoneSlot?: ReactNode;
}

function CaptionLine({ c, interim = false }: { c: LiveCaption; interim?: boolean }) {
  return (
    <p className={`hh-cap${interim ? " hh-cap--interim" : ""}`} data-caption={interim ? "interim" : c.id}>
      {c.text}
      {c.ko && <span className="hh-cap__ko">{c.ko}</span>}
    </p>
  );
}

/** 회의록 권함: 「회의 같은 대화가 N분째예요」 + 「회의록 쓸까요?」(한 번 누르면 켬) · 괜찮아요 */
function MeetingAsks({ s, busy, act }: Pick<HeardHomeBodyProps, "s" | "busy" | "act">) {
  if (!s.asks.length) return null;
  return (
    <section className="hsec hh-asks" aria-label="회의록 권함">
      {s.asks.map((m) => (
        <div key={m.groupId} className="hh-ask" data-meeting={m.groupId}>
          {m.accepted ? (
            <p className="hh-ask__text">
              <Icon name="note" size={16} />
              회의록을 쓰는 중이에요. 대화가 끝나면 저절로 멈춰요.
            </p>
          ) : (
            <>
              <p className="hh-ask__text">
                <Icon name="users" size={16} />
                회의 같은 대화{m.minutes ? `가 ${m.minutes}분째` : "예"}요{m.speakers ? `, ${m.speakers}명` : ""}.
              </p>
              <div className="hh-ask__acts">
                <Button size="sm" variant="primary" icon="note" busy={busy === `meeting:${m.groupId}`} disabled={busy !== null} data-meeting-accept={m.groupId} onClick={() => void act.acceptMeeting(m.groupId)}>
                  회의록 쓸까요?
                </Button>
                <Button size="sm" variant="ghost" disabled={busy !== null} data-meeting-dismiss={m.groupId} onClick={() => void act.dismissMeeting(m.groupId)}>
                  괜찮아요
                </Button>
              </div>
            </>
          )}
        </div>
      ))}
    </section>
  );
}

/** 회의가 끝나면 프로젝트 권함 확인: 「이 회의를 어느 프로젝트에 붙일까요?」 + 권한 프로젝트 단추 · 안 붙임 */
function MeetingEnds({ s, busy, act }: Pick<HeardHomeBodyProps, "s" | "busy" | "act">) {
  if (!s.ended.length) return null;
  return (
    <section className="hsec hh-asks" aria-label="끝난 회의 프로젝트 권함">
      {s.ended.map((m) => (
        <div key={m.groupId} className="hh-ask" data-meeting-ended={m.groupId}>
          <p className="hh-ask__text">
            <Icon name="briefcase" size={16} />
            회의가 끝났어요. 어느 프로젝트에 붙일까요?
            <a className="hh-ask__go" href={talkHash(m.groupId)}>
              대화 보기
            </a>
          </p>
          <div className="hh-ask__acts">
            {m.projects.map((p) => (
              <Button key={p.id} size="sm" variant="secondary" disabled={busy !== null} data-project-pick={p.id} onClick={() => void act.pickProject(m.groupId, p.id)}>
                {p.name}
              </Button>
            ))}
            <Button size="sm" variant="ghost" disabled={busy !== null} data-project-none={m.groupId} onClick={() => void act.pickProject(m.groupId, null)}>
              안 붙임
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}

function RunsBand({ s, now, undoBusy, cmd }: Pick<HeardHomeBodyProps, "s" | "now" | "undoBusy" | "cmd">) {
  const runs = todayRuns(s.runs, now);
  if (!runs.length) return null;
  return (
    <section className="hsec hband hh-runs" aria-label="명령 결과">
      <h2 className="hsec__label hband__head">명령 결과</h2>
      <CommandRunList runs={runs} busy={undoBusy} onUndo={(id) => void cmd.undo(id)} />
    </section>
  );
}

function LiveNow({ s, now, phoneSlot }: Pick<HeardHomeBodyProps, "s" | "now" | "phoneSlot">) {
  const d = s.live?.device ?? null;
  const caps = d ? d.captions.slice(-CAPTIONS_SHOWN) : [];
  const interim = d?.interim && d.interim.text.trim() ? d.interim : null;
  const recap = d?.recap?.lines ?? [];
  const hints = listedHints(d?.hints ?? []).slice(-2);
  const fromMs = d?.conversation ? now - Date.parse(d.conversation.startedAt) : null;
  return (
    <section className="hh-live" data-block="heard-live" aria-label="지금 듣는 중">
      <a className="glv-now" href={G2_LIVE_HASH} aria-label="지금 듣는 중 — 실시간 전체 보기">
        <i className="glv-now__dot" aria-hidden="true" />
        <b>지금 듣는 중</b>
        <span className="glv-now__sub">{fromMs !== null && fromMs >= 60_000 ? `이 대화 ${Math.floor(fromMs / 60_000)}분째, ` : ""}실시간 전체 보기</span>
        <Icon name="chevronRight" size={18} className="glv-now__go" />
      </a>
      {phoneSlot}
      <section className="hsec hband" aria-label="자막">
        <h2 className="hsec__label hband__head">자막</h2>
        {caps.length || interim ? (
          <div className="hh-caps" data-block="captions">
            {caps.map((c) => (
              <CaptionLine key={`${c.id}:${c.at}`} c={c} />
            ))}
            {interim && <CaptionLine c={interim} interim />}
          </div>
        ) : (
          <p className="hsec__note">아직 받아쓴 말이 없어요. 말이 들리면 여기에 바로 떠요.</p>
        )}
      </section>
      {(recap.length > 0 || d?.situation) && (
        <section className="hsec hband" aria-label="요점" data-block="recap">
          <h2 className="hsec__label hband__head">요점</h2>
          {d?.situation && <p className="hh-situation">{d.situation.text}</p>}
          {recap.length > 0 && (
            <ul className="hh-recap">
              {recap.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          )}
        </section>
      )}
      {hints.length > 0 && (
        <section className="hsec hband" aria-label="안경 힌트">
          <h2 className="hsec__label hband__head">힌트</h2>
          <ul className="hh-recap">
            {hints.map((h) => (
              <li key={h.id}>
                <small>{hintLabel(h)}</small> {h.title}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}

function StartPanel({ choice, onChoose, onStart }: Pick<HeardHomeBodyProps, "choice" | "onChoose" | "onStart">) {
  return (
    <section className="hsec hh-start" data-block="heard-start" aria-label="듣기 켜기">
      <div className="hh-pick" role="radiogroup" aria-label="기기 고르기">
        {MIC_CHOICES.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={choice === c.id} className={`hh-pick__opt${choice === c.id ? " hh-pick__opt--on" : ""}`} data-mic={c.id} onClick={() => onChoose(c.id)}>
            <Icon name={c.icon} size={16} />
            {c.label}
          </button>
        ))}
      </div>
      <p className="hsec__note hh-start__guide">{MIC_GUIDE[choice]}</p>
      <div className="hh-start__acts">
        <Button variant="primary" icon="mic" data-heard-start={choice} onClick={() => onStart(choice)}>
          {choice === "phone" ? "켜기" : "켜기 — 기기 칸"}
        </Button>
      </div>
    </section>
  );
}

function TodayTalks({ talks, now }: { talks: GlanceTalk[] | null; now: number }) {
  return (
    <section className="hsec hband" aria-label="오늘 대화" data-block="today-talks">
      <h2 className="hsec__label hband__head">오늘 대화</h2>
      {talks === null ? (
        <Skeleton lines={2} height={40} label="오늘 대화 불러오는 중" />
      ) : talks.length ? (
        <ul className="hsec__rows">
          {talks.map((t) => (
            <li key={t.id}>
              <a className="hr tkl" href={talkHash(t.id)} data-talk={t.id}>
                <span className="tkl__when">
                  <b className="num">{talkWhen(t, now)}</b>
                </span>
                <span className="tkl__text">{talkLine(t)}</span>
                <Icon name="chevronRight" size={18} className="tkl__go" />
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="hsec__note">오늘 들은 대화가 아직 없어요. 듣기를 켜면 대화가 끝날 때마다 여기에 쌓여요.</p>
      )}
    </section>
  );
}

export function HeardHomeBody(p: HeardHomeBodyProps) {
  return (
    <div className="sp tkl-page hh" data-listening={p.listening ? "1" : "0"}>
      <div className="home__col">
        <MeetingAsks s={p.s} busy={p.busy} act={p.act} />
        {p.listening ? (
          <>
            <RunsBand s={p.s} now={p.now} undoBusy={p.undoBusy} cmd={p.cmd} />
            <LiveNow s={p.s} now={p.now} phoneSlot={p.phoneSlot} />
          </>
        ) : (
          <>
            <StartPanel choice={p.choice} onChoose={p.onChoose} onStart={p.onStart} />
            <RunsBand s={p.s} now={p.now} undoBusy={p.undoBusy} cmd={p.cmd} />
          </>
        )}
        <MeetingEnds s={p.s} busy={p.busy} act={p.act} />
        {!p.listening && <TodayTalks talks={p.s.talks} now={p.now} />}
        <p className="tkl-more">
          <a className="tkl-more__btn" href={TALKS_HASH}>
            지난 대화 모두
          </a>
        </p>
        <nav className="home__foot tkl-foot" aria-label="들은 것의 다른 칸">
          {TALK_FOOT_LINKS.map((x) => (
            <a key={x.hash} href={x.hash}>
              {x.label}
            </a>
          ))}
        </nav>
      </div>
    </div>
  );
}

const CHOICE_KEY = "otto.heard.mic";
const readChoice = (): MicChoice => {
  try {
    const v = typeof localStorage === "undefined" ? null : localStorage.getItem(CHOICE_KEY);
    return v === "phone" || v === "external" || v === "glasses" ? v : "glasses";
  } catch {
    return "glasses";
  }
};
const saveChoice = (c: MicChoice) => {
  try {
    localStorage.setItem(CHOICE_KEY, c);
  } catch {
    /* 사생활 보호 창 — 기억만 안 됨 */
  }
};

/** 켜기: 폰은 이 기기 마이크를 켜고, 안경·바깥 마이크는 웹에서 켤 길이 없어 기기 칸(연결·연결 번호 허용)으로 */
export function startMic(c: MicChoice, o: { phone: () => void; go: (hash: string) => void }): void {
  if (c === "phone") o.phone();
  else o.go(`${HEARD_HASH}/device`);
}

/** 들은 것 첫 화면(훅) — HeardScreen 이 #/heard 에서 그린다. talkKey 가 바뀌면(대화 정리 이벤트) 오늘 대화를 다시 읽는다 */
export function HeardHome({ now, g2, talkKey, onError }: { now: number; g2: Today["g2"] | undefined; talkKey: number; onError: (e: unknown) => void }) {
  const [s, dispatch] = useReducer(heardReduce, undefined, initialHeard);
  const [choice, setChoice] = useState<MicChoice>(readChoice);
  const [busy, setBusy] = useState<string | null>(null);
  const [undoBusy, setUndoBusy] = useState<number | null>(null);
  const [tick, setTick] = useState(now);
  const pm = usePhoneMic().kind;
  const phoneOn = pm === "on" || pm === "busy" || pm === "starting";
  // TabScreen 은 그릴 때마다 onError 를 새로 넘긴다(NOTES 함정) — ref 로 감싼다
  const errRef = useRef(onError);
  errRef.current = onError;
  const err = useCallback((e: unknown) => errRef.current(e), []);

  useEffect(() => openLiveFeed(dispatch), []);
  useEffect(() => onCore((e) => dispatch({ t: "core", e })), []);
  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    void commandsApi
      .recent(30)
      .then((r) => dispatch({ t: "runs", runs: r.runs }))
      .catch(() => {});
    void heardApi
      .meetings()
      .then((r) => dispatch({ t: "meetings", meetings: r.meetings, now: Date.now() }))
      .catch(() => {});
  }, []);
  const day = kstToday(now);
  useEffect(() => {
    let live = true;
    heardApi
      .todayTalks(day)
      .then((r) => live && dispatch({ t: "talks", talks: Array.isArray(r.talks) ? r.talks : [] }))
      .catch((e: unknown) => {
        if (!live) return;
        dispatch({ t: "talks", talks: [] });
        err(e);
      });
    return () => {
      live = false;
    };
  }, [day, talkKey, err]);

  const act = useMemo(() => heardActions(heardApi, { dispatch, onError: err, busy: setBusy }), [err]);
  const cmd = useMemo(() => commandActions(commandsApi, { onRun: (run) => dispatch({ t: "run", run }), onError: err, busy: setUndoBusy }), [err]);
  const at = Math.max(now, tick);
  const listening = isListening(s.live, g2, phoneOn, at);
  return (
    <HeardHomeBody
      s={s}
      listening={listening}
      now={at}
      choice={choice}
      busy={busy}
      undoBusy={undoBusy}
      act={act}
      cmd={cmd}
      onChoose={(c) => {
        setChoice(c);
        saveChoice(c);
      }}
      onStart={(c) => startMic(c, { phone: () => void phoneMic.start(), go: (h) => void (location.hash = h) })}
      phoneSlot={phoneOn ? <PhoneMicButton live /> : null}
    />
  );
}
