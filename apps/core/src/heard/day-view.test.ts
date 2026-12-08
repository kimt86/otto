// 들은 것 하루 보기 함수(day-view.ts) 시험 — 모모 glance.test.ts 의 대화 묶음·묶음 요약 캐시 부분을 GlanceService 없이 옮긴 것.
// 묻는 글·답 읽기(talk-insights)의 해당분도 여기서 시험한다.
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { MAX_PROMPT_CHARS, insightsPrompt, parseInsights } from "../talk-insights.ts";
import { GROUP_GAP_MS, groupTalks, kstDate, TALK_WINDOW_MS, TALKS_SHOWN, TalkSummarizer } from "./day-view.ts";

const NOW = Date.parse("2026-10-20T06:00:00.000Z"); // 15:00 KST 화요일
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();

function setup(o: { ask?: ((s: string, p: string) => Promise<string>) | null } = {}) {
  const repo = new Repo(openDb(":memory:"));
  let now = NOW;
  const asked: string[] = [];
  const base = o.ask === undefined ? async () => '{"summary": "G2 앱 시험 순서를 정함."}' : o.ask;
  const ask = base && (async (s: string, p: string) => (asked.push(p), base(s, p)));
  const summarizer = new TalkSummarizer({ repo, ask, model: "haiku", now: () => now });
  /** 한눈에가 하던 일: 48시간 안 묶음 → 요약 요청 → 상태 붙임 (U35a 에서 glance 를 다시 짤 때 같은 모양을 쓴다) */
  const get = async () => {
    const groups = groupTalks(repo.listConversations(new Date(now - TALK_WINDOW_MS).toISOString(), new Date(now + 60_000).toISOString()), now)
      .filter((g) => Date.parse(g.endedAt) > now - TALK_WINDOW_MS)
      .slice(0, TALKS_SHOWN);
    summarizer.request(groups);
    return groups.map((g) => ({ ...g, ...summarizer.view(g) }));
  };
  const conv = (startMinAgo: number, lenMin: number, o2: { text?: string; n?: number; decision?: "keep" | "discard" | null; open?: boolean; device?: string } = {}) => {
    const c = repo.createConversation(o2.device ?? "g2", ago(startMinAgo));
    const n = o2.n ?? 3;
    for (let i = 0; i < n; i++) {
      const at = ago(startMinAgo - (lenMin * i) / Math.max(1, n - 1));
      repo.addSegment(c.id, { startAt: at, endAt: at, text: o2.text ?? `회의 이야기 ${i}번째 문장입니다 시험 순서와 일정`, speaker: "1", stream: 1, lang: "ko" });
    }
    if (!o2.open) {
      repo.closeConversation(c.id, ago(startMinAgo - lenMin - 2));
      if (o2.decision !== null) repo.setDecision(c.id, { decision: o2.decision ?? "keep", by: "rule", rule: "t", reason: null, at: ago(0) });
    }
    return repo.getConversation(c.id)!;
  };
  return { repo, summarizer, asked, conv, get, setNow: (ms: number) => (now = ms) };
}

describe("대화 묶음(10분 간격)", () => {
  it("간격 상수와 날짜 함수", () => {
    expect(GROUP_GAP_MS).toBe(600_000);
    expect(kstDate(NOW)).toBe("2026-10-20");
  });

  it("앞 대화가 끝나고 10분 안에 시작하면 한 묶음, 버림 판단은 빼고, 새 묶음부터", () => {
    const { conv, repo } = setup();
    const a = conv(200, 20);
    const b = conv(175, 10);
    conv(160, 2, { decision: "discard" });
    const d = conv(120, 10);
    const gs = groupTalks(repo.listConversations(ago(1000), ago(-10)), NOW);
    expect(gs.map((g) => g.conversationIds)).toEqual([[d.id], [a.id, b.id]]);
    expect(gs[1]).toMatchObject({ id: a.id, startedAt: a.startedAt, segments: 6, state: "done" });
  });

  it("기기가 다르면 따로, 상태: 열린 대화 = 이어지는 중 · 10분 안 됐거나 판단 전 = 정리 중", () => {
    const { conv, repo } = setup();
    conv(60, 5, { device: "a" });
    conv(58, 5, { device: "b" });
    conv(5, 1, { open: true, device: "c" });
    conv(30, 22, { device: "d" });
    conv(100, 5, { device: "e", decision: null });
    const gs = groupTalks(repo.listConversations(ago(1000), ago(-10)), NOW);
    expect(Object.fromEntries(gs.map((g) => [g.deviceId, g.state]))).toEqual({ a: "done", b: "done", c: "live", d: "settling", e: "settling" });
  });
});

