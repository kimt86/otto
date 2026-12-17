// O-59 들은 것 재개편 — 묻기 답 · 일주일 막대 · 고를 것 단추 · 곁 지면 회의록 · 주소(가짜 자료만)
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Candidate } from "../candidates/candidates-api.ts";
import type { LiveDevice } from "../g2-live.ts";
import { heardAskHash, HEARD_PICKS_HASH, talkSegHash } from "../nav.ts";
import { AskBody, marked, parseScope } from "./ask.tsx";
import type { HeardAnswer, Picks, WeekData } from "./heard-api.ts";
import { VoicesBody } from "./listen-settings.tsx";
import { Byline, speakerName, speakerOrder, voicesInTalk } from "./talk-page.tsx";
import { pickActions, PicksPageBody } from "./picks.tsx";
import { LeafMinutes } from "./side-leaf.tsx";
import { bandBox, WeekBody } from "./week.tsx";

const noop = () => {};
const answer = (o: Partial<HeardAnswer> = {}): HeardAnswer => ({
  q: "포스터 누가 맡기로 했지?",
  scope: "week",
  from: "2026-12-09",
  to: "2026-12-15",
  words: ["포스터"],
  matches: [{ talkId: 41, title: "축제 준비 회의", startedAt: "2026-12-14T05:00:00Z", endedAt: "2026-12-14T05:40:00Z", count: 2, lines: [{ segId: 900, at: "2026-12-14T05:10:00Z", speaker: "2", text: "포스터는 제가 맡을게요." }] }],
  sources: [{ n: 1, talkId: 41, talkTitle: "축제 준비 회의", segId: 900, at: "2026-12-14T05:10:00Z", speaker: "2", text: "포스터는 제가 맡을게요." }],
  answer: { sentences: [{ text: "화자 2가 포스터를 맡기로 했어요.", refs: [1] }], unsure: ["마감 날짜는 대화에 나오지 않았어요."] },
  readTalks: 3,
  ...o,
});

describe("묻기 답(시안 ④)", () => {
  it("글자 그대로 찾은 곳 먼저 → OTTO 의 답(문장마다 근거 번호 → 그 대화의 그 문장) → 확인 못 함 → 근거 문장", () => {
    const h = renderToStaticMarkup(<AskBody q="포스터 누가 맡기로 했지?" scope="week" a={answer()} loading={false} />);
    expect(h).toMatch(/data-block="matches".*data-block="answer".*data-block="unsure".*data-block="sources"/s);
    expect(h).toContain("<mark>포스터</mark>");
    expect(h).toContain(`href="${talkSegHash(41, 900)}"`);
    expect(h).toMatch(/화자 2가 포스터를 맡기로 했어요\.<a class="hp-ref" href="#\/heard\/talks\/41\?seg=900" aria-label="근거 1"><sup>1<\/sup>/);
    expect(h).toContain("확인 못 함");
    expect(h).toContain("대화 3개를 읽음");
  });
  it("두뇌가 없으면 찾은 곳만 + 한 문장, 읽는 중이면 생각하는 점", () => {
    expect(renderToStaticMarkup(<AskBody q="x" scope="today" a={answer({ answer: null, error: "no_brain", sources: [] })} loading={false} />)).toContain("찾은 곳만 보여요");
    expect(renderToStaticMarkup(<AskBody q="x" scope="today" a={null} loading />)).toContain("읽는 중");
  });
  it("범위 낱말·표시·주소", () => {
    expect(parseScope("30d")).toBe("30d");
    expect(parseScope("talk:7")).toBe("talk:7");
    expect(parseScope("nope")).toBe("today");
    expect(renderToStaticMarkup(<>{marked("포스터와 포스터", ["포스터"])}</>)).toBe("<mark>포스터</mark>와 <mark>포스터</mark>");
    expect(heardAskHash("a b", "week")).toBe("#/heard/ask?q=a%20b&scope=week");
  });
});

