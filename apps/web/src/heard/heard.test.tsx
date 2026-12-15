// 들은 것 새 화면(docs/design.md §5.5 — 단위 D2-7): 쉬는 중 지면 · 듣는 중 판 · 곁 지면 · 대화 지면 · 방금 대화 · 듣기 설정 · 주소.
// 시험 자료는 모두 지어낸 것. 판은 live-demo.ts 의 가짜 자막을 heardReduce 로 접어 그린다.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { G2Status, GlanceTalk, InsightDetail } from "../api.ts";
import { TabScreen } from "../App.tsx";
import type { Candidate } from "../candidates/candidates-api.ts";
import { heardScreen, parseHash } from "../nav.ts";
import { DemoJustNow, JUST_MS, lastSaidAt, PastTalksBody, recentTalk, stageOpenOf, TalkRow, talkStatus, talkTags, todayEyebrow } from "./heard.tsx";
import { dayItems, EmptyDay, lastSaidText, NOW_LINES, nowMode, PaperBody, pickQuestion, StatusLine, type NowLive, type PaperProps, type StatusLineProps } from "./paper.tsx";
import type { Picks } from "./heard-api.ts";
import type { CommandRunView } from "./commands.tsx";
import { heardReduce, initialHeard, type HeardHomeState, type MeetingRow } from "./heard-home-model.ts";
import { DeviceBody, HintsBody, SETTINGS_PARTS, secText } from "./listen-settings.tsx";
import { browserName, ConnectBody, micGuide, OMI_ID, omiUrl, MicList, micLine, micSummary, withThisBrowser, type MicsData, type MicView } from "./mics.tsx";
import { DEMO_GROUP, demoLines, DEMO_TALK_MIN, demoCandidates, demoMode, demoStart, demoStep, demoStop, demoTalk, isPreviewCore } from "./live-demo.ts";
import { LiveStageBody, stageLines, type LiveStageProps } from "./live-stage.tsx";
import { receiptText } from "./commands.tsx";
import { LeafCommands } from "./side-leaf.tsx";
import { JustNowBody, ProjectPickBody, TalkPageBody, candidateMeta, recordRows, talkSections } from "./talk-page.tsx";

const NOW = Date.parse("2026-12-09T03:00:00Z"); // 12:00 KST

const talk = (id: number, startKst: string, mins: number, o: Partial<GlanceTalk> = {}): GlanceTalk => {
  const s = Date.parse(`2026-12-09T${startKst}:00+09:00`);
  return {
    id,
    startedAt: new Date(s).toISOString(),
    endedAt: new Date(s + mins * 60_000).toISOString(),
    conversations: 1,
    segments: 8,
    chars: 400,
    state: "done",
    summary: "지어낸 요약 한 문장.",
    summaryState: "ready",
    ...o,
  };
};
const TALKS = [
  talk(31, "10:40", 25, { title: "가람이와 점심 약속", summary: "다음 주 수요일 점심을 같이 하기로 함." }),
  talk(22, "09:10", 40, { title: "주간 회의 — 화면 시안", kind: "meeting", summary: "시안 둘 중 줄 중심으로 가기로 함." }),
  talk(17, "08:05", 6, { title: "빵집 주문", summary: "식빵 두 개를 주문함." }),
];

const noop = () => {};
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const mic = (o: Partial<MicView> & Pick<MicView, "id" | "kind" | "name" | "state">): MicView => ({
  connected: o.state === "heard" || o.state === "standby" || o.state === "quiet",
  heard: o.state === "heard",
  lastSoundAt: null,
  lastSeenAt: null,
  connectedAt: null,
  battery: null,
  ...o,
});
const MICS: MicsData = {
  mics: [
    mic({ id: "g2-glasses-0001", kind: "glasses", name: "안경", state: "heard", battery: 72, lastSoundAt: iso(2000) }),
    mic({ id: "web-mac000000001", kind: "phone", name: "Mac · Chrome", state: "standby" }),
    mic({ id: "ext-pending00001", kind: "external", name: "작업실 맥", state: "pending", code: "4821", requestedAt: iso(60_000) }),
    mic({ id: "ext-old000000001", kind: "external", name: "바깥 마이크 old0", state: "offline", lastSeenAt: iso(2 * 86_400_000) }),
  ],
  selection: { pinned: null, heard: "g2-glasses-0001" },
};
const statusProps = (o: Partial<StatusLineProps> = {}): StatusLineProps => ({
  now: NOW,
  state: "idle",
  src: "안경",
  since: null,
  last: "",
  guide: "누르면 이 브라우저 마이크로 들어요. 안경·다른 마이크는 아래에서 이어요.",
  folded: true,
  pending: [],
  asks: [],
  onMics: noop,
  onListen: noop,
  onApprove: noop,
  onAcceptMeeting: noop,
  onDismissMeeting: noop,
  ...o,
});
const pickAct = { accept: noop, later: noop, drop: noop, undo: noop };
const paperProps = (talks: GlanceTalk[] | null, o: Partial<PaperProps> = {}): PaperProps => ({
  now: NOW,
  date: "2026-12-09",
  status: <StatusLine {...statusProps()} />,
  talks,
  runs: [],
  tags: new Map(),
  discarded: 0,
  justId: null,
  picks: null,
  pickBusy: null,
  pickAct,
  undoBusy: null,
  onUndo: noop,
  onMics: noop,
  onSettings: noop,
  ...o,
});
const mkCand = (id: number, o: Partial<Candidate> = {}): Candidate => ({
  id,
  kind: "todo",
  text: "지어낸 할 일",
  dueDate: null,
  dueTime: null,
  talkRef: "talk:22",
  talk: { id: 22, startedAt: TALKS[1]!.startedAt, title: "주간 회의 — 화면 시안" },
  projectId: null,
  projectName: null,
  status: "pending",
  todoId: null,
  recordLineId: null,
  createdAt: "2026-12-09T01:00:00Z",
  decidedAt: null,
  ...o,
});

const demoInterimText = (() => {
  const w = demoLines()[6]![1].split(" ");
  return w.slice(0, Math.max(2, Math.ceil(w.length / 2))).join(" ");
})();

