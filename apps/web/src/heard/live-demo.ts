// 듣는 중 미리 보기(가짜 자막) — 안경·마이크 없이 「듣는 중」 판이 어떻게 보이는지 본다.
//   #/heard/live?demo   지어낸 대화가 4초마다 한 문장씩 흐른다(요점·명령 결과·회의록 권함 포함).
//   #/heard?demo=ended  오늘 가장 최근 대화를 「방금 끝난 대화」로 보인다(프로젝트 권함·후보).
//   뒤 작업이 꺼진 core(미리 보기·시험 — /api/status background:false)에서는 들은 것 「듣기」 단추가 곧장 #/heard/live?demo 로 간다.
//   흐름: 듣는 중 → 접기(#/heard?demo, 단추 「듣는 중」·자리 줄 숨쉼) → 다시 펴기 → 그만 듣기(자막이 접히며 #/heard?demo=ended).
// 화면 상태는 heardReduce 가 접는 것과 같은 액션만 쓴다 — 서버에는 아무것도 쓰지 않는다.
// 자료는 모두 지어낸 것(사람·곳 이름 포함).
import { localDay } from "@otto/shared/tz";
import type { Candidate } from "../candidates/candidates-api.ts";
import type { LiveCaption, LiveDevice, LiveSnapshot, LiveState } from "../g2-live.ts";
import type { CommandRunView } from "./commands.tsx";
import type { HeardAction } from "./heard-home-model.ts";
import { t as tr } from "../i18n.ts";

export const DEMO_DEVICE = "demo-glasses";
export const DEMO_GROUP = 990_001;

/** 지어낸 회의 한 토막: [화자, 문장] — 문장은 지금 언어(글 묶음 heard.demoLine1~10) */
export function demoLines(): [string, string][] {
  return [
    ["1", tr("heard.demoLine1")],
    ["2", tr("heard.demoLine2")],
    ["1", tr("heard.demoLine3")],
    ["3", tr("heard.demoLine4")],
    ["2", tr("heard.demoLine5")],
    ["1", tr("heard.demoLine6")],
    ["3", tr("heard.demoLine7")],
    ["1", tr("heard.demoLine8")],
    ["2", tr("heard.demoLine9")],
    ["3", tr("heard.demoLine10")],
  ];
}

const iso = (ms: number) => new Date(ms).toISOString();

/** 지어낸 대화가 이어진 분 — 머리 경과 시간(22:5x)·회의 감지 줄(「23분째」)·「방금 대화」 범위가 모두 이 값을 쓴다 */
export const DEMO_TALK_MIN = 23;

export function demoCaption(i: number, startMs: number): LiveCaption {
  const lines = demoLines();
  const [speaker, text] = lines[i % lines.length]!;
  const at = startMs + i * 4_000;
  return { id: 1_000 + i, at: iso(at), endAt: iso(at + 3_500), text, final: true, speaker, stream: 1, lang: "ko" };
}

/** 말하는 중 문장: i 번째 줄의 앞 절반 */
export function demoInterim(i: number, now: number): LiveCaption {
  const lines = demoLines();
  const [speaker, text] = lines[i % lines.length]!;
  const words = text.split(" ");
  return { id: 1_000 + i, at: iso(now), text: words.slice(0, Math.max(2, Math.ceil(words.length / 2))).join(" "), final: false, speaker, stream: 1, lang: "ko" };
}

/** 처음 보이는 판: 확정 문장 shown 개 + 말하는 중 한 문장 */
export function demoSnapshot(now: number, shown = 6): LiveSnapshot {
  const startMs = now - DEMO_TALK_MIN * 60_000;
  const capStart = now - shown * 4_000;
  const device: LiveDevice = {
    deviceId: DEMO_DEVICE,
    connectedAt: iso(startMs - 5 * 60_000),
    lastFrameAt: iso(now),
    micOn: true,
    micHold: null,
    battery: 72,
    glasses: "connected",
    percent: 99,
    translate: false,
    liveNotes: false,
    conversation: { id: DEMO_GROUP, startedAt: iso(startMs), endedAt: iso(now) },
    captions: Array.from({ length: shown }, (_, i) => demoCaption(i, capStart)),
    hints: [
      {
        id: 77_001,
        scene: "commitment",
        kind: "task",
        title: tr("heard.demoHint1Title"),
        quote: tr("heard.demoHint1Quote"),
        due: null,
        dueTime: null,
        saidAt: iso(now - 9_000),
        createdAt: iso(now - 8_000),
        shown: "glasses",
        shownAt: iso(now - 8_000),
      },
      {
        id: 77_002,
        scene: "commitment",
        kind: "event",
        title: tr("heard.demoHint2Title"),
        quote: tr("heard.demoHint2Quote"),
        due: null,
        dueTime: "15:00",
        saidAt: iso(now - 3_000),
        createdAt: iso(now - 2_000),
        shown: "glasses",
        shownAt: iso(now - 2_000),
      },
    ],
    interim: demoInterim(shown, now),
    interimKo: null,
    recap: { lines: [tr("heard.demoRecap1"), tr("heard.demoRecap2"), tr("heard.demoRecap3")], at: iso(now - 30_000) },
    situation: { text: tr("heard.demoSituation"), at: iso(now - 60_000) },
    song: "",
    waits: [],
    notes: null,
  };
  return { at: iso(now), devices: [device] };
}

