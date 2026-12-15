// 들은 것 하루 지면(O-59 — 시안 ① 「하루 지면」 + ⑤ 건진 것 + ④ 출처 답 + ② 주간 막대). 상태 없는 몸만 둔다 — 훅은 heard.tsx HeardHome.
//   위에서 아래: 조용한 상태 줄(평소 한 줄, 사람이 할 일이 있을 때만 인주 둘째 줄 — 허용 기다림·회의록 권함·마이크 확인 필요)
//   → 찾기·묻기 칸(오늘·이번 주·30일) → 제호(겹괘선 · 날짜 · 사실 한 줄) → 머리기사 「방금」 → 줄 목록(여백 시각·길이 · 명조 제목 · 회색 한 줄 요약,
//   말 명령 단신 + 되돌리기, 짧은 조각·버린 소리 한 줄 접기) → 「오늘 고를 것」(하루 상한 3 · 넣기·나중에·버리기 · 영수증 + 되돌리기) → 「지난 날 · 마이크 · 듣기 설정」.
//   검정 = 들은 말, 회색 = OTTO 가 정리한 말(줄 요약·머리기사 요약은 회색 명조).
//   마이크 목록·고르기·허용·연결하기는 상태 줄을 누르면 열리는 「마이크」 시트(mic-sheet.tsx)로 옮겼다(빠진 기능 0 — docs/decisions.md O-59 표).
import { localDay, localHm, wallClock } from "@otto/shared/tz";
import { useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import type { GlanceTalk } from "../api.ts";
import type { Candidate } from "../candidates/candidates-api.ts";
import { Icon, Lead, Receipt, WordLink, WordLinks } from "../design/index.ts";
import { HEARD_PICKS_HASH, HEARD_WEEK_HASH, heardAskHash, talkDayHash, talkHash } from "../nav.ts";
import { span } from "../talk-lines.ts";
import { t as tr, useT } from "../i18n.ts";
import { canUndo, receiptText, type CommandRunView } from "./commands.tsx";
import type { MeetingAsk } from "./heard-home-model.ts";
import type { AskScope, Picks, TalkSource } from "./heard-api.ts";
import type { MicView } from "./mics.tsx";
import { dueText, hintLabel, isForeign, type LiveCues } from "../g2-live.ts";
import type { StageLine } from "./live-stage.tsx";
import "./paper.css";

const hm = (iso: string) => localHm(Date.parse(iso));
const minsOf = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 60_000));

/** 마이크 갈래 낱말: Omi 는 「Omi」(O-59 — 지금까지 「바깥 마이크」로 보였다) */
export function sourceWord(s: TalkSource | undefined | null): string {
  if (s === "omi") return "Omi";
  if (s === "glasses") return tr("heard.micGlasses");
  if (s === "phone") return tr("heard.browser");
  if (s === "external") return tr("heard.micExternal");
  return "";
}

/** 길이 낱말 「42분」·「2시간 34분」 */
export function minutesText(m: number): string {
  return m < 60 ? tr("heard.mins", { n: m }) : m % 60 ? tr("heard.hoursMins", { h: Math.floor(m / 60), m: m % 60 }) : tr("heard.hours", { h: m / 60 });
}

// ───────── 지금 칸(듣는 중) ─────────

/** 마지막 말이 이만큼 안이면 「말이 흐르는 중」 — 자막 몇 줄·요점을 펴고, 넘으면 한 줄로 줄인다 */
export const NOW_TALK_MS = 60_000;
/** 지금 칸에 남기는 자막 줄 수(늘 이만큼 자리를 잡아 자막마다 지면이 들썩이지 않는다) */
export const NOW_LINES = 3;
/** 지금 칸에 보이는 요점 줄 수(마지막 것부터) */
export const NOW_POINTS = 3;

/** 듣는 중 지면 맨 위 「지금」 칸 자료(heard.tsx 가 실시간 자료에서 만든다) */
export interface NowLive {
  /** 마지막 자막 줄(stageLines(d, NOW_LINES) — 말하는 중 문장 포함) */
  lines: StageLine[];
  /** 지금 대화의 요점(recap) */
  points: string[];
  /** 지금 돕는 말(영어 답 표현·힌트·상황 — liveCues). 오래되면 비어 칸을 그리지 않는다 */
  cues?: LiveCues | null;
  /** 마지막 말 시각(ms) — 자막이 없으면 오늘 마지막 대화가 끝난 때, 그것도 없으면 null */
  lastAt: number | null;
  /** 판(전체 화면 자막) 열기 */
  onOpen: () => void;
}

