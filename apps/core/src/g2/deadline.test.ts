import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { DeadlineReminder, deadlineLine, DONE_KEY, dueMinutesInText, similar, stageAt, stripDue, todayDeadlines } from "./deadline.ts";
import { SuggestionJudge, type HintDraft } from "./suggestions.ts";

// 2026-11-04(수) 한국 시각 → ms
const kst = (hm: string, day = "2026-11-04") => Date.parse(`${day}T${hm}:00+09:00`);
const iso = (ms: number) => new Date(ms).toISOString();
const MIN = 60_000;

function keypoint(repo: Repo, title: string, saidMs: number, o: { due?: string | null; dueTime?: string | null; device?: string } = {}) {
  return repo.addSuggestion({
    scene: "keypoint",
    deviceId: o.device ?? "g2",
    conversationId: null,
    segmentId: null,
    kind: "due",
    title,
    due: o.due ?? null,
    dueTime: o.dueTime ?? null,
    confidence: null,
    quote: title,
    rule: "k1:due",
    saidAt: iso(saidMs),
    createdAt: iso(saidMs),
    lagMs: 1000,
  });
}

function talk(repo: Repo, startMs: number, todos: { text: string; who?: string; due?: string | null; time?: string | null }[], lenMs = 20 * MIN) {
  const c = repo.createConversation("g2", iso(startMs));
  repo.saveTalkSummary(
    {
      firstConversationId: c.id,
      lastConversationId: c.id,
      startedAt: iso(startMs),
      endedAt: iso(startMs + lenMs),
      summary: "요약",
      model: "sonnet",
      insights: JSON.stringify({
        v: 2,
        points: [],
        decisions: [],
        todos: todos.map((t) => ({ refs: [1], who: "me", due: null, time: null, ...t })),
        questions: [],
        truncated: false,
        kind: "work",
        events: [],
        theirs: [],
        nanalog: [],
      }),
    },
    iso(startMs + lenMs),
  );
}

function setup(o: { devices?: string[] } = {}) {
  const repo = new Repo(openDb(":memory:"));
  const clock = { now: kst("07:54") };
  const shown: { device: string; d: HintDraft }[] = [];
  const devices = { list: o.devices ?? ["g2"] };
  const make = () =>
    new DeadlineReminder({
      repo,
      devices: () => devices.list,
      offer: (device, d) => (shown.push({ device, d }), "ok"),
      now: () => clock.now,
    });
  return { repo, clock, shown, devices, make };
}

describe("마감 시각 뽑기", () => {
  const said = kst("07:54");
  it("오전·오후 말이 없으면 1~6시는 오후, 7~11시는 말한 때 뒤에 오는 쪽", () => {
    expect(dueMinutesInText("계정 삭제 기한 · 오늘 6시까지 2단계 인증", said)).toBe(18 * 60);
    expect(dueMinutesInText("오늘 9시까지 회신", said)).toBe(9 * 60);
    expect(dueMinutesInText("오늘 9시까지 회신", kst("10:00"))).toBe(21 * 60);
    expect(dueMinutesInText("의견서 오늘 오후 2시 30분까지", said)).toBe(14 * 60 + 30);
    expect(dueMinutesInText("보고서 6시 반까지", said)).toBe(18 * 60 + 30);
    expect(dueMinutesInText("18:00 마감 신청서", said)).toBe(18 * 60);
    expect(dueMinutesInText("오늘 저녁 7시 전까지 전화", said)).toBe(19 * 60);
  });
  it("오늘이 아닌 날·마감 말이 없는 것은 null", () => {
    expect(dueMinutesInText("내일 6시까지 보내기", said)).toBeNull();
    expect(dueMinutesInText("목요일 3시까지 시안", said)).toBeNull();
    expect(dueMinutesInText("11월 8일 3시까지", said)).toBeNull();
    expect(dueMinutesInText("견적 120만원 · 3시 회의", said)).toBeNull();
    expect(dueMinutesInText("2단계 인증 하기", said)).toBeNull();
  });
  it("「무엇」만 남기기·비슷함", () => {
    expect(stripDue("계정 삭제 기한 · 오늘 6시까지 2단계 인증")).toBe("계정 삭제 · 2단계 인증");
    expect(similar("계정 삭제 기한 · 오늘 6시까지 2단계 인증", "2단계 인증 등록하기")).toBe(true);
    expect(similar("계정 삭제 · 2단계 인증", "보고서 제출")).toBe(false);
    expect(deadlineLine({ time: "18:00", what: "그룹웨어 2단계 인증" })).toBe("18:00 마감 · 그룹웨어 2단계 인증");
  });
  it("단계: 60분 전~15분 전은 60, 15분 전~마감은 15, 그 밖은 null", () => {
    const at = kst("18:00");
    expect(stageAt(at, at - 61 * MIN)).toBeNull();
    expect(stageAt(at, at - 60 * MIN)).toBe(60);
    expect(stageAt(at, at - 16 * MIN)).toBe(60);
    expect(stageAt(at, at - 15 * MIN)).toBe(15);
    expect(stageAt(at, at - MIN)).toBe(15);
    expect(stageAt(at, at)).toBeNull();
  });
});