export function demoRuns(now: number): CommandRunView[] {
  return [
    { id: 880_002, status: "done", action: "todo.add", notice: tr("heard.demoRun2"), reversible: true, via: "glass", createdAt: iso(now - 40_000) },
    { id: 880_001, status: "done", action: "todo.add", notice: tr("heard.demoRun1"), reversible: true, via: "glass", createdAt: iso(now - 4 * 60_000) },
  ];
}

/** 처음 한 번에 넣는 액션: 판 · 명령 결과 · 회의록 권함 */
export function demoStart(now: number): HeardAction[] {
  return [
    { t: "snapshot", s: demoSnapshot(now) },
    { t: "runs", runs: demoRuns(now) },
    { t: "core", e: { type: "meeting.suggest", data: { groupId: DEMO_GROUP, minutes: DEMO_TALK_MIN, speakers: 3 }, replay: false } },
  ];
}

/** 이어지는 한 걸음(4초마다): 말하는 중 문장을 확정하고 다음 문장을 말하는 중으로 — 상태(lastFrameAt)도 새로 */
export function demoStep(step: number, now: number, shown = 6): HeardAction[] {
  const i = shown + step;
  const fin = { ...demoCaption(i, now - 4_000), at: iso(now - 4_000) };
  const interim = demoInterim(i + 1, now);
  const d = demoSnapshot(now).devices[0]!;
  const st: LiveState = { deviceId: d.deviceId, connectedAt: d.connectedAt, lastFrameAt: d.lastFrameAt, micOn: d.micOn, micHold: d.micHold, battery: d.battery, glasses: d.glasses, percent: d.percent, translate: d.translate, liveNotes: false };
  return [
    { t: "live", e: { t: "caption", deviceId: DEMO_DEVICE, c: fin } },
    { t: "live", e: { t: "caption", deviceId: DEMO_DEVICE, c: interim } },
    { t: "state", devices: [{ ...st, lastFrameAt: iso(now) }] },
  ];
}

/** 미리 보기를 멈출 때: 판의 기기를 비운다(가짜 듣는 중이 남지 않게) */
export function demoStop(now: number): HeardAction[] {
  return [{ t: "snapshot", s: { at: iso(now), devices: [] } }];
}

/** 「방금 대화」 미리 보기: 방금 흐른 지어낸 회의를 끝난 한 장으로(제목·요점·후보). 서버에는 없는 대화라 번호는 음수 */
export const DEMO_TALK_ID = -DEMO_GROUP;

export interface DemoTalk {
  id: number;
  startedAt: string;
  endedAt: string;
  title: string;
  summary: string;
  summaryState: "ready";
}

export function demoTalk(now: number): DemoTalk {
  return {
    id: DEMO_TALK_ID,
    startedAt: iso(now - DEMO_TALK_MIN * 60_000),
    endedAt: iso(now),
    title: tr("heard.demoTalkTitle"),
    summary: tr("heard.demoTalkSummary"),
    summaryState: "ready",
  };
}

/** 지어낸 회의에서 나온 후보 셋(번호는 음수 — 서버에 보내지 않는다) */
export function demoCandidates(now: number): Candidate[] {
  const day = (d: number) => new Date(Date.parse(`${localDay(now)}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
  const base = { talkRef: `talk:${DEMO_TALK_ID}`, talk: null, projectId: null, projectName: null, status: "pending" as const, todoId: null, recordLineId: null, createdAt: iso(now), decidedAt: null };
  return [
    { ...base, id: -1, kind: "todo", text: tr("heard.demoCand1"), dueDate: day(2), dueTime: null },
    { ...base, id: -2, kind: "promise", text: tr("heard.demoCand2"), dueDate: day(1), dueTime: "15:00" },
    { ...base, id: -3, kind: "todo", text: tr("heard.demoCand3"), dueDate: null, dueTime: null },
  ];
}

/** 미리 보기 core 인가: 뒤 작업이 꺼져 있으면(OTTO_BACKGROUND=off — 미리 보기·시험 모드) 듣기 단추가 지어낸 대화로 간다.
 *  운영 core 는 뒤 작업이 늘 켜져 있다. 옛 core(값 없음)는 운영으로 본다 */
export const isPreviewCore = (s: { background?: unknown } | null | undefined): boolean => s?.background === false;

/** 주소에 ?demo 가 있나(미리 보기 전용) */
export function demoMode(hash: string): "live" | "ended" | null {
  const q = hash.split("?")[1] ?? "";
  const p = new URLSearchParams(q);
  if (!p.has("demo")) return null;
  return p.get("demo") === "ended" ? "ended" : "live";
}
