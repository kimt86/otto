// 들은 것 첫 화면(U44): 가짜 SSE(/api/g2/live 와 /api/events 를 SourceLike 가짜로)에서 나온 것을 heardReduce 로 접어 정적 그림으로 본다.
// 단추 일은 가짜 fetch 로 실제 commandsApi·heardApi·candidatesApi 를 부른다. 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { candidateActions } from "../candidates/candidate-box.tsx";
import { candidatesApi, type Candidate } from "../candidates/candidates-api.ts";
import { EventsConnection, type SourceLike } from "../events.ts";
import type { LiveDevice, LiveSnapshot } from "../g2-live.ts";
import { commandActions, commandsApi, isWakeText, upsertRun, type CommandRunView } from "./commands.tsx";
import { coreHandlers } from "./core-events.ts";
import { HeardHomeBody, startMic, type HeardHomeBodyProps } from "./heard-home.tsx";
import { heardActions, heardApi, heardReduce, initialHeard, isListening, openLiveFeed, type HeardAction, type HeardHomeState } from "./heard-home-model.ts";
import { TalkCandidatesBody } from "./talk-candidates.tsx";

const NOW = Date.parse("2026-12-08T05:00:00.000Z"); // 한국 14:00

afterEach(() => vi.unstubAllGlobals());

/** 가짜 SSE 소스: 처리기를 모아 두고 emit 으로 이벤트를 낸다 */
class FakeSource implements SourceLike {
  readyState = 1;
  onopen: ((ev: Event) => unknown) | null = null;
  onerror: ((ev: Event) => unknown) | null = null;
  closed = false;
  private ls = new Map<string, ((ev: MessageEvent) => void)[]>();
  readonly url: string;
  constructor(url: string) {
    this.url = url;
  }
  addEventListener(type: string, fn: (ev: MessageEvent) => void) {
    this.ls.set(type, [...(this.ls.get(type) ?? []), fn]);
  }
  close() {
    this.closed = true;
  }
  emit(type: string, data: unknown, id = "") {
    for (const fn of this.ls.get(type) ?? []) fn({ data: JSON.stringify(data), lastEventId: id } as MessageEvent);
  }
}

/** 상태를 접는 가짜 화면: 실시간 소스 + 전역 이벤트 연결(EventsConnection)을 가짜로 붙인다 */
function harness() {
  let s: HeardHomeState = initialHeard();
  const dispatch = (a: HeardAction) => void (s = heardReduce(s, a));
  const sources: FakeSource[] = [];
  const make = (u: string) => {
    const f = new FakeSource(u);
    sources.push(f);
    return f;
  };
  const close = openLiveFeed(dispatch, make);
  const conn = new EventsConnection("/api/events", coreHandlers((e) => dispatch({ t: "core", e })), { make, setTimer: () => 0, clearTimer: () => {} });
  conn.start();
  const live = sources.find((x) => x.url === "/api/g2/live")!;
  const events = sources.find((x) => x.url === "/api/events")!;
  events.onopen?.(new Event("open"));
  events.emit("ready", { lastId: 0 }, "0");
  return { get: () => s, dispatch, live, events, close, conn };
}

const device = (o: Partial<LiveDevice> = {}): LiveDevice => ({
  deviceId: "glass-fake-0001",
  connectedAt: "2026-12-08T04:30:00.000Z",
  lastFrameAt: new Date(NOW - 3_000).toISOString(),
  micOn: true,
  micHold: null,
  battery: 70,
  glasses: "connected",
  percent: 100,
  translate: true,
  liveNotes: false,
  conversation: { id: 41, startedAt: "2026-12-08T04:40:00.000Z", endedAt: "2026-12-08T04:59:00.000Z" },
  captions: [
    { id: 1, at: "2026-12-08T04:58:00.000Z", text: "가짜 회의 첫 문장입니다", final: true, speaker: "1" },
    { id: 2, at: "2026-12-08T04:58:30.000Z", text: "다음 주 출시 일정 맞춰 봐요", final: true, speaker: "2" },
  ],
  hints: [],
  interim: null,
  interimKo: null,
  recap: { lines: ["출시 일정을 다음 주로 잡음"], at: "2026-12-08T04:59:00.000Z" },
  situation: null,
  song: "",
  waits: [],
  ...o,
});
const snapshot = (devices: LiveDevice[]): LiveSnapshot => ({ at: new Date(NOW).toISOString(), devices });

const noop = { acceptMeeting: async () => {}, dismissMeeting: async () => {}, pickProject: async () => {} };
const render = (s: HeardHomeState, o: Partial<HeardHomeBodyProps> = {}) =>
  renderToStaticMarkup(
    <HeardHomeBody
      s={s}
      listening={isListening(s.live, undefined, false, NOW)}
      now={NOW}
      choice="glasses"
      busy={null}
      undoBusy={null}
      act={noop}
      cmd={{ undo: async () => {} }}
      onChoose={() => {}}
      onStart={() => {}}
      {...o}
    />,
  );