describe("기한 그때 다시 알림", () => {
  it("60분 전·15분 전에 한 번씩, 그 사이·마감 뒤에는 안 띄움", () => {
    const { repo, clock, shown, make } = setup();
    keypoint(repo, "계정 삭제 기한 · 오늘 6시까지 2단계 인증", kst("07:54"));
    const r = make();
    const at = (hm: string) => ((clock.now = kst(hm)), r.tick());
    expect(at("16:59")).toBe(0);
    expect(at("17:00")).toBe(1);
    expect(at("17:01")).toBe(0);
    expect(at("17:44")).toBe(0);
    expect(at("17:45")).toBe(1);
    expect(at("17:50")).toBe(0);
    expect(at("18:00")).toBe(0);
    expect(at("18:30")).toBe(0);
    expect(shown.map((x) => x.d.title)).toEqual(["18:00 마감 · 계정 삭제 · 2단계 인증", "18:00 마감 · 계정 삭제 · 2단계 인증"]);
    expect(shown.map((x) => x.d.rule)).toEqual(["d1:60", "d1:15"]);
    expect(shown.every((x) => x.d.kind === "deadline")).toBe(true);
  });

  it("core 를 다시 켜도(kv) 같은 단계를 또 띄우지 않음", () => {
    const { repo, clock, shown, make } = setup();
    keypoint(repo, "오늘 6시까지 2단계 인증", kst("07:54"));
    clock.now = kst("17:00");
    expect(make().tick()).toBe(1);
    expect(Object.keys(JSON.parse(repo.getKv(DONE_KEY)!))).toHaveLength(1);
    clock.now = kst("17:02");
    expect(make().tick()).toBe(0);
    clock.now = kst("17:46");
    expect(make().tick()).toBe(1);
    clock.now = kst("17:47");
    expect(make().tick()).toBe(0);
    expect(shown).toHaveLength(2);
  });

  it("늦게 켜면 지난 단계는 건너뛰고 지금 단계만", () => {
    const { repo, clock, shown, make } = setup();
    keypoint(repo, "오늘 6시까지 2단계 인증", kst("07:54"));
    clock.now = kst("17:50");
    expect(make().tick()).toBe(1);
    expect(shown[0]!.d.rule).toBe("d1:15");
  });

  it("지난 마감·내일 마감·어제 말한 「오늘」은 안 띄움", () => {
    const { repo, clock, shown, make } = setup();
    keypoint(repo, "오늘 3시까지 의견서", kst("10:40"));
    keypoint(repo, "내일 6시까지 보고서", kst("09:00"));
    keypoint(repo, "오늘 6시까지 정산", kst("09:00", "2026-11-03"));
    talk(repo, kst("09:00"), [{ text: "시안 보내기", due: "2026-11-05", time: "17:30" }]);
    talk(repo, kst("09:30"), [{ text: "전화하기", who: "other", due: "2026-11-04", time: "17:30" }]);
    const r = make();
    for (const hm of ["16:30", "16:45", "17:00", "17:15", "17:20"]) {
      clock.now = kst(hm);
      r.tick();
    }
    expect(shown).toEqual([]);
  });

  it("요점과 대화 정리 할 일이 같은 일이면 하나로(정리 글로)", () => {
    const { repo, clock, shown, make } = setup();
    keypoint(repo, "계정 삭제 기한 · 오늘 6시까지 2단계 인증", kst("07:54"));
    talk(repo, kst("07:50"), [
      { text: "그룹웨어 2단계 인증 등록하기", due: "2026-11-04", time: "18:00" },
      { text: "부장님께 주간 보고 보내기", due: "2026-11-04", time: "18:00" },
    ]);
    expect(todayDeadlines(repo, kst("12:00"))).toHaveLength(2);
    clock.now = kst("17:00");
    expect(make().tick()).toBe(2);
    expect(shown.map((x) => x.d.title).sort()).toEqual(["18:00 마감 · 그룹웨어 2단계 인증 등록하기", "18:00 마감 · 부장님께 주간 보고 보내기"]);
  });

  it("요점 기록의 due·dueTime 이 오늘이면 그 시각으로", () => {
    const { repo, clock, shown, make } = setup();
    keypoint(repo, "의견서 작성해 드리기", kst("10:40"), { due: "2026-11-04", dueTime: "14:00" });
    clock.now = kst("13:00");
    expect(make().tick()).toBe(1);
    expect(shown[0]!.d.title).toBe("14:00 마감 · 의견서 작성해 드리기");
  });

  it("방금 말한 것은 그 단계를 건너뜀", () => {
    const { repo, clock, shown, make } = setup();
    keypoint(repo, "오늘 6시까지 보고서", kst("17:52"));
    const r = make();
    clock.now = kst("17:53");
    expect(r.tick()).toBe(0);
    clock.now = kst("17:59");
    expect(r.tick()).toBe(0);
    expect(shown).toEqual([]);
  });

  it("붙은 기기가 없으면 남기지 않았다가 붙으면 띄움", () => {
    const { repo, clock, shown, devices, make } = setup({ devices: [] });
    keypoint(repo, "오늘 6시까지 2단계 인증", kst("07:54"));
    const r = make();
    clock.now = kst("17:00");
    expect(r.tick()).toBe(0);
    expect(repo.getKv(DONE_KEY)).toBeUndefined();
    devices.list = ["g2"];
    clock.now = kst("17:03");
    expect(r.tick()).toBe(1);
    expect(shown[0]!.device).toBe("g2");
  });

  it("안경 머리글은 오토(떠날 때도), 공통 장치 force 로 카드 간격 안에서도 띄움", () => {
    const repo = new Repo(openDb(":memory:"));
    const now = kst("17:00");
    const sent: string[] = [];
    const judge = new SuggestionJudge({ repo, ask: null, now: () => now, show: (s) => (sent.push(s.title), true), setTimer: () => 0 });
    expect(judge.headOf("deadline")).toBe("오토");
    expect(judge.headOf("leave")).toBe("오토");
    const d = (title: string, key: string): HintDraft => ({ title, quote: "", rule: "d1:60", kind: "deadline", key });
    expect(judge.offer("g2", "leave", { ...d("떠나기 전: 주차", "a"), rule: "l1:0", kind: "leave" }, iso(now))).toBe("ok");
    expect(judge.offer("g2", "leave", { ...d("떠나기 전: 우산", "b"), rule: "l1:0", kind: "leave" }, iso(now))).toBe("ok"); // 카드 간격 안이라 줄(11-05)
    expect(judge.waitingCount("g2")).toBe(1);
    expect(judge.offer("g2", "deadline", d("18:00 마감 · 보고서", "c"), iso(now), { force: true })).toBe("ok");
    expect(sent).toEqual(["떠나기 전: 주차", "18:00 마감 · 보고서"]);
  });
});