describe("하루 지면(O-59)", () => {
  const tags = new Map([
    [22, { project: "새 화면", candidates: 2, minutes: true }],
    [31, { candidates: 1 }],
  ]);
  const runs: CommandRunView[] = [{ id: 7, status: "done", action: "record", notice: "라테 6,500원을 가계부에 넣었어요", reversible: true, via: "phone", createdAt: "2026-12-09T01:00:00Z" }];
  const html = renderToStaticMarkup(<PaperBody {...paperProps(TALKS, { tags, runs })} />);

  it("상태 줄 → 찾기·묻기 칸 → 제호(날짜 · 사실 한 줄) → 줄 목록 → 끝 낱말 — 옛 듣기 단추·마이크 칸 없음", () => {
    expect(html).toMatch(/data-block="status".*data-block="ask".*data-block="folio".*data-block="today-talks"/s);
    expect(html).toContain("12월 9일");
    expect(html).toContain("08:05부터 <b>대화 3</b>");
    expect(html).toContain("1시간 11분");
    expect(html).toContain("회의 1");
    expect(html).toContain("오토야 1");
    expect(html).toContain('placeholder="들은 것에서 찾기 · 묻기"');
    expect(html).toMatch(/오늘<\/button>.*이번 주<\/button>.*30일<\/button>/s);
    for (const no of ["heard-listen__button", 'data-block="mics"', "heard-devices"]) expect(html).not.toContain(no);
    expect(html).toMatch(/지난 날.*마이크.*듣기 설정/s);
  });

  it("대화 줄: 여백 시각·길이 · 명조 제목 + 꼬리표(후보 N 인주 · 회의록 · 프로젝트) · 회색 한 줄 요약, 새 것 위", () => {
    expect(html).toContain('<span class="hp-row__time">09:10<small>40분</small></span>');
    expect(html).toContain('<span class="hp-row__head">주간 회의 — 화면 시안</span>');
    expect(html).toMatch(/hp-row__tag hp-row__tag--seal">후보 2<.*회의록<.*새 화면</s);
    expect(html).toContain('<span class="hp-row__ai">시안 둘 중 줄 중심으로 가기로 함.</span>');
    expect(html).toContain('href="#/heard/talks/22"');
    expect([...html.matchAll(/data-(?:talk|run)="(\d+)"/g)].map((m) => m[1])).toEqual(["31", "7", "22", "17"]);
  });

  it("말 명령 단신: 그 시각에 「오토야 …」 한 줄 + 되돌리기", () => {
    expect(html).toMatch(/data-run="7".*<b>오토야<\/b>.*되돌리기/s);
  });

  it("짧은 조각·잡음은 「종일 짧은 조각 n · 버린 소리 n — 펼치기」 한 줄로 접는다", () => {
    const short = talk(50, "11:50", 1, { summary: null, summaryState: "short", segments: 2, title: null, first: "택배 왔어요." });
    const h = renderToStaticMarkup(<PaperBody {...paperProps([...TALKS, short], { discarded: 2 })} />);
    expect(h).toContain("짧은 조각 1 · 버린 소리 2");
    expect(h).toContain(">펼치기<");
    expect(h).not.toContain('data-talk="50"');
    expect(dayItems([short], [], null).folded.map((t) => t.id)).toEqual([50]);
  });

  it("상태 줄: 평소 한 줄, 허용 기다림·회의록 권함만 인주 둘째 줄 · Omi 는 「Omi」", () => {
    const calm = renderToStaticMarkup(<StatusLine {...statusProps()} />);
    expect(calm).toContain('data-state="idle"');
    expect(calm).toContain("쉬는 중");
    expect(calm).not.toContain("hp-status__warn");
    const busy = renderToStaticMarkup(
      <StatusLine
        {...statusProps({
          state: "listening",
          src: "Omi",
          since: NOW - 7 * 60_000,
          last: "그럼 포스터는 내가 맡길게.",
          pending: [MICS.mics[2]!],
          asks: [{ groupId: 4107, minutes: 23, speakers: 3, accepted: false }],
        })}
      />,
    );
    expect(busy).toContain("· Omi");
    expect(busy).toContain("11:53부터 7분");
    expect(busy).toContain("「그럼 포스터는 내가 맡길게.」");
    expect(busy).toContain("작업실 맥이(가) 연결을 기다려요 · 번호 4821");
    expect(busy).toMatch(/d-word--seal"[^>]*aria-label="작업실 맥 연결 허용"/);
    expect(busy).toContain("회의 같아요 · 23분째 · 3명<");
    expect(busy).toMatch(/>회의록 쓰기<.*>괜찮아요</s);
    expect(busy).toContain(">펴기<");
  });

  it("빈 하루: 한 문장 + 한 행동(이 브라우저로 듣기 / 마이크 연결하기)", () => {
    const h = renderToStaticMarkup(<PaperBody {...paperProps([], { empty: <EmptyDay browserOk onListen={noop} onConnect={noop} /> })} />);
    expect(h).toContain("오늘은 아직 들은 것이 없어요.");
    expect(h).toContain("이 브라우저로 듣기");
    expect(renderToStaticMarkup(<EmptyDay browserOk={false} onListen={noop} onConnect={noop} />)).toContain("마이크 연결하기");
  });

  it("오늘 고를 것: 하루 상한 셋 · 묻는 문장 · 출처 · 원문 한 문장 · 넣기·나중에·버리기 · 고른 것은 영수증 + 되돌리기", () => {
    const picks: Picks = {
      day: "2026-12-09",
      limit: 3,
      decidedToday: 1,
      items: [
        mkCand(1, { quote: { segId: 900, at: "2026-12-09T00:20:00Z", speaker: "2", text: "시안은 금요일까지 드릴게요." }, dueDate: "2026-12-11", tentative: true }),
        mkCand(2, { kind: "decision", text: "줄 중심 시안으로 간다" }),
      ],
      rest: 4,
      later: [],
      decided: [mkCand(3, { status: "accepted", decidedAt: new Date().toISOString(), text: "회의실 잡기" })],
    };
    const h = renderToStaticMarkup(<PaperBody {...paperProps(TALKS, { picks })} />);
    expect(h).toContain("오늘 고를 것");
    expect(h).toContain("1 / 하루 3");
    expect(h).toContain("「지어낸 할 일」를 할 일로 넣을까요?");
    expect(h).toContain("정한 것 「줄 중심 시안으로 간다」를 기록에 남길까요?");
    expect(h).toMatch(/09:10 주간 회의 — 화면 시안 · 12월 11일 금 · 잠정/);
    expect(h).toContain('href="#/heard/talks/22?seg=900"');
    expect(h).toContain("「시안은 금요일까지 드릴게요.」");
    expect(h).toMatch(/>넣기<.*>나중에<.*>버리기</s);
    expect(h).toMatch(/회의실 잡기.*계획에 넣음.*되돌리기/s);
    expect(h).toContain('href="#/heard/picks"');
    expect(pickQuestion({ kind: "question", text: "PDF 에 차트도 넣나?" })).toBe("「PDF 에 차트도 넣나?」 — 알아볼 일로 넣을까요?");
  });

  it("마이크 줄: 듣는 것 → 대기 → 허용 기다림(「허용」 인주) → 이 브라우저(누르면 켬) → 꺼짐, 듣는 줄은 aria-checked + 「듣는 중」", () => {
    const h = renderToStaticMarkup(<MicList data={MICS} now={NOW} thisId="web-thisbrowser01" thisName="iPhone · Safari" browserOk onPick={noop} onAuto={noop} onApprove={noop} onConnect={noop} />);
    expect([...h.matchAll(/data-mic="([^"]+)" data-state="([^"]+)"/g)].map((m) => [m[1], m[2]])).toEqual([
      ["g2-glasses-0001", "heard"],
      ["web-mac000000001", "standby"],
      ["ext-pending00001", "pending"],
      ["web-thisbrowser01", "offline"],
      ["ext-old000000001", "offline"],
    ]);
    expect(h).toMatch(/role="radio" aria-checked="true"[^>]*>.*안경.*듣는 중/);
    expect(h).not.toContain("heard-mic__chosen");
    expect(h).toContain("안경 · 듣는 중 · 배터리 72%");
    expect(h).toContain("번호 4821 · 허용을 기다려요");
    expect(h).toMatch(/d-word d-word--seal"[^>]*aria-label="작업실 맥 연결 허용"/);
    expect(h).toContain("브라우저 · 누르면 이 마이크로 들어요");
    expect(h).toContain("자동 · 가장 나중에 켠 마이크");
    expect(h).toContain("마이크 연결하기");
    // 고른 상태: 「고른 것만 듣는 중 · 자동으로」, 고른 줄이 꺼져 있으면 「고름」
    const pinned = renderToStaticMarkup(
      <MicList data={{ ...MICS, selection: { pinned: "ext-old000000001", heard: null } }} now={NOW} thisId="web-x0000000001" thisName="Mac · Chrome" browserOk={false} onPick={noop} onAuto={noop} onApprove={noop} onConnect={noop} />,
    );
    expect(pinned).toContain("고른 것만 듣는 중");
    expect(pinned).toContain(">자동으로<");
    expect(pinned).toMatch(/aria-checked="true"[^>]*>.*바깥 마이크 old0.*고름/);
    // 마이크를 못 쓰는 브라우저는 「이 브라우저」 줄이 없다
    expect(pinned).not.toContain("web-x0000000001");
  });

  it("마이크 칸 접기(O-48): 허용 기다림이 없으면 한 줄 「마이크 · 안경 ›」, 있으면 펼친 채 「허용 기다림」", () => {
    const calm: MicsData = { ...MICS, mics: MICS.mics.filter((m) => m.state !== "pending") };
    const folded = renderToStaticMarkup(<MicList data={calm} now={NOW} thisId="web-thisbrowser01" thisName="iPhone · Safari" browserOk onPick={noop} onAuto={noop} onApprove={noop} onConnect={noop} />);
    expect(folded).toMatch(/<h2 class="heard-mics__title"><button type="button" class="heard-mics__sum" aria-expanded="false"/);
    expect(folded).toContain("안경");
    expect(folded).not.toContain("heard-mics__list");
    expect(folded).not.toContain("마이크 연결하기");
    const opened = renderToStaticMarkup(<MicList data={calm} now={NOW} thisId="web-thisbrowser01" thisName="iPhone · Safari" browserOk defaultOpen onPick={noop} onAuto={noop} onApprove={noop} onConnect={noop} />);
    expect(opened).toContain('aria-expanded="true"');
    expect(opened).toContain("heard-mics__list");
    const waiting = renderToStaticMarkup(<MicList data={MICS} now={NOW} thisId="web-thisbrowser01" thisName="iPhone · Safari" browserOk onPick={noop} onAuto={noop} onApprove={noop} onConnect={noop} />);
    expect(waiting).toContain('aria-expanded="true"');
    expect(waiting).toContain("허용 기다림");
    // 이름: 고른 것 → 듣는 것 → 연결된 것 → 이 브라우저 → 없음
    expect(micSummary(MICS, "iPhone · Safari", true)).toEqual({ name: "안경", pending: true });
    expect(micSummary({ ...calm, selection: { pinned: "web-mac000000001", heard: "g2-glasses-0001" } }, "x", true).name).toBe("Mac · Chrome");
    expect(micSummary({ mics: [], selection: { pinned: null, heard: null } }, "iPhone · Safari", true).name).toBe("iPhone · Safari");
    expect(micSummary(null, "iPhone · Safari", false).name).toBe("없음");
  });

  it("마이크 글: 상태 낱말·안내 한 줄·이 브라우저 이름", () => {
    expect(micLine(MICS.mics[3]!, NOW)).toBe("바깥 마이크 · 꺼짐 · 2일 전");
    expect(micLine(mic({ id: "g", kind: "glasses", name: "안경", state: "quiet" }), NOW)).toBe("안경 · 연결됨 · 소리 없음");
    expect(micGuide({ data: null, browserOk: true, thisId: "web-a", preview: true })).toContain("지어낸 대화");
    expect(micGuide({ data: { mics: [], selection: { pinned: null, heard: null } }, browserOk: false, thisId: "web-a" })).toContain("마이크 연결하기");
    expect(micGuide({ data: { ...MICS, selection: { pinned: "ext-old000000001", heard: null } }, browserOk: true, thisId: "web-a" })).toBe("바깥 마이크 old0을(를) 골랐어요. 켜면 바로 그 소리를 들어요.");
    expect(micGuide({ data: MICS, browserOk: true, thisId: "web-a" })).toContain("안경이(가) 연결돼 있어요");
    expect(browserName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")).toBe("iPhone · Safari");
    expect(browserName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36")).toBe("Mac · Chrome");
    expect(withThisBrowser([], "web-a", "Mac · Chrome", true).map((m) => m.name)).toEqual(["Mac · Chrome"]);
  });

  it("마이크 연결하기 시트: 기다리는 연결(허용) → 종류별 안내 셋(안경 · 브라우저 · 바깥 마이크) → 연결된 마이크(이름 · 끊기)", () => {
    const h = renderToStaticMarkup(
      <ConnectBody data={MICS} now={NOW} origin="https://otto.example" thisId="web-mac000000001" busy={null} confirming={null} editing={null} onApprove={noop} onAskRevoke={noop} onRevoke={noop} onEdit={noop} onRename={noop} onCopy={noop} />,
    );
    expect(h).toMatch(/data-part="pending".*작업실 맥.*번호 4821.*허용.*data-part="how".*data-way="glasses".*data-way="browser".*data-way="external".*data-part="paired"/s);
    expect(h).toContain("https://otto.example/#/heard");
    expect(h).toContain("otto-mic.mjs");
    expect(h).toContain("Mac · Chrome · 이 브라우저");
    expect(h.match(/>끊기</g)).toHaveLength(3);
    const confirm = renderToStaticMarkup(
      <ConnectBody data={MICS} now={NOW} origin="" thisId="" busy={null} confirming="g2-glasses-0001" editing={{ id: "web-mac000000001", name: "책상 맥" }} onApprove={noop} onAskRevoke={noop} onRevoke={noop} onEdit={noop} onRename={noop} onCopy={noop} />,
    );
    expect(confirm).toMatch(/data-paired="g2-glasses-0001".*d-word--seal.*끊기.*그만/s);
    expect(confirm).toContain('value="책상 맥"');
  });

  it("마이크 연결하기 시트 Omi 칸(O-56): 만들기 단추 → 만든 뒤 토큰이 든 wss 주소 하나, 한 번만 보임", () => {
    const base = { data: MICS, now: NOW, origin: "", thisId: "", busy: null, confirming: null, editing: null, onApprove: noop, onAskRevoke: noop, onRevoke: noop, onEdit: noop, onRename: noop, onCopy: noop };
    expect(renderToStaticMarkup(<ConnectBody {...base} />)).not.toContain('data-way="omi"');
    const before = renderToStaticMarkup(<ConnectBody {...base} onOmi={noop} />);
    expect(before).toMatch(/data-way="external".*data-way="omi".*Omi\(목에 거는 마이크\).*주소·토큰 만들기/s);
    const after = renderToStaticMarkup(<ConnectBody {...base} onOmi={noop} omi={{ url: omiUrl(), token: "tok123" }} />);
    expect(after).toContain("wss://otto-api.akadia.app/omi/stt/tok123");
    expect(after).toContain("한 번만");
    const again = renderToStaticMarkup(<ConnectBody {...base} data={{ ...MICS, mics: [...MICS.mics, { ...MICS.mics[0]!, id: OMI_ID, name: "Omi" }] }} onOmi={noop} />);
    expect(again).toContain("토큰 다시 만들기");
  });

  it("정리 중인 대화: 제목 자리는 받아쓴 첫 문장, 「정리 중」은 회색 줄로", () => {
    const t = talk(40, "11:30", 4, { state: "settling", summary: null, summaryState: "pending", title: null, first: "회의실 예약 됐어요?" });
    const h = renderToStaticMarkup(<TalkRow t={t} tags={{ project: "새 화면" }} />);
    expect(h).toContain("hp-row hp-row--pending");
    expect(h).toContain('<span class="hp-row__head">「회의실 예약 됐어요?」</span>');
    expect(h).toMatch(/새 화면<\/span><\/span><span class="hp-row__ai">정리 중 · 곧 요점을 붙일게요/);
    expect(h).not.toContain("요약합니다");
    expect(talkStatus(talk(1, "10:00", 3))).toBeNull();
  });

  it("방금 대화가 오늘 하나뿐인 대화를 차지해도 「없다」고 말하지 않는다", () => {
    const one = heardReduce(initialHeard(), { t: "talks", talks: [TALKS[0]!] });
    const h = renderToStaticMarkup(<PaperBody {...paperProps(one.talks, { justId: 31, justSlot: <p>방금</p> })} />);
    expect(h).not.toContain("오늘은 아직 들은 것이 없어요.");
    expect(h).not.toContain('data-talk="31"');
  });

  it("듣는 중인데 접었으면 상태 줄이 「듣는 중 · 펴기」, 안내 대신 마지막 문장", () => {
    let st = initialHeard();
    for (const a of demoStart(NOW)) st = heardReduce(st, a);
    const last = st.live?.device?.interim?.text ?? "";
    const h = renderToStaticMarkup(<StatusLine {...statusProps({ state: "listening", last, guide: "" })} />);
    expect(h).toContain('data-state="listening"');
    expect(h).toContain(`「${demoInterimText}」`);
    expect(h).not.toContain("hp-status__guide");
  });

  it("방금 대화로 보이는 것은 오늘 줄에서 뺀다 · label 모으기 · 방금 끝난 대화 고르기", () => {
    const h = renderToStaticMarkup(<PaperBody {...paperProps(TALKS, { justId: 31, justSlot: <p>방금</p> })} />);
    expect(h).not.toContain('data-talk="31"');
    const meetings: MeetingRow[] = [{ groupId: 22, startedAt: "", speakers: 3, acceptedAt: "2026-12-09T00:20:00Z", dismissedAt: null, endedAt: null, projectSuggestions: [], projectId: "p1" }];
    const cand = { id: 1, kind: "todo", text: "x", dueDate: null, dueTime: null, talkRef: "talk:31", talk: { id: 31, startedAt: "", title: null }, projectId: null, projectName: "이사", status: "pending" } as Candidate;
    const t = talkTags(TALKS, meetings, [cand], (id) => (id === "p1" ? "새 화면" : null));
    expect(t.get(22)).toEqual({ project: "새 화면", candidates: 0, minutes: true });
    expect(t.get(31)).toEqual({ project: "이사", candidates: 1, minutes: false });
    expect(recentTalk(TALKS, Date.parse(TALKS[0]!.endedAt) + JUST_MS - 1)?.id).toBe(31);
    expect(recentTalk(TALKS, Date.parse(TALKS[0]!.endedAt) + JUST_MS + 1)).toBeNull();
  });
});

describe("지면 맨 위 「지금」 칸(듣는 중 — 2026-12-15 사용자 결정)", () => {
  let st = initialHeard();
  for (const a of demoStart(NOW)) st = heardReduce(st, a);
  const d = st.live!.device!;
  const live = (o: Partial<NowLive> = {}): NowLive => ({ lines: stageLines(d, NOW_LINES), points: d.recap?.lines ?? [], lastAt: lastSaidAt(d), onOpen: noop, ...o });
  const listening = (o: Partial<StatusLineProps> = {}) => statusProps({ state: "listening", src: "Omi", since: NOW - 23 * 60_000, guide: "", folded: true, ...o });

  it("듣는 중이어도 들은 것은 지면으로 연다 — 판은 칸·「크게 보기」(듣는 동안)·#/heard/live·접히는 중에만", () => {
    expect(stageOpenOf({ big: false, listening: true, forceLive: false, closing: false })).toBe(false);
    expect(stageOpenOf({ big: true, listening: true, forceLive: false, closing: false })).toBe(true);
    expect(stageOpenOf({ big: true, listening: false, forceLive: false, closing: false })).toBe(false);
    expect(stageOpenOf({ big: false, listening: false, forceLive: true, closing: false })).toBe(true);
    expect(stageOpenOf({ big: false, listening: false, forceLive: false, closing: true })).toBe(true);
  });

  it("말이 흐르면: 머리 「듣는 중 · Omi · …부터」 + 자막 끝 세 줄(가장 새 줄 진하게, 화자 label) + 요점 + 회의록 권함, 누르면 판", () => {
    const h = renderToStaticMarkup(<StatusLine {...listening({ live: live(), asks: st.asks, last: "옛 둘째 줄" })} />);
    expect(h).toContain('data-now="talking"');
    expect(h).toContain('data-open="stage"');
    expect(h).toContain('aria-label="듣는 화면 크게 보기"');
    expect(h).toContain(">크게 보기<");
    expect(h).not.toContain(">펴기<");
    expect(h).toContain("· Omi");
    expect(h).toMatch(/\d\d:\d\d부터 23분/);
    // 둘째 줄(마지막 문장 한 줄)은 칸이 대신한다 — 같은 말이 두 번 보이지 않게
    expect(h).not.toContain("hp-status__said");
    expect(h).not.toContain("옛 둘째 줄");
    expect(h.match(/class="hp-now__line[ "]/g)).toHaveLength(3);
    expect(h).toMatch(/hp-now__line is-last is-interim" data-caption="interim"/);
    expect(h).toContain(`<span class="t-label hp-now__who">화자 ${d.interim!.speaker}</span>`);
    expect(h).toMatch(/data-block="now-points".*요점/s);
    for (const x of d.recap!.lines) expect(h).toContain(x);
    expect(h).toContain("회의 같아요 · 23분째");
    expect(h).toMatch(/>회의록 쓰기<.*>괜찮아요</s);
  });

  it("조용하면 한 줄 「조용함 · 마지막 말 12분 전 · Omi」 — 자막·요점은 접고, 지면은 그 아래 그대로", () => {
    const lastAt = NOW - 12 * 60_000;
    const quiet = live({ lines: stageLines({ captions: d.captions, interim: null }, NOW_LINES), lastAt });
    expect(nowMode(quiet, NOW)).toBe("quiet");
    const h = renderToStaticMarkup(<StatusLine {...listening({ live: quiet })} />);
    expect(h).toContain('data-now="quiet"');
    expect(h).toMatch(/조용함<\/span><span class="hp-status__src">· 마지막 말 12분 전<\/span><span class="hp-status__src">· Omi/);
    expect(h).toContain("hp-status__dot--quiet");
    expect(h).not.toContain("hp-now__line");
    expect(h).not.toContain("부터");
    expect(h).toContain(">크게 보기<");
    const page = renderToStaticMarkup(<PaperBody {...paperProps(TALKS, { status: <StatusLine {...listening({ live: quiet })} /> })} />);
    expect(page).toMatch(/data-now="quiet".*data-block="folio".*data-talk="31"/s);
  });

  it("아직 말이 없으면 「듣는 중 · 아직 말 없음 · Omi」 · 마지막 말 낱말 · 1분 안은 말하는 중", () => {
    const none = live({ lines: [], lastAt: null });
    expect(nowMode(none, NOW)).toBe("none");
    const h = renderToStaticMarkup(<StatusLine {...listening({ live: none })} />);
    expect(h).toMatch(/듣는 중<\/span><span class="hp-status__src">· 아직 말 없음<\/span><span class="hp-status__src">· Omi/);
    expect(nowMode(live({ lines: [], lastAt: NOW - 59_000 }), NOW)).toBe("talking");
    expect(nowMode(live({ lines: [], lastAt: NOW - 61_000 }), NOW)).toBe("quiet");
    expect(lastSaidText(NOW - 20_000, NOW)).toBe("마지막 말 방금");
    expect(lastSaidText(NOW - 3 * 3_600_000, NOW)).toBe("마지막 말 3시간 전");
    expect(lastSaidAt({ captions: [], interim: null })).toBeNull();
    expect(lastSaidAt(d)).toBe(Date.parse(d.interim!.at));
  });

  it("허용 기다림·폰 마이크 쪽지는 칸이 있어도 그대로 둘째 줄", () => {
    const h = renderToStaticMarkup(<StatusLine {...listening({ live: live({ lastAt: NOW - 30 * 60_000, lines: [] }), pending: [MICS.mics[2]!], note: <p className="heard-micnote">쪽지</p> })} />);
    expect(h).toContain("작업실 맥이(가) 연결을 기다려요 · 번호 4821");
    expect(h).toContain("쪽지");
  });

  it("쉬는 중이면 칸이 와도 그리지 않는다(상태 줄 그대로 — 누르면 마이크 시트)", () => {
    const h = renderToStaticMarkup(<StatusLine {...statusProps({ live: live() })} />);
    expect(h).toContain('data-open="mics"');
    expect(h).not.toContain("data-now");
  });
});

describe("듣는 중 판(시험용 자막)", () => {
  let st = initialHeard();
  for (const a of demoStart(NOW)) st = heardReduce(st, a);
  const props = (o: Partial<LiveStageProps> = {}): LiveStageProps => ({
    device: st.live!.device,
    runs: st.runs,
    undoBusy: null,
    onUndo: noop,
    since: NOW - 23 * 60_000,
    now: NOW,
    source: "안경으로 듣는 중 · 배터리 72%",
    asks: st.asks,
    busy: null,
    wide: false,
    onFold: noop,
    onStop: noop,
    onAcceptMeeting: noop,
    onDismissMeeting: noop,
    ...o,
  });

  it("가장 새 문장(말하는 중)이 age 0, 앞 문장일수록 age 가 커진다 — 판에 남는 것은 여섯", () => {
    const lines = stageLines(st.live!.device);
    expect(lines).toHaveLength(6);
    expect(lines.at(-1)).toMatchObject({ age: 0, interim: true });
    expect(lines[0]!.age).toBe(5);
    // 한 걸음 지나면 말하던 문장이 확정되고 새 문장이 말하는 중
    let s2 = st;
    for (const a of demoStep(0, NOW + 4_000)) s2 = heardReduce(s2, a);
    const l2 = stageLines(s2.live!.device);
    expect(l2.at(-2)!.c.text).toBe(demoLines()[6]![1]);
    expect(l2.at(-2)!.interim).toBe(false);
    expect(l2.at(-1)!.interim).toBe(true);
  });

  it("폰: 위 「접기 · 경과 · 그만 듣기」, 회의록 권함 한 줄(쓰기), 자막, 아래 곁 지면 「요점 · 단신 · 안경」(회의록은 쓰는 중일 때만)", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...props()} />);
    // 종이 판(O-25): 어두운 토큰을 강제하지 않고 테마를 따른다
    expect(h).toContain("d-stage d-stage--paper heard-stage");
    expect(h).not.toContain("d-dark");
    expect(h).toContain(">접기<");
    expect(h).toContain(">그만 듣기<");
    expect(h).toContain("23:00");
    expect(h).toContain("회의 같아요 · 23분째");
    expect(h).toContain(">회의록 쓰기<");
    expect(h).toContain(`data-meeting="${DEMO_GROUP}"`);
    expect(h).toContain('data-age="0" data-caption="interim"');
    expect(h).toContain("heard-cap__caret");
    expect(h).toMatch(/요점 3.*단신 2.*안경 2/);
    expect(h).toContain("heard-leaf");
    expect(h).not.toContain("heard-side");
  });

  it("머리: 왼쪽 한 덩어리(점 · 경과 시간 · 그 아래 출처), 오른쪽 「접기」「그만 듣기」", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...props()} />);
    expect(h).toMatch(/heard-stage__clock[^>]*><span class="heard-stage__dot"[^>]*><\/span><span class="heard-stage__time">23:00<\/span><span class="t-caption heard-stage__since">\d\d:\d\d부터<\/span><span class="t-caption heard-stage__source">/);
    expect(h).toMatch(/heard-stage__acts">.*접기.*그만 듣기/);
    expect(renderToStaticMarkup(<LiveStageBody {...props({ closing: true })} />)).toContain("heard-stage--closing");
  });

  it("가짜 자막이 한 바퀴 돌아도 화자가 바뀌어 label 이 붙는다 · 멈추면 판의 기기를 비운다", () => {
    expect(demoLines().at(-1)![0]).not.toBe(demoLines()[0]![0]);
    let s2 = st;
    for (let k = 0; k < demoLines().length - 6; k++) for (const a of demoStep(k, NOW + (k + 1) * 4_000)) s2 = heardReduce(s2, a);
    const wrap = stageLines(s2.live!.device).find((l) => l.c.text.startsWith("그럼 이번 분기"));
    expect(wrap?.turn).toBe(true);
    let s3 = s2;
    for (const a of demoStop(NOW)) s3 = heardReduce(s3, a);
    expect(s3.live?.device ?? null).toBeNull();
  });

  it("명령 갈래: 영수증 꼴 「넣은 것 · 어디에 — 되돌리기」(core 알림 글을 그대로 놓지 않음)", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...props()} />);
    // 처음 갈래는 명령 결과가 있으면 명령
    expect(h).toContain('data-run="880002"');
    expect(h).toContain('<span class="t-ui">목요일 15:00 시안 맞춰 보기</span><span class="t-caption d-receipt__where"> · 일정</span>');
    expect(h).toContain('<span class="t-ui">회의실 잡기</span><span class="t-caption d-receipt__where"> · 할 일</span>');
    expect(h).not.toContain("넣었어요");
    expect(h).toContain("되돌리기");
  });

  it("영수증 글(J1-6): 기록 알림은 렌즈 낱말로 — 「가계부」「식사(」「입력칸」 없이 「김치찌개 12,000 · 돈·먹은 것」", () => {
    const base = { action: "record.line", status: "done" as const };
    expect(receiptText({ ...base, notice: "가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요" })).toEqual({ what: "김치찌개 12,000", where: "돈·먹은 것" });
    expect(receiptText({ ...base, notice: "가계부(지출 5,000원 식비) · 식사(점심 김밥)에 넣었어요" })).toEqual({ what: "김밥 5,000", where: "돈·먹은 것" });
    expect(receiptText({ ...base, status: "undone", notice: "운동(러닝 5km 32분)에 넣었어요" })).toEqual({ what: "러닝 5km 32분", where: "몸 · 되돌림" });
    expect(receiptText({ action: "todos.add", status: "done", notice: "내일 15:00 치과 넣었어요" })).toEqual({ what: "내일 15:00 치과", where: "할 일" });
    const h = renderToStaticMarkup(
      <LeafCommands runs={[{ id: 1, status: "done", action: "record.line", notice: "가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요", reversible: true, via: "input", createdAt: "2026-12-09T03:48:00.000Z" }]} undoBusy={null} onUndo={() => {}} />,
    );
    expect(h).toContain("김치찌개 12,000");
    expect(h).toContain("돈·먹은 것");
    expect(h).toContain("되돌리기");
    for (const raw of ["가계부", "식사(", "입력칸", "넣었어요"]) expect(h).not.toContain(raw);
  });

  it("넓은 화면: 자막 본문 단 + 오른쪽 여백 단에 요점·단신·안경을 다 편다", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...props({ wide: true })} />);
    expect(h).toContain("heard-stage--wide");
    expect(h).toContain('class="heard-side"');
    for (const w of ["요점", "단신", "안경"]) expect(h).toContain(`aria-label="${w}"`);
    expect(h).toContain("자막은 크게, 나머지는 아래로");
    expect(h).toContain("금요일까지 들은 것 시안 하나 더");
    expect(h).not.toContain("heard-leaf__grip");
  });

  it("소리가 아직 없으면(주소로 열었을 때) 기다리는 한 문장", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...props({ device: null, runs: [], asks: [], waiting: true, since: null })} />);
    expect(h).toContain("말이 들리면 여기에 바로 떠요.");
  });

  it("미리 보기 주소", () => {
    expect(demoMode("#/heard/live?demo")).toBe("live");
    expect(demoMode("#/heard?demo=ended")).toBe("ended");
    expect(demoMode("#/heard/live")).toBeNull();
  });
});

