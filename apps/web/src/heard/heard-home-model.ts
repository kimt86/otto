// 들은 것 첫 화면(#/heard — U44, docs/frame.md 「들은 것 탭 첫 화면」)의 상태와 단추 일. 화면은 heard.tsx(몸은 상태 없는 HeardRestBody).
//   듣는 중이면 실시간: 자막·요점(/api/g2/live SSE — g2-live.ts 접기 그대로) · 명령 결과와 되돌리기 · 회의록 권함 단추.
//   아니면: 켜기 단추(기기 고르기: 안경·폰·바깥 마이크)와 오늘 대화 목록(/api/insights/talks?from=오늘&to=오늘).
//   어느 쪽이든: 오늘 명령 결과 줄(알림을 눌러 들어와도 되돌리기가 보이게), 회의가 끝나면 프로젝트 권함 확인.
// 상태는 순수 함수 heardReduce 하나로 접는다 — 시험은 가짜 SSE(SourceLike)에서 나온 것을 그대로 접어 정적 그림으로 본다.
import { localDay } from "@otto/shared/tz";
import { call, type GlanceTalk, type Today } from "../api.ts";
import type { SourceLike } from "../events.ts";
import { applyEvent, applyStates, fromSnapshot, G2_LIVE_URL, type LiveEvent, type LiveModel, type LiveSnapshot, type LiveState } from "../g2-live.ts";
import { runOfEvent, upsertRun, type CommandRunView } from "./commands.tsx";
import type { CoreEvent } from "./core-events.ts";
import { t as tr } from "../i18n.ts";

export type MicChoice = "glasses" | "phone" | "external";
export const MIC_CHOICES: { id: MicChoice; label: string; icon: "glasses" | "phone" | "mic" }[] = [
  { id: "glasses", get label() { return tr("heard.micGlasses"); }, icon: "glasses" },
  { id: "phone", get label() { return tr("heard.micPhone"); }, icon: "phone" },
  { id: "external", get label() { return tr("heard.micExternal"); }, icon: "mic" },
];

/** 회의록 권함(버스 meeting.suggest — core heard/meeting.ts) */
export interface MeetingAsk {
  groupId: number;
  minutes: number | null;
  speakers: number | null;
  accepted: boolean;
}
/** 끝난 회의의 프로젝트 권함(버스 meeting.ended) — 고르면 POST /api/talks/:groupId/project */
export interface MeetingEnd {
  groupId: number;
  projects: { id: string; name: string }[];
}

export interface HeardHomeState {
  /** /api/g2/live 접은 것(아직 못 받았으면 null) */
  live: LiveModel | null;
  /** 오늘 명령 결과(새 것 먼저) */
  runs: CommandRunView[];
  asks: MeetingAsk[];
  ended: MeetingEnd[];
  /** 오늘 대화(받는 중 null) */
  talks: GlanceTalk[] | null;
}

export const initialHeard = (): HeardHomeState => ({ live: null, runs: [], asks: [], ended: [], talks: null });

/** core heard/meeting.ts Meeting(GET /api/heard/meetings) 가운데 화면이 쓰는 칸 */
export interface MeetingRow {
  groupId: number;
  startedAt: string;
  speakers: number;
  acceptedAt: string | null;
  dismissedAt: string | null;
  endedAt: string | null;
  projectSuggestions: { id: string; name: string }[];
  projectId: string | null;
}

export type HeardAction =
  | { t: "snapshot"; s: LiveSnapshot }
  | { t: "live"; e: LiveEvent }
  | { t: "state"; devices: LiveState[] }
  | { t: "core"; e: CoreEvent }
  | { t: "runs"; runs: CommandRunView[] }
  | { t: "run"; run: CommandRunView }
  | { t: "meetings"; meetings: MeetingRow[]; now: number }
  | { t: "talks"; talks: GlanceTalk[] }
  | { t: "asked"; groupId: number; accepted: boolean | null }
  | { t: "picked"; groupId: number };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** 끝난 회의의 프로젝트 권함을 보이는 동안(이보다 오래된 것은 첫 화면에서 뺀다 — 대화 상세에서 고를 수 있음) */
export const ENDED_SHOWN_MS = 12 * 3600_000;

