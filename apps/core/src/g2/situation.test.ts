import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { placeKey } from "./places.ts";
import { G2Service } from "./service.ts";
import { EVERY_MS, MAX_LINE_CHARS, parseSituation, SituationTeller, situationPrompt, STALE_MS, type SituationInput, type SituationLine } from "./situation.ts";

// 2026-10-29 14:10 KST
const T0 = Date.parse("2026-10-29T05:10:00.000Z");
const iso = (ms: number) => new Date(T0 + ms).toISOString();
const base: SituationInput = { place: "역삼1동, 근처 가게 시험카페 역삼점(카페) — 20분째 머묾", area: "역삼1동", sounds: "말소리 6분 · 음악 3분", labels: "speech 80, music 30", event: null, talk: ["[14:09 사람1] 라떼 나왔어요"], lastSegmentId: 7 };

describe("묻는 글·답 읽기", () => {
  it("둘레와 최근 말을 따로 감싸고, 모르는 칸은 「모름」", () => {
    const p = situationPrompt({ ...base, sounds: null });
    expect(p).toContain("지금 있는 곳: 역삼1동, 근처 가게 시험카페 역삼점(카페)");
    expect(p).toContain("최근 10분 소리(1분마다 분류, 잡음 뺌 — 배경): 모름");
    expect(p).toContain("지금(최근 3분) 소리: 모름");
    expect(situationPrompt({ ...base, nowSounds: "음악 2분" })).toContain("지금(최근 3분) 소리: 음악 2분");
    // 곡 이름은 모델에 주지 않는다
    expect(situationPrompt({ ...base, song: "성시경 - 거리에서" })).not.toContain("거리에서");
    expect(p).toContain("노래 제목·가수는 쓰지 않는다");
    expect(p).toContain('{"place":"…","doing":"…"}');
    expect(p).toContain("<recent_talk>\n[14:09 사람1] 라떼 나왔어요\n</recent_talk>");
    expect(situationPrompt({ ...base, talk: [] })).toContain("(최근 받아쓴 말 없음)");
  });

  it("답: 「장소 · 하는 일」로 잇고, 장소를 못 주면 동 이름이 늘 들어간다. 둘 다 없으면 null, 길면 자름", () => {
    expect(parseSituation('{"place":"카페","doing":"동료와 이야기 중"}', "역삼1동")).toBe("카페 · 동료와 이야기 중");
    expect(parseSituation('{"place":"","doing":"운전 중"}', "재송1동")).toBe("재송1동 · 운전 중");
    expect(parseSituation('```json\n{"place":"「집」","doing":"none"}\n```', "우동")).toBe("집");
    expect(parseSituation('{"place":"모름","doing":""}', "우동")).toBe("우동");
    expect(parseSituation("모르겠어요", "우동")).toBe("우동");
    expect(parseSituation('{"place":"","doing":""}', null)).toBeNull();
    expect(parseSituation(`{"place":"집","doing":"${"가".repeat(60)}"}`)).toHaveLength(MAX_LINE_CHARS);
    // 지금 나오는 곡을 알면 하는 일 대신 「가수 - 제목」(10-30 사용자)
    expect(parseSituation('{"place":"","doing":"음악 들으며 이동 중"}', "광안3동", "성시경 - 거리에서")).toBe("광안3동 · 성시경 - 거리에서");
  });
});

