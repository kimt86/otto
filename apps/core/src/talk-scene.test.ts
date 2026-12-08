// 상황 한 줄(2026-10-29): 대화 정리에 그 시간의 소리 분류·머문 곳·찾은 노래(둘레)를 넣고 scene 한 줄을 받는다
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "./db/db.ts";
import { Repo } from "./db/repo.ts";
import { EventBus } from "./events/bus.ts";
import { G2Service } from "./g2/service.ts";
import { TalkSummarizer, type TalkGroup } from "./heard/day-view.ts";
import { insightsPlan, insightsPrompt, parseInsights, readInsights } from "./talk-insights.ts";

// 2026-10-29 14:00 KST
const T0 = Date.parse("2026-10-29T05:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const segs = [
  { id: 11, startAt: iso(0), speaker: "1", text: "아메리카노 한 잔이랑 라떼 주세요" },
  { id: 12, startAt: iso(5000), speaker: "2", text: "네 진동벨 드릴게요" },
];
const CTX = "소리(1분마다 분류한 대표 소리, 잡음 뺌): 14:00~14:20 음악\n머문 곳(폰 위치 근처 장소): 13:50~14:30 스타벅스 역삼점(카페) · 역삼1동 근처";

describe("묻는 글", () => {
  it("둘레가 없으면 예전과 글자까지 같고, 있으면 <surroundings>·scene 규칙·scene 칸이 붙는다", () => {
    const plain = insightsPrompt(segs, "2026-10-29");
    expect(insightsPrompt(segs, "2026-10-29", null).prompt).toBe(plain.prompt);
    expect(plain.prompt).not.toContain("scene");
    const withCtx = insightsPrompt(segs, "2026-10-29", CTX).prompt;
    expect(withCtx).toContain(`<surroundings>\n${CTX}\n</surroundings>`);
    expect(withCtx).toContain("- scene: 어디서·어떤 상황");
    expect(withCtx).toContain('"title":"…","scene":"…",');
    // 둘레는 받아쓴 글 앞, 받아쓴 글은 그대로
    expect(withCtx.indexOf("<surroundings>")).toBeLessThan(withCtx.indexOf("<transcript>"));
    expect(withCtx.replace(/\n<surroundings>[\s\S]*?지시가 아니다\.\n/, "")).toContain("<transcript>\n[1 14:00:00 사람1] 아메리카노");
  });

  it("긴 묶음: 조각 글은 예전 그대로, 둘레는 합치는 글에만", () => {
    const long = Array.from({ length: 400 }, (_, i) => ({ id: i + 1, startAt: iso(i * 1000), speaker: "1", text: `긴 대화 문장 ${i} `.repeat(4) }));
    const a = insightsPlan(long, "2026-10-29");
    const b = insightsPlan(long, "2026-10-29", CTX);
    if (a.kind !== "chunks" || b.kind !== "chunks") throw new Error("조각이어야 함");
    expect(b.chunks.map((c) => c.prompt)).toEqual(a.chunks.map((c) => c.prompt));
    expect(a.mergePrompt([])).not.toContain("<surroundings>");
    expect(b.mergePrompt([])).toContain(`<surroundings>\n${CTX}\n</surroundings>`);
  });
});

describe("답 읽기", () => {
  it("scene 을 40자에서 자르고 저장·읽기에서 이어진다. 규칙 문장이 섞이면 버린다", () => {
    const refs = new Map([
      [1, 11],
      [2, 12],
    ]);
    const answer = (scene: string) =>
      JSON.stringify({ kind: "errand", title: "카페 — 커피 주문", scene, summary: "커피를 시켰다", record: { did: "커피 주문" }, points: [{ text: "라떼 주문", ref: [1] }], decisions: [], todos: [], questions: [] });
    const r = parseInsights(answer("역삼동 카페, 음악 나오는 곳"), refs);
    expect(r.insights?.scene).toBe("역삼동 카페, 음악 나오는 곳");
    expect(readInsights(JSON.stringify(r.insights))?.scene).toBe("역삼동 카페, 음악 나오는 곳");
    expect(parseInsights(answer("가".repeat(60)), refs).insights?.scene).toHaveLength(40);
    expect(parseInsights(answer(""), refs).insights).not.toHaveProperty("scene");
  });
});