export function heardReduce(s: HeardHomeState, a: HeardAction): HeardHomeState {
  switch (a.t) {
    case "snapshot":
      return { ...s, live: fromSnapshot(a.s) };
    case "live":
      return s.live ? { ...s, live: applyEvent(s.live, a.e) } : s;
    case "state":
      return s.live ? { ...s, live: applyStates(s.live, a.devices) } : s;
    case "runs":
      return { ...s, runs: a.runs.reduce<CommandRunView[]>((l, r) => upsertRun(l, r), s.runs) };
    case "run":
      return { ...s, runs: upsertRun(s.runs, a.run) };
    case "talks":
      return { ...s, talks: a.talks };
    case "meetings": {
      const asks = a.meetings.filter((m) => !m.endedAt && !m.dismissedAt).map((m) => ({ groupId: m.groupId, minutes: null, speakers: m.speakers, accepted: !!m.acceptedAt }));
      const ended = a.meetings
        .filter((m) => m.endedAt && m.acceptedAt && !m.projectId && m.projectSuggestions.length && a.now - Date.parse(m.endedAt) < ENDED_SHOWN_MS)
        .map((m) => ({ groupId: m.groupId, projects: m.projectSuggestions.map((p) => ({ id: p.id, name: p.name })) }));
      // 이미 받은 이벤트(권함 분·화자 수)는 두고 모자란 것만 채운다
      const mergedAsks = [...s.asks, ...asks.filter((x) => !s.asks.some((y) => y.groupId === x.groupId))];
      const mergedEnded = [...s.ended, ...ended.filter((x) => !s.ended.some((y) => y.groupId === x.groupId))];
      return { ...s, asks: mergedAsks, ended: mergedEnded };
    }
    case "asked":
      return a.accepted === null ? { ...s, asks: s.asks.filter((x) => x.groupId !== a.groupId) } : { ...s, asks: s.asks.map((x) => (x.groupId === a.groupId ? { ...x, accepted: a.accepted! } : x)) };
    case "picked":
      return { ...s, ended: s.ended.filter((x) => x.groupId !== a.groupId) };
    case "core":
      return applyCore(s, a.e);
    default:
      return s;
  }
}

function applyCore(s: HeardHomeState, e: CoreEvent): HeardHomeState {
  const d = e.data;
  const groupId = num(d.groupId);
  switch (e.type) {
    case "command.run": {
      const r = runOfEvent(d);
      return r ? { ...s, runs: upsertRun(s.runs, r) } : s;
    }
    case "meeting.suggest":
      if (groupId === null || s.asks.some((x) => x.groupId === groupId)) return s;
      return { ...s, asks: [...s.asks, { groupId, minutes: num(d.minutes), speakers: num(d.speakers), accepted: false }] };
    case "meeting.accepted":
      return groupId === null ? s : heardReduce(s, { t: "asked", groupId, accepted: true });
    case "meeting.ended": {
      if (groupId === null) return s;
      const projects = Array.isArray(d.projects)
        ? (d.projects as unknown[]).filter((p): p is { id: string; name: string } => !!p && typeof (p as { id?: unknown }).id === "string" && typeof (p as { name?: unknown }).name === "string")
        : [];
      const asks = s.asks.filter((x) => x.groupId !== groupId);
      const ended = projects.length && !s.ended.some((x) => x.groupId === groupId) ? [...s.ended, { groupId, projects }] : s.ended;
      return { ...s, asks, ended };
    }
    case "talk.project":
      return groupId === null ? s : { ...s, ended: s.ended.filter((x) => x.groupId !== groupId) };
    default:
      return s;
  }
}

/** 소리가 이만큼 안에 왔으면 듣는 중(core today.ts g2Brief·g2-live.ts micText 와 같은 30초) */
export const FRESH_MS = 30_000;

/**
 * 듣는 중인가: 이 기기 폰 마이크가 켜짐(켜는 중·대체 묻는 중 포함) · 실시간 자료의 기기가 마이크를 켜고 30초 안에 소리를 보냄 ·
 * /api/today g2 가 listening. 셋 가운데 하나면 실시간 화면.
 */
export function isListening(live: LiveModel | null, g2: Today["g2"] | undefined, phoneOn: boolean, now: number): boolean {
  if (phoneOn) return true;
  const d = live?.device;
  if (d && d.micOn !== false && d.lastFrameAt && now - Date.parse(d.lastFrameAt) < FRESH_MS) return true;
  return g2?.state === "listening";
}

