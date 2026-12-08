import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo, type ListenConversation } from "../db/repo.ts";
import type { Caption } from "./captions.ts";
import { ConversationTracker } from "./conversations.ts";

const T0 = Date.parse("2026-10-19T05:00:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const cap = (ms: number, text: string, extra: Partial<Caption> = {}): Caption => ({ id: 1, at: iso(ms), endAt: iso(ms + 1500), text, final: true, ...extra });

function setup() {
  const repo = new Repo(openDb(":memory:"));
  const closed: ListenConversation[] = [];
  return { repo, closed, t: new ConversationTracker(repo, (c) => closed.push(c)) };
}

describe("상시 청취 대화 나누기(120초)", () => {
  it("문장을 화자·언어·연결·시작/끝 시각과 함께 쌓고, 120초 안의 문장은 같은 대화", () => {
    const { repo, t } = setup();
    t.add("g2", cap(0, "어디 가요?", { speaker: "1", lang: "ko", stream: 3 }));
    t.add("g2", cap(100_000, "회사요.", { speaker: "2", lang: "ko", stream: 4 }));
    const c = repo.openConversation("g2")!;
    expect(c).toMatchObject({ startedAt: iso(0), endedAt: iso(101_500), segments: 2, chars: 10, status: "open" });
    expect(repo.listSegments(c.id)).toMatchObject([
      { text: "어디 가요?", speaker: "1", lang: "ko", stream: 3, startAt: iso(0), endAt: iso(1500) },
      { text: "회사요.", speaker: "2", stream: 4 },
    ]);
  });

  it("빈 글·중간 자막은 넣지 않는다", () => {
    const { repo, t } = setup();
    t.add("g2", cap(0, "  "));
    t.add("g2", { ...cap(0, "중간"), final: false });
    expect(repo.openConversation("g2")).toBeNull();
  });

  it("앞 문장 끝에서 120초 넘게 지나 온 문장은 새 대화 — 앞 대화는 그 끝 시각으로 닫는다", () => {
    const { repo, closed, t } = setup();
    t.add("g2", cap(0, "하나"));
    t.add("g2", cap(1500 + 120_001, "둘"));
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ status: "closed", closedAt: iso(1500), segments: 1 });
    expect(repo.openConversation("g2")!.segments).toBe(1);
    expect(repo.listConversations(iso(-1), iso(10_000_000))).toHaveLength(2);
  });

  it("새 문장 없이 120초(+여유 10초)가 지나면 닫고 알린다 — 한 번만", () => {
    const { repo, closed, t } = setup();
    t.add("g2", cap(0, "하나"));
    t.tick(T0 + 1500 + 125_000);
    expect(closed).toHaveLength(0);
    t.tick(T0 + 1500 + 131_000);
    t.tick(T0 + 1500 + 200_000);
    expect(closed).toHaveLength(1);
    expect(repo.openConversation("g2")).toBeNull();
    // 그 뒤 문장은 새 대화
    t.add("g2", cap(300_000, "셋"));
    expect(repo.openConversation("g2")!.id).not.toBe(closed[0]!.id);
  });

  it("기기마다 따로", () => {
    const { repo, t } = setup();
    t.add("a", cap(0, "에이"));
    t.add("b", cap(10, "비"));
    expect(repo.openConversation("a")!.id).not.toBe(repo.openConversation("b")!.id);
  });
});
