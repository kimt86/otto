// 들은 것 #/heard — docs/design.md §5.5 「들은 것」. 모모·나날로그의 화면을 옮기지 않고 새로 짰다.
//   쉬는 중:  표제 「들은 것」 → 듣기 단추(지름 96 인주 점, 숨쉼) → 안내 한 줄 → 「마이크」 줄(mics.tsx — 연결된 마이크·고르기·허용·「마이크 연결하기」, O-25)
//            → 「방금 대화」(끝난 직후) → 오늘 대화 줄 → 「지난 대화 · 듣기 설정」.
//   듣는 중:  화면 전체 종이 판(live-stage.tsx — 테마를 따름, O-25). 접으면 쉬는 중 지면으로 돌아오고 듣기 단추가 「듣는 중」이 된다(누르면 다시 판).
//   대화 지면 #/heard/talks/<번호>(talk-page.tsx) · 지난 대화 #/heard/talks(/day/<날짜>) · 듣기 설정 시트(listen-settings.tsx — #/heard/device 등 예전 주소는 시트를 그 갈래에 연다).
// 상태·단추 일은 heard-home-model.ts(heardReduce) 그대로. 몸(HeardRestBody)은 상태가 없어 시험이 그대로 그린다.
import { wallClock } from "@otto/shared/tz";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { api, call, type GlanceTalk, type TalkDay, type TalkDayData, type Today } from "../api.ts";
import { candidatesApi, type Candidate } from "../candidates/candidates-api.ts";
import { Chapter, Lead, Page, WordLink, WordLinks } from "../design/index.ts";
import { G2_LIVE_HASH, HEARD_HASH, heardScreen, talkDayHash, talkHash, TALKS_HASH } from "../nav.ts";
import { browserName, micGuide, MicConnect, MicList, micsApi, thisMicId, useMics, type MicView } from "./mics.tsx";
import { busyTitle, micSupported, phoneMic, type PhoneMicState } from "../phone-mic.ts";
import { useLayout } from "../shell/frame.tsx";
import { commandActions, commandsApi } from "./commands.tsx";
import { onCore } from "./core-events.ts";
import {
  heardActions,
  heardApi,
  heardReduce,
  initialHeard,
  isListening,
  kstToday,
  openLiveFeed,
  todayRuns,
  type HeardHomeState,
  type MeetingRow,
} from "./heard-home-model.ts";
import { ListenSettings, type SettingsPart } from "./listen-settings.tsx";
import { LiveStage } from "./live-stage.tsx";
import { demoCandidates, demoMode, demoStart, demoStep, demoStop, demoTalk, isPreviewCore } from "./live-demo.ts";
import { setDemoListening } from "../shell/summaries.ts";
import { dayLabel, JustNow, JustNowBody, rangeText, TalkPage } from "./talk-page.tsx";
import { t as tr, useT } from "../i18n.ts";
import "./heard.css";

export const HEARD_EVENT = "otto:heard";
export type HeardEventKind = "talk" | "pane" | "all";

/** App → 들은 것 화면: core 이벤트가 왔다(talk = 대화 정리, pane = 안 칸 자료, all = 다시 붙음) */
export function heardEvent(kind: HeardEventKind): void {
  window.dispatchEvent(new CustomEvent(HEARD_EVENT, { detail: kind }));
}

/** 지금 폰 마이크 상태(앱에 하나) */
export const usePhoneMic = (): PhoneMicState => useSyncExternalStore(phoneMic.subscribe, () => phoneMic.get(), () => phoneMic.get());

/** 「12월 9일 수요일」 */
export function todayEyebrow(now: number): string {
  const d = wallClock(now);
  return tr("heard.dayTitle", { mon: tr("heard.months").split(" ")[d.getUTCMonth()] ?? "", d: d.getUTCDate(), w: tr("heard.weekdaysLong").split(" ")[d.getUTCDay()] ?? "" });
}

/** 끝난 지 이만큼 안이면 「방금 대화」 한 장으로 보인다 */
export const JUST_MS = 20 * 60_000;

// ───────── 조각 ─────────

