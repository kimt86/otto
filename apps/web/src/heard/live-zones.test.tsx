// 듣는 판 칸 나누기(2026-12-15 사용자 「안경 화면처럼 실시간 자막 영역·힌트 영역·답 힌트」) + 정리 이름 「회의록」·「대화 요약」.
// 자료는 모두 지어낸 것(사람·곳 이름 없음). 핵심: 칸은 자료가 있을 때만 생기고, 오래되면 접힌다.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import type { InsightDetail } from "../api.ts";
import { addBundle } from "../i18n.ts";
import { CUE_FRESH_MS, hasCues, liveCues, summaryName, type LiveDevice, type LiveHint, type ReplyPhrases } from "../g2-live.ts";
import { LiveStageBody, stageLines, type LiveStageProps } from "./live-stage.tsx";
import { NOW_LINES, NowLines, type NowLive } from "./paper.tsx";
import { LeafMinutes, SideColumn, SideLeaf } from "./side-leaf.tsx";
import { JustNowBody, TalkPageBody } from "./talk-page.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const NOW = Date.parse("2026-12-15T05:00:00Z");
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
const noop = () => {};

const phrases = (o: Partial<ReplyPhrases> = {}): ReplyPhrases => ({
  conversationId: 501,
  segmentId: 9004,
  question: "When can you send us the revised layout?",
  questionKo: "고친 배치를 언제 보내 줄 수 있냐는 물음",
  phrases: [
    { en: "I can send it by ___.", ko: "___까지 보낼 수 있어요.", example: "I can send it by Friday." },
    { en: "Let me check and get back to you ___.", ko: "확인하고 ___ 다시 알려 드릴게요.", example: "Let me check and get back to you tomorrow." },
    { en: "It depends on ___.", ko: "___에 달려 있어요.", example: "" },
  ],
  at: iso(20_000),
  ...o,
});
const hint = (o: Partial<LiveHint> = {}): LiveHint => ({
  id: 61,
  scene: "commitment",
  kind: "task",
  title: "금요일까지 배치 보내기",
  quote: "I can send it by Friday.",
  due: "2026-12-18",
  dueTime: null,
  saidAt: iso(15_000),
  createdAt: iso(14_000),
  shown: "glasses",
  shownAt: iso(14_000),
  ...o,
});

/** 외국인과 나누는 대화(영어 자막 + 번역) */
const foreign = (o: Partial<LiveDevice> = {}): LiveDevice => ({
  deviceId: "g2-test",
  kind: "glasses",
  heard: true,
  connectedAt: iso(3_600_000),
  lastFrameAt: iso(1_000),
  micOn: true,
  micHold: null,
  battery: 80,
  glasses: "connected",
  percent: 99,
  translate: true,
  conversation: { id: 501, startedAt: iso(8 * 60_000), endedAt: iso(0) },
  captions: [
    { id: 9001, at: iso(40_000), text: "Thanks for joining on short notice.", final: true, speaker: "1", stream: 1, lang: "en", ko: "급히 와 줘서 고마워요." },
    { id: 9002, at: iso(32_000), text: "네, 괜찮아요. 자료는 다 봤어요.", final: true, speaker: "2", stream: 1, lang: "ko" },
    { id: 9004, at: iso(22_000), text: "When can you send us the revised layout?", final: true, speaker: "1", stream: 1, lang: "en", ko: "고친 배치를 언제 보내 줄 수 있어요?" },
  ],
  hints: [hint(), { ...hint({ id: 62, scene: "phrase", title: "I can send it by ___.", saidAt: iso(10_000) }) }],
  interim: null,
  interimKo: null,
  recap: { lines: ["배치 수정본을 요청받음", "마감은 아직 정하지 않음"], at: iso(30_000) },
  notes: null,
  phrases: phrases(),
  situation: { text: "화상 회의 · 영어로 디자인 검토", at: iso(60_000) },
  song: "",
  waits: [],
  ...o,
});

const stage = (o: Partial<LiveStageProps> = {}): LiveStageProps => ({
  device: foreign(),
  runs: [],
  undoBusy: null,
  onUndo: noop,
  since: NOW - 8 * 60_000,
  now: NOW,
  source: "안경으로 듣는 중",
  asks: [],
  busy: null,
  wide: false,
  onFold: noop,
  onStop: noop,
  onAcceptMeeting: noop,
  onDismissMeeting: noop,
  ...o,
});