describe("대화 묶음 요약(캐시)", () => {
  it("끝난 묶음만, 보일 때 뒤에서 한 번 — 같은 묶음은 다시 안 부른다", async () => {
    const { conv, get, summarizer, asked } = setup();
    conv(200, 20);
    conv(5, 1, { open: true });
    const first = await get();
    expect(first.map((t) => [t.state, t.summaryState])).toEqual([
      ["live", "none"],
      ["done", "pending"],
    ]);
    await summarizer.idle();
    expect(asked).toHaveLength(1);
    const second = await get();
    expect(second[1]).toMatchObject({ summary: "G2 앱 시험 순서를 정함.", summaryState: "ready" });
    await get();
    await summarizer.idle();
    expect(asked).toHaveLength(1);
  });

  it("짧은 묶음(60자 안)은 부르지 않고 short", async () => {
    const { conv, get, summarizer, asked } = setup();
    conv(100, 1, { text: "네", n: 2 });
    expect((await get())[0]!.summaryState).toBe("short");
    await summarizer.idle();
    expect(asked).toHaveLength(0);
  });

  it("실패하면 30분 뒤 한 번 더, 두 번 실패하면 failed 로 두고 더 안 부른다", async () => {
    let calls = 0;
    const { conv, get, summarizer, setNow } = setup({ ask: async () => (calls++, Promise.reject(new Error("모델 실패"))) });
    conv(200, 20);
    await get();
    await summarizer.idle();
    expect(calls).toBe(1);
    await get();
    await summarizer.idle();
    expect(calls).toBe(1);
    setNow(NOW + 31 * 60_000);
    await get();
    await summarizer.idle();
    expect(calls).toBe(2);
    setNow(NOW + 70 * 60_000);
    const r = await get();
    await summarizer.idle();
    expect(calls).toBe(2);
    expect(r[0]!.summaryState).toBe("failed");
  });

  it("한도 글이 답으로 오면 요약으로 저장하지 않고 실패로 센다 — 30분 뒤 다시 불러 진짜 요약", async () => {
    let limit = true;
    const { conv, get, summarizer, repo, asked, setNow } = setup({
      ask: async () => (limit ? "You've hit your session limit · resets 6:30pm (Asia/Seoul)" : '{"summary": "G2 앱 시험 순서를 정함."}'),
    });
    const c = conv(200, 20);
    await get();
    await summarizer.idle();
    expect(asked).toHaveLength(1);
    expect(repo.getTalkSummary(c.id)).toMatchObject({ summary: null, attempts: 1 });
    expect((await get())[0]).toMatchObject({ summary: null, summaryState: "retry" });
    limit = false;
    setNow(NOW + 31 * 60_000);
    await get();
    await summarizer.idle();
    expect(asked).toHaveLength(2);
    expect((await get())[0]).toMatchObject({ summary: "G2 앱 시험 순서를 정함.", summaryState: "ready" });
  });

  it("이미 저장된 한도 글 요약은 안 보이고 「다시 정리」를 띄운다 — 다시 만들면 진짜 요약으로 바뀐다", async () => {
    const { conv, get, summarizer, repo, asked } = setup();
    const c = conv(200, 20);
    const row = { firstConversationId: c.id, lastConversationId: c.id, startedAt: c.startedAt, endedAt: c.endedAt!, summary: "You've hit your session limit · resets 1:30pm (Asia/Seoul)", model: "sonnet" };
    repo.saveTalkSummary(row, ago(300));
    repo.saveTalkSummary(row, ago(240));
    const t = (await get())[0]!;
    await summarizer.idle();
    expect(t).toMatchObject({ summary: null, summaryState: "failed" });
    expect(asked).toHaveLength(0);
    expect(summarizer.canRetry(t, summarizer.view(t))).toBe(true);
    const v = await summarizer.regenerate(t);
    expect(v).toMatchObject({ summary: "G2 앱 시험 순서를 정함.", summaryState: "ready" });
    expect(repo.getTalkSummary(c.id)?.summary).toBe("G2 앱 시험 순서를 정함.");
  });

  it("모델이 없으면 부르지 않고 failed", async () => {
    const { conv, get } = setup({ ask: null });
    conv(200, 20);
    expect((await get())[0]!.summaryState).toBe("failed");
  });

  it("묶음이 달라지면(마지막 대화가 바뀜) 다시 요약", async () => {
    const { conv, get, summarizer, asked, setNow } = setup();
    conv(200, 20);
    await get();
    await summarizer.idle();
    conv(175, 5);
    setNow(NOW + 1000);
    await get();
    await summarizer.idle();
    expect(asked).toHaveLength(2);
  });

  it("48시간 안, 새 묶음부터 5개만", async () => {
    const { conv, get } = setup();
    for (let i = 0; i < 7; i++) conv(100 + i * 60, 5);
    conv(49 * 60 + 30, 5);
    const r = await get();
    expect(r).toHaveLength(5);
    expect(r.every((t) => Date.parse(t.startedAt) > NOW - 10 * 3600_000)).toBe(true);
  });

  it("묻는 글: 문장마다 번호·시각·사람 번호, 1만2천 자 넘으면 앞뒤만 / 답은 JSON·글 모두 받고 요약 120자까지", () => {
    const { prompt: p } = insightsPrompt([{ id: 7, startAt: "2026-10-20T05:02:11.000Z", speaker: "2", text: "시험 순서를 정하자" }], "2026-10-20");
    expect(p).toContain("[1 14:02:11 사람2] 시험 순서를 정하자");
    expect(p).toContain("인용하지 않는다");
    expect(p).toContain("2026-10-20(화)");
    const long = insightsPrompt(
      Array.from({ length: 800 }, (_, i) => ({ id: i + 1, startAt: ago(800 - i), speaker: null, text: `문장 ${i} `.repeat(4) })),
      "2026-10-20",
    );
    const body = long.prompt.slice(long.prompt.indexOf("<transcript>"), long.prompt.indexOf("</transcript>"));
    expect(body.length).toBeLessThan(MAX_PROMPT_CHARS + 100);
    expect(body).toContain("가운데 생략");
    expect(long.truncated).toBe(true);
    const refs = new Map([[1, 7]]);
    const sum = (t: string) => parseInsights(t, refs).summary;
    expect(sum('{"summary": "  일정 정함. "}')).toBe("일정 정함.");
    expect(sum("```json\n{\"summary\": \"회의\"}\n```")).toBe("회의");
    expect(sum("그냥 글로 답함")).toBe("그냥 글로 답함");
    expect(parseInsights("그냥 글로 답함", refs).insights).toBeNull();
    expect(sum("가".repeat(300))!.length).toBe(120);
    expect(sum("  ")).toBeNull();
  });

  it("저장은 요약·시각·대화 번호 등 정해진 칸뿐", async () => {
    const { conv, get, summarizer, repo } = setup();
    const c = conv(200, 20);
    await get();
    await summarizer.idle();
    expect(Object.keys(repo.getTalkSummary(c.id)!).sort()).toEqual([
      "attempts", "createdAt", "endedAt", "firstConversationId", "insights", "insightsAttempts", "lastConversationId", "model", "startedAt", "summary", "updatedAt",
    ]);
  });
});