/** 듣기 단추: 지름 96 인주 점. 쉬는 중 「듣기」(숨쉼), 듣는 중(판을 접었을 때) 「듣는 중 — 펴기」(파문), 켜는 중 「켜는 중」 */
export function ListenButton({ state, onPress }: { state: "idle" | "starting" | "listening"; onPress: () => void }) {
  useT();
  const text = state === "listening" ? tr("heard.listening") : state === "starting" ? tr("heard.starting") : tr("heard.listen");
  return (
    <button type="button" className="heard-listen__button" data-state={state} onClick={onPress} disabled={state === "starting"} aria-label={state === "listening" ? tr("heard.listeningShowCaptions") : text} data-heard-start="">
      <span className="heard-listen__ring" aria-hidden="true" />
      <span className="heard-listen__face">
        <span className="heard-listen__word">{text}</span>
        {state === "listening" && <span className="heard-listen__sub">{tr("heard.unfold")}</span>}
      </span>
    </button>
  );
}

/** 폰 마이크 알림 한 줄: 다른 기기가 듣는 중(대체 · 취소) · 오류(확인 필요 · 다시) · 꺼진 까닭 */
export function PhoneMicNote({ s, onTakeover, onCancel, onRetry }: { s: PhoneMicState; onTakeover: () => void; onCancel: () => void; onRetry: () => void }) {
  useT();
  if (s.kind === "busy")
    return (
      <div className="heard-micnote" role="alertdialog" aria-label={tr("heard.takeoverAsk")}>
        <Lead>{tr("heard.takeoverTitle", { busy: busyTitle(s.active) })}</Lead>
        <p className="t-caption heard-micnote__sub">{tr("heard.takeoverSub")}</p>
        <WordLinks
          items={[
            { label: tr("heard.takeover"), seal: true, onClick: onTakeover },
            { label: tr("heard.cancel"), onClick: onCancel },
          ]}
        />
      </div>
    );
  if (s.kind === "error")
    return (
      <p className="heard-micnote heard-micnote--line" role="alert">
        <span className="t-label heard-seal">{tr("heard.needsCheck")}</span>
        <span className="t-caption">{s.message}</span>
        <WordLink label={tr("heard.retry")} onClick={onRetry} />
      </p>
    );
  if (s.kind === "off" && s.note)
    return (
      <p className="heard-micnote heard-micnote--line t-caption" role="status">
        {s.note}
      </p>
    );
  return null;
}

/** 대화 한 줄의 label: 프로젝트 이름 · 「후보 N」 · 「회의록」 */
export interface TalkTags {
  project?: string | null;
  candidates?: number;
  minutes?: boolean;
}

/** 요점이 아직 없는 대화의 label 낱말(해요체). 요점이 있으면 null */
export function talkStatus(t: Pick<GlanceTalk, "state" | "summary" | "summaryState" | "segments">): string | null {
  if (t.summary) return null;
  if (t.state === "live") return tr("heard.statusLive");
  if (t.state === "settling" || t.summaryState === "pending" || t.summaryState === "none") return tr("heard.statusSettling");
  if (t.summaryState === "short") return tr("heard.statusShort", { n: t.segments });
  if (t.summaryState === "retry") return tr("heard.statusRetry");
  return tr("heard.statusFailed");
}

/** 대화 줄: 시각 범위(caption) · OTTO 가 붙인 제목(명조 19) · 요점 한 문장(ink-2) · label.
 *  요점·제목이 아직 없으면 제목 자리에 받아쓴 첫 문장(ink-2)을 두고 「정리 중」은 label 줄로 내린다 */
