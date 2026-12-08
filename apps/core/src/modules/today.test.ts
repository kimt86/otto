// 오늘 탭 모듈 시험(U35a): 실제 모듈 목록으로 core 를 만들고(시계 고정, OTTO_BACKGROUND=off) GET /api/today 를 본다.
// 가짜 캘린더만 끼운다. 시험 자료는 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CalItem } from "../calendar-pick.ts";
import { buildCore, type Core } from "../core.ts";
import type { TodayView } from "../today/service.ts";
import { MODULES } from "./index.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

const EVENTS: CalItem[] = [
  { summary: "팀 회의", start: { dateTime: "2026-12-08T10:00:00+09:00" }, end: { dateTime: "2026-12-08T11:00:00+09:00" } },
  { summary: "치과", start: { dateTime: "2026-12-08T14:00:00+09:00" }, end: { dateTime: "2026-12-08T15:00:00+09:00" } },
];

async function make(start: string) {
  let now = KST(start);
  const dir = mkdtempSync(path.join(tmpdir(), "otto-today-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules: MODULES,
    now: () => now,
    log: () => {},
  });
  const c = core;
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await c.web.request(`/api${url}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as any };
  };
  c.ctx.services.get("briefings")!.setEvents(async () => [{ start: "10:00", end: "11:00", title: "팀 회의" }]);
  return { core: c, call, today: c.ctx.services.get("today")!, set: (s: string) => void (now = KST(s)), advance: (ms: number) => void (now += ms) };
}

describe("GET /api/today", () => {
  it("한 장: 띠(아침)·사다리(연·월·주 + 오늘 할 일 + 후보 수)·보고판·일정, 칸 차례 그대로", async () => {
    const t = await make("2026-12-08T09:00:00");
    t.today.setEvents(async () => EVENTS);
    expect((await t.call("POST", "/plan/goals", { text: "운동 4번", level: "week" })).status).toBe(201);
    t.core.ctx.services.get("todos")!.create({ title: "장보기" });
    t.core.ctx.services.get("candidates")!.add({ kind: "todo", text: "가짜 후보" }, "me");
    const r = await t.call("GET", "/today");
    expect(r.status).toBe(200);
    const v = r.body as TodayView;
    expect(Object.keys(v)).toEqual(["now", "date", "weekday", "strip", "ladder", "board", "events", "g2", "errors"]);
    // 안경이 안 붙었으면 연결 안 됨(들은 것 탭 「지금 듣는 중」 링크가 읽는 칸)
    expect(v.g2).toEqual({ state: "off", battery: null, talksToday: 0 });
    expect(v.strip!.kind).toBe("morning");
    expect(v.ladder!.levels.map((l) => [l.level, l.count])).toEqual([
      ["year", 0],
      ["month", 0],
      ["week", 1],
    ]);
    expect(v.ladder!.todos.map((x) => x.title)).toEqual(["장보기"]);
    expect(v.ladder!.candidates).toBe(1);
    expect(v.board).toEqual({ projects: [], others: null });
    expect(v.events!.map((e) => e.title)).toEqual(["팀 회의", "치과"]);
    expect(v.errors).toEqual({});
  });

  it("저녁 정리 시각 뒤면 띠가 저녁 정리이고 남은 후보가 지금 값으로 실린다", async () => {
    const t = await make("2026-12-08T21:45:00");
    t.today.setEvents(async () => EVENTS);
    t.core.ctx.services.get("candidates")!.add({ kind: "todo", text: "가짜 후보" }, "me");
    const v = (await t.call("GET", "/today")).body as TodayView;
    expect(v.strip!.kind).toBe("evening");
    expect(v.strip!.candidates.count).toBe(1);
    expect(v.strip!.candidates.items.map((c) => c.text)).toEqual(["가짜 후보"]);
  });

  it("아침 제안을 누른 직후 GET /api/today 의 그 제안 todoId 가 채워져 있다(받아 둔 띠가 덮지 않음)", async () => {
    const t = await make("2026-12-08T09:00:00");
    t.today.setEvents(async () => EVENTS);
    expect((await t.call("POST", "/plan/goals", { text: "운동 4번", level: "week" })).status).toBe(201); // 규칙 제안의 재료
    const before = (await t.call("GET", "/today")).body as TodayView;
    const s = before.strip!.suggestions[0];
    expect(s).toBeDefined();
    expect(s!.todoId).toBeNull();
    const r = await t.call("POST", `/briefings/${before.strip!.id}/suggestions/${s!.key}/accept`);
    expect(r.status).toBe(200);
    t.advance(1000);
    const after = (await t.call("GET", "/today")).body as TodayView;
    expect(after.strip!.suggestions.find((x) => x.key === s!.key)!.todoId).toBe(r.body.todo.id);
    expect(after.ladder!.todos.map((x) => x.id)).toContain(r.body.todo.id);
  });

  it("Google 이 느려도 /api/today 는 받아 둔 값을 바로 준다", async () => {
    const t = await make("2026-12-08T09:00:00");
    let slow = false;
    let calls = 0;
    t.today.setEvents(async () => {
      calls++;
      if (slow) await new Promise(() => {}); // 끝나지 않는 Google
      return EVENTS;
    });
    expect(((await t.call("GET", "/today")).body as TodayView).events).toHaveLength(2);
    slow = true;
    t.advance(6 * 60_000); // 일정 받아 둔 값 5분이 지남
    const t0 = performance.now();
    const r = await t.call("GET", "/today");
    const took = performance.now() - t0;
    expect(r.status).toBe(200);
    expect((r.body as TodayView).events!.map((e) => e.title)).toEqual(["팀 회의", "치과"]);
    expect((r.body as TodayView).errors.events).toBeUndefined();
    expect(took).toBeLessThan(1000); // 시간 제한(3초)을 기다리지 않음
    expect(calls).toBe(2); // 뒤에서 새로 받는 중
  });

  it("기록 캘린더(rec_calendar)에 적은 오늘 줄·매주 반복 줄이 출처 record 로 나온다 — Google 이 연결 안 됐어도(G1-2)", async () => {
    const t = await make("2026-12-08T09:00:00");
    t.today.setEvents(async () => {
      throw new Error("Google 연결 없음");
    });
    expect((await t.call("POST", "/records/calendar", { fields: { title: "가짜 치과", date: "2026-12-08", startTime: "15:00", endTime: "16:00" } })).status).toBe(201);
    expect((await t.call("POST", "/records/calendar", { fields: { title: "주간 모임", date: "2026-11-24", startTime: "19:00", repeat: "weekly" } })).status).toBe(201);
    expect((await t.call("POST", "/records/calendar", { fields: { title: "내일 일", date: "2026-12-09" } })).status).toBe(201);
    const r = await t.call("GET", "/today");
    expect(r.status).toBe(200);
    const v = r.body as TodayView;
    expect(v.events!.map((e) => [e.title, e.source])).toEqual([
      ["가짜 치과", "record"],
      ["주간 모임", "record"],
    ]);
    expect(v.events![1]).toMatchObject({ start: "2026-12-08T19:00:00+09:00", recordId: expect.any(Number) });
    expect(v.errors.events).toBe("Google 연결 없음");

    // Google 이 붙으면 한데 시작 순, 출처가 갈린다
    t.today.setEvents(async () => EVENTS);
    const both = (await t.call("GET", "/today")).body as TodayView;
    expect(both.events!.map((e) => [e.title, e.source])).toEqual([
      ["팀 회의", "google"],
      ["치과", "google"],
      ["가짜 치과", "record"],
      ["주간 모임", "record"],
    ]);
    expect(both.errors.events).toBeUndefined();
  });

  it("Google 이 없으면 일정만 null + 까닭, 늘 200", async () => {
    const t = await make("2026-12-08T09:00:00");
    t.today.setEvents(async () => {
      throw new Error("Google 연결 없음");
    });
    const r = await t.call("GET", "/today");
    expect(r.status).toBe(200);
    expect(r.body.events).toBeNull();
    expect(r.body.errors.events).toBe("Google 연결 없음");
    expect(r.body.ladder).not.toBeNull();
  });
});