/** 오늘 명령만(한국 날짜) — 시각을 모르는 줄(createdAt 없음)은 방금 온 이벤트라 둔다 */
export function todayRuns(runs: readonly CommandRunView[], now: number): CommandRunView[] {
  const day = (t: number) => localDay(t);
  const today = day(now);
  return runs.filter((r) => !r.createdAt || day(Date.parse(r.createdAt)) === today);
}

export const kstToday = (now: number): string => localDay(now);

/** /api/g2/live(SSE)를 붙여 snapshot·live·state 를 dispatch 로. 닫는 함수를 돌려준다(make 는 시험이 가짜 SourceLike 를 넣는다) */
export function openLiveFeed(dispatch: (a: HeardAction) => void, make: (url: string) => SourceLike = (u) => new EventSource(u) as unknown as SourceLike): () => void {
  const es = make(G2_LIVE_URL);
  const parse = <T>(ev: MessageEvent): T | null => {
    try {
      return JSON.parse(String(ev.data)) as T;
    } catch {
      return null;
    }
  };
  es.addEventListener("snapshot", (ev) => {
    const s = parse<LiveSnapshot>(ev);
    if (s) dispatch({ t: "snapshot", s });
  });
  es.addEventListener("live", (ev) => {
    const e = parse<LiveEvent>(ev);
    if (e) dispatch({ t: "live", e });
  });
  es.addEventListener("state", (ev) => {
    const s = parse<{ devices: LiveState[] }>(ev);
    if (s && Array.isArray(s.devices)) dispatch({ t: "state", devices: s.devices });
  });
  return () => es.close();
}

const post = (body: unknown = {}) => ({ method: "POST", body: JSON.stringify(body) }) as const;

/** 들은 것 첫 화면이 부르는 API(core api/candidates.ts·insights.ts) */
export const heardApi = {
  meetings: () => call<{ meetings: MeetingRow[] }>("/api/heard/meetings"),
  acceptMeeting: (groupId: number) => call<{ meeting: MeetingRow }>(`/api/heard/meetings/${groupId}/accept`, post()),
  dismissMeeting: (groupId: number) => call<{ meeting: MeetingRow }>(`/api/heard/meetings/${groupId}/dismiss`, post()),
  pickProject: (groupId: number, projectId: string | null) => call<unknown>(`/api/talks/${groupId}/project`, post({ projectId })),
  todayTalks: (day: string) => call<{ talks: GlanceTalk[]; discarded?: number }>(`/api/insights/talks?from=${day}&to=${day}`),
};
export type HeardApi = typeof heardApi;

export interface HeardActions {
  /** 「회의록 쓸까요?」 — 한 번만 부른다(누르는 중·이미 켠 것은 다시 안 부름) */
  acceptMeeting(groupId: number): Promise<void>;
  dismissMeeting(groupId: number): Promise<void>;
  /** 끝난 회의를 프로젝트에 붙이기(null = 안 붙임 — 권함만 닫는다) */
  pickProject(groupId: number, projectId: string | null): Promise<void>;
}

/** 단추 일. 같은 묶음의 일이 도는 중이면 다시 부르지 않는다 — 켜기 API 는 한 번만(core 도 accepted_at 을 COALESCE 로 한 번) */
export function heardActions(a: Pick<HeardApi, "acceptMeeting" | "dismissMeeting" | "pickProject">, o: { dispatch: (x: HeardAction) => void; onError: (e: unknown) => void; busy?: (key: string | null) => void }): HeardActions {
  const inflight = new Set<string>();
  const done = new Set<string>();
  const run = async (key: string, f: () => Promise<void>) => {
    if (inflight.has(key) || done.has(key)) return;
    inflight.add(key);
    o.busy?.(key);
    try {
      await f();
      done.add(key);
    } catch (e) {
      o.onError(e);
    } finally {
      inflight.delete(key);
      o.busy?.(null);
    }
  };
  return {
    acceptMeeting: (groupId) =>
      run(`meeting:${groupId}`, async () => {
        await a.acceptMeeting(groupId);
        o.dispatch({ t: "asked", groupId, accepted: true });
      }),
    dismissMeeting: (groupId) =>
      run(`meeting:${groupId}`, async () => {
        await a.dismissMeeting(groupId);
        o.dispatch({ t: "asked", groupId, accepted: null });
      }),
    pickProject: (groupId, projectId) =>
      run(`project:${groupId}`, async () => {
        if (projectId !== null) await a.pickProject(groupId, projectId);
        o.dispatch({ t: "picked", groupId });
      }),
  };
}
