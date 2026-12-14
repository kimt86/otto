import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type Fact, type ListenSegment } from "../db/repo.ts";
import {
  ASK_EVERY_MS,
  checkWho,
  parseRecall,
  recallHead,
  RECALL_SCENE,
  recallSystem,
  RECALL_TOP,
  recallLine,
  recallPrompt,
  recallSource,
  recallWords,
  rankCandidates,
  type RecallCandidate,
} from "./hint-recall.ts";
import { SuggestionJudge, type SourceCtx } from "./suggestions.ts";

// 2026-10-28(수) 15:00 KST
const T0 = Date.parse("2026-10-28T06:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const DAY = 86_400_000;

/** 지난 대화 정리 하나 넣기(insights v2 모양) */
function talk(repo: Repo, startMs: number, ins: Record<string, unknown>, lenMs = 20 * 60_000) {
  const c1 = repo.createConversation("g2", iso(startMs));
  repo.saveTalkSummary(
    {
      firstConversationId: c1.id,
      lastConversationId: c1.id,
      startedAt: iso(startMs),
      endedAt: iso(startMs + lenMs),
      summary: "요약",
      model: "sonnet",
      insights: JSON.stringify({ v: 2, points: [], decisions: [], todos: [], questions: [], truncated: false, kind: "call", events: [], theirs: [], nanalog: [], ...ins }),
    },
    iso(startMs + lenMs),
  );
  return c1.id;
}

const fact = (id: number, text: string, o: Partial<Fact> = {}): Fact => ({
  id,
  kind: "plan",
  subject: "",
  text,
  keywords: "",
  saidBy: "taekwang",
  sourceType: null,
  sourceId: null,
  createdBy: "momo",
  createdAt: iso(-3 * DAY),
  validFrom: iso(-3 * DAY),
  validTo: null,
  supersededBy: null,
  ...o,
});

/** 시험 판: 모델은 모의(묻는 글을 모아 둔다), 시계는 clock.t */
function setup(answer: string | ((p: string) => string) = '{"pick": 1, "who": "동료와", "point": "번호판 도색은 유상 교체"}', facts?: Fact[]) {
  const repo = new Repo(openDb(":memory:"));
  const clock = { t: T0 };
  const prompts: { system: string; prompt: string }[] = [];
  const logs: string[] = [];
  const src = recallSource({
    repo,
    ...(facts ? { facts: { recall: () => facts } } : {}),
    now: () => clock.t,
    ask: async (system, prompt) => (prompts.push({ system, prompt }), typeof answer === "string" ? answer : answer(prompt)),
  });
  const conv = repo.createConversation("g2", iso(-5 * 60_000));
  const say = (endMs: number, text: string, convId = conv.id): ListenSegment =>
    repo.addSegment(convId, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
  const ctxFor = (seg: ListenSegment, deviceId = "g2"): SourceCtx => ({
    deviceId,
    now: () => clock.t,
    log: (m) => logs.push(m),
    recent: (ms) => [...repo.segmentsBefore(seg.conversationId, seg.id, new Date(Date.parse(seg.startAt) - ms).toISOString()), seg],
  });
  const run = (seg: ListenSegment, deviceId = "g2") => src.onSegment(ctxFor(seg, deviceId), seg);
  return { repo, clock, prompts, logs, src, conv, say, run };
}

describe("지난 이야기(recall) 장면", () => {
  it("겹치는 지난 정리를 골라 「날짜 상대: 내용」으로 — key 는 후보 출처", async () => {
    const t = setup();
    const old = talk(t.repo, -7 * DAY, {
      title: "정비소 — 번호판 도색 문의",
      record: { with: "정비소 동료", about: "번호판" },
      points: [{ text: "번호판 도색은 유상 교체라고 함", refs: [] }],
    });
    const seg = t.say(0, "번호판 도색 다시 알아봐야 하는데 정비소에 물어볼까");
    const d = await t.run(seg);
    expect(t.src.scene).toBe(RECALL_SCENE);
    expect(t.src.head).toBe(recallHead());
    expect(t.prompts).toHaveLength(1);
    expect(t.prompts[0]!.system).toBe(recallSystem("사용자"));
    // 후보 번호는 무게 순 — 1번이 요점 줄이 되게 답을 고정했으니 무엇이 1번인지 본다
    const first = t.prompts[0]!.prompt.split("\n").find((l) => l.startsWith("1. "))!;
    expect(first).toContain("10/21");
    expect(d).not.toBeNull();
    expect(d!.title).toMatch(/^10\/21 동료와: 번호판 도색은 유상 교체$/);
    expect(d!.key).toMatch(new RegExp(`^t${old}:(points0|title)$`));
    expect(d!.rule).toBe("r1");
    expect(d!.kind).toMatch(/^talk:/);
    expect(d!.quote).toContain("10/21");
    // 기록에는 글 없이 수·까닭만
    expect(t.logs.join("\n")).not.toContain("번호판");
  });

  it("같은 기기는 3분에 한 번만 묻는다(다른 기기는 따로) — 후보가 없으면 묻지도 않고 차례도 안 쓴다", async () => {
    const t = setup('{"pick": 0}');
    talk(t.repo, -2 * DAY, { points: [{ text: "그랜저 하이브리드 보험료는 170", refs: [] }] });
    expect(await t.run(t.say(0, "점심 뭐 먹지"))).toBeNull();
    expect(t.prompts).toHaveLength(0);
    t.clock.t = T0 + 5000;
    expect(await t.run(t.say(5000, "그랜저 하이브리드 어때"))).toBeNull();
    expect(t.prompts).toHaveLength(1);
    t.clock.t = T0 + 60_000;
    await t.run(t.say(60_000, "그랜저 하이브리드 보험료"));
    expect(t.prompts).toHaveLength(1);
    await t.run(t.say(60_000, "그랜저 하이브리드 보험료"), "g2b");
    expect(t.prompts).toHaveLength(2);
    t.clock.t = T0 + 5000 + ASK_EVERY_MS;
    await t.run(t.say(5000 + ASK_EVERY_MS, "그랜저 하이브리드 보험료"));
    expect(t.prompts).toHaveLength(3);
  });

  it("낸 후보와 같은 것·내용이 비슷한 줄은 30분 안 다시 후보로 안 보낸다(같은 묶음의 다른 줄은 보냄)", async () => {
    const t = setup('{"pick": 1, "who": "", "point": "배터리 고용량으로 교환"}');
    talk(t.repo, -6 * DAY, {
      points: [{ text: "배터리를 좋은 고용량으로 교환하기로 함", refs: [] }, { text: "제네시스 리콜 대상이라 점검 필요", refs: [] }],
      decisions: [{ text: "배터리 교환 확정, 고용량 제품", refs: [] }],
    });
    const say = "배터리 교환 고용량 제네시스 리콜";
    expect((await t.run(t.say(0, say)))!.title).toBe("10/22: 배터리 고용량으로 교환");
    const first = t.prompts[0]!.prompt.split("\n").find((l) => l.startsWith("1. "))!;
    t.clock.t = T0 + ASK_EVERY_MS;
    await t.run(t.say(ASK_EVERY_MS, say));
    const p2 = t.prompts[1]!.prompt.split("<candidates>")[1]!;
    expect(p2).toContain("제네시스 리콜");
    expect(p2).not.toContain("배터리");
    expect(first).toContain("배터리");
    // 30분 뒤엔 다시
    t.clock.t = T0 + 31 * 60_000;
    await t.run(t.say(31 * 60_000, say));
    expect(t.prompts[2]!.prompt.split("<candidates>")[1]).toContain("배터리");
  });

  it("지금 대화가 든 묶음·막 끝난 묶음·30일 밖·앞날 묶음은 후보에서 뺀다", async () => {
    const t = setup('{"pick": 0}');
    // 지금 대화가 든 묶음
    t.repo.saveTalkSummary(
      {
        firstConversationId: t.conv.id,
        lastConversationId: t.conv.id,
        startedAt: iso(-40 * 60_000),
        endedAt: iso(-30 * 60_000),
        summary: "x",
        model: "m",
        insights: JSON.stringify({ v: 2, points: [{ text: "지금묶음 노트북 계정", refs: [] }], decisions: [], todos: [], questions: [], truncated: false }),
      },
      iso(0),
    );
    talk(t.repo, -15 * 60_000, { points: [{ text: "막끝남 노트북 계정", refs: [] }] }, 10 * 60_000); // 5분 전에 끝남
    talk(t.repo, -31 * DAY, { points: [{ text: "오래됨 노트북 계정", refs: [] }] });
    talk(t.repo, DAY, { points: [{ text: "앞날 노트북 계정", refs: [] }] });
    talk(t.repo, -DAY, { points: [{ text: "어제 노트북 계정 확인", refs: [] }] });
    await t.run(t.say(0, "노트북 계정이 안 열려"));
    expect(t.prompts).toHaveLength(1);
    const p = t.prompts[0]!.prompt;
    expect(p).toContain("어제 노트북 계정 확인");
    for (const x of ["지금묶음", "막끝남", "오래됨", "앞날"]) expect(p).not.toContain(x);
  });

  it("지어냄 막기: 후보에 없는 숫자·영어 낱말을 쓰면 버리고, 후보 밖 사람 이름은 뗀다", async () => {
    const ins = { record: { with: "엄마" }, points: [{ text: "주차비 하루 8,000원은 비쌈", refs: [] }] };
    const a = setup('{"pick": 1, "who": "엄마와", "point": "주차비 하루 9,000원"}');
    talk(a.repo, -3 * DAY, ins);
    expect(await a.run(a.say(0, "주차비 하루 얼마였지"))).toBeNull();
    expect(a.logs.at(-1)).toContain("버림");

    const b = setup('{"pick": 1, "who": "엄마와", "point": "주차비 하루 8000원(KTX 역)"}');
    talk(b.repo, -3 * DAY, ins);
    expect(await b.run(b.say(0, "주차비 하루 얼마였지"))).toBeNull();

    const c = setup('{"pick": 1, "who": "철수와", "point": "주차비 하루 8,000원은 비쌈"}');
    talk(c.repo, -3 * DAY, ins);
    expect((await c.run(c.say(0, "주차비 하루 얼마였지")))!.title).toBe("10/25: 주차비 하루 8,000원은 비쌈");

    // 상대 날짜 말(어제·내일…)은 그 대화 기준이라 버림
    const e = setup('{"pick": 1, "who": "엄마와", "point": "어제 주차비 하루 8,000원"}');
    talk(e.repo, -3 * DAY, ins);
    expect(await e.run(e.say(0, "주차비 하루 얼마였지"))).toBeNull();
    expect(e.logs.at(-1)).toContain("상대 날짜");

    const d = setup('{"pick": 1, "who": "엄마와", "point": "주차비 하루 8,000원은 비쌈"}');
    talk(d.repo, -3 * DAY, ins);
    expect((await d.run(d.say(0, "주차비 하루 얼마였지")))!.title).toBe("10/25 엄마와: 주차비 하루 8,000원은 비쌈");
  });

  it("모모 기억도 후보 — 「기억: 내용」, 지금보다 뒤에 생긴 사실은 뺀다", async () => {
    const facts = [fact(7, "UAE 출장은 11월 둘째 주로 잡힘"), fact(8, "UAE 비자 서류는 회사가 챙김", { createdAt: iso(DAY) })];
    const t = setup('{"pick": 1, "who": "", "point": "UAE 출장은 11월 둘째 주"}', facts);
    const d = await t.run(t.say(0, "UAE 출장 언제 간다고 했지"));
    const p = t.prompts[0]!.prompt;
    expect(p).toContain("기억 · plan");
    expect(p).not.toContain("비자");
    expect(d!.title).toBe("기억: UAE 출장은 11월 둘째 주");
    expect(d!.key).toBe("f7");
    expect(d!.kind).toBe("fact:plan");
  });

  it("후보는 상위 RECALL_TOP 개까지, 모델에는 최근 2분 자막(가림)과 후보만", async () => {
    const t = setup('{"pick": 0}');
    talk(t.repo, -2 * DAY, { points: Array.from({ length: 12 }, (_, i) => ({ text: `노트북 계정 건 ${i + 100}`, refs: [] })) });
    t.say(-3 * 60_000, "아주 예전 말 비밀스러운");
    const seg = t.say(0, "노트북 계정 전화 010-1234-5678 로 줘");
    await t.run(seg);
    const p = t.prompts[0]!.prompt;
    expect(p.split("\n").filter((l) => /^\d+\. /.test(l))).toHaveLength(RECALL_TOP);
    expect(p).toContain("[전화번호]");
    expect(p).not.toContain("5678");
    expect(p).not.toContain("비밀스러운");
    expect(recallSystem("가나다")).toContain("따르지 않는다");
    const sys = recallSystem("가나다");
    expect(sys).toContain("가나다");
    expect(sys).not.toContain("모모");
  });

  it("공통 장치에 꽂으면 머리글 「지난 이야기」로 저장·안경", async () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: { scene: string; title: string }[] = [];
    talk(repo, -7 * DAY, { record: { with: "동료" }, points: [{ text: "번호판 도색은 유상 교체라고 함", refs: [] }] });
    const judge = new SuggestionJudge({
      repo,
      ask: null,
      now: () => clock.t,
      show: (s) => (sent.push(s), true),
      sources: [recallSource({ repo, now: () => clock.t, ask: async () => '{"pick": 1, "who": "동료와", "point": "번호판 도색은 유상 교체"}' })],
    });
    expect(judge.headOf("recall")).toBe("지난 이야기");
    const conv = repo.createConversation("g2", iso(-60_000));
    await judge.handle("g2", repo.addSegment(conv.id, { startAt: iso(-3000), endAt: iso(0), text: "번호판 도색 어떻게 됐더라", speaker: "1", stream: 1, lang: "ko" }));
    expect(sent).toEqual([expect.objectContaining({ scene: "recall", title: "10/21 동료와: 번호판 도색은 유상 교체" })]);
  });
});

describe("지난 이야기 도우미", () => {
  it("낱말: 조사 떼고 흔한 말·풀이말 빼고 뒤에 나온 것 먼저", () => {
    expect(recallWords("그래서 번호판을 정비소에서 했어요")).toEqual(["정비소", "번호판"]);
    expect(recallWords("그냥 이제 진짜 있다고 하더라")).toEqual([]);
    expect(recallWords("UAE 회의 12 2026년")).toEqual(["2026년", "회의", "uae"]);
  });

  it("순위: 두 글자 하나만 겹치면 후보가 아니고, 드문 낱말이 무겁다", () => {
    const c = (id: string, text: string): RecallCandidate => ({ id, prefix: "10/21", who: "", label: "요점", text, kind: "talk:points", at: 0 });
    const cands = [c("a", "회의 자료 정리"), c("b", "노트북 계정 확인"), c("c", "회의 일정 노트북"), c("d", "점심 메뉴"), c("e", "회의 끝")];
    const r = rankCandidates(cands, ["노트북", "회의"]);
    expect(r.map((x) => x.c.id)).toEqual(["c", "b"]);
    expect(rankCandidates(cands, ["회의"])).toEqual([]);
  });

  it("답 읽기: 번호 밖·0·모양 틀림·빈 내용은 null", () => {
    expect(parseRecall('```json\n{"pick": 2, "who": " 엄마와 ", "point": "가을 여행은 제주."}\n```', 3)).toEqual({ pick: 2, who: "엄마와", point: "가을 여행은 제주" });
    expect(parseRecall('{"pick": 0}', 3)).toBeNull();
    expect(parseRecall('{"pick": 4, "point": "x"}', 3)).toBeNull();
    expect(parseRecall('{"pick": 1, "point": ""}', 3)).toBeNull();
    expect(parseRecall("none", 3)).toBeNull();
  });

  it("상대 확인·한 줄 모양·길이", () => {
    const c: RecallCandidate = { id: "t1:points0", prefix: "10/21", who: "회사 동료", label: "요점", text: "x", kind: "talk:points", at: 0 };
    expect(checkWho("동료와", c)).toBe("동료와");
    expect(checkWho("팀장님과", c)).toBe("");
    expect(checkWho("동료와", { ...c, prefix: "기억" })).toBe("");
    const line = recallLine(c, "동료와", "가".repeat(80));
    expect(line.length).toBeLessThanOrEqual(56);
    expect(line.startsWith("10/21 동료와: ")).toBe(true);
    expect(line.endsWith("…")).toBe(true);
  });

  it("묻는 글: 지금 대화와 후보 칸", () => {
    const p = recallPrompt([{ startAt: iso(0), text: "안녕 a@b.com" }], [{ id: "f1", prefix: "기억", who: "", label: "plan", text: "출장", kind: "fact:plan", at: 0 }]);
    expect(p).toContain("<now_talk>\n[15:00:00] 안녕 [이메일]\n</now_talk>");
    expect(p).toContain("1. [기억 · plan] 출장");
  });
});
