import { describe, expect, it } from "vitest";
import type { ListenSegment } from "../db/repo.ts";
import { answerPrompt, commandLike, commandSource, parseAnswer, parseGate, type CommandInput } from "./hint-command.ts";
import type { SourceCtx } from "./suggestions.ts";

// 2026-10-30 14:00 KST
const T0 = Date.parse("2026-10-30T05:00:00.000Z");
const seg = (id: number, text: string): ListenSegment =>
  ({ id, conversationId: 1, startAt: new Date(T0 - 3000).toISOString(), endAt: new Date(T0).toISOString(), text, speaker: "1", stream: 1, lang: "ko" }) as ListenSegment;
const ctx = (recent: ListenSegment[], logs: string[] = []): SourceCtx => ({ deviceId: "g2-a", recent: () => recent, now: () => T0, log: (m) => logs.push(m) });

describe("부탁 꼴(commandLike)", () => {
  it("문장 끝이 부탁이거나 「오토」를 부르면 걸리고, 그냥 말·묻는 말은 안 걸린다", () => {
    for (const t of ["오늘 일정 확인해 줘", "내일 날씨 알려줘.", "그 회사 좀 찾아봐", "메일 정리해줘요", "일정 확인해", "오토야 지금 몇 시야", "회의록 보여 줘"]) expect(commandLike(t), t).not.toBeNull();
    expect(commandLike("오토야 지금 몇 시야")).toEqual({ wake: true, startsWithWake: true });
    // 받아쓰기가 일본어·로마자로 적은 부름도(모모 때 11-04 조사 — 「ももや。」 놓침)
    for (const t of ["オトヤ。明日の天気", "オートヤ 내일 날씨", "Otto ya, 일정 알려 줘"]) expect(commandLike(t), t).toEqual({ wake: true, startsWithWake: true });
    expect(commandLike("오늘 일정 확인해 줘")).toEqual({ wake: false, startsWithWake: false });
    for (const t of ["오늘 일정이 많네요", "그거 확인했어?", "네", "오토랑 비슷한 거", "확인해 보니까 괜찮더라"]) expect(commandLike(t), t).toBeNull();
  });
});

describe("부름(오토야) 표시", () => {
  it("「오토야, 내일 3시 치과 넣어」는 명령으로 잡히고 startsWithWake=true", () => {
    expect(commandLike("오토야, 내일 3시 치과 넣어")).toEqual({ wake: true, startsWithWake: true });
  });
  it("「오토야」 없는 같은 문장도 명령으로 잡히되 wake=false", () => {
    expect(commandLike("내일 3시 치과 넣어")).toEqual({ wake: false, startsWithWake: false });
    expect(commandLike("내일 3시 치과 넣어줘.")).toEqual({ wake: false, startsWithWake: false });
  });
  it("「모모」로 시작한 말은 wake 로 보지 않는다(이름을 바꿨다)", () => {
    expect(commandLike("모모야, 내일 3시 치과 넣어")).toEqual({ wake: false, startsWithWake: false });
    expect(commandLike("모모야 지금 몇 시야")).toBeNull();
  });
  it("문장 가운데 부른 「오토야」는 wake 이되 startsWithWake 는 아니다, 「어 오토야」는 시작으로 본다, 「오토바이」는 부름이 아니다", () => {
    expect(commandLike("그래서 오토야 일정 알려 줘")).toEqual({ wake: true, startsWithWake: false });
    expect(commandLike("어 오토야 일정 알려 줘")).toEqual({ wake: true, startsWithWake: true });
    expect(commandLike("오토바이 타고 가 줘")).toBeNull();
  });
  it("호격이 없는 맨 「오토」·オート·otto 는 부름이 아니다(오토캠핑·오토매틱·オート=자동 — O-14 의 확인 없는 쓰기 문을 좁힘)", () => {
    // 옆 사람에게 한 부탁은 끝맺음으로만 잡히고 wake·startsWithWake 는 거짓
    expect(commandLike("오토 캠핑장 예약해 줘")).toEqual({ wake: false, startsWithWake: false });
    expect(commandLike("오토 매틱 차 샀어")).toBeNull();
    expect(commandLike("オートで設定して")).toBeNull();
    expect(commandLike("オート 내일 날씨")).toBeNull();
    expect(commandLike("otto 내일 날씨")).toBeNull();
    expect(commandLike("오토 야구 보러 가자")).toBeNull();
    // 호격 「님」도 부름
    expect(commandLike("오토님 일정 알려 줘")).toEqual({ wake: true, startsWithWake: true });
    // 맨 「오토」는 쉼표·마침표가 바로 뒤따르거나 그 말만 있을 때만 부름 — 그래도 startsWithWake 는 아님
    expect(commandLike("오토, 일정 알려 줘")).toEqual({ wake: true, startsWithWake: false });
    expect(commandLike("오토.")).toEqual({ wake: true, startsWithWake: false });
  });
});