describe("SituationTeller — 5분마다, 같은 자료면 다시 안 묻기", () => {
  function setup(inputs: (SituationInput | null)[], answers: string[]) {
    const clock = { t: T0 };
    const asked: string[] = [];
    const sent: SituationLine[] = [];
    const st = new SituationTeller({
      ask: async (_s, p) => (asked.push(p), answers.shift() ?? '{"line":"none"}'),
      input: async () => inputs.shift() ?? null,
      send: (_d, l) => sent.push(l),
      now: () => clock.t,
    });
    return { st, clock, asked, sent };
  }

  it("처음엔 바로 묻고, EVERY_MS(2분) 안엔 안 묻는다. 자료가 같으면 묻지 않고 지난 줄을 새 시각으로 다시 보낸다", async () => {
    const { st, clock, asked, sent } = setup([base, base, { ...base, lastSegmentId: 9 }], ['{"place":"역삼동 카페","doing":"이야기 중"}', '{"place":"역삼동 카페","doing":"커피 주문"}']);
    await st.tick(["g2-a"]);
    expect(sent).toEqual([{ text: "역삼동 카페 · 이야기 중", at: T0 }]);
    clock.t = T0 + EVERY_MS - 1;
    await st.tick(["g2-a"]);
    expect(asked).toHaveLength(1);
    clock.t = T0 + EVERY_MS;
    await st.tick(["g2-a"]);
    expect(asked).toHaveLength(1);
    expect(sent.at(-1)).toEqual({ text: "역삼동 카페 · 이야기 중", at: T0 + EVERY_MS });
    // 새 말이 있으면 다시 묻는다
    clock.t = T0 + 2 * EVERY_MS;
    await st.tick(["g2-a"]);
    expect(asked).toHaveLength(2);
    expect(sent.at(-1)!.text).toBe("역삼동 카페 · 커피 주문");
    expect(st.current("g2-a")!.text).toBe("역삼동 카페 · 커피 주문");
    clock.t = T0 + 2 * EVERY_MS + STALE_MS;
    expect(st.current("g2-a")).toBeNull();
  });

  it("자료가 하나도 없으면 묻지 않고, 모르겠다는 답이면(장소도 모름) 빈 줄로 지운다. 모델 오류는 보내지 않음", async () => {
    const empty: SituationInput = { place: null, area: null, sounds: null, labels: null, event: null, talk: [], lastSegmentId: null };
    const { st, clock, asked, sent } = setup([empty, { ...base, area: null }, { ...base, lastSegmentId: 8 }], ['{"place":"","doing":""}']);
    await st.tick(["g2-a"]);
    expect(asked).toHaveLength(0);
    clock.t += 1;
    await st.tick(["g2-a"]);
    expect(sent).toEqual([{ text: "", at: T0 + 1 }]);
    const bad = new SituationTeller({ ask: async () => Promise.reject(new Error("x")), input: async () => base, send: (_d, l) => sent.push(l), now: () => T0 });
    await bad.tick(["g2-a"]);
    expect(sent).toHaveLength(1);
  });
});

