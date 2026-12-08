import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { discardPrompt, parseDiscard, RelevanceJudge, type Judged } from "./relevance.ts";

const T0 = Date.parse("2026-10-19T05:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();

/** 닫힌 대화 하나 만들기 */
function conv(repo: Repo, startMs: number, texts: string[], device = "g2") {
  const c = repo.createConversation(device, iso(startMs));
  texts.forEach((text, i) => repo.addSegment(c.id, { startAt: iso(startMs + i * 5000), endAt: iso(startMs + i * 5000 + 3000), text, speaker: "1", stream: 1, lang: "ko" }));
  repo.closeConversation(c.id, iso(startMs + 200_000));
  return c.id;
}

describe("모델 답 읽기(관대하게)", () => {
  it("JSON, 파이썬 불리언, `discard = True` 한 줄, 코드 울타리", () => {
    expect(parseDiscard('{"discard": true, "reason": "맞장구뿐"}')).toEqual({ discard: true, reason: "맞장구뿐" });
    expect(parseDiscard('{"discard": False}')).toEqual({ discard: false, reason: null });
    expect(parseDiscard("discard = True")).toEqual({ discard: true, reason: null });
    expect(parseDiscard('```json\n{"discard": false, "reason": "약속"}\n```')).toEqual({ discard: false, reason: "약속" });
    expect(parseDiscard('판단: {"discard": true, "reason": "인사"} 입니다')).toEqual({ discard: true, reason: "인사" });
  });

  it("판단이 없는 답, 설명 속 discard = true 는 읽지 않는다", () => {
    expect(parseDiscard("잘 모르겠습니다")).toBeNull();
    expect(parseDiscard('이유: 사용자가 "discard = true" 라고 말함')).toBeNull();
  });
});

describe("버릴지 판단", () => {
  it("규칙으로 정해지면 모델에 묻지 않는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const asked: string[] = [];
    const judged: Judged[] = [];
    const j = new RelevanceJudge({ repo, ask: async (_s, p) => (asked.push(p), '{"discard": false}'), onJudged: (x) => judged.push(x), now: () => T0 });
    const id = conv(repo, 0, ["응.", "아, 그래요?"]);
    await j.judge(id);
    expect(asked).toHaveLength(0);
    expect(repo.getConversation(id)).toMatchObject({ decision: "discard", decidedBy: "rule", decisionRule: "v1:filler_only" });
    expect(judged[0]).toMatchObject({ decision: "discard", by: "rule" });
  });

  it("애매하면 모델에 묻고 이유까지 적는다 — 짧은 대화·가까운 이웃 안내가 들어간다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const prompts: string[] = [];
    // 앞 대화는 남김, 뒤 대화는 버림
    const j = new RelevanceJudge({
      repo,
      ask: async (_s, p) => (prompts.push(p), prompts.length === 1 ? '{"discard": false}' : '{"discard": true, "reason": "앞 대화의 대답뿐"}'),
    });
    const a = conv(repo, 0, ["내일 회의 자료는 수진 씨가 정리해서 보내 주기로 했어요."]);
    await j.judge(a);
    const b = conv(repo, 300_000, ["아 그거요, 알겠어요 그럼 그렇게 해요."]);
    await j.judge(b);
    expect(prompts[1]).toContain("2분이 안 되는 짧은 대화다");
    // a 는 10초 쯤 말하고 끝 → b 는 약 4분 47초 뒤
    expect(prompts[1]).toMatch(/남겨 둔 다른 대화가 끝나고 \d+초 뒤/);
    expect(prompts[1]).toContain("<transcript>");
    expect(repo.getConversation(b)).toMatchObject({ decision: "discard", decidedBy: "llm", decisionReason: "앞 대화의 대답뿐" });
  });

  it("모델이 실패하거나 판단이 없으면 남긴다(fail-open), 모델이 없어도 남긴다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const bad = new RelevanceJudge({ repo, ask: async () => "글쎄요" });
    const id1 = conv(repo, 0, ["엄마한테 전화해야 되는데"]);
    await bad.judge(id1);
    expect(repo.getConversation(id1)).toMatchObject({ decision: "keep", decidedBy: "fail_open" });
    const thrower = new RelevanceJudge({ repo, ask: async () => Promise.reject(new Error("네트워크")) });
    const id2 = conv(repo, 1_000_000, ["엄마한테 전화해야 되는데"]);
    await thrower.judge(id2);
    expect(repo.getConversation(id2)).toMatchObject({ decision: "keep", decidedBy: "fail_open" });
    const none = new RelevanceJudge({ repo, ask: null });
    const id3 = conv(repo, 2_000_000, ["엄마한테 전화해야 되는데"]);
    await none.judge(id3);
    expect(repo.getConversation(id3)).toMatchObject({ decision: "keep", decidedBy: "fail_open" });
  });

  it("다시 켤 때 판단이 없는 닫힌 대화를 판단한다 — 열린 대화·이미 판단한 대화는 건너뛴다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const id = conv(repo, 0, ["음."]);
    const open = repo.createConversation("g2", iso(500_000));
    const j = new RelevanceJudge({ repo, ask: null });
    await j.recover();
    await j.recover();
    expect(repo.getConversation(id)!.decision).toBe("discard");
    expect(repo.getConversation(open.id)!.decision).toBeNull();
  });

  it("프롬프트: 시각·사람 번호·글", () => {
    const repo = new Repo(openDb(":memory:"));
    const id = conv(repo, 0, ["안녕"]);
    const p = discardPrompt(repo.getConversation(id)!, repo.listSegments(id), null);
    expect(p).toContain("[14:00:00 사람1] 안녕");
    expect(p).not.toContain("남겨 둔 다른 대화");
  });
});