/** 말이 흐르는 중(talking) · 조용함(quiet) · 아직 말 없음(none) — 순수 */
export function nowMode(live: Pick<NowLive, "lines" | "lastAt">, now: number): "talking" | "quiet" | "none" {
  if (live.lines.some((l) => l.interim)) return "talking";
  if (live.lastAt === null) return "none";
  return now - live.lastAt < NOW_TALK_MS ? "talking" : "quiet";
}

/** 「마지막 말 12분 전」 */
export function lastSaidText(lastAt: number, now: number): string {
  const m = Math.floor(Math.max(0, now - lastAt) / 60_000);
  if (m < 1) return tr("heard.nowLastJust");
  if (m < 60) return tr("heard.nowLastMins", { n: m });
  return tr("heard.nowLastHours", { n: Math.floor(m / 60) });
}

/** 지금 칸에 보이는 영어 답 틀 수(나머지는 판에서) */
export const NOW_PHRASES = 2;

/** 말이 흐를 때의 몸: 자막 끝 몇 줄(가장 새 줄을 진하게) + 영어 답 표현·힌트(있을 때만) + 요점. 누르면 판을 연다 */
export function NowLines({ live }: { live: NowLive }) {
  useT();
  const lines = live.lines.slice(-NOW_LINES);
  const points = live.points.slice(-NOW_POINTS);
  const reply = live.cues?.reply ?? null;
  const hint = live.cues?.hint ?? null;
  const situation = live.cues?.situation ?? null;
  return (
    // 누르면 판 — 키보드는 같은 줄 「크게 보기」 낱말로 간다
    <div className="hp-now" data-block="now" onClick={live.onOpen}>
      <ol className="hp-now__lines" aria-live="polite" data-block="now-captions">
        {lines.map((l, i) => (
          <li key={l.key} className={`hp-now__line${l.age === 0 ? " is-last" : ""}${l.interim ? " is-interim" : ""}`} data-caption={l.interim ? "interim" : l.c.id}>
            {(l.turn || i === 0) && l.c.speaker && <span className="t-label hp-now__who">{tr("heard.speaker", { n: l.c.speaker })}</span>}
            <span className="hp-now__text">
              {l.c.text}
              {l.c.ko && isForeign(l.c) && <span className="hp-now__ko"> — {l.c.ko}</span>}
            </span>
          </li>
        ))}
      </ol>
      {reply && (
        <div className="hp-now__cue hp-now__cue--reply" data-zone="reply">
          <span className="t-label">{tr("heard.zoneReply")}</span>
          <div className="hp-now__cuebody">
            {/* 물음(영어)은 바로 위 자막에 있으니 뜻만(뜻이 없을 때만 물음) */}
            <p className="hp-now__q" {...(reply.questionKo ? {} : { lang: "en" })}>
              {reply.questionKo || reply.question}
            </p>
            <ol className="hp-now__phrases">
              {reply.phrases.slice(0, NOW_PHRASES).map((x, i) => (
                <li key={i}>
                  <b lang="en">{x.en}</b>
                  {x.ko && <span className="hp-now__ko"> {x.ko}</span>}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
      {(hint || situation) && (
        <div className="hp-now__cue" data-zone="hint">
          <span className="t-label">{hint ? tr("heard.zoneHint") : tr("heard.zoneSituation")}</span>
          <p className="hp-now__cuebody hp-now__hint">
            {hint && (
              <>
                <b>{hint.title}</b>
                <span className="hp-now__ko"> · {[hintLabel(hint), dueText(hint), hint.waiting ? tr("heard.hintWaiting") : ""].filter(Boolean).join(" · ")}</span>
              </>
            )}
            {situation && <span className="hp-now__sit">{hint ? ` · ${situation}` : situation}</span>}
          </p>
        </div>
      )}
      {points.length > 0 && (
        <div className="hp-now__points" data-block="now-points">
          <span className="t-label">{tr("heard.leafPoints")}</span>
          <ol>
            {points.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

// ───────── 상태 줄 ─────────

export interface StatusLineProps {
  now: number;
  state: "listening" | "starting" | "idle";
  /** 듣는(또는 고른) 마이크 이름 — 「Omi」 */
  src: string;
  /** 듣기 시작(대화 시작·폰 마이크 켠 때) */
  since: number | null;
  /** 듣는 중이면 마지막 자막 */
  last: string;
  /** 쉬는 중 안내 한 줄(mics.tsx micGuide) */
  guide: string;
  /** 판을 접은 채 듣는 중 → 「펴기」 */
  folded: boolean;
  pending: MicView[];
  /** 판을 접었을 때도 회의록 권함(O-59) */
  asks: MeetingAsk[];
  busy?: string | null;
  /** 폰 마이크 쪽지(대체·오류·꺼진 까닭) */
  note?: ReactNode;
  onMics: () => void;
  onListen: () => void;
  onApprove: (m: MicView) => void;
  onAcceptMeeting: (groupId: number) => void;
  onDismissMeeting: (groupId: number) => void;
  /** 듣는 중이면 「지금」 칸 자료 — 있으면 둘째 줄(마지막 문장) 대신 자막 몇 줄·요점(조용하면 한 줄), 누르면 판 */
  live?: NowLive | null;
}

/** 조용한 상태 줄: 「● 듣는 중 · Omi  17:58부터 7분 — 펴기」. 사람이 할 일이 있을 때만 인주 둘째 줄 */
export function StatusLine(p: StatusLineProps) {
  useT();
  const live = p.state === "listening" ? (p.live ?? null) : null;
  const mode = live ? nowMode(live, p.now) : null;
  const what = mode === "quiet" ? tr("heard.nowQuiet") : p.state === "listening" ? tr("heard.listening") : p.state === "starting" ? tr("heard.starting") : tr("heard.resting");
  const since = p.state === "listening" && p.since !== null && mode !== "quiet" && mode !== "none" ? tr("heard.sinceFor", { time: localHm(p.since), took: minutesText(Math.max(0, Math.round((p.now - p.since) / 60_000))) }) : "";
  // 조용하면 「조용함 · 마지막 말 12분 전 · Omi」, 아직 말이 없으면 「듣는 중 · 아직 말 없음 · Omi」
  const quiet = mode === "quiet" && live?.lastAt != null ? lastSaidText(live.lastAt, p.now) : mode === "none" ? tr("heard.nowNoSpeech") : "";
  const ask = p.asks[p.asks.length - 1];
  return (
    <section className="hp-status" data-block="status" data-state={p.state} data-now={mode ?? undefined} aria-label={live ? tr("heard.nowLabel") : tr("heard.statusLabel")}>
      <div className="hp-status__row">
        {live ? (
          <button type="button" className="hp-status__main" onClick={live.onOpen} aria-label={tr("heard.nowOpen")} data-open="stage">
            <span className={`hp-status__dot hp-status__dot--${mode === "talking" ? "listening" : "quiet"}`} aria-hidden="true" />
            <span className="hp-status__what">{what}</span>
            {quiet && <span className="hp-status__src">· {quiet}</span>}
            {p.src && <span className="hp-status__src">· {p.src}</span>}
            {since && <span className="hp-status__since">{since}</span>}
          </button>
        ) : (
          <button type="button" className="hp-status__main" onClick={p.onMics} aria-label={tr("heard.openMics")} data-open="mics">
            <span className={`hp-status__dot hp-status__dot--${p.state}`} aria-hidden="true" />
            <span className="hp-status__what">{what}</span>
            {p.src && <span className="hp-status__src">· {p.src}</span>}
            {since && <span className="hp-status__since">{since}</span>}
          </button>
        )}
        <span className="hp-status__end">
          {live ? (
            <WordLink label={tr("heard.nowBig")} onClick={live.onOpen} />
          ) : p.state === "listening" ? (
            p.folded && <WordLink label={tr("heard.unfold")} onClick={p.onListen} />
          ) : (
            <WordLink label={p.state === "starting" ? tr("heard.starting") : tr("heard.listen")} seal disabled={p.state === "starting"} onClick={p.onListen} />
          )}
        </span>
      </div>
      {live ? (
        mode === "talking" && <NowLines live={live} />
      ) : p.state === "listening" ? (
        <p className="hp-status__said">{p.last ? `「${p.last}」` : tr("heard.listeningNow")}</p>
      ) : (
        p.guide && <p className="hp-status__guide">{p.guide}</p>
      )}
      {p.pending.map((m) => (
        <p key={m.id} className="hp-status__warn" data-pending={m.id}>
          <span>{tr("heard.pendingLine", { name: m.name, code: m.code ?? "—" })}</span>
          <WordLink label={tr("heard.approve")} seal disabled={p.busy === m.id} onClick={() => p.onApprove(m)} ariaLabel={tr("heard.approveName", { name: m.name })} />
        </p>
      ))}
      {ask &&
        (ask.accepted ? (
          <p className="hp-status__warn hp-status__warn--quiet" data-meeting={ask.groupId}>
            <span>{tr("heard.meetingWriting")}</span>
          </p>
        ) : (
          <p className="hp-status__warn" data-meeting={ask.groupId}>
            <span>
              {tr("heard.meetingLike")}
              {ask.minutes ? tr("heard.meetingMinutes", { n: ask.minutes }) : ""}
              {ask.speakers ? tr("heard.meetingSpeakers", { n: ask.speakers }) : ""}
            </span>
            <WordLink label={tr("heard.meetingWrite")} seal disabled={!!p.busy} onClick={() => p.onAcceptMeeting(ask.groupId)} />
            <WordLink label={tr("heard.noThanks")} disabled={!!p.busy} onClick={() => p.onDismissMeeting(ask.groupId)} />
          </p>
        ))}
      {p.note}
    </section>
  );
}

// ───────── 찾기·묻기 칸 ─────────

export const ASK_SCOPES: { id: AskScope; label: () => string }[] = [
  { id: "today", label: () => tr("heard.scopeToday") },
  { id: "week", label: () => tr("heard.scopeWeek") },
  { id: "30d", label: () => tr("heard.scope30d") },
];

/** 들은 것에서 찾기·묻기: 넣으면 #/heard/ask?q=&scope= (글자 그대로 찾은 곳 먼저, 그 아래 OTTO 답) */
export function AskField({ initial = "", scope: scope0 = "today", go }: { initial?: string; scope?: AskScope; go?: ((hash: string) => void) | undefined }) {
  useT();
  const [q, setQ] = useState(initial);
  const [scope, setScope] = useState<AskScope>(scope0);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = q.trim();
    if (!v) return;
    const h = heardAskHash(v, scope);
    if (go) go(h);
    else location.hash = h;
  };
  return (
    <form className="hp-ask" role="search" onSubmit={submit} data-block="ask">
      <Icon name="search" size={16} />
      <input
        className="hp-ask__input"
        type="search"
        value={q}
        placeholder={tr("heard.askPlaceholder")}
        aria-label={tr("heard.askPlaceholder")}
        onChange={(e) => setQ(e.target.value)}
        maxLength={200}
      />
      <span className="hp-ask__scope" role="group" aria-label={tr("heard.scopeLabel")}>
        {ASK_SCOPES.map((s, i) => (
          <span key={s.id}>
            {i > 0 && <span aria-hidden="true"> · </span>}
            <button type="button" className={`hp-ask__scopeword${scope === s.id ? " is-on" : ""}`} aria-pressed={scope === s.id} onClick={() => setScope(s.id)}>
              {s.label()}
            </button>
          </span>
        ))}
      </span>
    </form>
  );
}

// ───────── 제호 ─────────

/** 사실 한 줄: 「08:12부터 대화 7 · 2시간 34분 · 회의 2 · 오토야 2 · 고를 것 3」(AI 요약 아님) */
export function factsLine(talks: readonly GlanceTalk[], runs: number, picks: number): ReactNode[] {
  if (!talks.length) return [];
  const first = [...talks].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1))[0]!;
  const total = talks.reduce((n, t) => n + minsOf(t.startedAt, t.endedAt), 0);
  const meetings = talks.filter((t) => t.kind === "meeting").length;
  const out: ReactNode[] = [
    <span key="f">
      {tr("heard.factFrom", { time: hm(first.startedAt) })} <b>{tr("heard.talksN", { n: talks.length })}</b>
    </span>,
  ];
  if (total > 0) out.push(<span key="m">{minutesText(total)}</span>);
  if (meetings) out.push(<span key="mt">{tr("heard.factMeetings", { n: meetings })}</span>);
  if (runs) out.push(<span key="r">{tr("heard.factCommands", { n: runs })}</span>);
  if (picks) out.push(<span key="p">{tr("heard.factPicks", { n: picks })}</span>);
  return out;
}

export function Folio({ date, facts, past }: { date: string; facts: ReactNode[]; past?: boolean | undefined }) {
  useT();
  const d = wallClock(Date.parse(`${date}T03:00:00Z`));
  return (
    <header className="hp-folio" data-block="folio">
      <div className="hp-folio__top">
        <span className="t-label">{past ? tr("heard.pastDay") : tr("heard.title")}</span>
      </div>
      <div className="hp-folio__rules" aria-hidden="true" />
      <h1 className="hp-folio__date">
        {tr("heard.folioDate", { mon: tr("heard.months").split(" ")[d.getUTCMonth()] ?? "", d: d.getUTCDate() })}
        <small>{tr("heard.weekdaysLong").split(" ")[d.getUTCDay()] ?? ""}</small>
      </h1>
      {facts.length > 0 && (
        <p className="hp-folio__facts">
          {facts.flatMap((x, i) => (i ? [<span key={`s${i}`} aria-hidden="true"> · </span>, x] : [x]))}
        </p>
      )}
    </header>
  );
}

// ───────── 줄 목록 ─────────

/** 대화 줄 꼬리표: 프로젝트 · 「약속 1」 · 「회의록」 */
export interface TalkTags {
  project?: string | null;
  candidates?: number;
  minutes?: boolean;
}

/** 요점이 아직 없는 대화의 상태 낱말(해요체). 요점이 있으면 null */
export function talkStatus(t: Pick<GlanceTalk, "state" | "summary" | "summaryState" | "segments">): string | null {
  if (t.summary) return null;
  if (t.state === "live") return tr("heard.statusLive");
  if (t.state === "settling" || t.summaryState === "pending" || t.summaryState === "none") return tr("heard.statusSettling");
  if (t.summaryState === "short") return tr("heard.statusShort", { n: t.segments });
  if (t.summaryState === "retry") return tr("heard.statusRetry");
  return tr("heard.statusFailed");
}

/** 접는 조각: 짧은 대화·잡음(줄 목록 맨 아래 「종일」 한 줄로) */
export const isFoldedTalk = (t: Pick<GlanceTalk, "summaryState" | "kind">): boolean => t.summaryState === "short" || t.kind === "noise";

/** 대화 줄: 왼쪽 여백 시각·길이, 명조 제목(+ 꼬리표), 회색 한 줄 요약 */
export function TalkRow({ t, tags = {}, index = 0 }: { t: GlanceTalk; tags?: TalkTags | undefined; index?: number }) {
  useT();
  const title = t.title?.trim() || null;
  const status = talkStatus(t);
  const head = title ?? t.summary ?? (t.first?.trim() ? `「${t.first.trim()}」` : tr("heard.talk"));
  const sum = title ? (t.summary ?? status) : status;
  const tagWords: { text: string; seal?: boolean }[] = [
    ...(tags.candidates ? [{ text: tr("heard.candidatesN", { n: tags.candidates }), seal: true }] : []),
    ...(tags.minutes ? [{ text: tr("heard.notesMeeting") }] : []),
    ...(tags.project ? [{ text: tags.project }] : []),
  ];
  return (
    <li className={`hp-row${!title && !t.summary ? " hp-row--pending" : ""}`} data-talk={t.id} style={{ "--i": index } as CSSProperties}>
      <span className="hp-row__time">
        {hm(t.startedAt)}
        <small>{span(t.startedAt, t.endedAt)}</small>
      </span>
      <a className="hp-row__main" href={talkHash(t.id)}>
        <span className="hp-row__title">
          <span className="hp-row__head">{head}</span>
          {tagWords.map((w, i) => (
            <span key={i} className={`hp-row__tag${w.seal ? " hp-row__tag--seal" : ""}`}>
              {w.text}
            </span>
          ))}
        </span>
        {sum && <span className="hp-row__ai">{sum}</span>}
      </a>
    </li>
  );
}

/** 말 명령 단신: 「12:41 오토야 라테 6,500 · 돈·먹은 것 — 되돌리기」 */
export function BriefRow({ r, busy, onUndo }: { r: CommandRunView; busy: number | null; onUndo: (id: number) => void }) {
  useT();
  const x = receiptText(r);
  return (
    <li className={`hp-row hp-row--brief${r.status === "undone" ? " is-undone" : ""}`} data-run={r.id}>
      <span className="hp-row__time">{r.createdAt ? hm(r.createdAt) : ""}</span>
      <span className="hp-row__main hp-brief">
        <span className="hp-brief__what">
          <b>{tr("heard.wakeWord")}</b>
          {x.what}
          {x.where ? ` · ${x.where}` : ""}
          {r.status === "undone" ? tr("heard.undoneTail") : r.status === "failed" ? ` · ${tr("heard.runFailed")}` : ""}
        </span>
        {canUndo(r) && <WordLink label={tr("heard.undo")} disabled={busy !== null} onClick={() => onUndo(r.id)} />}
      </span>
    </li>
  );
}

export type DayItem = { k: "talk"; t: GlanceTalk; at: string } | { k: "run"; r: CommandRunView; at: string };

/** 대화와 명령 단신을 시각으로 섞는다(새 것 위). 짧은 조각·잡음은 빼서 따로 돌려준다 */
export function dayItems(talks: readonly GlanceTalk[], runs: readonly CommandRunView[], skip: number | null): { items: DayItem[]; folded: GlanceTalk[] } {
  const folded = talks.filter((t) => t.id !== skip && isFoldedTalk(t));
  const items: DayItem[] = [
    ...talks.filter((t) => t.id !== skip && !isFoldedTalk(t)).map((t) => ({ k: "talk" as const, t, at: t.startedAt })),
    ...runs.filter((r) => r.createdAt && r.notice.trim()).map((r) => ({ k: "run" as const, r, at: r.createdAt! })),
  ];
  items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  return { items, folded };
}

export function DayList({
  talks,
  runs,
  skip,
  tags,
  discarded,
  undoBusy,
  onUndo,
}: {
  talks: readonly GlanceTalk[];
  runs: readonly CommandRunView[];
  skip: number | null;
  tags: Map<number, TalkTags>;
  discarded: number;
  undoBusy: number | null;
  onUndo: (id: number) => void;
}) {
  useT();
  const [open, setOpen] = useState(false);
  const { items, folded } = dayItems(talks, runs, skip);
  const foldWords = [folded.length ? tr("heard.foldShort", { n: folded.length }) : "", discarded ? tr("heard.foldDiscarded", { n: discarded }) : ""].filter(Boolean).join(" · ");
  return (
    <ol className="hp-day d-enter" data-block="today-talks">
      {items.map((x, i) => (x.k === "talk" ? <TalkRow key={`t${x.t.id}`} t={x.t} tags={tags.get(x.t.id)} index={i} /> : <BriefRow key={`r${x.r.id}`} r={x.r} busy={undoBusy} onUndo={onUndo} />))}
      {foldWords && (
        <li className="hp-row hp-row--fold" data-block="fold">
          <span className="hp-row__time">{tr("heard.allDay")}</span>
          <span className="hp-row__main hp-fold">
            <span>{foldWords}</span>
            {folded.length > 0 && <WordLink label={open ? tr("heard.foldClose") : tr("heard.foldOpen")} onClick={() => setOpen(!open)} />}
          </span>
        </li>
      )}
      {open && folded.map((t) => <TalkRow key={`f${t.id}`} t={t} tags={tags.get(t.id)} />)}
    </ol>
  );
}

// ───────── 오늘 고를 것(⑤ 건진 것) ─────────

const KIND_WORD: Record<Candidate["kind"], () => string> = {
  todo: () => tr("heard.lensTodo"),
  promise: () => tr("heard.candPromise"),
  record: () => tr("heard.notesOther"),
  decision: () => tr("heard.notesDecisions"),
  fact: () => tr("heard.kindFact"),
  question: () => tr("heard.kindQuestion"),
};
export const kindWord = (k: Candidate["kind"]): string => KIND_WORD[k]?.() ?? k;

/** 묻는 한 문장: 「「…」를 할 일로 넣을까요?」 */
export function pickQuestion(c: Pick<Candidate, "kind" | "text">): string {
  const key = { todo: "pickTodo", promise: "pickPromise", record: "pickRecord", decision: "pickDecision", fact: "pickFact", question: "pickQuestion" }[c.kind] ?? "pickTodo";
  return tr(`heard.${key}` as "heard.pickTodo", { text: c.text });
}

const dueWord = (c: Pick<Candidate, "dueDate" | "dueTime">): string => {
  if (!c.dueDate) return c.dueTime ?? "";
  const d = wallClock(Date.parse(`${c.dueDate}T03:00:00Z`));
  return `${tr("heard.dueDate", { mo: d.getUTCMonth() + 1, da: d.getUTCDate() })} ${tr("heard.weekdaysShort").split(" ")[d.getUTCDay()] ?? ""}${c.dueTime ? ` ${c.dueTime}` : ""}`;
};

/** 고를 것 한 줄 아래 caption: 「17:40 사진 전시 설치 맞추기 · 12월 17일 목 · 잠정」 */
export function pickMeta(c: Candidate): string {
  return [c.talk ? `${hm(c.talk.startedAt)} ${c.talk.title ?? tr("heard.talk")}` : "", dueWord(c), c.tentative ? tr("heard.tentative") : "", c.projectName ?? ""].filter(Boolean).join(" · ");
}

/** 넣은 자리 낱말(영수증): 할 일·기록 */
export function placeWord(c: Pick<Candidate, "kind" | "status">): string {
  if (c.status === "dropped") return tr("heard.dropped");
  if (c.status === "later") return tr("heard.laterTail");
  return c.kind === "record" || c.kind === "decision" || c.kind === "fact" ? tr("heard.intoRecords") : tr("heard.intoPlan");
}

export interface PickCalls {
  accept(id: number): void;
  later(id: number): void;
  drop(id: number): void;
  undo(c: Candidate): void;
}

/** 고를 것 줄들(번호 · 묻는 문장 · 출처 · 원문 한 문장 · 넣기·나중에·버리기) */
export function PickRows({ items, busy, act, numbered = true }: { items: Candidate[]; busy: number | null; act: PickCalls; numbered?: boolean }) {
  useT();
  return (
    <ol className={`hp-picks${numbered ? "" : " hp-picks--plain"}`} data-block="picks">
      {items.map((c) => (
        <li key={c.id} className="hp-pick" data-candidate={c.id} data-kind={c.kind}>
          <p className="hp-pick__q">{pickQuestion(c)}</p>
          <p className="hp-pick__from">
            {c.talk ? <a href={c.quote ? `${talkHash(c.talk.id)}?seg=${c.quote.segId}` : talkHash(c.talk.id)}>{pickMeta(c)}</a> : pickMeta(c)}
          </p>
          {c.quote && (
            <blockquote className="hp-pick__quote">
              「{c.quote.text}」
              <cite>{[c.quote.speaker ? tr("heard.speaker", { n: c.quote.speaker }) : "", hm(c.quote.at)].filter(Boolean).join(" · ")}</cite>
            </blockquote>
          )}
          <WordLinks
            items={[
              { label: tr("heard.accept"), seal: true, disabled: busy !== null, onClick: () => act.accept(c.id) },
              { label: tr("heard.later"), disabled: busy !== null, onClick: () => act.later(c.id) },
              { label: tr("heard.drop"), disabled: busy !== null, onClick: () => act.drop(c.id) },
            ]}
          />
        </li>
      ))}
    </ol>
  );
}

/** 고른 것 영수증(되돌리기) */
export function PickReceipts({ items, busy, act }: { items: Candidate[]; busy: number | null; act: PickCalls }) {
  if (!items.length) return null;
  return (
    <div className="hp-receipts" data-block="pick-receipts">
      {items.map((c) => (
        <div key={c.id} className={`hp-receipt hp-receipt--${c.status}`} data-candidate={c.id}>
          <Receipt what={c.text} where={placeWord(c)} {...(busy === null ? { onUndo: () => act.undo(c) } : {})} />
        </div>
      ))}
    </div>
  );
}

export function PicksSection({ picks, busy, act }: { picks: Picks | null; busy: number | null; act: PickCalls }) {
  useT();
  if (!picks || (!picks.items.length && !picks.decided.length && !picks.rest)) return null;
  const full = picks.decidedToday >= picks.limit;
  return (
    <section className="hp-sect" data-block="today-picks" aria-label={tr("heard.picksTitle")}>
      <div className="hp-sect__head">
        <h2 className="hp-sect__title">{tr("heard.picksTitle")}</h2>
        <span className="t-caption">{tr("heard.picksCap", { n: Math.min(picks.decidedToday, picks.limit), limit: picks.limit })}</span>
      </div>
      <PickReceipts items={picks.decided.filter((c) => c.decidedAt && localDay(Date.parse(c.decidedAt)) === localDay(Date.now()))} busy={busy} act={act} />
      {picks.items.length > 0 && <PickRows items={picks.items} busy={busy} act={act} />}
      <p className="t-caption hp-picks__more">
        {full ? tr("heard.picksFull", { n: picks.rest }) : picks.rest ? tr("heard.picksRest", { n: picks.rest }) : ""}
        {(picks.rest > 0 || picks.later.length > 0) && <WordLink label={tr("heard.seeAll")} href={HEARD_PICKS_HASH} />}
      </p>
    </section>
  );
}

// ───────── 머리기사 · 빈 지면 · 끝 낱말 ─────────

/** 빈 하루: 한 문장 + 한 행동 */
export function EmptyDay({ browserOk, onListen, onConnect }: { browserOk: boolean; onListen: () => void; onConnect: () => void }) {
  useT();
  return (
    <div className="hp-empty" data-block="empty">
      <Lead>{tr("heard.todayEmpty")}</Lead>
      <WordLinks items={[browserOk ? { label: tr("heard.listenHere"), seal: true, onClick: onListen } : { label: tr("heard.connectMic"), seal: true, onClick: onConnect }]} />
    </div>
  );
}

export function EndWords({ onMics, onSettings, prev, next }: { onMics: () => void; onSettings: () => void; prev?: string | null; next?: string | null }) {
  useT();
  const dayLink = (d: string, back: boolean) => {
    const x = wallClock(Date.parse(`${d}T03:00:00Z`));
    const label = tr("heard.dayTitle", { mon: tr("heard.months").split(" ")[x.getUTCMonth()] ?? "", d: x.getUTCDate(), w: tr("heard.weekdaysShort").split(" ")[x.getUTCDay()] ?? "" });
    return { label: back ? `← ${label}` : `${label} →`, href: talkDayHash(d) };
  };
  return (
    <WordLinks
      className="hp-end"
      items={[
        ...(prev ? [dayLink(prev, true)] : []),
        ...(next ? [dayLink(next, false)] : []),
        { label: tr("heard.pastDays"), href: HEARD_WEEK_HASH },
        { label: tr("heard.mic"), onClick: onMics },
        { label: tr("heard.listenSettings"), onClick: onSettings },
      ]}
    />
  );
}

// ───────── 지면 몸 ─────────

export interface PaperProps {
  now: number;
  /** 그 지면의 날(YYYY-MM-DD) */
  date: string;
  past?: boolean;
  status?: ReactNode;
  talks: GlanceTalk[] | null;
  runs: CommandRunView[];
  tags: Map<number, TalkTags>;
  discarded: number;
  justId: number | null;
  justSlot?: ReactNode;
  picks: Picks | null;
  pickBusy: number | null;
  pickAct: PickCalls;
  undoBusy: number | null;
  onUndo: (id: number) => void;
  talksError?: boolean;
  onReload?: () => void;
  empty?: ReactNode;
  onMics: () => void;
  onSettings: () => void;
  prev?: string | null;
  next?: string | null;
  /** 찾기 칸을 그 자리에서 다른 곳으로(시험) */
  go?: (hash: string) => void;
}

export function PaperBody(p: PaperProps) {
  useT();
  const talks = p.talks ?? [];
  const pickCount = p.picks ? p.picks.items.length + p.picks.rest : 0;
  return (
    <main className="d-page hp" aria-label={tr("heard.title")} data-date={p.date}>
      {p.status}
      <AskField go={p.go} />
      <Folio date={p.date} past={p.past} facts={factsLine(talks, p.runs.filter((r) => r.notice.trim()).length, pickCount)} />
      {p.justSlot}
      {p.talksError ? (
        <p className="t-caption hp-error">
          {tr("heard.todayLoadFailed")}
          <WordLink label={tr("heard.retry")} onClick={() => p.onReload?.()} />
        </p>
      ) : p.talks === null ? null : talks.length || p.runs.length ? (
        <DayList talks={talks} runs={p.runs} skip={p.justId} tags={p.tags} discarded={p.discarded} undoBusy={p.undoBusy} onUndo={p.onUndo} />
      ) : (
        p.empty ?? <p className="t-lead hp-quiet">{tr("heard.dayEmpty")}</p>
      )}
      <PicksSection picks={p.picks} busy={p.pickBusy} act={p.pickAct} />
      <EndWords onMics={p.onMics} onSettings={p.onSettings} prev={p.prev ?? null} next={p.next ?? null} />
    </main>
  );
}