export function TalkRow({ t, tags = {}, index = 0 }: { t: GlanceTalk; tags?: TalkTags | undefined; index?: number }) {
  useT();
  const title = t.title?.trim() || null;
  const status = talkStatus(t);
  const head = title ?? t.summary ?? (t.first?.trim() ? `「${t.first.trim()}」` : null);
  const pending = !title && !t.summary;
  const sum = title ? (t.summary ?? null) : null;
  const words: ReactNode[] = [
    status ? <span key="st">{status}</span> : null,
    tags.project ? <span key="p">{tags.project}</span> : null,
    tags.candidates ? (
      <span key="c" className="heard-seal">
        {tr("heard.candidatesN", { n: tags.candidates })}
      </span>
    ) : null,
    tags.minutes ? <span key="m">{tr("heard.notesMeeting")}</span> : null,
  ].filter(Boolean);
  return (
    <li className={`heard-talk${pending ? " heard-talk--pending" : ""}`} style={{ "--i": index } as CSSProperties}>
      <a className="heard-talk__link" href={talkHash(t.id)} data-talk={t.id}>
        <span className="t-caption heard-talk__when">{rangeText(t)}</span>
        {head && <span className="heard-talk__title">{head}</span>}
        {sum && <span className="t-body heard-talk__sum">{sum}</span>}
        {words.length > 0 && (
          <span className="t-label heard-talk__tags">
            {words.flatMap((x, i) => (i ? [<span key={`s${i}`} aria-hidden="true" className="heard-talk__sep">·</span>, x] : [x]))}
          </span>
        )}
      </a>
    </li>
  );
}

// ───────── 쉬는 중 지면(상태 없음) ─────────

export interface HeardRestProps {
  now: number;
  s: HeardHomeState;
  listening: boolean;
  phone: PhoneMicState;
  /** 듣기 단추 아래 안내 한 줄(mics.tsx micGuide) */
  guide: string;
  /** 「마이크」 줄(mics.tsx MicList) */
  micSlot?: ReactNode;
  /** 대화 번호 → label */
  tags: Map<number, TalkTags>;
  /** 「방금 대화」로 따로 보이는 대화(오늘 줄에서 뺀다) */
  justId: number | null;
  justSlot?: ReactNode;
  talksError?: boolean;
  /** 미리 보기 core(듣기 단추가 지어낸 대화로 간다) */
  preview?: boolean;
  onListen: () => void;
  onSettings: () => void;
  onTakeover: () => void;
  onCancelMic: () => void;
  onRetryMic: () => void;
  onReloadTalks?: () => void;
}

export function HeardRestBody(p: HeardRestProps) {
  const talks = (p.s.talks ?? []).filter((t) => t.id !== p.justId);
  const caps = p.s.live?.device?.captions ?? [];
  const last = p.s.live?.device?.interim?.text || caps[caps.length - 1]?.text || "";
  const btn = p.listening ? "listening" : p.phone.kind === "starting" ? "starting" : "idle";
  const total = (p.s.talks ?? []).reduce((n, t) => n + Math.max(0, Date.parse(t.endedAt) - Date.parse(t.startedAt)), 0);
  const totalMin = Math.round(total / 60_000);
  useT();
  return (
    <Page className="heard" eyebrow={todayEyebrow(p.now)} title={tr("heard.title")} label={tr("heard.title")}>
      <section className="heard-listen" data-block="heard-start" data-listening={p.listening ? "1" : "0"} aria-label={tr("heard.listen")}>
        <ListenButton state={btn} onPress={p.onListen} />
        {p.listening ? (
          <p className="heard-listen__last">{last ? `「${last}」` : tr("heard.listeningNow")}</p>
        ) : (
          <p className="t-caption heard-listen__guide">{p.guide}</p>
        )}
        <PhoneMicNote s={p.phone} onTakeover={p.onTakeover} onCancel={p.onCancelMic} onRetry={p.onRetryMic} />
      </section>

      {p.micSlot}

      {p.justSlot}

      {!(p.justId !== null && talks.length === 0 && !p.talksError) && (
      <section className="heard-today" aria-label={tr("heard.todayHeard")} data-block="today-talks">
        <div className="heard-today__head">
          <h2 className="t-label">{tr("heard.today")}</h2>
          {talks.length > 0 && (
            <span className="t-caption">
              {tr("heard.talksN", { n: (p.s.talks ?? []).length })}
              {totalMin > 0 ? ` · ${totalMin < 60 ? tr("heard.mins", { n: totalMin }) : tr("heard.hoursMins", { h: Math.floor(totalMin / 60), m: totalMin % 60 })}` : ""}
            </span>
          )}
        </div>
        {p.talksError ? (
          <p className="t-caption heard-today__error">
            {tr("heard.todayLoadFailed")}<WordLink label={tr("heard.retry")} onClick={() => p.onReloadTalks?.()} />
          </p>
        ) : p.s.talks === null ? null : talks.length ? (
          <ol className="heard-talks d-enter">
            {talks.map((t, i) => (
              <TalkRow key={t.id} t={t} tags={p.tags.get(t.id)} index={i} />
            ))}
          </ol>
        ) : (
          <p className="t-lead heard-quiet heard-today__empty">{tr("heard.todayEmpty")}</p>
        )}
      </section>
      )}

      <WordLinks
        className="heard-foot"
        items={[
          { label: tr("heard.pastTalks"), href: TALKS_HASH },
          { label: tr("heard.listenSettings"), onClick: p.onSettings },
        ]}
      />
    </Page>
  );
}

