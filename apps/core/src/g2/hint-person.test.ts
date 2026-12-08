import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type ListenSegment } from "../db/repo.ts";
import { findHonorifics, parsePerson, PERSON_HEAD, PERSON_SCENE, personLine, personPromises, personSource } from "./hint-person.ts";
import { SuggestionJudge, type SourceCtx } from "./suggestions.ts";

// 2026-11-04(수) 한국 시각 → ms
const kst = (hm: string, day = "2026-11-04") => Date.parse(`${day}T${hm}:00+09:00`);
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;

function talk(repo: Repo, startMs: number, ins: Record<string, unknown>) {
  const c = repo.createConversation("g2", iso(startMs));
  repo.saveTalkSummary(
    {
      firstConversationId: c.id,
      lastConversationId: c.id,
      startedAt: iso(startMs),
      endedAt: iso(startMs + 15 * MIN),
      summary: "요약",
      model: "sonnet",
      insights: JSON.stringify({ v: 2, points: [], decisions: [], todos: [], questions: [], truncated: false, kind: "call", events: [], theirs: [], nanalog: [], ...ins }),
    },
    iso(startMs + 15 * MIN),
  );
  return c.id;
}
const todo = (text: string, o: Record<string, unknown> = {}) => ({ text, refs: [1], who: "me", due: null, time: null, ...o });

let segId = 1000;
const seg = (conversationId: number, text: string, at: number): ListenSegment => ({
  id: segId++,
  conversationId,
  startAt: iso(at - 2000),
  endAt: iso(at),
  text,
  speaker: "1",
  stream: 1,
  lang: "ko",
});
const ctx = (now: () => number, logs: string[] = []): SourceCtx => ({ deviceId: "g2", recent: () => [], now, log: (m) => logs.push(m) });

describe("호칭 찾기", () => {
  const said = (t: string) => findHonorifics(t).map((h) => h.said);
  it("가족·회사 호칭", () => {
    expect(said("형 내일 시간 돼?")).toEqual(["형"]);
    expect(said("형이랑 같이 가기로 했어")).toEqual(["형"]);
    expect(said("형님이 오신대")).toEqual(["형님"]);
    expect(findHonorifics("형님이 오신대")[0]!.base).toBe("형");
    expect(said("엄마, 저녁 먹었어?")).toEqual(["엄마"]);
    expect(said("김팀장님 오셨어요")).toEqual(["팀장님"]);
    expect(said("선배님 그거 보셨어요")).toEqual(["선배님"]);
    expect(said("민수 씨가 그러던데")).toEqual(["민수 씨"]);
    expect(said("자기야 밥 먹자")).toEqual(["자기"]);
    expect(said("여보 나 왔어")).toEqual(["여보"]);
  });
  it("호칭이 아닌 낱말은 안 잡음", () => {
    expect(said("형태가 좀 이상해")).toEqual([]);
    expect(said("유형별로 나눠 봐")).toEqual([]);
    expect(said("오늘 날씨 좋다")).toEqual([]);
    expect(said("아가씨 여기요")).toEqual([]);
    expect(said("자기가 했대")).toEqual([]);
    expect(said("엄마손파이 사 와")).toEqual([]);
  });
});

describe("그 사람과의 약속 찾기", () => {
  it("record.with 가 그 호칭이면 그 정리의 할 일·상대 약속, 지난 할 일은 뺌, 최근 정리 먼저", () => {
    const repo = new Repo(openDb(":memory:"));
    talk(repo, kst("10:00", "2026-10-20"), { record: { with: "형" }, todos: [todo("등산화 돌려주기")] });
    talk(repo, kst("19:00", "2026-10-26"), {
      record: { with: "형", about: "만날 날" },
      todos: [todo("수목 아침 10시 전에 연락하기", { due: "2026-10-29" }), todo("온수 매트 가져다주기")],
      theirs: [{ text: "주말에 김치 보내 주기", who: "형", refs: [2] }],
    });
    talk(repo, kst("09:00", "2026-10-30"), { record: { with: "팀장님" }, todos: [todo("보고서 고치기")] });
    const h = findHonorifics("형 잘 지냈어?")[0]!;
    const ps = personPromises(repo, h, 999, kst("08:00"));
    expect(ps.map((p) => [p.day, p.side, p.text])).toEqual([
      ["10/26", "me", "온수 매트 가져다주기"],
      ["10/26", "their", "주말에 김치 보내 주기"],
      ["10/20", "me", "등산화 돌려주기"],
    ]);
    expect(personLine(h, ps[0]!)).toBe("형(10/26): 온수 매트 가져다주기");
  });

  it("상대가 다르면 글·theirs.who 에 호칭이 든 것만, 30일 넘은 것은 뺌", () => {
    const repo = new Repo(openDb(":memory:"));
    talk(repo, kst("12:00", "2026-11-01"), {
      record: { with: "동료" },
      todos: [todo("엄마한테 약 사다 드리기"), todo("보고서 쓰기")],
      theirs: [{ text: "택배 받아 두기", who: "엄마", refs: [1] }],
    });
    talk(repo, kst("12:00", "2026-09-20"), { record: { with: "엄마" }, todos: [todo("병원 예약하기")] });
    const ps = personPromises(repo, findHonorifics("엄마 뭐 해?")[0]!, 999, kst("08:00"));
    expect(ps.map((p) => p.text)).toEqual(["엄마한테 약 사다 드리기", "택배 받아 두기"]);
  });
});