const detail = (o: Partial<InsightDetail> = {}): InsightDetail => ({
  ...talk(22, "09:10", 40),
  title: "주간 회의 — 화면 시안",
  kind: "meeting",
  summary: "시안 둘 중 줄 중심으로 가기로 함. 금요일에 다시 본다.",
  insightsState: "ready",
  retryAt: null,
  canRetry: false,
  insights: { points: [{ text: "줄 중심이 하루를 한눈에", refs: [] }], decisions: [{ text: "줄 중심 시안으로", refs: [] }], todos: [], questions: [], truncated: false },
  hints: [],
  record: { topic: "화면 시안", people: ["가람", "나래"], decided: ["줄 중심 시안으로"], next: [] },
  scene: "회의실",
  items: [
    {
      id: 22,
      startedAt: "",
      endedAt: "",
      segments: [
        { id: 1, startAt: "2026-12-09T00:10:00Z", speaker: "1", text: "두 시안 다 봤어요." },
        { id: 2, startAt: "2026-12-09T00:10:20Z", speaker: "2", text: "줄 중심이 좋겠어요." },
        { id: 3, startAt: "2026-12-09T00:10:40Z", speaker: "2", text: "금요일에 다시 봐요." },
      ],
    },
  ],
  ...o,
});
const cand = (id: number, status: Candidate["status"], text: string): Candidate => ({
  id,
  kind: "todo",
  text,
  dueDate: "2026-12-11",
  dueTime: "11:00",
  talkRef: "talk:22",
  talk: null,
  projectId: null,
  projectName: null,
  status,
  todoId: null,
  recordLineId: null,
  createdAt: "",
  decidedAt: null,
});

