import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { DONE_KEY, lastLeave, LEAVE_GAP_MS, leaveCandidates, leaveLine, LeaveWatcher } from "./leave.ts";
import type { HintDraft } from "./suggestions.ts";

// 2026-10-29(목) 한국 시각 → ms
const kst = (hm: string, day = "2026-10-29") => Date.parse(`${day}T${hm}:00+09:00`);
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;
const A = { lat: 37.5, lon: 127.0 };

/** 12:00~12:30 A 에 머묾(1분마다), 12:31 부터 북쪽으로 1분에 약 450m */
function walk(repo: Repo, device = "g2", leaveAt = "12:31") {
  const pts = [];
  for (let t = kst("12:00"); t <= kst("12:30"); t += MIN) pts.push({ at: iso(t), lat: A.lat + ((t / MIN) % 3) * 0.00001, lon: A.lon, acc: 10, speed: 0 });
  for (let i = 0; i < 5; i++) pts.push({ at: iso(kst(leaveAt) + i * MIN), lat: A.lat + 0.004 * (i + 1), lon: A.lon, acc: 10, speed: 8 });
  repo.addLocations(device, pts);
}

function keypoint(repo: Repo, title: string, saidMs: number, rule = "k1:num", device = "g2") {
  return repo.addSuggestion({
    scene: "keypoint",
    deviceId: device,
    conversationId: null,
    segmentId: null,
    kind: rule.split(":")[1]!.split("+")[0]!,
    title,
    due: null,
    dueTime: null,
    confidence: null,
    quote: title,
    rule,
    saidAt: iso(saidMs),
    createdAt: iso(saidMs),
    lagMs: 1000,
  });
}

function talk(repo: Repo, startMs: number, todos: { text: string; who?: string; due?: string | null; time?: string | null }[], device = "g2") {
  const c = repo.createConversation(device, iso(startMs));
  repo.saveTalkSummary(
    {
      firstConversationId: c.id,
      lastConversationId: c.id,
      startedAt: iso(startMs),
      endedAt: iso(startMs + 10 * MIN),
      summary: "요약",
      model: "sonnet",
      insights: JSON.stringify({
        v: 2,
        points: [],
        decisions: [],
        todos: todos.map((t) => ({ refs: [1], who: "me", due: null, time: null, ...t })),
        questions: [],
        truncated: false,
        kind: "errand",
        events: [],
        theirs: [],
        nanalog: [],
      }),
    },
    iso(startMs + 10 * MIN),
  );
}

function setup() {
  const repo = new Repo(openDb(":memory:"));
  const clock = { now: kst("12:32") };
  const shown: { device: string; d: HintDraft }[] = [];
  const reply = { next: [] as string[] };
  const make = () =>
    new LeaveWatcher({
      repo,
      devices: () => ["g2"],
      offer: (device, d) => {
        const r = reply.next.shift() ?? "ok";
        if (r === "ok") shown.push({ device, d });
        return r;
      },
      now: () => clock.now,
    });
  return { repo, clock, shown, reply, make };
}

describe("떠남 알기", () => {
  it("10분 넘게 머문 곳에서 300m 넘게 떨어진 첫 점", () => {
    const repo = new Repo(openDb(":memory:"));
    walk(repo);
    const left = lastLeave(repo.locations(iso(kst("11:00")), iso(kst("13:00"))));
    expect(left?.leftAt).toBe(kst("12:31"));
    expect(Date.parse(left!.stay.from)).toBe(kst("12:00"));
  });
  it("아직 머무는 중이면 null", () => {
    const repo = new Repo(openDb(":memory:"));
    const pts = [];
    for (let t = kst("12:00"); t <= kst("12:30"); t += MIN) pts.push({ at: iso(t), lat: A.lat, lon: A.lon, acc: 10, speed: 0 });
    repo.addLocations("g2", pts);
    expect(lastLeave(repo.locations(iso(kst("11:00")), iso(kst("13:00"))))).toBeNull();
  });
});