describe("일주일 막대(시안 ②)", () => {
  const data: WeekData = {
    from: "2026-12-09",
    to: "2026-12-15",
    minDate: "2026-11-01",
    days: ["09", "10", "11", "12", "13", "14", "15"].map((d) => ({
      date: `2026-12-${d}`,
      discarded: 0,
      talks: d === "14" ? [{ id: 41, startedAt: "2026-12-14T05:00:00Z", endedAt: "2026-12-14T05:40:00Z", source: "omi" as const, title: "축제 준비 회의", kind: "meeting" }] : [],
    })),
    hits: [{ talkId: 41, date: "2026-12-14", at: "2026-12-14T05:10:00Z", text: "포스터는 제가 맡을게요." }],
  };
  it("막대 일곱 · 대화 띠는 마이크 무늬(색 아님) · 찾은 곳 인주 눈금 · 날을 누르면 그날 지면", () => {
    const h = renderToStaticMarkup(<WeekBody data={data} end="2026-12-15" q="포스터" today="2026-12-15" onSearch={noop} />);
    expect(h.match(/class="hp-bar[ "]/g)).toHaveLength(7);
    expect(h).toContain("hp-band hp-band--omi");
    expect(h.match(/class="hp-tick"/g)).toHaveLength(1);
    expect(h).toContain('href="#/heard/talks/day/2026-12-14"');
    expect(h).toMatch(/hp-bar is-today/);
  });
  it("띠 위치: 하루 1440분에 대한 %, 짧아도 0.8% · 자정 넘기면 끝까지", () => {
    const b = bandBox("2026-12-14T03:00:00Z", "2026-12-14T03:00:30Z");
    expect(b.height).toBe(0.8);
    const late = bandBox("2026-12-14T14:30:00Z", "2026-12-14T15:30:00Z");
    expect(late.top + late.height).toBeCloseTo(100);
  });
});

describe("고를 것 단추(시안 ⑤)", () => {
  const c = (id: number, status: Candidate["status"]): Candidate => ({ id, kind: "todo", text: "지어낸 일", dueDate: null, dueTime: null, talkRef: "talk:1", talk: null, projectId: null, projectName: null, status, todoId: null, recordLineId: null, createdAt: "", decidedAt: null });
  it("넣기·나중에·버리기·되돌리기가 그 API 를 부르고, 도는 동안 다른 단추는 쉰다", async () => {
    const calls: string[] = [];
    let release: () => void = noop;
    const api = {
      accept: (id: number) => (calls.push(`accept ${id}`), new Promise<never>((r) => (release = () => r(undefined as never)))),
      later: async (id: number) => (calls.push(`later ${id}`), undefined as never),
      drop: async (id: number) => (calls.push(`drop ${id}`), undefined as never),
      reopen: async (id: number, from: string) => (calls.push(`reopen ${id} ${from}`), undefined as never),
    };
    const busy: (number | null)[] = [];
    let done = 0;
    const act = pickActions(api as never, { busy: (x) => busy.push(x), done: () => done++, onError: noop });
    act.accept(1);
    act.drop(2); // 도는 중 — 무시
    release();
    await new Promise((r) => setTimeout(r, 0));
    act.later(3);
    await new Promise((r) => setTimeout(r, 0));
    act.undo(c(4, "later"));
    act.undo(c(5, "pending")); // 고르지 않은 것은 되돌릴 것이 없다
    await new Promise((r) => setTimeout(r, 0));
    expect(calls).toEqual(["accept 1", "later 3", "reopen 4 later"]);
    expect(done).toBe(3);
    expect(busy).toEqual([1, null, 3, null, 4, null]);
  });
  it("「다 보기」 지면: 기다리는 것 · 나중에 · 고른 것", () => {
    const picks: Picks = { day: "2026-12-15", limit: 3, decidedToday: 4, items: [c(1, "pending")], rest: 0, later: [c(2, "later")], decided: [{ ...c(3, "accepted"), decidedAt: "2026-12-15T01:00:00Z" }] };
    const h = renderToStaticMarkup(<PicksPageBody picks={picks} busy={null} act={{ accept: noop, later: noop, drop: noop, undo: noop }} />);
    expect(h).toMatch(/기다리는 것.*나중에.*고른 것/s);
    expect(HEARD_PICKS_HASH).toBe("#/heard/picks");
  });
});

