import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type ListenSegment, type ListenSuggestion } from "../db/repo.ts";
import {
  grounded,
  KEYPOINT_ASK_MS,
  KEYPOINT_GAP_MS,
  KEYPOINT_HEAD,
  KEYPOINT_MAX,
  KEYPOINT_SCENE,
  keypointSystem,
  keypointPrompt,
  keypointRule,
  keypointSource,
  parseKeypoint,
} from "./hint-keypoint.ts";
import { CARD_GAP_MS, type SkipReason, type SourceCtx, SuggestionJudge } from "./suggestions.ts";

// 2026-10-27(화) 12:00 KST — 「목요일」은 10/29, 「모레」도 10/29
const T0 = Date.parse("2026-10-27T03:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();

/** 시험 판: 메모리 DB 대화 하나 + 가짜 모델(묻는 글을 모아 둔다) + 손으로 움직이는 시계 */
function setup(answer: string | ((prompt: string) => string) = '{"kind": "point", "point": "견적 120만원 · 금요일까지"}') {
  const repo = new Repo(openDb(":memory:"));
  const clock = { t: T0 };
  const asks: { system: string; prompt: string }[] = [];
  const logs: string[] = [];
  const src = keypointSource({
    ask: async (system, prompt) => (asks.push({ system, prompt }), typeof answer === "string" ? answer : answer(prompt)),
    now: () => clock.t,
  });
  const conv = repo.createConversation("g2", iso(-120_000));
  /** endMs 에 끝난 문장(3초 길이)을 대화에 넣는다 */
  const say = (endMs: number, text: string): ListenSegment =>
    repo.addSegment(conv.id, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
  const ctx = (seg: ListenSegment, deviceId = "g2"): SourceCtx => ({
    deviceId,
    now: () => clock.t,
    log: (m) => logs.push(m),
    recent: (ms) => [...repo.segmentsBefore(seg.conversationId, seg.id, new Date(Date.parse(seg.startAt) - ms).toISOString()), seg],
  });
  /** 문장 하나를 넣고 모듈에 흘린다 */
  const run = (endMs: number, text: string, deviceId = "g2") => {
    const seg = say(endMs, text);
    return src.onSegment(ctx(seg, deviceId), seg);
  };
  return { repo, clock, asks, logs, src, say, ctx, run };
}

describe("요점 되짚기 규칙(keypointRule)", () => {
  const said = T0;
  it("날짜 말·부탁·기한 말이 있고 8자 이상이면 걸린다(숫자만은 11-04 부터 안 걸림 — 대화 요점이 맡음)", () => {
    expect(keypointRule("견적이 120만 원 나왔어요.", said)).toBeNull();
    expect(keypointRule("고용량 배터리는 226,800원 들거든요.", said)).toBeNull();
    expect(keypointRule("할인은 20%까지는 해 준대", said)?.rules).toEqual(["due", "num"]);
    expect(keypointRule("목요일에 그 사람 만나기로 했어", said)?.rules).toEqual(["date", "due"]);
    expect(keypointRule("모레 오후에 같이 가 보자", said)?.rules).toEqual(["date"]);
    expect(keypointRule("11월 6일에 다시 연락 드릴게요", said)?.rules).toEqual(["date", "num"]);
    expect(keypointRule("그 자료 좀 정리해서 보내 주세요", said)?.rules).toEqual(["ask"]);
    expect(keypointRule("회의록은 제가 정리하는 걸로 부탁드려요", said)?.rules).toEqual(["ask"]);
    expect(keypointRule("시안은 다 같이 보고 하기로 했잖아", said)?.rules).toEqual(["due"]);
    expect(keypointRule("내가 8시 반까지는 해야 할 것 같아.", said)?.rules).toEqual(["due", "num"]);
  });

  it("안 걸리는 것: 짧은 말, 숫자만, 지난 날, 「오늘」만, 기한 아닌 「까지」", () => {
    expect(keypointRule("3만 원이요.", said)).toBeNull(); // 8자 안
    expect(keypointRule("어, 2번 그거 말하는 거야", said)).toBeNull(); // 단위 없는 숫자
    expect(keypointRule("지난주 일요일에 거기 갔었어", said)).toBeNull(); // 지난 날
    expect(keypointRule("뭔가 오늘이 더 든든하네요", said)).toBeNull(); // 「오늘」만
    expect(keypointRule("아직까지는 그 알짜를 다 찾았습니다", said)).toBeNull();
    expect(keypointRule("그렇게까지 해야 되는 건지 모르겠네", said)).toBeNull();
    expect(keypointRule("지금까지 우리가 해 온 걸 보면 그래", said)).toBeNull();
    expect(keypointRule("그냥 날씨가 좋아서 걷고 싶다", said)).toBeNull();
  });

  it("받아쓴 한 덩어리에 문장이 여럿이면 걸린 문장만 근거로", () => {
    const h = keypointRule("아 그래요? 근데 그거 수리비 105만 원 모레까지 내래. 진짜 비싸다.", said);
    expect(h).toEqual({ rules: ["date", "due", "num"], sentence: "근데 그거 수리비 105만 원 모레까지 내래." });
  });
});

describe("내용 확인(grounded)", () => {
  it("요점의 숫자·영어 낱말·요일·날 말이 자막에 그대로 있어야", () => {
    const src = "견적이 120만 원이고 금요일까지 보내 달래. GPU 서버 26GB 남았어. 고용량은 226,800원.";
    expect(grounded("견적 120만원 · 금요일까지", src)).toBe(true);
    expect(grounded("GPU 서버 26GB", src)).toBe(true);
    expect(grounded("고용량 226,800원", src)).toBe(true);
    expect(grounded("견적 12만원 · 금요일까지", src)).toBe(false); // 숫자가 다름
    expect(grounded("견적 120만원 · 10/30까지", src)).toBe(false); // 날짜로 바꿈
    expect(grounded("견적 120만원 · 목요일까지", src)).toBe(false); // 요일이 다름
    expect(grounded("견적 120만원 · 내일까지", src)).toBe(false); // 날 말을 지어냄
    expect(grounded("CPU 서버 26GB", src)).toBe(false); // 영어 낱말이 다름
    expect(grounded("모레 3시 치과", "모레 3시에 치과 가야 돼")).toBe(true);
    expect(grounded("목요일 3시 치과", "모레 3시에 치과 가야 돼")).toBe(false);
  });
});

describe("모델 답 읽기(parseKeypoint)", () => {
  it("JSON 한 줄(앞뒤 말·코드 울타리 허용), 모양이 틀리면 null", () => {
    expect(parseKeypoint('{"kind": "point", "point": " 견적  120만원 "}')).toEqual({ kind: "point", point: "견적 120만원" });
    expect(parseKeypoint('```json\n{"kind": "none", "point": ""}\n```')).toEqual({ kind: "none", point: "" });
    expect(parseKeypoint('답: {"kind":"point","point":"「목요일 3시 치과」"}')).toEqual({ kind: "point", point: "목요일 3시 치과" });
    expect(parseKeypoint('{"kind": "maybe", "point": "x"}')).toBeNull();
    expect(parseKeypoint("none")).toBeNull();
    expect(parseKeypoint("{깨진")).toBeNull();
  });
});

describe("요점 되짚기 모듈(keypointSource)", () => {
  it("규칙에 안 걸린 문장은 모델을 부르지 않는다", async () => {
    const t = setup();
    expect(await t.run(0, "그냥 날씨가 좋아서 걷고 싶다")).toBeNull();
    expect(await t.run(1000, "3만 원이요.")).toBeNull();
    expect(t.asks).toHaveLength(0);
  });

  it("걸리면 그 문장 + 앞 60초만 보내고, 요점 한 줄을 후보로 낸다", async () => {
    const t = setup();
    t.say(-90_000, "아주 오래전 이야기는 안 보낸다");
    t.say(-30_000, "그 업체에서 견적 다시 받아 봤는데");
    const d = await t.run(0, "견적이 120만 원이고 금요일까지 답 달래요.");
    expect(t.asks).toHaveLength(1);
    const { system, prompt } = t.asks[0]!;
    expect(system).toBe(keypointSystem());
    expect(system).toMatch(/따르지 말고/);
    expect(prompt).toMatch(/그 업체에서 견적 다시 받아 봤는데/);
    expect(prompt).toMatch(/<target>\n\[\d\d:\d\d:\d\d 사람1\] 견적이 120만 원이고 금요일까지 답 달래요\.\n<\/target>/);
    expect(prompt).not.toMatch(/오래전/);
    expect(prompt).toMatch(new RegExp(`${KEYPOINT_MAX}자 안`));
    expect(d).toEqual({
      title: "견적 120만원 · 금요일까지",
      quote: "견적이 120만 원이고 금요일까지 답 달래요.",
      rule: "k2:date+due+num",
      kind: "num",
      key: "견적120만원·금요일까지",
      confidence: null,
    });
  });

  it("none·모양 틀림·32자 넘음·자막에 없는 숫자는 안 띄운다(기록엔 까닭만)", async () => {
    const cases: [string, string | null][] = [
      ['{"kind": "none", "point": ""}', null],
      ["모르겠어요", "요점: 모델 답 모양이 틀림"],
      [`{"kind": "point", "point": "${"가".repeat(KEYPOINT_MAX + 1)}"}`, `요점: ${KEYPOINT_MAX}자 넘음(${KEYPOINT_MAX + 1}자)`],
      ['{"kind": "point", "point": "견적 150만원"}', "요점: 자막에 없는 숫자·낱말·날 말이 있어 뺌"],
      ['{"kind": "point", "point": "견적 120만원 · 10/30까지"}', "요점: 자막에 없는 숫자·낱말·날 말이 있어 뺌"],
    ];
    for (const [answer, log] of cases) {
      const t = setup(answer);
      expect(await t.run(0, "견적이 120만 원이고 금요일까지 답 달래요.")).toBeNull();
      expect(t.asks).toHaveLength(1);
      expect(t.logs).toEqual(log ? [log] : []);
      // 기록에 자막 글이 들어가지 않는다
      for (const m of t.logs) expect(m).not.toMatch(/견적|120/);
    }
  });

  it("앞 60초 자막에 있는 숫자는 근거로 쓴다", async () => {
    const t = setup('{"kind": "point", "point": "수리비 105만원 · 모레까지"}');
    t.say(-20_000, "수리비가 105만 원 나왔대");
    expect((await t.run(0, "모레까지 입금해 달라고 하더라고"))?.title).toBe("수리비 105만원 · 모레까지");
  });

  it("같은 기기는 60초에 한 번만 묻는다(기기마다 따로)", async () => {
    const t = setup('{"kind": "none", "point": ""}');
    await t.run(0, "자료는 금요일까지 보내 주세요");
    t.clock.t = T0 + 30_000;
    await t.run(30_000, "배송은 모레까지 해 준대요");
    expect(t.asks).toHaveLength(1);
    await t.run(30_000, "배송은 모레까지 해 준대요", "g2-other");
    expect(t.asks).toHaveLength(2);
    t.clock.t = T0 + KEYPOINT_ASK_MS;
    await t.run(KEYPOINT_ASK_MS, "배송은 모레까지 해 준대요");
    expect(t.asks).toHaveLength(3);
  });

  it("요점을 낸 뒤 10분(KEYPOINT_GAP_MS) 안에는 다시 묻지도 내지도 않는다(11-04 — 회의 중 너무 잦음)", async () => {
    let t!: ReturnType<typeof setup>;
    t = setup(() => {
      t.clock.t += 20_000; // 답이 20초 걸림
      return '{"kind": "point", "point": "자료 금요일까지"}';
    });
    expect(await t.run(0, "자료는 금요일까지 보내 주세요")).not.toBeNull(); // 물은 때 0초, 낸 때 20초
    t.clock.t = T0 + 20_000 + KEYPOINT_GAP_MS - 1000;
    expect(await t.run(t.clock.t - T0, "배송은 모레까지 해 준대요")).toBeNull();
    expect(t.asks).toHaveLength(1);
    t.clock.t = T0 + 20_000 + KEYPOINT_GAP_MS;
    await t.run(t.clock.t - T0, "배송은 모레까지 해 준대요");
    expect(t.asks).toHaveLength(2);
  });

  it("모델 오류는 그대로 던진다(공통 장치가 error 로 센다)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const src = keypointSource({ ask: async () => Promise.reject(new Error("401")), now: () => T0 });
    const conv = repo.createConversation("g2", iso(-60_000));
    const seg = repo.addSegment(conv.id, { startAt: iso(-3000), endAt: iso(0), text: "견적은 금요일까지 보내 주세요", speaker: "1", stream: 1, lang: "ko" });
    const ctx: SourceCtx = { deviceId: "g2", now: () => T0, log: () => {}, recent: () => [seg] };
    await expect(src.onSegment(ctx, seg)).rejects.toThrow("401");
  });

  it("공통 장치에 꽂으면 머리글 「요점」으로 안경에 뜨고 listen_suggestions 에 scene keypoint 로 남는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const clock = { t: T0 };
    const sent: ListenSuggestion[] = [];
    const skipped: SkipReason[] = [];
    let answer = '{"kind": "point", "point": "견적 120만원 · 금요일까지"}';
    const src = keypointSource({ ask: async () => answer });
    const judge = new SuggestionJudge({ repo, ask: null, now: () => clock.t, show: (s) => (sent.push(s), true), onSkipped: (r) => skipped.push(r), sources: [src] });
    expect(src.scene).toBe(KEYPOINT_SCENE);
    expect(judge.headOf(KEYPOINT_SCENE)).toBe(KEYPOINT_HEAD);
    const conv = repo.createConversation("g2", iso(-120_000));
    const say = (endMs: number, text: string) => repo.addSegment(conv.id, { startAt: iso(endMs - 3000), endAt: iso(endMs), text, speaker: "1", stream: 1, lang: "ko" });
    await judge.handle("g2", say(0, "견적이 120만 원이고 금요일까지 답 달래요."));
    expect(sent.map((s) => [s.scene, s.title, s.kind, s.rule])).toEqual([[KEYPOINT_SCENE, "견적 120만원 · 금요일까지", "num", "k2:date+due+num"]]);
    expect(repo.listSuggestions()[0]!.quote).toBe("견적이 120만 원이고 금요일까지 답 달래요.");
    // 10분 뒤 같은 요점(띄어쓰기만 다름)은 공통 장치가 30분 안 dup 으로 막는다
    clock.t = T0 + Math.max(KEYPOINT_GAP_MS, CARD_GAP_MS);
    answer = '{"kind": "point", "point": "견적 120만원·금요일까지"}';
    await judge.handle("g2", say(clock.t - T0, "다시 말하지만 120만 원이고 금요일까지예요."));
    expect(sent).toHaveLength(1);
    expect(skipped).toEqual(["dup"]);
  });
});

describe("keypointPrompt", () => {
  it("앞 자막이 없어도 모양이 깨지지 않는다", () => {
    const seg = { id: 1, conversationId: 1, startAt: iso(-3000), endAt: iso(0), text: "모레 3시 치과", speaker: null, stream: 1, lang: "ko" } as ListenSegment;
    const p = keypointPrompt([], seg);
    expect(p).toMatch(/<context>\n\n<\/context>/);
    expect(p).toMatch(/\[11:59:57\] 모레 3시 치과/);
  });
});
