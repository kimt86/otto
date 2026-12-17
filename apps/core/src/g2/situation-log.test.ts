// 「지금 상황」 쌓기 + 하루 흐름(O-66) 시험 — 줄 쌓기(같은 글 잇기), 밤 정리(한 번만 · 밀린 날 · 빈 날 · 실패 다시 · 규칙), 기록 하루 지면. 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { migrate } from "../db/db.ts";
import { MODULES } from "../modules/index.ts";
import type { PeriodItem } from "../records/period.ts";
import { CATCHUP_DAYS, cleanDay, MAX_ATTEMPTS, material, REPEAT_MS, RETRY_MS, ruleDay, SituationDays, SituationLog } from "./situation-log.ts";
import { SituationTeller, type SituationContext, type SituationInput } from "./situation.ts";

// 2026-12-15 10:00 KST
const T0 = Date.parse("2026-12-15T01:00:00.000Z");
const MIN = 60_000;
const ctx = (o: Partial<SituationContext> = {}): SituationContext => ({ place: "가짜카페", doing: "이야기 중", area: "가짜1동", sounds: "말소리 3분", event: null, ...o });

function fresh() {
  const db = new DatabaseSync(":memory:");
  migrate(db);
  return { db, log: new SituationLog(db) };
}
const rows = (db: DatabaseSync) => db.prepare("SELECT device_id, at, last_at, text, place, area, doing, sounds FROM situation_lines ORDER BY id").all() as Record<string, string | null>[];

describe("쌓기", () => {
  it("같은 기기·같은 글이 30분 안에 이어지면 last_at 만, 글이 바뀌거나 오래 비면 새 줄, 빈 글은 버림, 기기마다 따로", () => {
    const { db, log } = fresh();
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: T0 }, ctx());
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: T0 + 2 * MIN }, ctx());
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: T0 + 4 * MIN }, ctx());
    log.record("omi", { text: "가짜카페 · 이야기 중", at: T0 + 4 * MIN }, ctx());
    log.record("g2-a", { text: "", at: T0 + 5 * MIN }, ctx());
    log.record("g2-a", { text: "가짜2동 · 이동 중", at: T0 + 6 * MIN }, ctx({ place: "가짜2동", doing: "이동 중" }));
    log.record("g2-a", { text: "가짜2동 · 이동 중", at: T0 + 6 * MIN + REPEAT_MS + 1 }, ctx({ place: "가짜2동", doing: "이동 중" }));
    expect(rows(db)).toEqual([
      { device_id: "g2-a", at: new Date(T0).toISOString(), last_at: new Date(T0 + 4 * MIN).toISOString(), text: "가짜카페 · 이야기 중", place: "가짜카페", area: "가짜1동", doing: "이야기 중", sounds: "말소리 3분" },
      { device_id: "omi", at: new Date(T0 + 4 * MIN).toISOString(), last_at: new Date(T0 + 4 * MIN).toISOString(), text: "가짜카페 · 이야기 중", place: "가짜카페", area: "가짜1동", doing: "이야기 중", sounds: "말소리 3분" },
      expect.objectContaining({ text: "가짜2동 · 이동 중", place: "가짜2동" }),
      expect.objectContaining({ text: "가짜2동 · 이동 중", at: new Date(T0 + 6 * MIN + REPEAT_MS + 1).toISOString() }),
    ]);
  });

  it("자정을 넘으면 같은 글이어도 새 줄(날로 나뉨)", () => {
    const { db, log } = fresh();
    const late = Date.parse("2026-12-15T14:58:00.000Z"); // 23:58 KST
    log.record("g2-a", { text: "집 · 쉬는 중", at: late }, ctx());
    log.record("g2-a", { text: "집 · 쉬는 중", at: late + 4 * MIN }, ctx());
    expect(rows(db).map((r) => r.at)).toEqual([new Date(late).toISOString(), new Date(late + 4 * MIN).toISOString()]);
    expect(log.linesOf("2026-12-15")).toHaveLength(1);
    expect(log.linesOf("2026-12-16")).toHaveLength(1);
  });

  it("SituationTeller 가 보낸 줄(새로 물은 것·같은 자료라 다시 보낸 것)을 둘레와 함께 넘기고, 빈 줄은 안 넘긴다", async () => {
    const base: SituationInput = { place: "가짜1동 — 20분째 머묾", area: "가짜1동", sounds: "말소리 6분", nowSounds: "말소리 3분", labels: null, event: "지금 「가짜 회의」", talk: [], lastSegmentId: 1 };
    const inputs = [base, base, { ...base, lastSegmentId: 2 }];
    const answers = ['{"place":"사무실","doing":"회의 중"}', '{"place":"","doing":""}'];
    const clock = { t: T0 };
    const got: [string, string, SituationContext][] = [];
    const st = new SituationTeller({
      ask: async () => answers.shift()!,
      input: async () => inputs.shift() ?? null,
      send: () => {},
      record: (d, l, c) => got.push([d, l.text, c]),
      now: () => clock.t,
    });
    await st.tick(["g2-a"]);
    clock.t += 2 * MIN;
    await st.tick(["g2-a"]);
    expect(got).toEqual([
      ["g2-a", "사무실 · 회의 중", { place: "사무실", doing: "회의 중", area: "가짜1동", sounds: "말소리 3분", event: "지금 「가짜 회의」" }],
      ["g2-a", "사무실 · 회의 중", { place: "사무실", doing: "회의 중", area: "가짜1동", sounds: "말소리 3분", event: "지금 「가짜 회의」" }],
    ]);
    // 모르겠다는 답이면 동 이름만 — 그 줄도 넘긴다(장소는 동 이름)
    clock.t += 2 * MIN;
    await st.tick(["g2-a"]);
    expect(got.at(-1)).toEqual(["g2-a", "가짜1동", expect.objectContaining({ place: "가짜1동", doing: null })]);
  });
});