describe("G2Service.situationInput — 그 기기의 최근 10분", () => {
  it("소리 분(잡음 뺌 — 10분·최근 3분)·라벨, 이어지는 머문 곳 이름(좌표 없이), 최근 5분 말(가림) — 지금 나오는 곡은 넣지 않음(11-05~ 안경 오른쪽 아래 따로)", async () => {
    const repo = new Repo(openDb(":memory:"));
    const g2 = new G2Service({
      repo,
      bus: new EventBus(repo),
      dataDir: mkdtempSync(path.join(tmpdir(), "otto-sit-")),
      now: () => T0,
      nowPlaying: (d) => (d === "g2-a" ? { artist: "성시경", title: "거리에서" } : null),
    });
    const minute = (dev: string, m: number, main: string, top: [string, number][]) =>
      repo.addSoundMinute({ deviceId: dev, minuteAt: iso(-m * 60_000), windows: 20, main, groups: { [main]: 20 }, top });
    for (const m of [1, 2, 3]) minute("g2-a", m, "talk", [["speech", 15]]);
    minute("g2-a", 4, "music", [["music", 12]]);
    minute("g2-a", 5, "noise", [["mechanical_fan", 20]]);
    minute("g2-b", 1, "vehicle", [["subway_metro", 20]]); // 다른 기기
    minute("g2-a", 30, "vehicle", [["bus", 20]]); // 10분 밖
    (g2 as unknown as { locations: (d: string, p: unknown[]) => void }).locations(
      "g2-a",
      [-25, -20, -10, -5, 0].map((m) => ({ lat: 37.5007, lon: 127.0365, acc: 10, at: T0 + m * 60_000 })),
    );
    repo.setPlaceName(placeKey(37.5007, 127.0365), JSON.stringify({ region: "역삼1동", regionFull: null, place: "시험카페 역삼점", category: "카페", distance: 20, others: [] }), iso(0));
    const conv = repo.createConversation("g2-a", iso(-600_000));
    repo.addSegment(conv.id, { startAt: iso(-400_000), endAt: iso(-399_000), text: "오래된 말", speaker: "1", stream: 1, lang: "ko" });
    const last = repo.addSegment(conv.id, { startAt: iso(-60_000), endAt: iso(-58_000), text: "번호는 010-1234-5678 이에요", speaker: "2", stream: 1, lang: "ko" });
    const i = await g2.situationInput("g2-a");
    expect(i).toEqual({
      place: "역삼1동, 근처 가게 시험카페 역삼점(카페) — 25분째 머묾",
      area: "역삼1동",
      sounds: "말소리 3분 · 음악 1분",
      nowSounds: "말소리 3분 · 음악 1분",
      song: null,
      labels: "speech 45, music 12",
      event: null,
      talk: ["[14:09 사람2] 번호는 [전화번호] 이에요"],
      lastSegmentId: last!.id,
    });
    expect(JSON.stringify(i)).not.toContain("37.5");
    g2.close();
  });

  it("머문 곳이 없고 10분에 300m 넘게 움직였으면 이동 중", async () => {
    const repo = new Repo(openDb(":memory:"));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: mkdtempSync(path.join(tmpdir(), "otto-sit-")), now: () => T0 });
    (g2 as unknown as { locations: (d: string, p: unknown[]) => void }).locations(
      "g2-a",
      [0, 1, 2, 3, 4].map((k) => ({ lat: 37.5 + k * 0.004, lon: 127.0, acc: 10, at: T0 - (8 - 2 * k) * 60_000 })),
    );
    const i = await g2.situationInput("g2-a");
    // 이름을 모르면(Kakao 없음·캐시 없음) 「어딘가 이동 중」
    expect(i.place).toBe("어딘가 이동 중(최근 8분에 1.8km, 시속 약 13km)");
    expect(i.area).toBeNull();
    expect(i.sounds).toBeNull();
    g2.close();
  });

  it("머문 곳이 아니어도(5분 안 됨) 마지막 위치의 동 이름을 Kakao 로 한 번 묻고 담아 둔다", async () => {
    const repo = new Repo(openDb(":memory:"));
    let asked = 0;
    const kakao = { name: async () => (asked++, { region: "우1동", regionFull: null, place: "해운대 시장", category: "시장", distance: 30, others: [] }) };
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: mkdtempSync(path.join(tmpdir(), "otto-sit-")), now: () => T0, kakao: kakao as never });
    (g2 as unknown as { locations: (d: string, p: unknown[]) => void }).locations("g2-a", [{ lat: 35.1631, lon: 129.1635, acc: 10, at: T0 - 60_000 }]);
    const i = await g2.situationInput("g2-a");
    expect([i.area, i.place]).toEqual(["우1동", "우1동, 근처 가게 해운대 시장(시장)"]);
    await g2.situationInput("g2-a");
    expect(asked).toBe(1);
    g2.close();
  });
});

describe("지금(최근 3분) 소리 — 10-30 사용자 「조용한 곳에 왔는데 계속 음악 듣는 중」", () => {
  it("10분 전 음악이어도 최근 3분이 조용하면 nowSounds 는 「잡음·조용함뿐」, 곡이 없으면 song null", async () => {
    const repo = new Repo(openDb(":memory:"));
    const g2 = new G2Service({ repo, bus: new EventBus(repo), dataDir: mkdtempSync(path.join(tmpdir(), "otto-sit-")), now: () => T0 });
    const minute = (m: number, main: string, top: [string, number][]) =>
      repo.addSoundMinute({ deviceId: "g2-a", minuteAt: iso(-m * 60_000), windows: 20, main, groups: { [main]: 20 }, top });
    for (const m of [5, 6, 7, 8, 9]) minute(m, "music", [["music", 18]]);
    for (const m of [1, 2, 3]) minute(m, "noise", [["silence", 20]]);
    const i = await g2.situationInput("g2-a");
    expect(i.sounds).toBe("음악 5분");
    expect(i.nowSounds).toBe("잡음·조용함뿐");
    expect(i.song).toBeNull();
    g2.close();
  });
});