describe("대화 지면", () => {
  const act = { accept: async () => {}, drop: async () => {} };
  it("요점 lead → 회의록 → 나온 후보(넣기·버리기) → 받아쓴 글(화자 label + body), 머리에 「프로젝트에 붙이기」", () => {
    const h = renderToStaticMarkup(<TalkPageBody t={detail()} cands={[cand(5, "pending", "시안 다듬기"), cand(6, "accepted", "회의실 잡기")]} act={act} />);
    expect(h).toContain("프로젝트에 붙이기");
    // O-59: 함께(화자 이름 붙이기) → 범례 → 회색 정리 → 회의록 상자 → 구간(points 대체) → 나온 것 → 받아쓴 글 전부(낱말)
    const order = ["함께:", "이름 붙이기", "OTTO 가 정리한 말", "시안 둘 중 줄 중심으로 가기로 함.", 'data-block="box-score"', "함께한 사람", "줄 중심 시안으로", 'data-block="sections"', "줄 중심이 하루를 한눈에", ">나온 것<", "시안 다듬기", "받아쓴 글 전부"].map((x) => h.indexOf(x));
    expect(order.every((x) => x >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(h).toContain(">넣기<");
    expect(h).toContain(">버리기<");
    expect(h).toContain(">넣음<");
    expect(h).toContain("기다리는 것 1");
    // 정한 것은 회의록의 「정한 것」 줄과 겹치면 한 번만
    expect(h.match(/줄 중심 시안으로</g)).toHaveLength(1);
    // 구간 「원문」 단추, 받아쓴 글은 접혀 있다
    expect(h).toContain(">원문<");
    expect(h).not.toContain("두 시안 다 봤어요.");
  });
  it("「원문」을 펼치면(?seg=) 그 구간 받아쓴 글 · 근거 문장은 인주 괘선 · 화자 이름 · 같은 화자 이어 말하면 이름 한 번", () => {
    const t = detail({
      speakers: { "2": "민서" },
      insights: {
        points: [],
        decisions: [],
        todos: [{ text: "시안 다듬기", who: "me", due: "2026-12-11", refs: [] }],
        questions: [{ text: "금요일 몇 시?", answer: null, refs: [], answerRefs: [] }],
        truncated: false,
        sections: [{ title: "두 시안 비교", summary: "줄 중심이 낫다고 봤다.", at: "2026-12-09T00:10:00Z", refs: [{ id: 2, at: "2026-12-09T00:10:20Z", text: "줄 중심이 좋겠어요." }] }],
        facts: [{ text: "금요일에 다시 본다", refs: [] }],
      },
      prev: { id: 17, title: "아침 통화", startedAt: "2026-12-08T23:05:00Z" },
      next: null,
    });
    const h = renderToStaticMarkup(<TalkPageBody t={t} cands={[]} act={act} focus={2} />);
    expect(h).toContain('<h3 class="hp-part__head">두 시안 비교</h3>');
    expect(h).toContain('aria-expanded="true"');
    expect(h).toMatch(/class="hp-raw__line is-ref is-focus" data-seg="2"/);
    expect(h).toContain("민서");
    expect(h.match(/<em>민서<\/em>/g)).toHaveLength(1);
    expect(h).toMatch(/할 일<\/dt><dd>.*시안 다듬기.*나 · 12월 11일/s);
    expect(h).toContain("금요일 몇 시? → 아직 답 없음");
    expect(h).toContain("알게 된 것");
    expect(h).toMatch(/data-prev="17".*아침 통화/);
    expect(talkSections(t).map((x) => x.title)).toEqual(["두 시안 비교"]);
  });
  it("회의록 칸 이름·후보 한 줄 글", () => {
    expect(recordRows({ topic: "a", people: [], next: ["금요일"] }).map((r) => r.label)).toEqual(["주제", "다음"]);
    expect(candidateMeta(cand(1, "pending", "x"))).toBe("할 일 · 12월 11일 11:00");
  });
  it("방금 대화: 제목 · 요점 · 「○○에 붙이기 · 다른 곳 · 붙이지 않기」 · 후보마다 넣기·버리기", () => {
    const h = renderToStaticMarkup(
      <JustNowBody t={detail()} cands={[cand(5, "pending", "시안 다듬기")]} act={act} projects={[{ id: "p1", name: "새 화면" }]} attached={undefined} onAttach={noop} onOther={noop} onClose={noop} />,
    );
    expect(h).toContain("방금 · 09:10–09:50 · 40분");
    expect(h).toContain("주간 회의 — 화면 시안");
    expect(h).toContain("새 화면에 붙이기");
    expect(h).toContain("다른 곳");
    expect(h).toContain("붙이지 않기");
    expect(h).toContain("후보 1");
    expect(h).toContain(">넣기<");
  });
  it("프로젝트 고르기: 한 줄에 하나, 지금 붙은 것에 인주 점, 맨 아래 「붙이지 않기 · 그만」", () => {
    const h = renderToStaticMarkup(
      <ProjectPickBody projects={[{ id: "p1", name: "새 화면", suggested: true }, { id: "p2", name: "이사" }]} current="p2" busy={false} onPick={noop} onCancel={noop} />,
    );
    expect(h.match(/class="heard-pick__row/g)).toHaveLength(2);
    expect(h).toContain('heard-pick__row heard-pick__row--on" aria-pressed="true"');
    expect(h).toMatch(/heard-pick__foot.*붙이지 않기.*그만/);
    expect(h.indexOf("붙이지 않기")).toBeGreaterThan(h.indexOf("이사"));
  });
  it("방금 대화 권함: 인주 낱말 한 줄 + 「다른 곳 · 붙이지 않기」 한 덩어리", () => {
    const h = renderToStaticMarkup(
      <JustNowBody t={detail()} cands={[]} act={act} projects={[{ id: "p1", name: "OTTO 새 화면" }]} attached={undefined} onAttach={noop} onOther={noop} onClose={noop} />,
    );
    expect(h).toMatch(/heard-justnow__project".*d-word--seal.*OTTO 새 화면에 붙이기.*다른 곳.*붙이지 않기/);
  });
  it("지난 대화: 날마다 장, 하루 주소면 앞뒤 날 링크", () => {
    const h = renderToStaticMarkup(<PastTalksBody days={[{ date: "2026-12-08", talks: TALKS, prev: "2026-12-07", next: "2026-12-09" }]} date="2026-12-08" more={false} />);
    expect(h).toContain("12월 8일 화");
    expect(h).toContain('href="#/heard/talks/day/2026-12-07"');
    expect(h).toContain('data-day="2026-12-08"');
  });
});

describe("듣기 설정 시트", () => {
  it("목소리 길이는 소수 한 자리", () => {
    expect(secText(2.6999999999999997)).toBe("2.7초");
    expect(secText(3.5999999999999996)).toBe("3.6초");
    expect(secText(3)).toBe("3초");
  });
  it("갈래 다섯: 마이크 · 힌트 · 소리·장소 · 목소리 · 받아쓴 원문", () => {
    expect(SETTINGS_PARTS.map((p) => p.label)).toEqual(["마이크", "힌트", "소리·장소", "목소리", "받아쓴 원문"]);
  });
  it("기기: 연결 요청은 「허용」, 붙은 안경은 낱말 상태(이어짐·끊김) + 「해제」 — 색 점 없음", () => {
    const st = {
      latest: null,
      translate: { available: false, on: false },
      hud: null,
      devices: [{ id: "g2-x", createdAt: "", lastSeenAt: null, connected: true }],
      pending: [{ code: "4821", deviceId: "g2-y", kind: "glasses", name: "안경", at: new Date(NOW - 60_000).toISOString() }],
      live: [],
    } as unknown as G2Status;
    const h = renderToStaticMarkup(<DeviceBody st={st} now={NOW} confirming={null} onApprove={noop} onAskRevoke={noop} onRevoke={noop} />);
    expect(h).toContain("안경이(가) 연결을 기다려요");
    expect(h).toContain("번호 4821");
    expect(h).toContain(">허용<");
    expect(h).toContain(">이어짐<");
    expect(h).toContain(">해제<");
  });
  it("힌트: 점수 낱말 셋(고른 것 aria-pressed)", () => {
    const h = renderToStaticMarkup(
      <HintsBody
        hints={[{ id: 1, scene: "commitment", conversationId: 2, kind: "task", title: "시안 보내기", due: null, dueTime: null, confidence: 0.9, quote: "", rule: "", saidAt: "2026-12-09T01:00:00Z", createdAt: "", lagMs: null, shown: "glasses", shownAt: null, acceptedAt: null, score: "good", scoredAt: null }]}
        settings={{ glasses: true, intervalMin: 0, showSec: 10 }}
        onScore={noop}
      />,
    );
    expect(h).toContain('aria-pressed="true">잘했다');
    expect(h).toContain("보통");
    expect(h).toContain("10:00 · 할 일 · 안경에 띄움");
  });
});

describe("주소 → 들은 것 화면", () => {
  it("#/heard 첫 화면 · 대화 번호 · 지난 대화 · 예전 안 칸(시트 갈래) · #/heard/live", () => {
    const sc = (h: string) => {
      const r = parseHash(h).route;
      return r.view === "tab" && r.tab === "heard" ? heardScreen(r.path) : null;
    };
    expect(sc("#/heard")).toEqual({ kind: "day", date: null });
    expect(sc("#/heard/talks/72")).toEqual({ kind: "talk", id: 72 });
    expect(sc("#/heard/talks")).toEqual({ kind: "all" });
    expect(sc("#/heard/device")).toEqual({ kind: "pane", pane: "device" });
    expect(sc("#/heard/talks/raw")).toEqual({ kind: "pane", pane: "raw" });
    expect(sc("#/heard/live")).toEqual({ kind: "pane", pane: "live" });
    expect(sc("#/heard/picks")).toEqual({ kind: "picks" });
    expect(sc("#/heard/ask?q=x")).toEqual({ kind: "ask" });
    expect(sc("#/heard/week")).toEqual({ kind: "week" });
    expect(sc("#/heard/talks/day/2026-12-08")).toEqual({ kind: "day", date: "2026-12-08" });
    expect(parseHash("#/g2/hints").canonical).toBe("#/heard/hints");
  });
  it("틀이 들은 것 첫 화면을 그린다(옛 화면 클래스 없음)", () => {
    const h = renderToStaticMarkup(<TabScreen route={parseHash("#/heard").route} now={NOW} />);
    expect(h).toContain('data-tab="heard"');
    expect(h).toContain('data-block="status"');
    for (const no of ["heard-listen__button", "tkl-page", "hh-start", "hsec", "glv-now", "pmic"]) expect(h).not.toContain(no);
  });
});

// ── J1-7: 미리 보기에서 듣기 → 지어낸 대화 판 → 그만 듣기 → 「방금 대화」 ──
describe("미리 보기 듣기(J1-7)", () => {
  it("뒤 작업이 꺼진 core(미리 보기·시험)만 미리 보기로 본다 — 옛 core(값 없음)·운영은 아님", () => {
    expect(isPreviewCore({ background: false })).toBe(true);
    expect(isPreviewCore({ background: true })).toBe(false);
    expect(isPreviewCore({})).toBe(false);
    expect(isPreviewCore(null)).toBe(false);
  });

  it("미리 보기면 상태 줄 안내가 「지어낸 대화」를 말한다", () => {
    const h = renderToStaticMarkup(<StatusLine {...statusProps({ guide: micGuide({ data: null, browserOk: true, thisId: "web-a", preview: true }) })} />);
    expect(h).toContain("지어낸 대화가 자막으로 흘러요");
  });

  it("그만 듣기 뒤 「방금 대화」 한 장: 방금 흐른 회의의 제목·요점·프로젝트 권함·후보 셋(서버에 없는 음수 번호)", () => {
    const h = renderToStaticMarkup(<DemoJustNow now={NOW} projects={[{ id: "p1", name: "지어낸 앱" }]} onClose={() => {}} />);
    expect(h).toContain('data-block="just-now"');
    expect(h).toContain("들은 것 화면 시안 맞추기");
    expect(h).toContain("자막을 크게 두고");
    expect(h).toContain("지어낸 앱에 붙이기");
    expect(h).toContain("후보 3");
    expect(h).toContain("목요일 세 시에 시안 맞춰 보기");
    expect(demoTalk(NOW).id).toBeLessThan(0);
    expect(demoCandidates(NOW).every((c) => c.id < 0 && c.status === "pending")).toBe(true);
    // 후보가 지어낸 회의 자막과 같은 이야기
    expect(demoLines().some(([, line]) => line.includes("목요일 세 시"))).toBe(true);
  });

  it("「방금 대화」 장은 굴러 올 때 인주 괘선 위에 숨 쉴 자리를 둔다", () => {
    const css = readFileSync(new URL("./heard.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.heard-justnow \{[^}]*scroll-margin-top/);
  });

  it("회의 감지 줄의 분이 머리 경과 시간·「방금 대화」 범위와 같은 대화 길이를 쓴다(22:55 옆에 「12분째」 금지)", () => {
    const acts = demoStart(NOW);
    const snap = acts.find((a) => a.t === "snapshot");
    const meet = acts.find((a) => a.t === "core");
    const started = snap && snap.t === "snapshot" ? snap.s.devices[0]!.conversation!.startedAt : "";
    expect(Math.round((NOW - Date.parse(started)) / 60_000)).toBe(DEMO_TALK_MIN);
    expect(meet && meet.t === "core" ? (meet.e.data as { minutes: number }).minutes : 0).toBe(DEMO_TALK_MIN);
    expect(Math.round((NOW - Date.parse(demoTalk(NOW).startedAt)) / 60_000)).toBe(DEMO_TALK_MIN);
  });
});

describe("폰 여백(J1-7 다듬기)", () => {
  it("들은 것 자리의 옛 폭 제한·안쪽 여백을 걷고, 상태 점 자리는 표제 줄에만 — 듣기 단추가 가운데", () => {
    const css = readFileSync(new URL("./heard.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.tabscreen\.tabscreen--heard \{[^}]*max-width: none;[^}]*margin: 0;[^}]*padding: 0 !important;/);
    expect(css).toMatch(/\.heard \.d-page__head \{\s*padding-right: calc\(var\(--hit\) - var\(--gutter\)\);/);
  });
});