// ───────── 지난 대화 ─────────

const DAYS_FIRST = 3;

export function PastTalksBody({ days, date, more, onMore }: { days: TalkDayData[]; date: string | null; more: boolean; onMore?: () => void }) {
  const one = date ? days[0] : null;
  useT();
  return (
    <Page className="heard heard-past" eyebrow={tr("heard.pastTalks")} title={one ? dayLabel(`${one.date}T03:00:00Z`) : tr("heard.byDay")} label={tr("heard.pastTalks")}>
      {days.length === 0 && <p className="t-lead heard-quiet">{tr("heard.pastEmpty")}</p>}
      {days.map((d) => (
        <Chapter key={d.date} title={one ? tr("heard.talks") : dayLabel(`${d.date}T03:00:00Z`)} small={!!one} meta={tr("heard.talksN", { n: d.talks.length })} className="heard-past__day">
          <ol className="heard-talks" data-day={d.date}>
            {d.talks.map((t, i) => (
              <TalkRow key={t.id} t={t} index={i} />
            ))}
          </ol>
        </Chapter>
      ))}
      {one ? (
        <WordLinks
          className="heard-foot"
          items={[
            ...(one.prev ? [{ label: `← ${dayLabel(`${one.prev}T03:00:00Z`)}`, href: talkDayHash(one.prev) }] : []),
            ...(one.next ? [{ label: `${dayLabel(`${one.next}T03:00:00Z`)} →`, href: talkDayHash(one.next) }] : []),
            { label: tr("heard.allDays"), href: TALKS_HASH },
          ]}
        />
      ) : (
        more && <WordLinks className="heard-foot" items={[{ label: tr("heard.moreDays"), onClick: () => onMore?.() }]} />
      )}
    </Page>
  );
}

export const loadTalkDay = (d: string): Promise<TalkDayData> =>
  api.talkDay(d).then((r) => ({ date: r.date ?? d, talks: Array.isArray(r.talks) ? r.talks : [], prev: r.prev ?? null, next: r.next ?? null }));

export function PastTalks({ date, talkKey, onError }: { date: string | null; talkKey: number; onError: (e: unknown) => void }) {
  const [days, setDays] = useState<TalkDayData[] | null>(null);
  const [list, setList] = useState<TalkDay[]>([]);
  const [n, setN] = useState(DAYS_FIRST);
  const err = useRef(onError);
  err.current = onError;
  useEffect(() => {
    let live = true;
    const go = async () => {
      if (date) return [await loadTalkDay(date)];
      const r = await api.talkDays(30);
      const ds = Array.isArray(r.days) ? r.days : [];
      if (live) setList(ds);
      return Promise.all(ds.slice(0, n).map((d) => loadTalkDay(d.date)));
    };
    go()
      .then((x) => live && setDays(x))
      .catch((e: unknown) => {
        if (!live) return;
        setDays([]);
        err.current(e);
      });
    return () => {
      live = false;
    };
  }, [date, n, talkKey]);
  if (!days) return <Page className="heard heard-past" eyebrow={tr("heard.pastTalks")} title=" " label={tr("heard.pastTalks")} />;
  return <PastTalksBody days={days} date={date} more={!date && list.length > n} onMore={() => setN((x) => x + DAYS_FIRST)} />;
}

// ───────── 미리 보기 「방금 대화」 ─────────

