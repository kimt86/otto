import { localHm } from "@otto/shared/tz";
// 듣는 중 — docs/design.md §5.5. 화면 전체 종이 판(Stage tone="paper" — 테마를 따른다, O-25). 자막이 주인공이다.
//   가장 새 문장이 판 아래 1/3 에 명조 28/40, 앞 문장은 위로 밀리며 ink-2 → ink-3 → 사라진다. 번역은 원문 아래 caption, 화자는 줄 앞 label.
//   위: 왼쪽 숨쉬는 인주 점 + 경과 시간(명조, 같은 줄) · 그 아래 출처 caption, 오른쪽 「접기」 「그만 듣기」. 그 아래 회의록 권함 한 줄(자막을 가리지 않는다).
//   자막 아래 「지금 돕는 말」 칸(2026-12-15 사용자 「안경 화면처럼 실시간 자막 영역·힌트 영역·답 힌트」 — 모모 g2-live-view 의 「영어 답 표현」·「힌트」·「지금 상황」을 판으로):
//     영어 답 표현(들은 영어 물음 + 쉬운 답 틀 2~3, core g2/reply-phrases.ts) · 힌트(안경에 띄운 가장 새 카드 또는 차례를 기다리는 카드 + 지금 상황·노래).
//     3분(상황 6분)이 지나면 접힌다 — 조용할 때 빈 칸이 남지 않는다(O-59). 칸이 없으면 자막이 그 자리를 다 쓴다.
//   폰: 아래 곁 지면(side-leaf.tsx) 「요점 · 회의록/대화 요약 · 단신 · 안경」. 판을 아래로 당기면 접힌다(「접기」와 같은 일).
//   넓은 화면: 자막 본문 단(자막 + 돕는 말 두 칸 나란히) + 오른쪽 여백 단(요점·회의록/대화 요약·단신·안경을 다 편다).
import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { createDrag, Stage, WordLink } from "../design/index.ts";
import { dueText, hasCues, hintLabel, isForeign, isTurn, liveCues, type LiveCaption, type LiveCues, type LiveDevice } from "../g2-live.ts";
import { micElapsed } from "../phone-mic.ts";
import type { MeetingAsk } from "./heard-home-model.ts";
import { SideColumn, SideLeaf, type SideLeafProps } from "./side-leaf.tsx";
import { t as tr, useT } from "../i18n.ts";

/** 판에 남기는 문장 수(그 위는 흐려져 사라진다) */
export const STAGE_LINES = 6;

export interface StageLine {
  key: string;
  c: LiveCaption;
  /** 0 = 가장 새 문장 */
  age: number;
  interim: boolean;
  /** 화자가 바뀐 첫 줄 */
  turn: boolean;
}

/** 확정 문장 끝 몇 개 + 말하는 중 문장 → 판의 줄(순수) */
export function stageLines(d: (Pick<LiveDevice, "captions" | "interim"> & Partial<Pick<LiveDevice, "interimKo">>) | null, max = STAGE_LINES): StageLine[] {
  if (!d) return [];
  // 말하는 중 문장의 번역(안경 번역 켬)도 그 줄 아래에 붙인다
  const interim = d.interim && d.interim.text.trim() ? (d.interimKo && d.interimKo.id === d.interim.id && !d.interim.ko ? { ...d.interim, ko: d.interimKo.ko } : d.interim) : null;
  const finals = d.captions.slice(-(interim ? max - 1 : max));
  const all = interim ? [...finals, interim] : finals;
  const before = d.captions[d.captions.length - finals.length - 1];
  return all.map((c, i) => ({
    key: `${c.id}:${c.at}${c === interim ? ":i" : ""}`,
    c,
    age: all.length - 1 - i,
    interim: c === interim,
    turn: isTurn(i === 0 ? before : all[i - 1], c),
  }));
}

export interface LiveStageProps extends SideLeafProps {
  /** 경과의 시작(대화 시작·폰 마이크 켠 때). 없으면 시각을 그리지 않는다 */
  since: number | null;
  now: number;
  /** 듣는 기기 낱말(「안경」·「폰」) + 한 줄 상태(배터리 등) */
  source: string;
  asks: MeetingAsk[];
  busy: string | null;
  wide: boolean;
  /** 그만 듣기 뒤 판이 접히는 중(자막이 아래로 접힌다) */
  closing?: boolean;
  /** 아직 듣는 중이 아님(주소로 열었는데 소리가 없다) */
  waiting?: boolean;
  /** 그만 듣기를 눌렀는데 여기서 끌 수 없는 기기 */
  stopNote?: string | null;
  onFold: () => void;
  onStop: () => void;
  onAcceptMeeting: (groupId: number) => void;
  onDismissMeeting: (groupId: number) => void;
}