describe("듣는 중 곁 지면 「회의록」", () => {
  it("쓰는 중인 회의록: 주제 · 정한 것 · 할 일 · 물음", () => {
    const device = { notes: { conversationId: 1, kind: "meeting", title: "축제", summary: "", topics: [{ title: "포스터", points: ["두 안 중 하나"] }], decisions: ["노란 안"], todos: [{ who: "나", what: "인쇄소 연락", due: "금" }], questions: ["예산?"], startedAt: "", at: "", lines: 3, ended: false } } as unknown as LiveDevice;
    const h = renderToStaticMarkup(<LeafMinutes device={device} />);
    expect(h).toMatch(/포스터.*두 안 중 하나.*정한 것.*노란 안.*할 일.*인쇄소 연락 · 나 · 금.*예산\?/s);
    expect(renderToStaticMarkup(<LeafMinutes device={null} />)).toContain("회의록을 쓰기로 하면");
  });
});

describe("알아본 목소리(O-63)", () => {
  it("이름이 있으면 이름, 없으면 「모르는 목소리 n」. 차례는 이름 → 화자 번호 → 모르는 목소리", () => {
    const names = { v3: "가짜갑" };
    expect(speakerName("v3", names)).toBe("가짜갑");
    expect(speakerName("v12", names)).toBe("모르는 목소리 12");
    expect(speakerName("1", names)).toBe("화자 1");
    expect(speakerOrder(["v12", "2", "v3", "1"], names)).toEqual(["v3", "1", "2", "v12"]);
  });
  it("함께 줄: 이름은 그대로, 이름 없는 목소리는 「모르는 목소리 n개」 하나로(2026-12-17 사용자)", () => {
    const names = { v3: "가짜갑" };
    const h = renderToStaticMarkup(<Byline speakers={["v3", "1", "v12", "v13", "v14"]} names={names} naming={false} onToggle={noop} />);
    expect(h).toContain("가짜갑");
    expect(h).toContain("모르는 목소리 4개");
    expect(h).not.toContain("모르는 목소리 12");
  });
  it("이름 붙이기: 많이 말한 목소리부터 소리·한 마디·이름 칸, 조금 말한 목소리는 접는다", () => {
    const segs = [
      ...Array.from({ length: 4 }, (_, i) => ({ speaker: "v12", text: i === 2 ? "가짜로 가장 긴 문장입니다" : "가짜 말" })),
      { speaker: "v13", text: "네" },
      { speaker: "1", text: "가짜 화자 말" },
      { speaker: "1", text: "또 말" },
      { speaker: "1", text: "셋째 말" },
    ];
    const voices = voicesInTalk(segs);
    expect(voices.v12).toEqual({ lines: 4, sample: "가짜로 가장 긴 문장입니다" });
    const h = renderToStaticMarkup(<Byline speakers={["1", "v12", "v13"]} names={{}} voices={voices} naming onToggle={noop} />);
    expect(h).toContain("/api/g2/voices/heard/12/audio");
    expect(h).toContain("「가짜로 가장 긴 문장입니다」");
    expect(h).toContain("4마디");
    expect(h).toContain("소리 없음");
    expect(h).not.toContain("/api/g2/voices/heard/13/audio");
    expect(h).toContain("조금 말한 목소리 1개 더 보기");
  });
  it("소리 옆에는 그 소리 조각에 든 말, 이 대화의 한 마디는 따로 표시", () => {
    const voices = { v12: { lines: 4, sample: "가짜 이 대화 말" } };
    const h = renderToStaticMarkup(<Byline speakers={["v12"]} names={{}} voices={voices} clips={{ v12: { text: "가짜 조각 말", cut: true } }} naming onToggle={noop} />);
    expect(h).toContain("소리 속 말");
    expect(h).toContain("가짜 조각 말…」");
    expect(h).toContain("이 대화에서");
    expect(h).toContain("「가짜 이 대화 말」");
  });
  it("목소리 칸 맨 위에 「누구인가요?」 — 소리와 이름 고르기. 없으면 안 보인다", () => {
    const data = { samples: [], names: ["가짜갑"], unknown: [{ id: 12, turns: 5, secs: 130, text: "가짜 말", lastAt: "2026-12-15T01:00:00Z" }] };
    const h = renderToStaticMarkup(<VoicesBody data={data} onName={noop} onHeard={noop} />);
    expect(h).toContain("누구인가요?");
    expect(h).toContain("목소리 12 · 5번 · 약 2분");
    expect(h).toContain("/api/g2/voices/heard/12/audio");
    expect(h).toContain("가짜갑");
    expect(renderToStaticMarkup(<VoicesBody data={{ ...data, unknown: [] }} onName={noop} />)).not.toContain("누구인가요?");
  });
});