/** 가짜 fetch: 부른 주소·방법·몸을 적고 route 가 답을 정한다 */
function fakeFetch(route: (url: string, init?: RequestInit) => unknown) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null });
      return Response.json(route(url, init));
    }),
  );
  return calls;
}

describe("듣는 중이면 실시간, 아니면 켜기와 오늘 대화", () => {
  it("가짜 SSE 스냅숏의 안경이 소리를 보내는 중이면 자막·요점이 보이고 켜기 단추가 없다", () => {
    const h = harness();
    h.live.emit("snapshot", snapshot([device()]));
    h.live.emit("live", { t: "caption", deviceId: "glass-fake-0001", c: { id: 3, at: "2026-12-08T04:59:40.000Z", text: "그럼 금요일까지 정리할게요", final: false } });
    const s = h.get();
    expect(isListening(s.live, undefined, false, NOW)).toBe(true);
    const html = render(s);
    expect(html).toContain('data-listening="1"');
    expect(html).toContain('data-block="heard-live"');
    expect(html).toContain("가짜 회의 첫 문장입니다");
    expect(html).toContain("다음 주 출시 일정 맞춰 봐요");
    expect(html).toContain("그럼 금요일까지 정리할게요"); // 말하는 중 자막
    expect(html).toContain('data-block="recap"');
    expect(html).toContain("출시 일정을 다음 주로 잡음");
    expect(html).not.toContain("data-heard-start");
    expect(html).not.toContain('data-block="heard-start"');
    expect(html).not.toContain('data-block="today-talks"');
    h.close();
    expect(h.live.closed).toBe(true);
  });

  it("붙은 기기가 없거나 마이크가 멈췄거나 소리가 30초 넘게 안 오면 켜기 단추·기기 고르기(안경·폰·바깥 마이크)·오늘 대화 목록", () => {
    for (const devs of [[], [device({ micOn: false, micHold: "case" })], [device({ lastFrameAt: new Date(NOW - 60_000).toISOString() })]]) {
      const h = harness();
      h.live.emit("snapshot", snapshot(devs));
      h.dispatch({
        t: "talks",
        talks: [{ id: 41, startedAt: "2026-12-08T01:00:00.000Z", endedAt: "2026-12-08T01:30:00.000Z", conversations: 1, segments: 40, chars: 900, state: "done", summary: "가짜 주간 회의, 출시 일정", summaryState: "ready" }],
      });
      const html = render(h.get());
      expect(html).toContain('data-listening="0"');
      expect(html).toContain("data-heard-start");
      expect(html).toContain('role="radiogroup"');
      for (const m of ["glasses", "phone", "external"]) expect(html).toContain(`data-mic="${m}"`);
      expect(html).toContain(">바깥 마이크<");
      expect(html).toContain('data-block="today-talks"');
      expect(html).toContain('href="#/heard/talks/41"');
      expect(html).toContain("가짜 주간 회의, 출시 일정");
      expect(html).not.toContain('data-block="heard-live"');
    }
  });

  it("오늘 대화가 아직 없으면 안내, 받는 중이면 뼈대", () => {
    expect(render(initialHeard())).toContain("오늘 대화 불러오는 중");
    expect(render({ ...initialHeard(), talks: [] })).toContain("오늘 들은 대화가 아직 없어요");
  });

  it("폰 마이크가 켜져 있거나 /api/today 가 listening 이면 듣는 중", () => {
    expect(isListening(null, undefined, true, NOW)).toBe(true);
    expect(isListening(null, { state: "listening", battery: null, talksToday: 0 }, false, NOW)).toBe(true);
    expect(isListening(null, { state: "quiet", battery: null, talksToday: 0 }, false, NOW)).toBe(false);
  });

  it("켜기: 폰은 이 기기 마이크를 켜고, 안경·바깥 마이크는 기기 칸으로", () => {
    const did: string[] = [];
    const o = { phone: () => void did.push("phone"), go: (h: string) => void did.push(h) };
    startMic("phone", o);
    startMic("glasses", o);
    startMic("external", o);
    expect(did).toEqual(["phone", "#/heard/device", "#/heard/device"]);
  });
});

