import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { EVERY_MS, MIN_LINES, MIN_NEW, POINT_CHARS, QUIET_MS, parseRecap, type Recap, RecapTeller, recapPrompt, type RecapInput } from "./recap.ts";
import { G2Service } from "./service.ts";

const T0 = Date.parse("2026-10-30T05:00:00.000Z");
/** lines 만 주면 최근 문장 수도 같게(최근 10분 안), 마지막 말은 방금(setup 이 시계로 채움) */
const input = (o: Partial<RecapInput> = {}): RecapInput => ({ conversationId: 1, lines: 12, recentLines: o.lines ?? 12, lastAt: T0, lastSegmentId: 12, talk: ["[14:00 사람1] 견적은 320만 원으로 하죠"], ...o });

describe("묻는 글·답 읽기", () => {
  it("자막을 감싸고, 답은 points 3개까지·한 개 POINT_CHARS 자에서 자름", () => {
    expect(recapPrompt(input())).toContain("<transcript>\n[14:00 사람1] 견적은 320만 원으로 하죠\n</transcript>");
    expect(parseRecap('{"points":["견적 320만 원 합의","다음 회의 화 3시","시안 금요일까지","넷째"]}')).toEqual(["견적 320만 원 합의", "다음 회의 화 3시", "시안 금요일까지"]);
    expect(parseRecap(`{"points":["${"가".repeat(40)}"]}`)![0]).toHaveLength(POINT_CHARS);
    expect(parseRecap('{"points":[]}')).toEqual([]);
    expect(parseRecap("몰라")).toBeNull();
  });
});

describe("RecapTeller", () => {
  function setup(inputs: (RecapInput | null)[], answers: string[]) {
    const clock = { t: T0 };
    const asked: string[] = [];
    const sent: Recap[] = [];
    let cur: RecapInput | null = null;
    const rt = new RecapTeller({
      ask: async (_s, p) => (asked.push(p), answers.shift() ?? '{"points":[]}'),
      // 마지막 말은 늘 방금(조용함으로 지우기는 따로 시험)
      input: () => {
        if (inputs.length) cur = inputs.shift()!;
        return cur && { ...cur, lastAt: clock.t };
      },
      send: (_d, r) => sent.push(r),
      now: () => clock.t,
    });
    return { rt, clock, asked, sent };
  }

  it("MIN_LINES 문장이 넘어야 묻고, EVERY_MS·새 문장 MIN_NEW 개가 쌓여야 다시, 대화가 닫히면 빈 요점으로 지운다", async () => {
    const { rt, clock, asked, sent } = setup(
      [input({ lines: MIN_LINES - 1 }), input({ lines: MIN_LINES }), input({ lines: MIN_LINES + 2 }), input({ lines: MIN_LINES + MIN_NEW }), null],
      ['{"points":["견적 320만 원 합의"]}', '{"points":["견적 320만 원 합의","다음 회의 화 3시"]}'],
    );
    await rt.tick(["g2-a"]);
    expect(asked).toHaveLength(0);
    await rt.tick(["g2-a"]);
    expect(sent).toEqual([{ lines: ["견적 320만 원 합의"], at: T0 }]);
    expect(rt.current("g2-a")!.lines).toEqual(["견적 320만 원 합의"]);
    // 3분 지났어도 새 문장이 2개뿐이면 안 묻는다
    clock.t = T0 + EVERY_MS;
    await rt.tick(["g2-a"]);
    expect(asked).toHaveLength(1);
    await rt.tick(["g2-a"]);
    expect(asked).toHaveLength(2);
    expect(sent.at(-1)!.lines).toEqual(["견적 320만 원 합의", "다음 회의 화 3시"]);
    // 대화가 닫힘
    await rt.tick(["g2-a"]);
    expect(sent.at(-1)).toEqual({ lines: [], at: T0 + EVERY_MS });
    expect(rt.current("g2-a")).toBeNull();
  });

  it("최근 10분 문장이 MIN_LINES 아래면 대화가 길어도 안 묻고, 마지막 말 뒤 QUIET_MS 조용하면 요점을 지우고, 말이 다시 이어지면 새로 만든다(11-04 사용자 「너무 오래전 대화도 계속 뜬다」)", async () => {
    const clock = { t: T0 };
    const sent: Recap[] = [];
    let i: RecapInput = input({ lines: 40, recentLines: MIN_LINES - 1 });
    let n = 0;
    const rt = new RecapTeller({ ask: async () => (n++, '{"points":["견적 320만 원 합의"]}'), input: () => i, send: (_d, r) => sent.push(r), now: () => clock.t });
    await rt.tick(["g2-a"]);
    expect(n).toBe(0);
    i = input({ lines: 50, recentLines: MIN_LINES });
    await rt.tick(["g2-a"]);
    expect(sent).toEqual([{ lines: ["견적 320만 원 합의"], at: T0 }]);
    // 마지막 말 뒤 90초 넘게 조용 → 지움(대화는 아직 열려 있어도)
    clock.t = T0 + QUIET_MS + 1;
    await rt.tick(["g2-a"]);
    expect(sent.at(-1)).toEqual({ lines: [], at: T0 + QUIET_MS + 1 });
    expect(rt.current("g2-a")).toBeNull();
    await rt.tick(["g2-a"]);
    expect(sent).toHaveLength(2);
    // 말이 다시 이어지면(새 문장 MIN_NEW 개) 3분을 기다리지 않고 새로
    i = input({ lines: 50 + MIN_NEW, recentLines: MIN_LINES, lastAt: clock.t });
    await rt.tick(["g2-a"]);
    expect(n).toBe(2);
    expect(sent.at(-1)!.lines).toEqual(["견적 320만 원 합의"]);
  });

  it("모델 오류·모양이 틀린 답이면 보내지 않고 지난 요점을 둔다", async () => {
    const sent: Recap[] = [];
    const rt = new RecapTeller({ ask: async () => Promise.reject(new Error("x")), input: () => input(), send: (_d, r) => sent.push(r), now: () => T0 });
    await rt.tick(["g2-a"]);
    expect(sent).toEqual([]);
  });
});

describe("G2Service.recapInput — 열린 대화의 최근 10분 문장(가림, 글자 상한)", () => {
  it("열린 대화가 없으면 null, 있으면 문장 수·마지막 번호·가린 줄", () => {
    const repo = new Repo(openDb(":memory:"));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: mkdtempSync(path.join(tmpdir(), "otto-recap-")), now: () => T0 });
    expect(g2.recapInput("g2-a")).toBeNull();
    const conv = repo.createConversation("g2-a", new Date(T0 - 600_000).toISOString());
    // 20분 전 말은 요약 글에서 빠지고(최근 10분만), 문장 수엔 들어간다
    repo.addSegment(conv.id, { startAt: new Date(T0 - 1_200_000).toISOString(), endAt: new Date(T0 - 1_198_000).toISOString(), text: "옛날 이야기", speaker: "1", stream: 1, lang: "ko" });
    const a = repo.addSegment(conv.id, { startAt: new Date(T0 - 60_000).toISOString(), endAt: new Date(T0 - 58_000).toISOString(), text: "번호는 010-1234-5678 이에요", speaker: "2", stream: 1, lang: "ko" });
    const i = g2.recapInput("g2-a")!;
    expect(i).toEqual({ conversationId: conv.id, lines: 2, recentLines: 1, lastAt: T0 - 58_000, lastSegmentId: a!.id, talk: ["[13:59 사람2] 번호는 [전화번호] 이에요"] });
    g2.close();
  });
});