function MeetingLine({ asks, busy, onAccept, onDismiss }: { asks: MeetingAsk[]; busy: string | null; onAccept: (id: number) => void; onDismiss: (id: number) => void }) {
  const m = asks[asks.length - 1];
  useT();
  if (!m) return null;
  if (m.accepted)
    return (
      <p className="heard-stage__ask t-caption" data-meeting={m.groupId}>
        <span className="heard-stage__askdot" aria-hidden="true" />
        {tr("heard.meetingWriting")}
      </p>
    );
  return (
    <p className="heard-stage__ask t-caption" data-meeting={m.groupId}>
      <span>
        {tr("heard.meetingLike")}
        {m.minutes ? tr("heard.meetingMinutes", { n: m.minutes }) : ""}
        {m.speakers ? tr("heard.meetingSpeakers", { n: m.speakers }) : ""}
      </span>
      <span className="heard-stage__askacts">
        <span aria-hidden="true">—</span>
        <WordLink label={tr("heard.meetingWrite")} seal disabled={busy !== null} onClick={() => onAccept(m.groupId)} />
        <WordLink label={tr("heard.noThanks")} disabled={busy !== null} onClick={() => onDismiss(m.groupId)} />
      </span>
    </p>
  );
}

/** 자막 판(상태 없음) */
export function Captions({ lines, waiting }: { lines: StageLine[]; waiting?: boolean | undefined }) {
  useT();
  if (!lines.length)
    return (
      <div className="heard-stage__captions heard-stage__captions--empty">
        <p className="heard-stage__wait">{waiting ? tr("heard.captionsWaiting") : tr("heard.captionsListening")}</p>
      </div>
    );
  return (
    <div className="heard-stage__captions" aria-live="polite" data-block="captions">
      <ol className="heard-stage__lines">
        {lines.map((l) => (
          <li key={l.key} className={`heard-cap${l.interim ? " heard-cap--interim" : ""}`} data-age={Math.min(l.age, 4)} data-caption={l.interim ? "interim" : l.c.id}>
            {l.turn && l.c.speaker && <span className="t-label heard-cap__who">{tr("heard.speaker", { n: l.c.speaker })}</span>}
            <span className="heard-cap__text">
              {l.c.text}
              {l.interim && <i className="heard-cap__caret" aria-hidden="true" />}
            </span>
            {l.c.ko && isForeign(l.c) && <span className="t-caption heard-cap__ko">{l.c.ko}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 자막 아래 「지금 돕는 말」 칸: 영어 답 표현 · 힌트(상황·노래). 아무것도 없으면 그리지 않는다 */
export function CuesZone({ cues, wide }: { cues: LiveCues; wide?: boolean | undefined }) {
  useT();
  if (!hasCues(cues)) return null;
  const r = cues.reply;
  const h = cues.hint;
  const side = !!(h || cues.situation || cues.song);
  return (
    <div className={`heard-cues${r && side ? " heard-cues--two" : ""}`} data-block="cues" role="region" aria-label={tr("heard.zonesLabel")}>
      {r && (
        <section className="heard-cue heard-cue--reply" data-zone="reply" aria-label={tr("heard.zoneReply")}>
          <h2 className="t-label heard-cue__head">{tr("heard.zoneReply")}</h2>
          {/* 폰은 물음(영어)이 바로 위 자막에 있으니 뜻만 — 넓은 화면은 둘 다 */}
          {(wide || !r.questionKo) && (
            <p className="heard-cue__q" lang="en" aria-label={tr("heard.zoneReplyQ")}>
              {r.question}
            </p>
          )}
          {r.questionKo && <p className="t-caption heard-cue__qko">{r.questionKo}</p>}
          <ol className="heard-cue__phrases">
            {r.phrases.map((x, i) => (
              <li key={i} className="heard-cue__phrase" data-phrase={i}>
                <span className="heard-cue__en" lang="en">
                  {x.en}
                </span>
                {x.ko && <span className="t-caption heard-cue__ko">{x.ko}</span>}
                {wide && x.example && (
                  <q className="t-caption heard-cue__ex" lang="en">
                    {x.example}
                  </q>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      {side && (
        <section className="heard-cue heard-cue--hint" data-zone="hint" aria-label={tr("heard.zoneHint")}>
          <h2 className="t-label heard-cue__head">{h ? `${tr("heard.zoneHint")} · ${hintLabel(h)}` : tr("heard.zoneSituation")}</h2>
          {h && (
            <p className={`heard-cue__title${h.waiting ? " is-waiting" : ""}`} data-hint-title="">
              {h.title}
            </p>
          )}
          {h && (
            <p className="t-caption heard-cue__meta">
              {[localHm(Date.parse(h.saidAt)), dueText(h), h.waiting ? tr("heard.hintWaiting") : ""].filter(Boolean).join(" · ")}
            </p>
          )}
          {cues.situation && (
            <p className="t-caption heard-cue__sit" data-zone="situation">
              {h ? `${tr("heard.zoneSituation")} · ` : ""}
              {cues.situation}
            </p>
          )}
          {cues.song && (
            <p className="t-caption heard-cue__song" data-zone="song">
              ♪ {cues.song}
            </p>
          )}
        </section>
      )}
    </div>
  );
}

/** 상태 없는 판(시험이 그대로 그린다) */
type DragHandlers = Pick<ReturnType<typeof createDrag>, "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel">;

export function LiveStageBody(p: LiveStageProps & { pull?: number; drag?: DragHandlers }) {
  const lines = stageLines(p.device);
  const cues = liveCues(p.device, p.now);
  const elapsed = p.since !== null ? micElapsed(Math.max(0, p.now - p.since)) : null;
  useT();
  return (
    <Stage tone="paper" className={`heard-stage${p.wide ? " heard-stage--wide" : ""}${p.closing ? " heard-stage--closing" : ""}`} label={tr("heard.listening")}>
      <div className="heard-stage__main" style={p.pull ? ({ "--pull": `${p.pull}px` } as CSSProperties) : undefined} data-pulled={p.pull ? "" : undefined} {...(p.drag ?? {})}>
        <header className="heard-stage__top">
          <div className="heard-stage__clock" role="status" aria-label={elapsed ? tr("heard.listeningFor", { elapsed }) : tr("heard.listening")}>
            <span className="heard-stage__dot" aria-hidden="true" />
            <span className="heard-stage__time">{elapsed ?? tr("heard.listening")}</span>
            {p.since !== null && <span className="t-caption heard-stage__since">{tr("heard.sinceAt", { time: localHm(p.since) })}</span>}
            {p.source && <span className="t-caption heard-stage__source">{p.source}</span>}
          </div>
          <div className="heard-stage__acts">
            <WordLink label={tr("heard.fold")} onClick={p.onFold} />
            <WordLink label={tr("heard.stopListening")} onClick={p.onStop} />
          </div>
        </header>
        <div className="heard-stage__flow" data-cues={hasCues(cues) ? "" : undefined}>
          <MeetingLine asks={p.asks} busy={p.busy} onAccept={p.onAcceptMeeting} onDismiss={p.onDismissMeeting} />
          {p.stopNote && <p className="t-caption heard-stage__note">{p.stopNote}</p>}
          <Captions lines={lines} waiting={p.waiting} />
          <CuesZone cues={cues} wide={p.wide} />
        </div>
      </div>
      {p.wide ? <SideColumn device={p.device} runs={p.runs} undoBusy={p.undoBusy} onUndo={p.onUndo} /> : <SideLeaf device={p.device} runs={p.runs} undoBusy={p.undoBusy} onUndo={p.onUndo} />}
    </Stage>
  );
}

/** 판(훅): 1초마다 시각을 새로, 판을 아래로 당기면 접는다. 판이 떠 있는 동안 뒤 화면은 스크롤하지 않는다 */
export function LiveStage(p: Omit<LiveStageProps, "now"> & { now: number }) {
  const [now, setNow] = useState(p.now);
  const [pull, setPull] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.stage = "open";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") p.onFold();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      delete root.dataset.stage;
      window.removeEventListener("keydown", onKey);
    };
  }, [p.onFold]);
  const drag = createDrag({
    axis: "y",
    canStart: ({ dy }) => dy > 0 && !p.wide,
    onMove: ({ dy }) => setPull(Math.max(0, dy * 0.6)),
    onEnd: ({ dy, velocity }) => {
      setPull(0);
      if (dy > 140 || velocity > 700) p.onFold();
    },
  });
  if (typeof document === "undefined") return null;
  // 틀(.shell-main)의 쌓임 맥락에 갇히지 않게 body 아래로 — 데스크·목차 단 위를 덮는다
  return createPortal(
    <div className="heard-stage-layer">
      <LiveStageBody {...p} now={Math.max(now, p.now)} pull={pull} drag={drag} />
    </div>,
    document.body,
  );
}
