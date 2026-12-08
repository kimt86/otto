// 기록 캘린더 일정이 아침 브리핑·일정 전 준비에도 든다(G2-1). 실제 모듈 목록으로 core 를 만들고(시계 고정, OTTO_BACKGROUND=off)
// 합성 DB 에 기록 캘린더 일정을 넣어 본다. Google 은 연결 안 된 실제 커넥터(→ 읽기 실패) 또는 가짜 함수. 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { CalItem } from "../calendar-pick.ts";
import { buildCore, type Core } from "../core.ts";
import { recordCalItems, recordEventRows } from "../records/calendar-items.ts";
import { dayEventLines } from "./briefings.ts";
import { MODULES } from "./index.ts";
import { preEventSource } from "./reviews.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
const ISO = (s: string) => new Date(KST(s)).toISOString();
const DAY = "2026-12-08"; // 화요일
let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

async function make(start: string) {
  let now = KST(start);
  const dir = mkdtempSync(path.join(tmpdir(), "otto-reccal-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules: MODULES,
    now: () => now,
    pushSender: async () => {},
    log: () => {},
  });
  const c = core;
  const records = c.ctx.services.get("records")!;
  const add = (row: Record<string, unknown>) => records.create("calendar", row as never).id;
  const notes = (kind: string) => c.ctx.repo.db.prepare("SELECT * FROM notifications WHERE kind = ? ORDER BY id").all(kind) as Record<string, any>[];
  return {
    core: c,
    add,
    notes,
    briefings: c.ctx.services.get("briefings")!,
    pre: c.ctx.services.get("pre_event")!,
    /** 실제 기록 읽기(모듈과 같은 입구) */
    recordsOn: (d: string) => recordCalItems(recordEventRows(c.ctx.services, d), d),
    set: (s: string) => void (now = KST(s)),
  };
}

describe("아침 브리핑 — 기록 캘린더 일정도(G2-1)", () => {
  it("Google 미연결 + 오늘 기록 일정 하나 → 규칙 글에 그 일정, 「못 읽었어요」 없음", async () => {
    const t = await make(`${DAY}T07:00:00`);
    t.add({ title: "가짜 치과", date: DAY, startTime: "15:00", endTime: "16:00" });
    const m = await t.briefings.material("morning", DAY);
    expect(m.events).toEqual([{ start: "15:00", end: "16:00", title: "가짜 치과" }]);
    const body = t.briefings.rules(m).body;
    expect(body).toContain("일정 1개: 15:00 가짜 치과");
    expect(body).not.toContain("일정을 못 읽었어요");
  });

  it("Google 미연결 + 기록도 없으면 전처럼 「못 읽었어요」, Google 이 비어 있고 기록도 없으면 「일정이 없어요」", async () => {
    const t = await make(`${DAY}T07:00:00`);
    const m = await t.briefings.material("morning", DAY);
    expect(m.events).toBeNull();
    expect(t.briefings.rules(m).body).toContain("일정을 못 읽었어요.");
    t.briefings.setEvents((d) => dayEventLines(d, { google: async () => [], records: t.recordsOn }));
    const m2 = await t.briefings.material("morning", DAY);
    expect(m2.events).toEqual([]);
    expect(t.briefings.rules(m2).body).toContain("오늘 일정이 없어요.");
  });

  it("Google 일정과 기록 일정이 시작 순으로 합쳐진다(종일 먼저, 취소 뺌)", async () => {
    const t = await make(`${DAY}T07:00:00`);
    t.add({ title: "가짜 치과", date: DAY, startTime: "15:00" });
    t.add({ title: "가짜 출장", date: "2026-12-07", endDate: "2026-12-09" });
    const calls: string[][] = [];
    const google = async (a: string, b: string): Promise<CalItem[]> => {
      calls.push([a, b]);
      return [
        { id: "g1", summary: "아침 회의", start: { dateTime: `${DAY}T10:00:00+09:00` }, end: { dateTime: `${DAY}T11:00:00+09:00` } },
        { id: "g2", summary: "저녁 약속", start: { dateTime: `${DAY}T19:00:00+09:00` } },
        { id: "g3", summary: "취소된 것", status: "cancelled", start: { dateTime: `${DAY}T12:00:00+09:00` } },
      ];
    };
    t.briefings.setEvents((d) => dayEventLines(d, { google, records: t.recordsOn }));
    const m = await t.briefings.material("morning", DAY);
    expect(m.events!.map((e) => `${e.start ?? "종일"} ${e.title}`)).toEqual(["종일 가짜 출장", "10:00 아침 회의", "15:00 가짜 치과", "19:00 저녁 약속"]);
    expect(calls).toEqual([[ISO(`${DAY}T00:00:00`), ISO("2026-12-09T00:00:00")]]);
  });

  it("매주 반복 기록 일정이 오늘 번으로 펼쳐진다(다른 요일 반복은 빠짐)", async () => {
    const t = await make(`${DAY}T07:00:00`);
    t.add({ title: "주간 모임", date: "2026-11-24", startTime: "19:00", repeat: "weekly" }); // 화요일마다
    t.add({ title: "월요 모임", date: "2026-11-30", startTime: "09:00", repeat: "weekly" });
    const m = await t.briefings.material("morning", DAY);
    expect(m.events).toEqual([{ start: "19:00", end: null, title: "주간 모임" }]);
  });
});

