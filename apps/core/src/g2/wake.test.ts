import { describe, expect, it } from "vitest";
import type { ListenSegment } from "../db/repo.ts";
import { commandLike, WakeRouter } from "./wake.ts";

// 2026-10-30 14:00 KST
const T0 = Date.parse("2026-10-30T05:00:00.000Z");

describe("부탁 꼴(commandLike)", () => {
  it("문장 끝이 부탁이거나 「오토」를 부르면 걸리고, 그냥 말·묻는 말은 안 걸린다", () => {
    for (const t of ["오늘 일정 확인해 줘", "내일 날씨 알려줘.", "그 회사 좀 찾아봐", "메일 정리해줘요", "일정 확인해", "오토야 지금 몇 시야", "회의록 보여 줘"]) expect(commandLike(t), t).not.toBeNull();
    expect(commandLike("오토야 지금 몇 시야")).toEqual({ wake: true, startsWithWake: true });
    // 받아쓰기가 일본어·로마자로 적은 부름도(모모 때 11-04 조사 — 「ももや。」 놓침)
    for (const t of ["オトヤ。明日の天気", "オートヤ 내일 날씨", "Otto ya, 일정 알려 줘"]) expect(commandLike(t), t).toEqual({ wake: true, startsWithWake: true });
    expect(commandLike("오늘 일정 확인해 줘")).toEqual({ wake: false, startsWithWake: false });
    for (const t of ["오늘 일정이 많네요", "그거 확인했어?", "네", "오토랑 비슷한 거", "확인해 보니까 괜찮더라"]) expect(commandLike(t), t).toBeNull();
  });
});

describe("부름(오토야) 표시", () => {
  it("「오토야, 내일 3시 치과 넣어」는 명령으로 잡히고 startsWithWake=true", () => {
    expect(commandLike("오토야, 내일 3시 치과 넣어")).toEqual({ wake: true, startsWithWake: true });
  });
  it("「오토야」 없는 같은 문장도 명령으로 잡히되 wake=false", () => {
    expect(commandLike("내일 3시 치과 넣어")).toEqual({ wake: false, startsWithWake: false });
    expect(commandLike("내일 3시 치과 넣어줘.")).toEqual({ wake: false, startsWithWake: false });
  });
  it("「모모」로 시작한 말은 wake 로 보지 않는다(이름을 바꿨다)", () => {
    expect(commandLike("모모야, 내일 3시 치과 넣어")).toEqual({ wake: false, startsWithWake: false });
    expect(commandLike("모모야 지금 몇 시야")).toBeNull();
  });
  it("문장 가운데 부른 「오토야」는 wake 이되 startsWithWake 는 아니다, 「어 오토야」는 시작으로 본다, 「오토바이」는 부름이 아니다", () => {
    expect(commandLike("그래서 오토야 일정 알려 줘")).toEqual({ wake: true, startsWithWake: false });
    expect(commandLike("어 오토야 일정 알려 줘")).toEqual({ wake: true, startsWithWake: true });
    expect(commandLike("오토바이 타고 가 줘")).toBeNull();
  });
  it("호격이 없는 맨 「오토」·オート·otto 는 부름이 아니다(오토캠핑·오토매틱·オート=자동 — O-14 의 확인 없는 쓰기 문을 좁힘)", () => {
    // 옆 사람에게 한 부탁은 끝맺음으로만 잡히고 wake·startsWithWake 는 거짓
    expect(commandLike("오토 캠핑장 예약해 줘")).toEqual({ wake: false, startsWithWake: false });
    expect(commandLike("오토 매틱 차 샀어")).toBeNull();
    expect(commandLike("オートで設定して")).toBeNull();
    expect(commandLike("オート 내일 날씨")).toBeNull();
    expect(commandLike("otto 내일 날씨")).toBeNull();
    expect(commandLike("오토 야구 보러 가자")).toBeNull();
    // 호격 「님」도 부름
    expect(commandLike("오토님 일정 알려 줘")).toEqual({ wake: true, startsWithWake: true });
    // 맨 「오토」는 쉼표·마침표가 바로 뒤따르거나 그 말만 있을 때만 부름 — 그래도 startsWithWake 는 아님
    expect(commandLike("오토, 일정 알려 줘")).toEqual({ wake: true, startsWithWake: false });
    expect(commandLike("오토.")).toEqual({ wake: true, startsWithWake: false });
  });
});

describe("WakeRouter", () => {
  const at = (id: number, text: string, endMs: number) =>
    ({ id, conversationId: 1, startAt: new Date(T0 + endMs - 2000).toISOString(), endAt: new Date(T0 + endMs).toISOString(), text, speaker: "1", stream: 1, lang: "ko" }) as ListenSegment;

  it("「오토」를 부른 문장만 넘기고, 부르지 않은 부탁·그냥 말은 넘기지 않는다", () => {
    const to: string[] = [];
    let now = T0;
    const r = new WakeRouter({ onWake: (_d, t) => to.push(t), now: () => now });
    r.handle("g2-a", at(1, "오늘 일정 확인해 줘", 0));
    r.handle("g2-a", at(2, "밥 먹자", 0));
    r.handle("g2-a", at(3, "오토야 오늘 남은 일정 뭐야", 0));
    expect(to).toEqual(["오토야 오늘 남은 일정 뭐야"]);
    // 말 끝에서 1분 넘게 지나 들어온 문장은 버림
    now = T0 + 120_000;
    r.handle("g2-a", at(4, "오토야 내일 날씨", 0));
    expect(to).toHaveLength(1);
  });

  it("「오토야.」 부름만 있는 문장 뒤 8초 안 다음 문장을 넘긴다(일본어로 받아써도), 늦으면 버림(11-04)", () => {
    const to: string[] = [];
    let now = T0;
    const r = new WakeRouter({ onWake: (_d, t) => to.push(t), now: () => now });
    r.handle("g2-a", at(10, "オトヤ。", 0));
    expect(to).toEqual([]);
    now = T0 + 4000;
    r.handle("g2-a", at(11, "내일 날씨.", 4000));
    expect(to).toEqual(["내일 날씨."]);
    now = T0 + 30_000;
    r.handle("g2-a", at(12, "오토야", 30_000));
    now = T0 + 52_000;
    r.handle("g2-a", at(13, "그건 그렇고 밥 먹자", 52_000));
    expect(to).toEqual(["내일 날씨."]);
  });
});