/** 지어낸 회의가 끝난 뒤 한 장: 제목·요점·프로젝트 권함·후보. 넣기·버리기·붙이기는 이 화면 안에서만 바뀐다(서버에 안 감) */
export function DemoJustNow({ now, projects, onClose }: { now: number; projects: { id: string; name: string }[]; onClose: () => void }) {
  const [t] = useState(() => demoTalk(now));
  const [cands, setCands] = useState(() => demoCandidates(now));
  const [attached, setAttached] = useState<string | null | undefined>(undefined);
  const decide = (id: number, status: "accepted" | "dropped") => setCands((xs) => xs.map((c) => (c.id === id ? { ...c, status } : c)));
  return (
    <div
      className="heard-demo-just"
      onClickCapture={(e) => {
        // 서버에 없는 대화라 제목 링크(대화 지면)는 열지 않는다
        if ((e.target as Element).closest?.("a.heard-justnow__title")) e.preventDefault();
      }}
    >
      <JustNowBody
        t={t}
        cands={cands.filter((c) => c.status === "pending")}
        act={{ accept: async (id) => decide(id, "accepted"), drop: async (id) => decide(id, "dropped") }}
        projects={projects}
        attached={attached}
        onAttach={(p) => setAttached(p ? p.name : null)}
        onOther={() => setAttached(null)}
        onClose={onClose}
      />
    </div>
  );
}

/** 「방금 대화」 한 장을 첫 화면 위쪽으로(그만 듣기 뒤 — 듣기 단추 아래에 묻히지 않게) */
export function revealJustNow(): void {
  const el = document.querySelector<HTMLElement>("[data-block='just-now']");
  if (!el) return;
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
}

// ───────── 들은 것 첫 화면(훅) ─────────

/** 대화마다 label 모으기(순수): 회의 기록·프로젝트·기다리는 후보 */
export function talkTags(talks: readonly GlanceTalk[], meetings: readonly MeetingRow[], pending: readonly Candidate[], projectName: (id: string) => string | null): Map<number, TalkTags> {
  const m = new Map<number, TalkTags>();
  for (const t of talks) {
    const meet = meetings.find((x) => x.groupId === t.id);
    const cs = pending.filter((c) => c.talk?.id === t.id || c.talkRef === `talk:${t.id}`);
    const project = (meet?.projectId ? projectName(meet.projectId) : null) ?? cs.find((c) => c.projectName)?.projectName ?? null;
    m.set(t.id, { project, candidates: cs.length, minutes: !!meet?.acceptedAt || t.kind === "meeting" });
  }
  return m;
}

/** 오늘 대화 가운데 방금 끝난 것(끝난 지 JUST_MS 안) */
export function recentTalk(talks: readonly GlanceTalk[] | null, now: number): GlanceTalk | null {
  return (talks ?? []).find((t) => t.state === "done" && now - Date.parse(t.endedAt) < JUST_MS && now >= Date.parse(t.endedAt)) ?? null;
}