describe("하루 흐름 — 재료·답·규칙", () => {
  it("이어진 같은 글은 한 토막(시각 범위), 카드번호·전화번호는 가린다", () => {
    const { log } = fresh();
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: T0 }, ctx());
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: T0 + 20 * MIN }, ctx());
    log.record("g2-a", { text: "가짜1동 · 4567 1234 5678 9012 읽는 중", at: T0 + 30 * MIN }, ctx({ sounds: null, event: "010-1234-5678 통화" }));
    const m = material("2026-12-15", log.linesOf("2026-12-15"));
    expect(m).toContain("날짜: 2026-12-15");
    expect(m).toContain("- 10:00~10:20 가짜카페 · 이야기 중 (소리 말소리 3분)");
    expect(m).toContain("[번호]");
    expect(m).toContain("[전화번호]");
    expect(m).not.toContain("4567");
  });
  it("답 가드: JSON·길이·거절 말", () => {
    expect(cleanDay('```json\n{"headline":"가짜카페에서 오전을 보냈다.","body":"- 10:00~10:20 가짜카페에서 이야기"}\n```')).toEqual({ headline: "가짜카페에서 오전을 보냈다.", body: "- 10:00~10:20 가짜카페에서 이야기" });
    expect(cleanDay('{"headline":"알 수 없음","body":"x"}')).toBeNull();
    expect(cleanDay('{"headline":"좋은 하루였다.","body":""}')).toBeNull();
    expect(cleanDay("그냥 글")).toBeNull();
  });
  it("규칙 정리: 곳 수 + 긴 토막 시간 순", () => {
    const { log } = fresh();
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: T0 }, ctx());
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: T0 + 20 * MIN }, ctx());
    log.record("g2-a", { text: "가짜2동 · 이동 중", at: T0 + 30 * MIN }, ctx({ place: "가짜2동" }));
    expect(ruleDay(log.linesOf("2026-12-15"))).toEqual({ headline: "2곳에서 보낸 하루.", body: "- 10:00~10:20 가짜카페 · 이야기 중\n- 10:30 가짜2동 · 이동 중" });
  });
});

