// 기록 캘린더 일정이 안경 HUD 다음 일정·「오토야」 답의 일정 줄에도 든다(H1-2). 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CalItem } from "../calendar-pick.ts";
import { buildCore, type Core, type Services } from "../core.ts";
import { HudService, calendarEventsUntil, pickNextEvent } from "../g2/hud.ts";
import { hudEventsSource } from "../g2/hud-events.ts";
import { eventLines } from "./g2.ts";
import { MODULES } from "./index.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
const DAY = "2026-12-08"; // 화요일
const NOW = KST(`${DAY}T10:00:00`);
let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

type GoogleFn = (a: string, b: string, max: number) => Promise<CalItem[]>;
const boom: GoogleFn = async () => {
  throw new Error("연결 끊김");
};

async function make() {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-rechud-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules: MODULES,
    now: () => NOW,
    pushSender: async () => {},
    log: () => {},
  });
  const c = core;
  const records = c.ctx.services.get("records")!;
  const add = (row: Record<string, unknown>) => records.create("calendar", row as never).id;
  /** Google 만 가짜로 바꾼 서비스 모음(null = 연결 없음) */
  const withGoogle = (g: GoogleFn | null): Services =>
    ({ get: (k: string) => (k === "google" ? (g ? { events: g } : undefined) : c.ctx.services.get(k as never)) }) as unknown as Services;
  const hudOf = (services: Services) =>
    new HudService({ place: { lat: 0, lon: 0, name: "가짜" }, events: hudEventsSource(services), approvals: () => 0, fetch: (async () => new Response("{}", { status: 500 })) as typeof fetch, log: () => {} });
  const hudWith = async (services: Services) => {
    const hud = hudOf(services);
    const r = await hud.refresh(NOW);
    return { next: r.next, items: hud.calendar(NOW)?.items ?? [], hud };
  };
  return { add, withGoogle, hudWith };
}

const titles = (items: CalItem[]) => items.map((i) => i.summary);

describe("안경 HUD 다음 일정 — 기록 캘린더 일정도(H1-2)", () => {
  it("Google 미연결 + 오늘 뒤 시각의 기록 일정 → HUD 일정에 있고 다음 일정으로 골라진다", async () => {
    const t = await make();
    t.add({ title: "가짜 치과", date: DAY, startTime: "15:00", endTime: "16:00" });
    const r = await t.hudWith(t.withGoogle(null));
    expect(titles(r.items)).toEqual(["가짜 치과"]);
    expect(r.next).not.toBeNull();
    expect(r.next).toEqual(pickNextEvent(r.items, NOW));
    expect(JSON.stringify(r.next)).toContain("가짜 치과");
  });

  it("Google 일정 + 기록 일정 → 둘 다, 시작 순", async () => {
    const t = await make();
    t.add({ title: "가짜 치과", date: DAY, startTime: "15:00" });
    const g: GoogleFn = async () => [
      { id: "g1", summary: "아침 회의", start: { dateTime: `${DAY}T11:00:00+09:00` } },
      { id: "g2", summary: "저녁 약속", start: { dateTime: `${DAY}T19:00:00+09:00` } },
    ];
    const r = await t.hudWith(t.withGoogle(g));
    expect(titles(r.items)).toEqual(["아침 회의", "가짜 치과", "저녁 약속"]);
  });

  it("Google 이 던져도 기록 일정은 남는다", async () => {
    const t = await make();
    t.add({ title: "가짜 치과", date: DAY, startTime: "15:00" });
    const r = await t.hudWith(t.withGoogle(boom));
    expect(titles(r.items)).toEqual(["가짜 치과"]);
  });

  it("Google 이 던지고 기록도 없으면 받기 실패로 둔다(일정 확인 힌트를 띄우지 않음)", async () => {
    const t = await make();
    const r = await t.hudWith(t.withGoogle(boom));
    expect(r.hud.calendar(NOW)).toBeNull();
  });

  it("매주 반복 기록 일정이 받는 창(SCHEDULE_DAYS+1일)에서 알맞은 번으로 펼쳐진다", async () => {
    const t = await make();
    t.add({ title: "주간 모임", date: "2026-11-24", startTime: "19:00", repeat: "weekly" }); // 화요일마다
    const r = await t.hudWith(t.withGoogle(null));
    const starts = r.items.map((i) => i.start?.dateTime!);
    expect(starts.slice(0, 3)).toEqual([`${DAY}T19:00:00+09:00`, "2026-12-15T19:00:00+09:00", "2026-12-22T19:00:00+09:00"]);
    expect(starts.every((s) => Date.parse(s) < calendarEventsUntil(NOW))).toBe(true);
    expect(starts.length).toBe(9); // 12-08 ~ 02-02(02-09 은 창 밖)
    expect(new Set(r.items.map((i) => i.id)).size).toBe(starts.length);
  });

  it("여러 날 시각 일정은 한 번만", async () => {
    const t = await make();
    t.add({ title: "가짜 워크숍", date: DAY, startTime: "20:00", endDate: "2026-12-10", endTime: "12:00" });
    const r = await t.hudWith(t.withGoogle(null));
    expect(titles(r.items)).toEqual(["가짜 워크숍"]);
  });

  it("안경 「오토야 오늘 일정 알려 줘」 답 재료(eventLines)에 기록 일정 줄이 든다", async () => {
    const t = await make();
    t.add({ title: "가짜 치과", date: DAY, startTime: "15:00" });
    t.add({ title: "먼 일", date: "2026-12-20", startTime: "15:00" });
    const r = await t.hudWith(t.withGoogle(null));
    expect(eventLines(r.items, NOW)).toEqual(["12-08 15:00 가짜 치과"]);
  });
});