describe("명령 결과 줄과 되돌리기", () => {
  it("command.run 이벤트(가짜 SSE)가 오면 「되돌리기」 줄이 생기고, 누르면 undo API 를 부른다", async () => {
    const h = harness();
    h.live.emit("snapshot", snapshot([device()]));
    h.events.emit("command.run", { ts: "2026-12-08T05:00:00.000Z", id: 12, status: "done", action: "google.calendar_create_event", notice: "내일 15:00 치과 넣었어요", reversible: true, via: "glass", threadId: null, createdAt: "2026-12-08T04:59:50.000Z" }, "5");
    const html = render(h.get());
    expect(html).toContain('data-block="command-runs"');
    expect(html).toContain("내일 15:00 치과 넣었어요");
    expect(html).toContain('data-undo="12"');
    expect(html).toContain(">되돌리기<");

    const calls = fakeFetch(() => ({ status: "undone", notice: "되돌렸어요 — 내일 15:00 치과", run: { id: 12, status: "undone", action: "google.calendar_create_event", notice: "내일 15:00 치과 넣었어요", reversible: true, via: "glass", createdAt: "2026-12-08T04:59:50.000Z" } }));
    const act = commandActions(commandsApi, { onRun: (run) => h.dispatch({ t: "run", run }), onError: (e) => { throw e; } });
    await Promise.all([act.undo(12), act.undo(12)]); // 두 번 눌러도 한 번
    expect(calls).toEqual([{ url: "/api/commands/12/undo", method: "POST", body: {} }]);
    const after = render(h.get());
    expect(after).not.toContain('data-undo="12"');
    expect(after).toContain("되돌림");
  });

  it("되돌릴 수 없는 것·확인 카드로 간 것·실패는 단추 없이 줄만, 듣지 않을 때도 오늘 명령 결과가 보인다(알림을 눌러 들어온 때)", () => {
    let s = initialHeard();
    const r = (id: number, o: Partial<CommandRunView>): CommandRunView => ({ id, status: "done", action: "x", notice: `가짜 명령 ${id}`, reversible: true, via: "input", createdAt: "2026-12-08T04:00:00.000Z", ...o });
    s = heardReduce(s, { t: "runs", runs: [r(1, { status: "asked", reversible: false }), r(2, { status: "failed" }), r(3, {}), r(4, { createdAt: "2026-12-06T04:00:00.000Z" })] });
    const html = render({ ...s, talks: [] });
    expect(html).toContain('data-listening="0"');
    expect(html.match(/data-undo=/g)).toHaveLength(1);
    expect(html).toContain('data-undo="3"');
    expect(html).not.toContain("가짜 명령 4"); // 지난날 것은 뺀다
    expect(upsertRun([r(1, {})], r(1, { status: "undone" }))[0]!.status).toBe("undone");
  });
});

describe("회의록 권함", () => {
  it("meeting.suggest 이벤트가 오면 「회의록 쓸까요?」 단추가 생기고, 누르면 켜기 API 를 한 번만 부른다", async () => {
    const h = harness();
    h.live.emit("snapshot", snapshot([device()]));
    h.events.emit("meeting.suggest", { ts: "x", groupId: 41, deviceId: "glass-fake-0001", startedAt: "2026-12-08T04:40:00.000Z", minutes: 12, speakers: 3 }, "6");
    const html = render(h.get());
    expect(html).toContain('data-meeting-accept="41"');
    expect(html).toContain("회의록 쓸까요?");
    expect(html).toContain("12분째");

    const calls = fakeFetch(() => ({ meeting: {} }));
    const act = heardActions(heardApi, { dispatch: h.dispatch, onError: (e) => { throw e; } });
    await Promise.all([act.acceptMeeting(41), act.acceptMeeting(41)]);
    await act.acceptMeeting(41);
    expect(calls).toEqual([{ url: "/api/heard/meetings/41/accept", method: "POST", body: {} }]);
    const after = render(h.get());
    expect(after).not.toContain('data-meeting-accept="41"');
    expect(after).toContain("회의록을 쓰는 중이에요");
  });

  it("회의가 끝나면(meeting.ended) 권한 프로젝트를 확인받고, 고르면 POST /api/talks/:id/project, 안 붙임은 API 없이 닫는다", async () => {
    const h = harness();
    h.events.emit("meeting.suggest", { groupId: 41, minutes: 12, speakers: 3 }, "6");
    h.events.emit("meeting.accepted", { groupId: 41 }, "7");
    h.events.emit("meeting.ended", { groupId: 41, projects: [{ id: "p-fake", name: "가짜앱" }] }, "8");
    h.events.emit("meeting.ended", { groupId: 42, projects: [{ id: "p-fake", name: "가짜앱" }] }, "9");
    let html = render(h.get());
    expect(html).not.toContain('data-meeting-accept="41"');
    expect(html).toContain('data-meeting-ended="41"');
    expect(html).toContain('data-project-pick="p-fake"');
    expect(html).toContain("어느 프로젝트에 붙일까요?");

    const calls = fakeFetch(() => ({ ok: true }));
    const act = heardActions(heardApi, { dispatch: h.dispatch, onError: (e) => { throw e; } });
    await act.pickProject(41, "p-fake");
    await act.pickProject(42, null);
    expect(calls).toEqual([{ url: "/api/talks/41/project", method: "POST", body: { projectId: "p-fake" } }]);
    html = render(h.get());
    expect(html).not.toContain("data-meeting-ended");
  });

  it("처음 열 때 /api/heard/meetings 에서 진행 중 권함과 12시간 안에 끝난 미정 회의를 채운다", () => {
    const m = (groupId: number, o: Record<string, unknown>) => ({ groupId, startedAt: "2026-12-08T03:00:00.000Z", speakers: 2, acceptedAt: null, dismissedAt: null, endedAt: null, projectSuggestions: [], projectId: null, ...o });
    const s = heardReduce(initialHeard(), {
      t: "meetings",
      now: NOW,
      meetings: [
        m(1, {}),
        m(2, { dismissedAt: "x" }),
        m(3, { acceptedAt: "a", endedAt: "2026-12-08T04:00:00.000Z", projectSuggestions: [{ id: "p", name: "가짜앱" }] }),
        m(4, { acceptedAt: "a", endedAt: "2026-12-07T04:00:00.000Z", projectSuggestions: [{ id: "p", name: "가짜앱" }] }),
        m(5, { acceptedAt: "a", endedAt: "2026-12-08T04:00:00.000Z", projectSuggestions: [{ id: "p", name: "가짜앱" }], projectId: "p" }),
      ] as never,
    });
    expect(s.asks.map((x) => x.groupId)).toEqual([1]);
    expect(s.ended.map((x) => x.groupId)).toEqual([3]);
  });
});