describe("가르기·답 읽기", () => {
  it("parseGate: to_otto 가 true 이고 부탁이 있을 때만", () => {
    expect(parseGate('{"to_otto":true,"request":"오늘 일정 알려 줘"}')).toBe("오늘 일정 알려 줘");
    expect(parseGate('```json\n{"to_otto":false,"request":""}\n```')).toBeNull();
    expect(parseGate("모르겠다")).toBeNull();
  });
  it("parseAnswer: 마지막 JSON 의 answer, 빈 글·모양이 틀리면 null", () => {
    expect(parseAnswer('찾아봤어요.\n{"answer":"14:00 디자인 회의 · 16:00 치과"}')).toBe("14:00 디자인 회의 · 16:00 치과");
    expect(parseAnswer('{"answer":"  "}')).toBeNull();
    expect(parseAnswer("없음")).toBeNull();
  });
  it("묻는 글: 부탁·자막·일정·기억을 따로 감싼다", () => {
    const i: CommandInput = { request: "오늘 일정 알려 줘", transcript: "[13:59 사람1] 음", events: ["10-30 14:00 디자인 회의"], facts: [], now: "2026-10-30 金 14:00" };
    const p = answerPrompt(i);
    expect(p).toContain("<request>\n오늘 일정 알려 줘\n</request>");
    expect(p).toContain("<events>\n10-30 14:00 디자인 회의\n</events>");
    expect(p).toContain("<memory>\n(없음)\n</memory>");
  });
});

