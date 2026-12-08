// 힌트 장면 「질문 답」(2026-11-16): 물음 문장 규칙 · 가르기(none/direct/lookup) · 잦기 · 같은 물음 열쇠
import { describe, expect, it } from "vitest";
import type { ListenSegment } from "../db/repo.ts";
import { parseQuestion, QUESTION_ASK_MS, QUESTION_MAX, questionKey, questionPrompt, questionRule, questionSource } from "./hint-question.ts";
import type { SourceCtx } from "./suggestions.ts";

const T0 = Date.parse("2026-11-16T05:00:00Z");
let id = 0;
const seg = (text: string, at = T0): ListenSegment =>
  ({ id: ++id, conversationId: 1, deviceId: "dev", startAt: new Date(at).toISOString(), endAt: new Date(at + 2000).toISOString(), text, speaker: "1", lang: "ko", stream: 1 }) as unknown as ListenSegment;

describe("물음 문장 규칙(모델 전)", () => {
  it("물음표로 끝나는 정보 물음, 물음표가 없어도 물음 끝말 + 물음 낱말이면 걸린다", () => {
    expect(questionRule("그런데 KPI 가 정확히 무슨 뜻이에요?")).toMatchObject({ rule: "mark", sentence: "그런데 KPI 가 정확히 무슨 뜻이에요?" });
    expect(questionRule("다음 주 회의는 언제였죠")).toMatchObject({ rule: "end" });
    expect(questionRule("부가세는 몇 퍼센트입니까")).toMatchObject({ rule: "end" });
    // 여러 문장이면 마지막 물음
    expect(questionRule("네 알겠습니다. 그럼 환율은 얼마로 잡을까요?")?.sentence).toBe("그럼 환율은 얼마로 잡을까요?");
  });
  it("되묻기·맞장구·짧은 말·물음 낱말 없는 끝말은 안 걸린다", () => {
    for (const t of ["진짜요?", "네?", "뭐라고요?", "그렇죠?", "아 그래요?", "좋죠", "그렇게 하시죠", "알겠습니다.", "밥?"]) expect(questionRule(t), t).toBeNull();
  });
  it("혼잣말 궁금증(「궁금증 답」 장면이 맡는 꼴)은 여기서 다루지 않는다", () => {
    expect(questionRule("그 배우 이름이 뭐였더라")).toBeNull();
  });
});

describe("모델 답 읽기·글", () => {
  it("how 가 셋 중 하나일 때만", () => {
    expect(parseQuestion('{"how":"direct","answer":" 핵심  성과 지표 "}')).toEqual({ how: "direct", answer: "핵심 성과 지표" });
    expect(parseQuestion('앞말 {"how":"none","answer":""}')).toEqual({ how: "none", answer: "" });
    expect(parseQuestion('{"how":"maybe"}')).toBeNull();
    expect(parseQuestion("모름")).toBeNull();
  });
  it("묻는 글에 앞 자막·물음·지금 시각이 들어간다", () => {
    const p = questionPrompt([seg("지난 분기 실적 얘기 중")], "KPI 가 뭐예요?", "2026-11-16 (월) 14:00");
    expect(p).toContain("지난 분기 실적 얘기 중");
    expect(p).toContain("<question>\nKPI 가 뭐예요?\n</question>");
    expect(p).toContain("지금은 2026-11-16 (월) 14:00 이다");
  });
  it("같은 물음 열쇠: 띄어쓰기·문장부호 무시", () => {
    expect(questionKey("KPI 가 뭐예요?")).toBe(questionKey("kpi가 뭐예요"));
  });
});