describe("대화 상세의 후보함", () => {
  const cand = (id: number, o: Partial<Candidate> = {}): Candidate => ({
    id,
    kind: "todo",
    text: `가짜 후보 ${id}`,
    dueDate: null,
    dueTime: null,
    talkRef: "talk:41",
    talk: { id: 41, startedAt: "2026-12-08T01:00:00.000Z", title: "가짜 주간 회의" },
    projectId: null,
    projectName: null,
    status: "pending",
    todoId: null,
    recordLineId: null,
    createdAt: "2026-12-08T02:00:00.000Z",
    decidedAt: null,
    ...o,
  });

  it("후보 줄마다 출처 대화 한 줄이 있고, 넣기·버리기가 후보 API 를 부른다", async () => {
    const calls = fakeFetch((url) =>
      url.endsWith("/candidates")
        ? { candidates: [cand(1), cand(2, { kind: "promise", dueDate: "2026-12-12", dueTime: "15:00" }), cand(3, { status: "accepted" })] }
        : url.endsWith("/accept")
          ? { candidate: cand(1, { status: "accepted" }), todo: { id: 9, title: "가짜 후보 1" }, recordLineId: null }
          : { candidate: cand(2, { status: "dropped" }) },
    );
    const r = await candidatesApi.ofTalk(41);
    let items: Candidate[] | null = r.candidates;
    const html = renderToStaticMarkup(<TalkCandidatesBody items={items} act={{ accept: async () => {}, drop: async () => {} }} />);
    expect(html).toContain('data-block="talk-candidates"');
    expect(html.match(/data-candidate=/g)).toHaveLength(3);
    expect(html.match(/data-talk="41"/g)).toHaveLength(3);
    expect(html).toContain("12월 8일(화) 10:00 대화, 가짜 주간 회의");
    expect(html).toContain("기다리는 것 2");

    const act = candidateActions(candidatesApi, { onDecided: (c) => (items = items!.map((x) => (x.id === c.id ? c : x))), onError: (e) => { throw e; } });
    await act.accept(1);
    await act.drop(2);
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ["GET", "/api/talks/41/candidates"],
      ["POST", "/api/candidates/1/accept"],
      ["POST", "/api/candidates/2/drop"],
    ]);
    expect(items!.map((c) => c.status)).toEqual(["accepted", "dropped", "accepted"]);
  });
});

describe("「오토야」 글 알아보기", () => {
  it("「오토야·오토 야·오토님」으로 시작하면 명령, 「오토캠핑」·중간의 「오토야」는 아님", () => {
    for (const t of ["오토야 내일 3시 치과 넣어", "  오토 야, 취소", "오토님 할 일 장보기 넣어", "어 오토야 되돌려"]) expect(isWakeText(t), t).toBe(true);
    for (const t of ["오토캠핑 예약해 줘", "내일 오토야 치과", "오토야구 결과", "오토, 일정 알려 줘"]) expect(isWakeText(t), t).toBe(false);
  });
});