describe("자리를 떠날 때 챙길 것", () => {
  it("머묾 → 떠남에 한 번만, 장소 말이 든 것을 먼저", () => {
    const { repo, clock, shown, make } = setup();
    walk(repo);
    keypoint(repo, "견적 120만원 · 금요일까지", kst("12:05"), "k1:due+num");
    keypoint(repo, "주차 1,000원 지원", kst("12:16"));
    keypoint(repo, "다른 날 주차 이야기", kst("11:00"));
    const r = make();
    expect(r.tick()).toBe(1);
    expect(shown[0]!.d.title).toBe("떠나기 전: 주차 1,000원 지원");
    expect(shown[0]!.d.kind).toBe("leave");
    clock.now = kst("12:33");
    expect(r.tick()).toBe(0);
    // 다시 켜도(kv) 안 띄움
    clock.now = kst("12:34");
    expect(make().tick()).toBe(0);
    expect(shown).toHaveLength(1);
  });

  it("머문 동안 할 일이 없으면 안 띄움(숫자만 되짚은 요점·남의 할 일·지난 할 일도 안 셈)", () => {
    const { repo, shown, make } = setup();
    walk(repo);
    keypoint(repo, "견적 120만원", kst("12:05"));
    talk(repo, kst("12:10"), [
      { text: "자료 보내 주기", who: "other" },
      { text: "어제까지 내기", due: "2026-10-28" },
    ]);
    expect(make().tick()).toBe(0);
    expect(shown).toEqual([]);
    expect(Object.values(JSON.parse(repo.getKv(DONE_KEY)!))).toEqual([{ at: iso(kst("12:32")), shown: false }]);
  });

  it("정리 할 일(who=me)도 후보 — 장소 말이 든 것이 앞", () => {
    const { repo, shown, make } = setup();
    walk(repo);
    keypoint(repo, "자료 금요일까지 보내 달라", kst("12:20"), "k1:ask+due");
    talk(repo, kst("12:05"), [{ text: "계산하고 영수증 챙기기" }, { text: "보고서 쓰기" }]);
    const c = leaveCandidates(repo, "g2", { from: iso(kst("12:00")), to: iso(kst("12:30")) }, kst("12:32"));
    expect(c.map((x) => [x.rank, x.text])).toEqual([
      [0, "계산하고 영수증 챙기기"],
      [1, "보고서 쓰기"],
      [2, "자료 금요일까지 보내 달라"],
    ]);
    expect(make().tick()).toBe(1);
    expect(shown[0]!.d.title).toBe(leaveLine("계산하고 영수증 챙기기"));
  });

  it("다른 기기의 말은 안 셈", () => {
    const { repo, shown, make } = setup();
    walk(repo);
    keypoint(repo, "주차 등록하기", kst("12:16"), "k1:due", "other");
    expect(make().tick()).toBe(0);
    expect(shown).toEqual([]);
  });

  it("떠난 지 오래(15분 넘게)면 안 띄움", () => {
    const { repo, clock, shown, make } = setup();
    walk(repo);
    keypoint(repo, "주차 등록하기", kst("12:16"), "k1:due");
    clock.now = kst("12:47");
    expect(make().tick()).toBe(0);
    expect(shown).toEqual([]);
  });

  it("카드 간격에 막히면 다음 tick 에 다시", () => {
    const { repo, clock, shown, reply, make } = setup();
    walk(repo);
    keypoint(repo, "주차 등록하기", kst("12:16"), "k1:due");
    const r = make();
    reply.next = ["busy"];
    expect(r.tick()).toBe(0);
    expect(repo.getKv(DONE_KEY)).toBeUndefined();
    clock.now = kst("12:33");
    expect(r.tick()).toBe(1);
    expect(shown).toHaveLength(1);
  });

  it("띄운 뒤 같은 기기는 LEAVE_GAP_MS 안에 다른 떠남이 있어도 안 띄움", () => {
    const { repo, clock, shown, make } = setup();
    walk(repo);
    keypoint(repo, "주차 등록하기", kst("12:16"), "k1:due");
    const r = make();
    expect(r.tick()).toBe(1);
    // 12:36~12:48 B 에 머물고 12:49 떠남
    const B = A.lat + 0.03;
    const pts = [];
    for (let t = kst("12:36"); t <= kst("12:48"); t += MIN) pts.push({ at: iso(t), lat: B, lon: A.lon, acc: 10, speed: 0 });
    pts.push({ at: iso(kst("12:49")), lat: B + 0.005, lon: A.lon, acc: 10, speed: 8 });
    repo.addLocations("g2", pts);
    keypoint(repo, "우산 챙기기", kst("12:40"), "k1:due");
    clock.now = kst("12:50");
    expect(kst("12:50") - kst("12:32")).toBeLessThan(LEAVE_GAP_MS);
    expect(lastLeave(repo.locations(iso(kst("11:00")), iso(kst("13:00"))))?.leftAt).toBe(kst("12:49"));
    expect(leaveCandidates(repo, "g2", { from: iso(kst("12:36")), to: iso(kst("12:48")) }, clock.now)).toHaveLength(1);
    expect(r.tick()).toBe(0);
    expect(shown).toHaveLength(1);
  });
});