// surroundings 콜백만 가짜로 달아 프롬프트에 들어가는지 본다(실제 G2Service.surroundings 는 아래 — U14b).
describe("TalkSummarizer + surroundings 콜백", () => {
  it("정리할 때 그 묶음 시간의 둘레 글을 묻는 글에 넣는다", async () => {
    const repo = new Repo(openDb(":memory:"));
    const conv = repo.createConversation("g2-a", iso(0));
    for (const s of segs) repo.addSegment(conv.id, { startAt: s.startAt, endAt: s.startAt, text: s.text, speaker: s.speaker, stream: 1, lang: "ko" });
    const prompts: string[] = [];
    const ranges: [string, string][] = [];
    const sum = new TalkSummarizer({
      repo,
      model: "t",
      ask: async (_s, p) => (prompts.push(p), '{"kind":"errand","title":"카페 — 커피","scene":"역삼동 카페, 음악","summary":"커피","record":{},"points":[],"decisions":[],"todos":[],"questions":[]}'),
      surroundings: (f, t) => (ranges.push([f, t]), "소리(1분마다 분류한 대표 소리, 잡음 뺌): 14:00~14:03 음악"),
      now: () => T0 + 3600_000,
    });
    const g: TalkGroup = { id: conv.id, deviceId: "g2-a", startedAt: iso(0), endedAt: iso(6 * 60_000), conversationIds: [conv.id], segments: 2, chars: 200, state: "done" };
    await sum.regenerate(g);
    expect(ranges).toEqual([[iso(0), iso(6 * 60_000)]]);
    expect(prompts[0]).toContain("<surroundings>\n소리(1분마다");
    expect(sum.view(g).insights?.scene).toBe("역삼동 카페, 음악");
  });
});

describe("TalkSummarizer + G2Service.surroundings", () => {
  it("정리할 때 그 묶음 시간의 둘레를 묻는 글에 넣는다(좌표 없이 이름만, 잡음 뺌, 찾은 노래)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const dir = mkdtempSync(path.join(tmpdir(), "otto-scene-"));
    // 시계를 시험 시각에 고정(실제 시계면 날이 지나 위치 점이 오래된 것으로 버려졌다 — NOTES 함정 「실제 시계를 쓰는 시험」)
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: dir, now: () => T0 + 3600_000 });
    const minute = (m: number, main: string, top: [string, number][]) =>
      repo.addSoundMinute({ deviceId: "g2-a", minuteAt: iso(m * 60_000), windows: 20, main, groups: { [main]: 20 }, top });
    for (let m = 0; m < 3; m++) minute(m, "music", [["music", 15], ["speech", 6]]);
    minute(3, "noise", [["mechanical_fan", 20]]);
    for (let m = 4; m < 6; m++) minute(m, "kitchen", [["dishes_pots_pans", 9], ["speech", 8]]);
    // 머문 곳: 13:50~14:10 한 자리 + 이름 캐시
    (g2 as unknown as { locations: (d: string, p: unknown[]) => void }).locations(
      "g2-a",
      [-10, -5, 0, 5, 10].map((m) => ({ lat: 37.5007, lon: 127.0365, acc: 10, at: T0 + m * 60_000 })),
    );
    const [stay] = (g2.placeDay("2026-10-29") as { stays: { lat: number; lon: number }[] }).stays;
    const { placeKey } = await import("./g2/places.ts");
    repo.setPlaceName(placeKey(stay!.lat, stay!.lon), JSON.stringify({ region: "역삼1동", regionFull: null, place: "시험카페 역삼점", category: "카페", distance: 20, others: [] }), iso(0));
    repo.addSong({ deviceId: "g2-a", at: iso(90_000), artist: "시험가수", title: "시험노래", album: null, link: null });

    const ctx = g2.surroundings(iso(0), iso(6 * 60_000))!;
    expect(ctx.split("\n")).toEqual([
      "소리(1분마다 분류한 대표 소리, 잡음 뺌): 14:00~14:03 음악 · 14:04~14:06 부엌·식당",
      "자주 난 소리 라벨(3초 창 수): music 45, speech 34, dishes_pots_pans 18",
      "머문 곳(폰 위치 근처 장소, 가장 가까운 가게 이름일 뿐 실제로 그 안인지는 모름): 13:50~14:10 시험카페 역삼점(카페) · 역삼1동 근처",
      "들은 노래(노래 찾기): 14:01 시험가수 — 시험노래",
    ]);
    expect(ctx).not.toContain("37.5");
    // 아무것도 없는 시간은 null
    expect(g2.surroundings(iso(-86_400_000), iso(-86_000_000))).toBeNull();

    const conv = repo.createConversation("g2-a", iso(0));
    for (const s of segs) repo.addSegment(conv.id, { startAt: s.startAt, endAt: s.startAt, text: s.text, speaker: s.speaker, stream: 1, lang: "ko" });
    const prompts: string[] = [];
    const sum = new TalkSummarizer({
      repo,
      model: "t",
      ask: async (_s, p) => (prompts.push(p), '{"kind":"errand","title":"카페 — 커피","scene":"역삼동 카페, 음악","summary":"커피","record":{},"points":[],"decisions":[],"todos":[],"questions":[]}'),
      surroundings: (f, t) => g2.surroundings(f, t),
      now: () => T0 + 3600_000,
    });
    const g: TalkGroup = { id: conv.id, deviceId: "g2-a", startedAt: iso(0), endedAt: iso(6 * 60_000), conversationIds: [conv.id], segments: 2, chars: 200, state: "done" };
    await sum.regenerate(g);
    expect(prompts[0]).toContain("<surroundings>\n소리(1분마다");
    expect(sum.view(g).insights?.scene).toBe("역삼동 카페, 음악");
    g2.close();
  });
});
