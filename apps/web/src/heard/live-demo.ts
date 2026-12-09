// 듣는 중 미리 보기(가짜 자막) — 안경·마이크 없이 「듣는 중」 판이 어떻게 보이는지 본다.
//   #/heard/live?demo   지어낸 대화가 4초마다 한 문장씩 흐른다(요점·명령 결과·회의록 권함 포함).
//   #/heard?demo=ended  오늘 가장 최근 대화를 「방금 끝난 대화」로 보인다(프로젝트 권함·후보).
//   흐름: 듣는 중 → 접기(#/heard?demo, 단추 「듣는 중」·자리 줄 숨쉼) → 다시 펴기 → 그만 듣기(자막이 접히며 #/heard?demo=ended).
// 화면 상태는 heardReduce 가 접는 것과 같은 액션만 쓴다 — 서버에는 아무것도 쓰지 않는다.
// 자료는 모두 지어낸 것(사람·곳 이름 포함).
import type { LiveCaption, LiveDevice, LiveSnapshot, LiveState } from "../g2-live.ts";
import type { CommandRunView } from "./commands.tsx";
import type { HeardAction } from "./heard-home-model.ts";

export const DEMO_DEVICE = "demo-glasses";
export const DEMO_GROUP = 990_001;

/** 지어낸 회의 한 토막: [화자, 문장, 번역(외국어일 때)] */
export const DEMO_LINES: [string, string][] = [
  ["1", "그럼 이번 분기 목표부터 다시 볼까요."],
  ["2", "들은 것 화면은 자막을 크게, 나머지는 아래로 내리는 쪽이 좋겠어요."],
  ["1", "맞아요. 말하는 동안에는 글자만 보이면 돼요."],
  ["3", "요점은 옆에 조용히 쌓이고, 끝나면 한 장으로 정리되고요."],
  ["2", "명령은 영수증처럼 한 줄로 남기면 되돌리기도 쉽고요."],
  ["1", "좋아요. 금요일까지 시안 하나 더 만들어 볼게요."],
  ["3", "그 전에 목요일 오후에 한 번 짧게 맞춰 봐요."],
  ["1", "목요일 세 시 괜찮아요. 회의실은 제가 잡을게요."],
  ["2", "그럼 오늘 정한 건 메모로 남겨 둘게요."],
  ["3", "고마워요. 다음엔 숫자 요약 칸도 같이 봐요."],
];

const iso = (ms: number) => new Date(ms).toISOString();

export function demoCaption(i: number, startMs: number): LiveCaption {
  const [speaker, text] = DEMO_LINES[i % DEMO_LINES.length]!;
  const at = startMs + i * 4_000;
  return { id: 1_000 + i, at: iso(at), endAt: iso(at + 3_500), text, final: true, speaker, stream: 1, lang: "ko" };
}

/** 말하는 중 문장: i 번째 줄의 앞 절반 */
export function demoInterim(i: number, now: number): LiveCaption {
  const [speaker, text] = DEMO_LINES[i % DEMO_LINES.length]!;
  const words = text.split(" ");
  return { id: 1_000 + i, at: iso(now), text: words.slice(0, Math.max(2, Math.ceil(words.length / 2))).join(" "), final: false, speaker, stream: 1, lang: "ko" };
}

/** 처음 보이는 판: 확정 문장 shown 개 + 말하는 중 한 문장 */
export function demoSnapshot(now: number, shown = 6): LiveSnapshot {
  const startMs = now - 23 * 60_000;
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
        title: "금요일까지 들은 것 시안 하나 더",
        quote: "금요일까지 시안 하나 더 만들어 볼게요.",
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
        title: "목요일 15:00 시안 맞춰 보기",
        quote: "목요일 세 시 괜찮아요.",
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
    recap: { lines: ["자막은 크게, 나머지는 아래로", "요점은 옆에 쌓이고 끝나면 한 장으로", "금요일까지 시안 하나 더"], at: iso(now - 30_000) },
    situation: { text: "회의실 · 셋이 디자인 이야기", at: iso(now - 60_000) },
    song: "",
    waits: [],
    notes: null,
  };
  return { at: iso(now), devices: [device] };
}

export function demoRuns(now: number): CommandRunView[] {
  return [
    { id: 880_002, status: "done", action: "todo.add", notice: "목요일 15:00 시안 맞춰 보기를 일정에 넣었어요", reversible: true, via: "glass", createdAt: iso(now - 40_000) },
    { id: 880_001, status: "done", action: "todo.add", notice: "할 일에 「회의실 잡기」를 넣었어요", reversible: true, via: "glass", createdAt: iso(now - 4 * 60_000) },
  ];
}

/** 처음 한 번에 넣는 액션: 판 · 명령 결과 · 회의록 권함 */
export function demoStart(now: number): HeardAction[] {
  return [
    { t: "snapshot", s: demoSnapshot(now) },
    { t: "runs", runs: demoRuns(now) },
    { t: "core", e: { type: "meeting.suggest", data: { groupId: DEMO_GROUP, minutes: 12, speakers: 3 }, replay: false } },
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

/** 주소에 ?demo 가 있나(미리 보기 전용) */
export function demoMode(hash: string): "live" | "ended" | null {
  const q = hash.split("?")[1] ?? "";
  const p = new URLSearchParams(q);
  if (!p.has("demo")) return null;
  return p.get("demo") === "ended" ? "ended" : "live";
}