describe("하루 흐름 — 밤 정리", () => {
  const ANSWER = '{"headline":"가짜카페에서 하루를 보냈다.","body":"- 10:00 가짜카페에서 이야기"}';
  function setup(o: { answers?: (string | Error)[]; brain?: boolean } = {}) {
    const { db, log } = fresh();
    const clock = { t: T0 };
    const asked: string[] = [];
    const written: string[] = [];
    const answers = o.answers ?? [];
    const days = new SituationDays({
      log,
      ask:
        o.brain === false
          ? null
          : async (_s, p) => {
              asked.push(p);
              const a = answers.shift() ?? ANSWER;
              if (a instanceof Error) throw a;
              return a;
            },
      onWritten: (d) => written.push(d),
      now: () => clock.t,
    });
    return { db, log, clock, asked, written, days };
  }
  const at = (day: string, hm: string) => Date.parse(`${day}T${hm}:00+09:00`);

  it("오늘 것은 안 하고, 자정이 지나면 어제 것을 한 번만 쓴다(다시 돌아도 모델을 안 부름)", async () => {
    const { log, clock, asked, written, days } = setup();
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: at("2026-12-15", "10:00") }, ctx());
    clock.t = at("2026-12-15", "23:59");
    await days.tick();
    expect(asked).toHaveLength(0);
    clock.t = at("2026-12-16", "00:00") + 30_000;
    await days.tick();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("가짜카페 · 이야기 중");
    expect(written).toEqual(["2026-12-15"]);
    expect(log.day("2026-12-15")).toMatchObject({ headline: "가짜카페에서 하루를 보냈다.", body: "- 10:00 가짜카페에서 이야기", lines: 1, from: "otto" });
    await days.tick();
    // 다시 켠 core(새 SituationDays)도 이미 쓴 날은 건너뛴다
    const again = new SituationDays({ log, ask: async () => (asked.push("x"), ANSWER), now: () => clock.t });
    await again.tick();
    expect(asked).toHaveLength(1);
  });

  it("밀린 날을 오래된 날부터 잇고, 줄이 없는 날은 모델을 안 부르며, CATCHUP_DAYS 보다 오래된 날은 두고 간다", async () => {
    const { log, clock, asked, written, days } = setup();
    log.record("g2-a", { text: "가짜 오래된 날", at: at("2026-11-20", "09:00") }, ctx());
    log.record("g2-a", { text: "가짜 첫날", at: at("2026-12-12", "09:00") }, ctx());
    log.record("g2-a", { text: "가짜 셋째 날", at: at("2026-12-14", "21:00") }, ctx());
    clock.t = at("2026-12-16", "08:00");
    await days.tick();
    expect(written).toEqual(["2026-12-12", "2026-12-14"]);
    expect(asked).toHaveLength(2);
    expect(log.day("2026-12-13")).toBeNull();
    expect(log.day("2026-11-20")).toBeNull();
    expect(CATCHUP_DAYS).toBe(14);
  });

  it("모델 실패는 30분 뒤 다시, 세 번째도 실패하면 규칙 정리. 두뇌가 없으면 바로 규칙", async () => {
    const { log, clock, asked, written, days } = setup({ answers: [new Error("가짜 실패"), "모양이 틀린 답", new Error("가짜 실패")] });
    log.record("g2-a", { text: "가짜카페 · 이야기 중", at: at("2026-12-15", "10:00") }, ctx());
    clock.t = at("2026-12-16", "00:01");
    await days.tick();
    await days.tick();
    expect(asked).toHaveLength(1);
    expect(written).toEqual([]);
    clock.t += RETRY_MS;
    await days.tick();
    expect(asked).toHaveLength(2);
    clock.t += RETRY_MS;
    await days.tick();
    expect(asked).toHaveLength(MAX_ATTEMPTS);
    expect(log.day("2026-12-15")).toMatchObject({ from: "rule", headline: "한곳에서 보낸 하루.", body: "- 10:00 가짜카페 · 이야기 중" });

    const b = setup({ brain: false });
    b.log.record("g2-a", { text: "가짜카페 · 이야기 중", at: at("2026-12-15", "10:00") }, ctx());
    b.clock.t = at("2026-12-16", "00:01");
    await b.days.tick();
    expect(b.log.day("2026-12-15")?.from).toBe("rule");
  });
});

describe("기록 하루 지면 — 실제 모듈로", () => {
  let core: Core;
  beforeEach(async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "otto-situation-"));
    core = await buildCore({ env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" }, modules: MODULES, log: () => {} });
  });
  afterEach(() => core.ctx.repo.db.close());

  it("하루 흐름이 그날 지면 items 에 source situation 으로(세는 수에는 안 듦), 주 재료에도", async () => {
    const log = new SituationLog(core.ctx.repo.db);
    log.writeDay({ date: "2026-12-08", headline: "가짜 바닷가에서 보낸 하루.", body: "- 10:00~12:00 가짜 해변 · 산책", lines: 30, from: "otto", createdAt: "2026-12-09T00:00:00.000Z" });
    expect(log.writeDay({ date: "2026-12-08", headline: "두 번째", body: "x", lines: 1, from: "rule", createdAt: "x" })).toBe(false);
    const r = await core.web.request("/api/records/period/day/2026-12-08");
    const body = (await r.json()) as { items: PeriodItem[]; counts: Record<string, number> };
    expect(body.items.filter((x) => x.source === "situation")).toEqual([
      { date: "2026-12-08", time: null, source: "situation", app: "situation", kind: "하루 흐름", title: "가짜 바닷가에서 보낸 하루.", detail: "- 10:00~12:00 가짜 해변 · 산책", weight: 2, ref: "situation:2026-12-08" },
    ]);
    expect(body.counts.records).toBe(0);
    expect(core.ctx.services.get("situation.days")).toBeDefined();
  });
});