export function HeardHome({
  now,
  g2,
  talkKey,
  forceLive,
  part,
  onError,
}: {
  now: number;
  g2: Today["g2"] | undefined;
  talkKey: number;
  /** #/heard/live — 판을 연다 */
  forceLive: boolean;
  /** 듣기 설정 시트를 그 갈래에(예전 주소) */
  part: SettingsPart | "mics" | null;
  onError: (e: unknown) => void;
}) {
  const [s, dispatch] = useReducer(heardReduce, undefined, initialHeard);
  const [connectOpen, setConnectOpen] = useState(false);
  const [micBusy, setMicBusy] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [undoBusy, setUndoBusy] = useState<number | null>(null);
  const [tick, setTick] = useState(now);
  const [folded, setFolded] = useState(false);
  const [settings, setSettings] = useState<SettingsPart | "open" | null>(null);
  const [stopNote, setStopNote] = useState<string | null>(null);
  const [meetings, setMeetings] = useState<MeetingRow[]>([]);
  const [pending, setPending] = useState<Candidate[]>([]);
  const [projects, setProjects] = useState<Map<string, string>>(new Map());
  const [talksError, setTalksError] = useState(false);
  const [reload, setReload] = useState(0);
  const [justClosed, setJustClosed] = useState<number | null>(null);
  /** 그만 듣기 → 판이 접히는 중(자막이 아래로 접히는 turn 전환) */
  const [closing, setClosing] = useState(false);
  const [demo, setDemo] = useState<"live" | "ended" | null>(() => (typeof location === "undefined" ? null : demoMode(location.hash)));
  /** 미리 보기 core 면 듣기 단추가 지어낸 대화로 간다 */
  useT();
  const [preview, setPreview] = useState(false);
  const phone = usePhoneMic();
  const [mics, reloadMics, setMics] = useMics(HEARD_EVENT, onError);
  const thisId = useMemo(() => (typeof window === "undefined" ? "web-phone-mic" : thisMicId()), []);
  const thisName = useMemo(() => (typeof navigator === "undefined" ? tr("heard.thisBrowser") : browserName(navigator.userAgent)), []);
  const browserOk = typeof window !== "undefined" && micSupported();
  /** 지금 듣는 마이크(바뀌면 실시간 자료를 다시 붙여 그 마이크의 스냅숏을 받는다) */
  const heardId = mics?.selection.heard ?? null;
  const phoneOn = phone.kind === "on" || phone.kind === "busy" || phone.kind === "starting";
  const layout = useLayout();
  const errRef = useRef(onError);
  errRef.current = onError;
  const err = useCallback((e: unknown) => errRef.current(e), []);

  useEffect(() => {
    const on = () => setDemo(demoMode(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  // 미리 보기(가짜 자막): 실시간 연결 대신 지어낸 대화를 4초마다 한 문장씩
  useEffect(() => {
    if (demo !== "live") return openLiveFeed(dispatch);
    for (const a of demoStart(Date.now())) dispatch(a);
    let step = 0;
    const t = setInterval(() => {
      for (const a of demoStep(step++, Date.now())) dispatch(a);
    }, 4_000);
    return () => clearInterval(t);
  }, [demo, heardId]);
  useEffect(() => onCore((e) => dispatch({ t: "core", e })), []);
  useEffect(() => {
    let live = true;
    void call<{ background?: boolean }>("/api/status")
      .then((r) => live && setPreview(isPreviewCore(r)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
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
      .then((r) => {
        setMeetings(r.meetings);
        dispatch({ t: "meetings", meetings: r.meetings, now: Date.now() });
      })
      .catch(() => {});
    void api
      .projects()
      .then((r) => setProjects(new Map(r.projects.map((p) => [p.key, p.name]))))
      .catch(() => {});
  }, []);
  useEffect(() => {
    void candidatesApi
      .pending()
      .then((r) => setPending(Array.isArray(r.candidates) ? r.candidates : []))
      .catch(() => {});
  }, [talkKey]);
  const day = kstToday(now);
  useEffect(() => {
    let live = true;
    heardApi
      .todayTalks(day)
      .then((r) => {
        if (!live) return;
        setTalksError(false);
        dispatch({ t: "talks", talks: Array.isArray(r.talks) ? r.talks : [] });
      })
      .catch((e: unknown) => {
        if (!live) return;
        setTalksError(true);
        dispatch({ t: "talks", talks: [] });
        err(e);
      });
    return () => {
      live = false;
    };
  }, [day, talkKey, err, reload]);
  // 미리 보기 「방금 대화」: 열리면 첫 화면 위쪽으로 데려온다(듣기 단추 아래에 묻히지 않게)
  useEffect(() => {
    if (demo !== "ended") return;
    const t = setTimeout(revealJustNow, 120);
    return () => clearTimeout(t);
  }, [demo]);

  const act = useMemo(() => heardActions(heardApi, { dispatch, onError: err, busy: setBusy }), [err]);
  const cmd = useMemo(() => commandActions(commandsApi, { onRun: (run) => dispatch({ t: "run", run }), onError: err, busy: setUndoBusy }), [err]);
  const at = Math.max(now, tick);
  const listening = isListening(s.live, g2, phoneOn, at);

  // 새로 듣기 시작하면 판을 다시 편다
  const was = useRef(listening);
  useEffect(() => {
    if (listening && !was.current) setFolded(false);
    was.current = listening;
  }, [listening]);

  const micOf = (id: string | null): MicView | undefined => (id ? mics?.mics.find((m) => m.id === id) : undefined);
  const heardMic = micOf(heardId);
  const tags = useMemo(() => talkTags(s.talks ?? [], meetings, pending, (id) => projects.get(id) ?? null), [s.talks, meetings, pending, projects]);
  const ended = s.ended.find((e) => e.groupId !== justClosed) ?? null;
  const recent = recentTalk(s.talks, at);
  const justId = demo === "ended" ? null : (ended?.groupId ?? (recent && recent.id !== justClosed ? recent.id : null));
  const demoProjects = useMemo(() => [...projects.entries()].slice(0, 2).map(([id, name]) => ({ id, name })), [projects]);

  const stageOpen = (listening || forceLive || demo === "live" || closing) && !folded;
  const fold = useCallback(() => {
    setFolded(true);
    setStopNote(null);
    // 미리 보기는 접어도 ?demo 를 지킨다(쉬는 지면이 「듣는 중」으로 보이게)
    if (location.hash.startsWith(G2_LIVE_HASH)) location.hash = demoMode(location.hash) === "live" ? `${HEARD_HASH}?demo` : HEARD_HASH;
  }, []);
  // 미리 보기가 듣는 중이면 자리 줄 「들은 것」도 숨쉰다
  useEffect(() => {
    setDemoListening(demo === "live" && listening);
  }, [demo, listening]);
  useEffect(() => () => setDemoListening(false), []);
  const stop = () => {
    if (demo === "live") {
      // 자막이 접히는 전환 뒤 「방금 대화」 한 장으로
      setClosing(true);
      setTimeout(() => {
        for (const a of demoStop(Date.now())) dispatch(a);
        setClosing(false);
        setFolded(false);
        setDemo("ended");
        location.hash = `${HEARD_HASH}?demo=ended`;
      }, 520);
      return;
    }
    if (phoneOn) {
      phoneMic.stop();
      fold();
      return;
    }
    const m = heardMic ?? micOf(s.live?.device?.deviceId ?? null);
    setStopNote(
      m?.kind === "glasses" || (!m && s.live?.device?.kind === "glasses")
        ? tr("heard.stopGlassesNote")
        : tr("heard.stopMicNote", { name: m?.name ?? tr("heard.thisMic") }),
    );
  };
  const listen = () => {
    if (listening) {
      setFolded(false);
      return;
    }
    if (preview) {
      // 미리 보기: 안경·마이크 없이 지어낸 대화가 자막으로 흐르는 판
      setFolded(false);
      location.hash = `${G2_LIVE_HASH}?demo`;
      return;
    }
    // 이 브라우저 마이크로(누름 = 이 마이크를 고름 — hello takeover). 못 쓰는 브라우저면 연결하기 시트
    if (browserOk) void phoneMic.start();
    else setConnectOpen(true);
  };
  /** 마이크 줄에서 하나를 누름: 이 브라우저(꺼짐)면 켜고, 아니면 그것만 듣게 고른다 */
  const pick = (m: MicView) => {
    if (m.id === thisId && !phoneOn) {
      void phoneMic.start();
      return;
    }
    setMicBusy(m.id);
    void micsApi
      .select(m.id)
      .then(setMics)
      .catch(err)
      .finally(() => setMicBusy(null));
  };
  const auto = () =>
    void micsApi
      .select(null)
      .then(setMics)
      .catch(err);
  const approve = (m: MicView) => {
    setMicBusy(m.id);
    void micsApi
      .approve(m.id)
      .then(reloadMics)
      .catch(err)
      .finally(() => setMicBusy(null));
  };
  const d = s.live?.device ?? null;
  const since = phone.kind === "on" ? phone.since : d?.conversation ? Date.parse(d.conversation.startedAt) : null;
  const srcName = heardMic?.name ?? (phone.kind === "on" ? thisName : d ? (d.kind === "glasses" ? tr("heard.micGlasses") : d.kind === "phone" ? tr("heard.browser") : tr("heard.micExternal")) : "");
  // 판 위 「듣는 중」 아래 caption: 듣는 마이크 이름(· 배터리)
  const source = srcName ? [tr("heard.micSource", { name: srcName }), d?.battery != null ? tr("heard.battery", { n: d.battery }) : ""].filter(Boolean).join(" · ") : "";
  const settingsPart: SettingsPart | null = (part !== "mics" ? part : null) ?? (settings && settings !== "open" ? settings : null);
  const settingsOpen = (part !== null && part !== "mics") || settings !== null;

  return (
    <>
      <HeardRestBody
        now={at}
        s={s}
        listening={listening}
        phone={phone}
        guide={micGuide({ data: mics, browserOk, thisId, preview })}
        micSlot={
          <MicList
            data={mics}
            now={at}
            thisId={thisId}
            thisName={thisName}
            browserOk={browserOk}
            busy={micBusy}
            onPick={pick}
            onAuto={auto}
            onApprove={approve}
            onConnect={() => setConnectOpen(true)}
          />
        }
        tags={tags}
        justId={justId}
        justSlot={
          demo === "ended" ? (
            <DemoJustNow
              now={at}
              projects={demoProjects}
              onClose={() => {
                setDemo(null);
                location.hash = HEARD_HASH;
              }}
            />
          ) : justId !== null ? (
            <JustNow key={justId} talkId={justId} projects={ended?.projects ?? []} onError={err} onClose={() => setJustClosed(justId)} />
          ) : null
        }
        talksError={talksError}
        preview={preview}
        onListen={listen}
        onSettings={() => setSettings("open")}
        onTakeover={() => phoneMic.takeover()}
        onCancelMic={() => phoneMic.stop()}
        onRetryMic={() => void phoneMic.start()}
        onReloadTalks={() => setReload((k) => k + 1)}
      />
      {stageOpen && (
        <LiveStage
          now={at}
          device={d}
          runs={todayRuns(s.runs, at).filter((r) => r.notice.trim())}
          undoBusy={undoBusy}
          onUndo={(id) => void cmd.undo(id)}
          since={since}
          source={source}
          asks={s.asks}
          busy={busy}
          wide={layout === "wide"}
          closing={closing}
          waiting={!listening}
          stopNote={stopNote}
          onFold={fold}
          onStop={stop}
          onAcceptMeeting={(id) => void act.acceptMeeting(id)}
          onDismissMeeting={(id) => void act.dismissMeeting(id)}
        />
      )}
      <MicConnect
        open={connectOpen || part === "mics"}
        data={mics}
        reload={reloadMics}
        onError={err}
        onClose={() => {
          setConnectOpen(false);
          if (part === "mics") location.hash = HEARD_HASH;
        }}
      />
      <ListenSettings
        open={settingsOpen}
        part={settingsPart}
        onError={err}
        onClose={() => {
          setSettings(null);
          if (part !== null) location.hash = HEARD_HASH;
        }}
      />
    </>
  );
}

// ───────── 들은 것 자리(주소 → 화면) ─────────

export function HeardScreen({ path, now, onError }: { path: string[]; now: number; onBack?: () => void; onError: (e: unknown) => void }) {
  const screen = heardScreen(path);
  const [talkKey, setTalkKey] = useState(0);
  const [g2, setG2] = useState<Today["g2"] | undefined>(undefined);

  useEffect(() => {
    const on = (e: Event) => {
      const kind = (e as CustomEvent<HeardEventKind>).detail;
      if (kind === "talk" || kind === "all") setTalkKey((k) => k + 1);
    };
    window.addEventListener(HEARD_EVENT, on);
    return () => window.removeEventListener(HEARD_EVENT, on);
  }, []);
  // 안경 상태(/api/today g2): 열 때·대화가 바뀔 때·1분마다
  useEffect(() => {
    let live = true;
    const load = () =>
      void api
        .today()
        .then((t) => live && setG2(t.g2))
        .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [talkKey]);

  if (screen.kind === "talk") {
    // 대화 지면이 바뀌면(다른 번호) 처음부터
    return <TalkPage key={screen.id} id={screen.id} onError={onError} />;
  }
  if (screen.kind === "all") return <PastTalks date={null} talkKey={talkKey} onError={onError} />;
  if (screen.kind === "day" && screen.date) return <PastTalks key={screen.date} date={screen.date} talkKey={talkKey} onError={onError} />;
  const pane = screen.kind === "pane" ? screen.pane : null;
  return <HeardHome now={now} g2={g2} talkKey={talkKey} forceLive={pane === "live"} part={pane && pane !== "live" ? pane : null} onError={onError} />;
}