describe("장면", () => {
  function setup(reply: string, lookup?: (q: string, c: string) => Promise<string | null>) {
    const asks: string[] = [];
    const logs: string[] = [];
    let now = T0;
    const recent = [seg("분기 목표 얘기를 하고 있다", T0 - 30_000)];
    const src = questionSource({ ask: async (_s, p) => (asks.push(p), reply), ...(lookup ? { lookup } : {}) });
    const ctx: SourceCtx = { deviceId: "dev", recent: () => recent, now: () => now, log: (m) => void logs.push(m) };
    return { src, ctx, asks, logs, tick: (ms: number) => (now += ms) };
  }

  it("일반 지식으로 답할 수 있으면(direct) 답 한 줄을 힌트로 — 근거는 물음 문장", async () => {
    const { src, ctx, asks } = setup('{"how":"direct","answer":"KPI = 핵심 성과 지표(목표 달성 정도를 재는 숫자)"}');
    const d = await src.onSegment(ctx, seg("KPI 가 정확히 무슨 뜻이에요?"));
    expect(d).toMatchObject({ title: "KPI = 핵심 성과 지표(목표 달성 정도를 재는 숫자)", quote: "KPI 가 정확히 무슨 뜻이에요?", kind: "answer", rule: "q1:mark:direct" });
    expect(asks).toHaveLength(1);
    expect(src.scene).toBe("question");
    expect(src.head).toBe("질문 답");
    expect(src.priority).toBe(true);
  });

  it("none 이면 띄우지 않는다. 물음이 아니면 모델을 부르지도 않는다", async () => {
    const { src, ctx, asks } = setup('{"how":"none","answer":""}');
    expect(await src.onSegment(ctx, seg("점심 뭐 드실래요?"))).toBeNull();
    expect(asks).toHaveLength(1);
    const b = setup('{"how":"direct","answer":"x"}');
    expect(await b.src.onSegment(b.ctx, seg("네 알겠습니다."))).toBeNull();
    expect(b.asks).toHaveLength(0);
  });

  it("사용자 기록에서 찾을 물음(lookup)은 찾는 쪽에 넘기고, 못 찾았으면 띄우지 않는다", async () => {
    const calls: string[] = [];
    const a = setup('{"how":"lookup","answer":""}', async (q, c) => (calls.push(`${q}|${c.includes("분기 목표")}`), "다음 회의는 11/19(목) 15:00"));
    expect(await a.src.onSegment(a.ctx, seg("다음 회의가 언제였죠?"))).toMatchObject({ title: "다음 회의는 11/19(목) 15:00", rule: "q1:mark:lookup" });
    expect(calls).toEqual(["다음 회의가 언제였죠?|true"]);
    const b = setup('{"how":"lookup","answer":""}', async () => "기록에서 못 찾았습니다");
    expect(await b.src.onSegment(b.ctx, seg("그 견적 얼마였죠?"))).toBeNull();
    const c = setup('{"how":"lookup","answer":""}', async () => null);
    expect(await c.src.onSegment(c.ctx, seg("그 견적 얼마였죠?"))).toBeNull();
    // 찾는 쪽이 없으면 lookup 물음은 건너뛴다
    const d = setup('{"how":"lookup","answer":""}');
    expect(await d.src.onSegment(d.ctx, seg("그 견적 얼마였죠?"))).toBeNull();
  });

  it(`같은 기기는 ${QUESTION_ASK_MS / 1000}초에 한 번만 묻는다. 긴 답은 ${QUESTION_MAX}자로 자른다`, async () => {
    const { src, ctx, asks, tick } = setup(`{"how":"direct","answer":"${"가".repeat(80)}"}`);
    const first = await src.onSegment(ctx, seg("부가세는 몇 퍼센트예요?"));
    expect([...first!.title]).toHaveLength(QUESTION_MAX);
    tick(5_000);
    expect(await src.onSegment(ctx, seg("법인세는 몇 퍼센트예요?"))).toBeNull();
    expect(asks).toHaveLength(1);
    tick(QUESTION_ASK_MS);
    expect(await src.onSegment(ctx, seg("법인세는 몇 퍼센트예요?"))).not.toBeNull();
    expect(asks).toHaveLength(2);
  });
});