describe("지금 돕는 말 자료(liveCues — 순수)", () => {
  it("3분 안의 영어 답 표현 · 가장 새 힌트(장면 phrase 는 답 표현이 맡음) · 상황", () => {
    const c = liveCues(foreign(), NOW);
    expect(c.reply?.question).toBe("When can you send us the revised layout?");
    expect(c.hint).toMatchObject({ title: "금요일까지 배치 보내기", waiting: false });
    expect(c.situation).toBe("화상 회의 · 영어로 디자인 검토");
    expect(c.song).toBeNull();
    expect(hasCues(c)).toBe(true);
  });
  it("오래되면 접는다 — 조용할 때 빈 칸이 남지 않게", () => {
    const later = NOW + CUE_FRESH_MS + 60_000;
    const c = liveCues(foreign({ situation: { text: "x", at: iso(7 * 60_000) } }), later);
    expect(c).toEqual({ reply: null, hint: null, situation: null, song: null });
    expect(hasCues(c)).toBe(false);
    expect(hasCues(liveCues(null, NOW))).toBe(false);
  });
  it("다른 대화의 답 표현·빈 답 틀은 버리고, 차례를 기다리는 힌트가 더 새로우면 그것", () => {
    expect(liveCues(foreign({ phrases: phrases({ conversationId: 400 }) }), NOW).reply).toBeNull();
    expect(liveCues(foreign({ phrases: phrases({ phrases: [] }) }), NOW).reply).toBeNull();
    const w = liveCues(foreign({ waits: [{ key: "k1", scene: "schedule", kind: "event", title: "목요일 일정 겹침", quote: "", saidAt: iso(5_000) }] }), NOW);
    expect(w.hint).toMatchObject({ title: "목요일 일정 겹침", waiting: true });
  });
});

describe("듣는 판 칸: 자막 · 영어 답 표현 · 힌트 · 요점/기록", () => {
  it("폰: 자막 칸 → 지금 돕는 말(영어 답 표현 · 힌트+상황) → 곁 지면, 번역은 자막 아래", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...stage()} />);
    const order = ['data-block="captions"', "고친 배치를 언제 보내 줄 수 있어요?", 'data-block="cues"', 'data-zone="reply"', "heard-cue__qko", "I can send it by ___.", "___까지 보낼 수 있어요.", 'data-zone="hint"', "금요일까지 배치 보내기", "12월 18일", "지금 상황 · 화상 회의", "heard-leaf"].map((x) => h.indexOf(x));
    expect(order.every((x) => x >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(h).toContain(">영어 답 표현<");
    expect(h).toContain(">힌트 · 약속·기한<");
    expect(h).toContain('heard-cues heard-cues--two');
    expect(h).toContain('heard-stage__flow" data-cues=""');
    // 폰은 영어 물음(바로 위 자막에 있음)과 보기 문장을 줄인다(넓은 화면만)
    expect(h).not.toContain('class="heard-cue__q"');
    expect(h).not.toContain("I can send it by Friday.</q>");
    // 지금 상황은 곁 지면 「요점」에서 빠졌다(같은 말 두 번 없음)
    expect(h.match(/화상 회의 · 영어로 디자인 검토/g)).toHaveLength(1);
  });
  it("넓은 화면: 돕는 말 두 칸 나란히 + 보기 문장, 오른쪽 여백 단은 요점·단신·안경", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...stage({ wide: true })} />);
    expect(h).toContain("heard-stage--wide");
    expect(h).toContain('<q class="t-caption heard-cue__ex" lang="en">I can send it by Friday.</q>');
    expect(h).toContain('<p class="heard-cue__q" lang="en" aria-label="들은 물음">When can you send us the revised layout?</p>');
    expect(h).toMatch(/data-block="cues".*class="heard-side"/s);
    for (const w of ["요점", "단신", "안경"]) expect(h).toContain(`aria-label="${w}"`);
  });
  it("돕는 말이 없으면 칸을 그리지 않는다(자막이 자리를 다 쓴다)", () => {
    const quiet = foreign({ phrases: null, hints: [], situation: null, captions: [], conversation: null });
    const h = renderToStaticMarkup(<LiveStageBody {...stage({ device: quiet })} />);
    expect(h).not.toContain('data-block="cues"');
    expect(h).toContain('<div class="heard-stage__flow">');
    expect(h).toContain("듣고 있어요. 말이 들리면 여기에 떠요.");
    // 힌트만 있으면 힌트 칸 하나
    const only = renderToStaticMarkup(<LiveStageBody {...stage({ device: foreign({ phrases: null, situation: null }) })} />);
    expect(only).toContain('data-zone="hint"');
    expect(only).not.toContain('data-zone="reply"');
    expect(only).not.toContain("heard-cues--two");
  });
  it("노래는 힌트 칸에 ♪ 한 줄", () => {
    const h = renderToStaticMarkup(<LiveStageBody {...stage({ device: foreign({ phrases: null, hints: [], situation: null, song: "Blue in Green — Bill Evans" }) })} />);
    expect(h).toContain(">지금 상황<");
    expect(h).toContain("♪ Blue in Green — Bill Evans");
  });
});