describe("commandSource", () => {
  function setup(gate: string, answer: string | null) {
    const asked: string[] = [];
    const answered: CommandInput[] = [];
    const src = commandSource({
      ask: async (_s, p) => (asked.push(p), gate),
      answer: async (i) => (answered.push(i), answer),
      events: () => ["10-30 16:00 치과"],
      recall: () => ["치과: 매달 마지막 주"],
    });
    return { src, asked, answered };
  }

  it("「오토」를 부르면 가르기 없이 바로 답 → 힌트(빈도·간격 안 봄, 문장마다 다른 key)", async () => {
    const { src, asked, answered } = setup("", "16:00 치과 하나예요");
    expect(src.priority).toBe(true);
    const d = await src.onSegment(ctx([seg(1, "오늘 바쁘네"), seg(2, "오토야 오늘 남은 일정 뭐야")]), seg(2, "오토야 오늘 남은 일정 뭐야"));
    expect(asked).toHaveLength(0);
    expect(answered[0]).toMatchObject({ request: "오토야 오늘 남은 일정 뭐야", events: ["10-30 16:00 치과"], facts: ["치과: 매달 마지막 주"], now: "2026-10-30 金 14:00" });
    expect(answered[0]!.transcript).toContain("오늘 바쁘네");
    expect(d).toEqual({ title: "16:00 치과 하나예요", quote: "오토야 오늘 남은 일정 뭐야", rule: "c1:wake", kind: "answer", key: "seg:2", confidence: null });
  });

  it("부르지 않은 부탁은 가르기에서 오토에게 하는 부탁일 때만, 옆 사람에게 한 말이면 답을 찾지 않는다", async () => {
    const yes = setup('{"to_otto":true,"request":"오늘 일정 확인"}', "16:00 치과");
    expect((await yes.src.onSegment(ctx([seg(3, "일정 확인해 줘")]), seg(3, "일정 확인해 줘")))?.rule).toBe("c1:gate");
    expect(yes.answered[0]!.request).toBe("오늘 일정 확인");
    const no = setup('{"to_otto":false,"request":""}', "x");
    const logs: string[] = [];
    expect(await no.src.onSegment(ctx([seg(4, "그 자료 정리해 줘")], logs), seg(4, "그 자료 정리해 줘"))).toBeNull();
    expect(no.answered).toHaveLength(0);
    expect(logs[0]).toContain("부탁 아님");
    // 부탁 꼴이 아니면 아무것도 안 부른다
    expect(await no.src.onSegment(ctx([seg(5, "날씨 좋네요")]), seg(5, "날씨 좋네요"))).toBeNull();
    expect(no.asked).toHaveLength(1);
  });

  it("답을 찾는 동안 온 부탁은 버리고, 답이 없으면 null", async () => {
    let release!: (v: string | null) => void;
    const src = commandSource({ ask: async () => "", answer: () => new Promise((r) => (release = r)) });
    const first = src.onSegment(ctx([seg(6, "오토야 날씨 알려 줘")]), seg(6, "오토야 날씨 알려 줘"));
    expect(await src.onSegment(ctx([seg(7, "오토야 일정 알려 줘")]), seg(7, "오토야 일정 알려 줘"))).toBeNull();
    release(null);
    expect(await first).toBeNull();
  });

  it("「오토」를 부른 문장은 otto 가 있으면 오토 대화로 넘기고 답을 찾지 않는다(10-30)", async () => {
    const answered: CommandInput[] = [];
    const to: [string, string][] = [];
    const src = commandSource({ ask: async () => "", answer: async (i) => (answered.push(i), "x"), otto: (d, t) => to.push([d, t]) });
    expect(await src.onSegment(ctx([seg(8, "오토야 개발 상황 알려 줘")]), seg(8, "오토야 개발 상황 알려 줘"))).toBeNull();
    expect(to).toEqual([["g2-a", "오토야 개발 상황 알려 줘"]]);
    expect(answered).toHaveLength(0);
    // 부르지 않은 부탁은 그대로 답 찾기
    await src.onSegment(ctx([seg(9, "일정 확인해 줘")]), seg(9, "일정 확인해 줘"));
    expect(to).toHaveLength(1);
  });

  it("부르지 않은 부탁은 가르기 뒤 말 명령(command)을 먼저 — 쓰기면 확인 카드 한 줄을 힌트로, null 이면 답 찾기(U29)", async () => {
    const answered: CommandInput[] = [];
    const cmd: [string, string][] = [];
    const src = commandSource({
      ask: async () => '{"to_otto":true,"request":"내일 15:00 치과 넣어"}',
      answer: async (i) => (answered.push(i), "읽은 답"),
      command: async (d, r) => (cmd.push([d, r]), r.includes("넣어") ? "확인 카드를 올렸어요 — 일정 만들기: 치과" : null),
    });
    const d = await src.onSegment(ctx([seg(20, "내일 15:00 치과 넣어")]), seg(20, "내일 15:00 치과 넣어"));
    expect(cmd).toEqual([["g2-a", "내일 15:00 치과 넣어"]]);
    expect(d).toMatchObject({ title: "확인 카드를 올렸어요 — 일정 만들기: 치과", rule: "c1:card", key: "seg:20" });
    expect(answered).toHaveLength(0);
    // 「오토」를 부른 문장은 command 를 거치지 않는다(otto 가 없으면 답 찾기 — otto 가 있으면 g2 모듈이 말 명령 서비스로)
    await src.onSegment(ctx([seg(21, "오토야 내일 일정 뭐야")]), seg(21, "오토야 내일 일정 뭐야"));
    expect(cmd).toHaveLength(1);
    expect(answered).toHaveLength(1);
  });

  it("「오토야.」 부름만 있는 문장 뒤 8초 안 다음 문장을 오토 대화로 보낸다(일본어로 받아써도), 늦으면 버림(11-04)", async () => {
    const to: string[] = [];
    const src = commandSource({ ask: async () => "", answer: async () => "x", otto: (_d, t) => to.push(t) });
    const at = (id: number, text: string, endMs: number) =>
      ({ id, conversationId: 1, startAt: new Date(T0 + endMs - 2000).toISOString(), endAt: new Date(T0 + endMs).toISOString(), text, speaker: "1", stream: 1, lang: "ko" }) as ListenSegment;
    const a = at(10, "オトヤ。", 0);
    expect(await src.onSegment(ctx([a]), a)).toBeNull();
    expect(to).toEqual([]);
    const b = at(11, "내일 날씨.", 4000);
    await src.onSegment(ctx([a, b]), b);
    expect(to).toEqual(["내일 날씨."]);
    // 부름 뒤 20초 지나 온 말은 붙이지 않음
    const c = at(12, "오토야", 30_000);
    await src.onSegment(ctx([c]), c);
    const d = at(13, "그건 그렇고 밥 먹자", 52_000);
    await src.onSegment(ctx([c, d]), d);
    expect(to).toEqual(["내일 날씨."]);
  });
});