describe("사람 약속 장면", () => {
  it("한 대화에서 처음 나온 문장만, 같은 호칭은 하루 한 번", async () => {
    const repo = new Repo(openDb(":memory:"));
    talk(repo, kst("19:00", "2026-10-26"), { record: { with: "형" }, todos: [todo("온수 매트 가져다주기")] });
    const clock = { now: kst("09:00") };
    const src = personSource({ repo });
    expect(src.scene).toBe(PERSON_SCENE);
    expect(src.head).toBe(PERSON_HEAD);
    const conv = repo.createConversation("g2", iso(kst("08:59"))).id;
    const d = await src.onSegment(ctx(() => clock.now), seg(conv, "어 형, 잘 지냈어?", clock.now));
    expect(d?.title).toBe("형(10/26): 온수 매트 가져다주기");
    expect(d?.rule).toBe("p1:me");
    clock.now += MIN;
    expect(await src.onSegment(ctx(() => clock.now), seg(conv, "형이 그때 말한 거", clock.now))).toBeNull();
    // 같은 날 다른 대화에서도 안 띄움
    const conv2 = repo.createConversation("g2", iso(kst("13:00"))).id;
    clock.now = kst("13:01");
    expect(await src.onSegment(ctx(() => clock.now), seg(conv2, "형 어디야?", clock.now))).toBeNull();
    // 다음 날 새 대화에서는 다시
    const conv3 = repo.createConversation("g2", iso(kst("09:00", "2026-11-05"))).id;
    clock.now = kst("09:01", "2026-11-05");
    expect((await src.onSegment(ctx(() => clock.now), seg(conv3, "형 오늘 볼까", clock.now)))?.title).toBe("형(10/26): 온수 매트 가져다주기");
  });

  it("못 찾으면 안 띄움, 모델이 다른 사람이라 하면 안 띄움", async () => {
    const repo = new Repo(openDb(":memory:"));
    talk(repo, kst("19:00", "2026-10-26"), { record: { with: "형" }, todos: [todo("온수 매트 가져다주기")] });
    const now = () => kst("09:00");
    const conv = repo.createConversation("g2", iso(kst("08:59"))).id;
    expect(await personSource({ repo }).onSegment(ctx(now), seg(conv, "엄마 잘 지내?", now()))).toBeNull();
    const asked: string[] = [];
    const no = personSource({ repo, ask: async (_s, p) => (asked.push(p), '{"same": "no"}') });
    expect(await no.onSegment(ctx(now), seg(conv, "친구 형이 그러는데", now()))).toBeNull();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("온수 매트");
    expect(asked[0]).toContain("사용자가 하기로 한 것");
    const mine: string[] = [];
    const named = personSource({ repo, ownerName: "가나다", ask: async (_s, p) => (mine.push(p), '{"same": "no"}') });
    await named.onSegment(ctx(now), seg(conv, "형 잘 지냈어?", now()));
    expect(mine[0]).toContain("지난 기록(10/26, 가나다가 하기로 한 것)");
    const yes = personSource({ repo, ask: async () => '{"same": "yes"}' });
    expect((await yes.onSegment(ctx(now), seg(conv, "형 잘 지냈어?", now())))?.title).toBe("형(10/26): 온수 매트 가져다주기");
  });

  it("모델 답 읽기", () => {
    expect(parsePerson('{"same": "yes"}')).toBe(true);
    expect(parsePerson('답: {"same":"no"}')).toBe(false);
    expect(parsePerson("모르겠어요")).toBeNull();
  });

  it("공통 장치를 거쳐 저장·안경(머리글 모모)", async () => {
    const repo = new Repo(openDb(":memory:"));
    talk(repo, kst("19:00", "2026-10-26"), { record: { with: "형" }, todos: [todo("온수 매트 가져다주기")] });
    const now = kst("09:00");
    const sent: { scene: string; title: string }[] = [];
    const judge = new SuggestionJudge({ repo, ask: null, now: () => now, sources: [personSource({ repo })], show: (s) => (sent.push({ scene: s.scene, title: s.title }), true) });
    const conv = repo.createConversation("g2", iso(now - MIN)).id;
    const s = repo.addSegment(conv, { startAt: iso(now - 3000), endAt: iso(now - 1000), text: "형, 잘 지냈어?", speaker: "1", stream: 1, lang: "ko" });
    await judge.handle("g2", s, now);
    expect(sent).toEqual([{ scene: "person", title: "형(10/26): 온수 매트 가져다주기" }]);
    expect(judge.headOf("person")).toBe("OTTO");
  });
});