describe("지면 맨 위 「지금」 칸에도 돕는 말", () => {
  const d = foreign();
  const live = (o: Partial<NowLive> = {}): NowLive => ({ lines: stageLines(d, NOW_LINES), points: d.recap!.lines, cues: liveCues(d, NOW), lastAt: NOW - 20_000, onOpen: noop, ...o });
  it("자막 → 영어 답 표현(물음 + 답 틀 둘) → 힌트(+상황) → 요점", () => {
    const h = renderToStaticMarkup(<NowLines live={live()} />);
    const order = ['data-block="now-captions"', 'data-zone="reply"', "hp-now__q", "고친 배치를 언제 보내 줄 수 있냐는 물음", "I can send it by ___.", 'data-zone="hint"', "금요일까지 배치 보내기", 'data-block="now-points"'].map((x) => h.indexOf(x));
    expect(order.every((x) => x >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(h).toContain("Let me check and get back to you ___.");
    expect(h).not.toContain("It depends on ___.");
  });
  it("돕는 말이 없으면 칸 없음", () => {
    const h = renderToStaticMarkup(<NowLines live={live({ cues: liveCues(null, NOW) })} />);
    expect(h).not.toContain("data-zone");
  });
});

describe("정리 이름: 회의면 「회의록」, 아니면 「대화 요약」", () => {
  const notes = (kind: "meeting" | "talk") => ({
    conversationId: 501,
    kind,
    title: "",
    summary: "배치 수정본 마감을 정하는 중.",
    topics: [{ title: "배치 수정", points: ["표지 사진 바꾸기"] }],
    decisions: ["표지는 가로 사진"],
    todos: [],
    questions: [],
    startedAt: iso(8 * 60_000),
    at: iso(30_000),
    lines: 12,
    ended: false,
  });
  it("듣는 판 곁 지면 갈래 이름", () => {
    const meet = renderToStaticMarkup(<SideLeaf device={foreign({ notes: notes("meeting") })} runs={[]} undoBusy={null} onUndo={noop} />);
    expect(meet).toContain(">회의록 1<");
    const chat = renderToStaticMarkup(<SideLeaf device={foreign({ notes: notes("talk") })} runs={[]} undoBusy={null} onUndo={noop} />);
    expect(chat).toContain(">대화 요약 1<");
    expect(chat).not.toContain("회의록");
    const col = renderToStaticMarkup(<SideColumn device={foreign({ notes: notes("talk") })} runs={[]} undoBusy={null} onUndo={noop} />);
    expect(col).toContain('aria-label="대화 요약" data-part="minutes"');
    const leaf = renderToStaticMarkup(<LeafMinutes device={foreign({ notes: notes("talk") })} />);
    expect(leaf).toContain('data-kind="talk"');
    expect(leaf).toContain("배치 수정본 마감을 정하는 중.");
  });

  const detail = (kind: string | undefined, title: string): InsightDetail => ({
    id: 77,
    startedAt: "2026-12-15T01:00:00Z",
    endedAt: "2026-12-15T01:30:00Z",
    conversations: 1,
    segments: 2,
    chars: 80,
    state: "done",
    title,
    ...(kind ? { kind } : {}),
    summary: "지어낸 요약 한 문장.",
    summaryState: "ready",
    insightsState: "ready",
    retryAt: null,
    canRetry: false,
    insights: { points: [], decisions: [], todos: [], questions: [], truncated: false },
    hints: [],
    items: [{ id: 77, startedAt: "", endedAt: "", segments: [{ id: 1, startAt: "2026-12-15T01:00:10Z", speaker: "1", text: "지어낸 문장." }] }],
  });
  const act = { accept: async () => {}, drop: async () => {} };
  it("대화 지면: 회의는 「회의록」 머리 + 눈썹 「회의」, 그냥 대화는 「대화 요약」", () => {
    const m = renderToStaticMarkup(<TalkPageBody t={detail("meeting", "분기 계획 회의")} cands={[]} act={act} />);
    expect(m).toContain('aria-label="회의록" data-summary="minutes"><h2 class="t-label heard-talkpage__sumname">회의록</h2>');
    expect(m).toMatch(/· 회의</);
    const c = renderToStaticMarkup(<TalkPageBody t={detail(undefined, "점심 수다")} cands={[]} act={act} />);
    expect(c).toContain('data-summary="talk"><h2 class="t-label heard-talkpage__sumname">대화 요약</h2>');
    expect(c).not.toContain("회의록");
  });
  it("방금 대화 링크: 「회의록 읽기」 · 「대화 요약 읽기」", () => {
    const p = { act, projects: [], attached: null, onAttach: noop, onOther: noop, onClose: noop };
    expect(renderToStaticMarkup(<JustNowBody t={detail("meeting", "회의")} cands={[]} {...p} />)).toContain(">회의록 읽기<");
    expect(renderToStaticMarkup(<JustNowBody t={detail(undefined, "수다")} cands={[]} {...p} />)).toContain(">대화 요약 읽기<");
  });
  it("영어: Minutes · Conversation summary · Write minutes", () => {
    setLanguage("en");
    expect(summaryName(true)).toBe("Minutes");
    expect(summaryName(false)).toBe("Conversation summary");
    const h = renderToStaticMarkup(<LiveStageBody {...stage({ asks: [{ groupId: 501, minutes: 8, speakers: 2, accepted: false }] })} />);
    expect(h).toContain(">Write minutes<");
    expect(h).toContain(">English replies<");
    setLanguage("ko");
    expect(summaryName(true)).toBe("회의록");
    expect(summaryName(false)).toBe("대화 요약");
  });
});