describe("일정 전 준비 — 기록 캘린더 일정도(G2-1)", () => {
  it("10~30분 안의 시각 있는 기록 일정에 pre_event 가 정확히 한 번, 종일·지난·먼 일정은 아님", async () => {
    const t = await make(`${DAY}T14:40:00`);
    const id = t.add({ title: "가짜 상담", date: DAY, startTime: "15:00", endTime: "15:30" });
    t.add({ title: "종일 일", date: DAY });
    t.add({ title: "지난 일", date: DAY, startTime: "14:00" });
    t.add({ title: "먼 일", date: DAY, startTime: "17:00" });
    expect(await t.pre.tick()).toBe(1);
    expect(await t.pre.tick()).toBe(0);
    t.set(`${DAY}T14:45:00`);
    await t.pre.tick();
    const p = t.notes("pre_event");
    expect(p).toHaveLength(1);
    expect(p[0]!.ref).toBe(`event:record-${id}-${DAY}:${ISO(`${DAY}T15:00:00`)}`);
    expect(p[0]!.title).toBe("15:00 가짜 상담");
    expect(p[0]!.deliver_at).toBe(ISO(`${DAY}T14:50:00`));
  });

  it("매주 반복 기록 일정의 오늘 번이 예약된다", async () => {
    const t = await make(`${DAY}T18:40:00`);
    const id = t.add({ title: "주간 모임", date: "2026-11-24", startTime: "19:00", repeat: "weekly" });
    expect(await t.pre.tick()).toBe(1);
    const p = t.notes("pre_event");
    expect(p.map((n) => n.ref)).toEqual([`event:record-${id}-${DAY}:${ISO(`${DAY}T19:00:00`)}`]);
  });

  it("자정을 넘는 창도 펼치고, 여러 날 시각 일정은 한 번만, Google 이 실패해도 기록은 남는다", async () => {
    const rows = [
      { id: 1, title: "밤 일", date: "2026-12-09", startTime: "00:10" },
      { id: 2, title: "이틀 일", date: DAY, endDate: "2026-12-09", startTime: "23:55", endTime: "01:00" },
    ];
    const logs: string[] = [];
    const out = await preEventSource(ISO(`${DAY}T23:50:00`), ISO("2026-12-09T00:25:00"), 20, {
      google: async () => {
        throw new Error("Google 연결 없음");
      },
      // 모듈처럼 한국 날짜마다 펼침 — 두 날 다 「이틀 일」이 나오지만 같은 번(id·시작)
      records: () => [...recordCalItems(rows, DAY), ...recordCalItems(rows, "2026-12-09")],
      log: (m) => logs.push(m),
    });
    expect(out.map((e) => [e.id, e.title])).toEqual([
      [`record-2-${DAY}`, "이틀 일"],
      ["record-1-2026-12-09", "밤 일"],
    ]);
    expect(logs.some((l) => l.includes("Google 연결 없음"))).toBe(true);
  });

  it("Google 이 실패하고 기록도 없으면 오류를 그대로(전처럼 PreEventWatcher 가 로그), Google 일정과 함께면 시작 순", async () => {
    await expect(
      preEventSource(ISO(`${DAY}T14:00:00`), ISO(`${DAY}T14:35:00`), 20, {
        google: async () => {
          throw new Error("끊김");
        },
        records: () => [],
      }),
    ).rejects.toThrow("끊김");
    const out = await preEventSource(ISO(`${DAY}T14:00:00`), ISO(`${DAY}T14:35:00`), 20, {
      google: async () => [{ id: "g1", summary: "회의", start: { dateTime: `${DAY}T14:30:00+09:00` }, attendees: [{ email: "kim@example.test" }, { email: "me@example.test", self: true }] }],
      records: () => recordCalItems([{ id: 3, title: "통화", date: DAY, startTime: "14:20" }], DAY),
    });
    expect(out.map((e) => [e.id, e.attendees])).toEqual([
      [`record-3-${DAY}`, []],
      ["g1", ["kim@example.test"]],
    ]);
  });
});
