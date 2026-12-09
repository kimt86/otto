// 리듬 2 시험(U32): 실제 모듈 목록으로 core 를 만들고(시계 고정, OTTO_BACKGROUND=off) 스케줄러 tick 을 손으로 돌려
// 주 중반 점검·일정 전 준비(가짜 캘린더)·주/월 돌아보기(이어가기·줄이기·내려놓기·안 닿은 주 짚기·보관 권함)·알게 된 것 저장을 본다.
// 시험 자료는 모두 가짜(사람·프로젝트 이름·메일).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import type { EveningMaterial } from "../rhythm/briefing.ts";
import type { CalEvent } from "../rhythm/pre-event.ts";
import type { Review } from "../rhythm/review.ts";
import { MODULES } from "./index.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

async function make(start: string) {
  let now = KST(start);
  const dir = mkdtempSync(path.join(tmpdir(), "otto-review-"));
  const sent: Record<string, unknown>[] = [];
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules: MODULES,
    now: () => now,
    pushSender: async (_sub, payload) => void sent.push(JSON.parse(payload) as Record<string, unknown>),
    log: () => {},
  });
  const c = core;
  c.ctx.repo.upsertPushSubscription({ endpoint: "https://push.example.test/a", p256dh: "k", auth: "a", label: "가짜 폰" });
  const call = async (method: string, url: string, body?: unknown) => {
    const r = await c.web.request(`/api${url}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  };
  const pre = c.ctx.services.get("pre_event")!;
  pre.setEvents(null); // 기본: 캘린더 없음(시험마다 가짜를 끼움)
  const db = c.ctx.repo.db;
  const notes = (kind: string) => db.prepare("SELECT * FROM notifications WHERE kind = ? ORDER BY id").all(kind) as Record<string, any>[];
  return {
    core: c,
    call,
    sent,
    pre,
    db,
    notes,
    scheduler: c.ctx.services.get("rhythm")!.scheduler,
    set: (s: string) => void (now = KST(s)),
  };
}
type T = Awaited<ReturnType<typeof make>>;

const goal = async (t: T, body: Record<string, unknown>) => {
  const r = await t.call("POST", "/plan/goals", body);
  expect(r.status).toBe(201);
  return r.body.goal as { id: string; text: string };
};
const workout = async (t: T, date: string) => expect((await t.call("POST", "/records/workout", { date, kind: "run" })).status).toBe(201);

describe("주 중반 점검", () => {
  it("수요일 12:00 에 주 목표 '운동 4번' 이 0/4 면 midweek 알림 하나, 같은 주 두 번째는 없음", async () => {
    const t = await make("2026-12-09T12:00:00"); // 수요일
    await goal(t, { text: "운동 4번", level: "week" });
    await t.scheduler.tick();
    const m = t.notes("midweek");
    expect(m).toHaveLength(1);
    expect(m[0]!.title).toBe("주 중반 점검");
    expect(m[0]!.body).toContain("「운동 4번」 0/4");
    expect(m[0]!.delivered_at).not.toBeNull();
    // 같은 날 다시 돌아도, 정한 시각을 바꿔 그 주에 다시 불러도 하나
    await t.scheduler.tick();
    t.core.ctx.repo.setKv("rhythm.fired.midweek", "");
    t.set("2026-12-09T12:05:00");
    await t.scheduler.tick();
    await t.scheduler.fire("midweek", "2026-12-09");
    expect(t.notes("midweek")).toHaveLength(1);
    expect(t.core.ctx.services.get("midweek")!.draft("2026-12-09")).toBeNull();
  });

  it("2/4 면 알림이 없다", async () => {
    const t = await make("2026-12-09T12:00:00");
    await goal(t, { text: "운동 4번", level: "week" });
    await workout(t, "2026-12-07");
    await workout(t, "2026-12-08");
    await t.scheduler.tick();
    expect(t.notes("midweek")).toHaveLength(0);
    expect(t.core.ctx.services.get("midweek")!.late("2026-12-09")).toEqual([]);
  });

  it("수요일이 아니면 스케줄러가 부르지 않는다, 하루 권유 상한을 넘으면 저녁 정리로 미뤄진다", async () => {
    const t = await make("2026-12-08T12:00:00"); // 화요일
    await goal(t, { text: "운동 4번", level: "week" });
    await t.scheduler.tick();
    expect(t.notes("midweek")).toHaveLength(0);
    t.set("2026-12-09T12:00:00");
    for (let i = 0; i < 3; i++) await t.core.ctx.notify.notify({ kind: "suggest", title: `권유 ${i}` });
    await t.scheduler.tick();
    const m = t.notes("midweek");
    expect(m).toHaveLength(1);
    expect(m[0]!.capped).toBe(1);
    expect(m[0]!.deferred_to).toBe("2026-12-09");
  });
});

describe("일정 전 준비", () => {
  /** 가짜 캘린더: 받은 구간에 시작하는 일정 */
  function calendar(items: CalEvent[]) {
    const calls: [string, string][] = [];
    return {
      calls,
      events: async (from: string, to: string) => (calls.push([from, to]), items.filter((e) => e.start >= Date.parse(from) && e.start < Date.parse(to))),
    };
  }
  const meeting = (id: string, day: string, title = "주간 제품 회의", attendees = ["kim@example.test"]): CalEvent => ({
    id,
    title,
    start: KST(`${day}T14:00:00`),
    end: KST(`${day}T15:00:00`),
    attendees,
  });
  const summary = (t: T, g: number, startedAt: string, text: string, projectId: string | null = null) =>
    t.db
      .prepare(
        "INSERT INTO listen_talk_summaries (first_conversation_id, last_conversation_id, started_at, ended_at, summary, model, created_at, updated_at, project_id) VALUES (?, ?, ?, ?, ?, 'fake', ?, ?, ?)",
      )
      .run(g, g, new Date(KST(startedAt)).toISOString(), new Date(KST(startedAt) + 45 * 60_000).toISOString(), text, new Date(KST(startedAt)).toISOString(), new Date(KST(startedAt)).toISOString(), projectId);

  it("14:00 일정이면 13:50 에 pre_event 하나가 예약되고 같은 제목 지난 회의록 요약 줄과 프로젝트 상황이 붙는다", async () => {
    const t = await make("2026-12-09T13:50:00");
    t.db
      .prepare("INSERT INTO projects (id, name, kind, summary, created_by, created_at, last_active_at) VALUES ('p-fake', '가짜 앱', 'manual', '베타 준비 중', 'user', ?, ?)")
      .run(new Date(KST("2026-12-01T09:00:00")).toISOString(), new Date(KST("2026-12-08T09:00:00")).toISOString());
    summary(t, 101, "2026-12-02T14:05:00", "## 출시 일정을 1월로 미루기로 함\n- 디자인 다시 보기", "p-fake");
    summary(t, 90, "2026-11-20T10:00:00", "## 다른 이야기");
    const cal = calendar([meeting("past-1", "2026-12-02"), meeting("today-1", "2026-12-09")]);
    t.pre.setEvents(cal.events);
    await t.scheduler.tick();
    const p = t.notes("pre_event");
    expect(p).toHaveLength(1);
    expect(p[0]!.ref).toBe(`event:today-1:${new Date(KST("2026-12-09T14:00:00")).toISOString()}`);
    expect(p[0]!.deliver_at).toBe(new Date(KST("2026-12-09T13:50:00")).toISOString());
    expect(p[0]!.delivered_at).not.toBeNull();
    expect(p[0]!.title).toBe("14:00 주간 제품 회의");
    expect(p[0]!.body).toContain("지난 회의록(12/2): 출시 일정을 1월로 미루기로 함");
    expect(p[0]!.body).toContain("가짜 앱: 베타 준비 중");
    expect(t.sent.some((s) => s.title === "14:00 주간 제품 회의")).toBe(true);
    // 다시 돌아도 하나
    await t.scheduler.tick();
    t.set("2026-12-09T13:55:00");
    await t.scheduler.tick();
    expect(t.notes("pre_event")).toHaveLength(1);
  });

  it("미리 본 일정은 10분 전까지 기다렸다가(held) 보낸다, 캘린더는 5분에 한 번만 읽는다", async () => {
    const t = await make("2026-12-09T13:35:00");
    const cal = calendar([meeting("today-1", "2026-12-09", "고객 통화", [])]);
    t.pre.setEvents(cal.events);
    await t.scheduler.tick();
    let p = t.notes("pre_event");
    expect(p).toHaveLength(1);
    expect(p[0]!.delivered_at).toBeNull();
    expect(p[0]!.deliver_at).toBe(new Date(KST("2026-12-09T13:50:00")).toISOString());
    expect(p[0]!.body).toBe("14:00에 시작해요.");
    t.set("2026-12-09T13:36:00");
    await t.scheduler.tick();
    // 다가오는 일정 읽기는 한 번(+ 지난 회의 찾기 한 번)
    expect(cal.calls.filter(([from]) => from === new Date(KST("2026-12-09T13:35:00")).toISOString())).toHaveLength(1);
    t.set("2026-12-09T13:50:00");
    await t.scheduler.tick();
    p = t.notes("pre_event");
    expect(p).toHaveLength(1);
    expect(p[0]!.delivered_at).toBe(new Date(KST("2026-12-09T13:50:00")).toISOString());
  });

  it("참석자가 겹치는 지난 회의도 찾고, 일정이 멀면 아직 예약하지 않는다", async () => {
    const t = await make("2026-12-09T12:00:00");
    summary(t, 7, "2026-12-03T14:10:00", "가격표 초안 확인");
    const cal = calendar([meeting("past-2", "2026-12-03", "다른 제목 회의", ["lee@example.test"]), meeting("today-2", "2026-12-09", "후속 미팅", ["LEE@example.test"])]);
    t.pre.setEvents(cal.events);
    await t.scheduler.tick();
    expect(t.notes("pre_event")).toHaveLength(0);
    t.pre.setEvents(cal.events);
    t.set("2026-12-09T13:50:00");
    await t.scheduler.tick();
    const p = t.notes("pre_event");
    expect(p).toHaveLength(1);
    expect(p[0]!.body).toContain("지난 회의록(12/3): 가격표 초안 확인");
  });
});

describe("주 돌아보기", () => {
  const SUNDAY = "2026-12-13T20:00:00";
  const open = async (t: T, level = "week") => {
    const r = await t.call("GET", `/plan/reviews?level=${level}`);
    expect(r.status).toBe(200);
    return r.body.review as Review;
  };
  const nextWeek = async (t: T) => (await t.call("GET", "/plan/goals?level=week&date=2026-12-14")).body.goals as Record<string, any>[];

  it("초안에 못 이룬 목표마다 권하는 선택이 있고, '이어가기' 는 다음 주에 같은 문장 목표를 carried 출처로 만든다", async () => {
    const t = await make(SUNDAY);
    const g = await goal(t, { text: "운동 4번", level: "week", date: "2026-12-07" });
    const check = await goal(t, { text: "영어 공부 꾸준히", level: "week", date: "2026-12-07", measure: { source: "check" } });
    await workout(t, "2026-12-08");
    await workout(t, "2026-12-10");
    await workout(t, "2026-12-12");
    const r = await open(t);
    expect(r.level).toBe("week");
    expect(r.periodStart).toBe("2026-12-07");
    const byId = new Map(r.draft.missed.map((m) => [m.id, m]));
    expect(byId.get(g.id)).toMatchObject({ progress: "3/4", recommend: "carry", choices: ["carry", "shrink", "drop"] });
    expect(byId.get(check.id)).toMatchObject({ recommend: "carry", choices: ["carry", "drop"], measurable: false });
    expect(r.draft.body).toContain("「운동 4번」 3/4 → 이어가기");
    const d = await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "carry" });
    expect(d.status).toBe(200);
    expect(d.body.goal.status).toBe("carried");
    expect(d.body.next).toMatchObject({ text: "운동 4번", level: "week", periodStart: "2026-12-14", source: "carried", fromId: g.id, status: "active" });
    expect(d.body.next.measure).toMatchObject({ source: "workout", target: 4 });
    expect((await nextWeek(t)).map((x) => [x.text, x.source])).toEqual([["운동 4번", "carried"]]);
    // 같은 것을 다시 고르면 그대로, 다른 것은 conflict
    expect((await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "carry" })).body.next.id).toBe(d.body.next.id);
    expect((await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "drop" })).status).toBe(409);
    expect(await nextWeek(t)).toHaveLength(1);
    // 고른 것은 초안에 남는다
    const again = await open(t);
    expect(again.draft.missed.find((m) => m.id === g.id)?.decided?.choice).toBe("carry");
  });

  it("F3-1 합 목표 글: 거리(km)·시간 합에 단위가 붙는다", async () => {
    const t = await make(SUNDAY);
    const run = await goal(t, { text: "이번 주 러닝 20km", level: "week", date: "2026-12-07" });
    const hours = await goal(t, { text: "이번 주 운동 4시간", level: "week", date: "2026-12-07" });
    expect((await t.call("POST", "/records/workout", { date: "2026-12-08", kind: "run", distanceM: 7600, durationS: 5400 })).status).toBe(201);
    const r = await open(t);
    expect(r.draft.missed.find((x) => x.id === run.id)).toMatchObject({ unit: "km", why: expect.stringContaining("20km는 버거웠어요. 15km로 줄여 이어가요.") });
    expect(r.draft.missed.find((x) => x.id === hours.id)).toMatchObject({ unit: "시간", why: expect.stringContaining("4시간은 버거웠어요. 3시간으로 줄여 이어가요.") });
    // learnings 는 못 이룬 목표 중 첫 것만 「그쳤어요」 줄로 쓰고, 같은 ms 에 만든 두 목표의 순서는 id 로 정해져 고정되지 않는다 — 목표 하나짜리 시험에서 본다.
  });

  it("F3-1 거리 합 목표 돌아보기 글에 「km」 단위", async () => {
    const t = await make(SUNDAY);
    await goal(t, { text: "이번 주 러닝 20km", level: "week", date: "2026-12-07" });
    expect((await t.call("POST", "/records/workout", { date: "2026-12-08", kind: "run", distanceM: 7600, durationS: 5400 })).status).toBe(201);
    const r = await open(t);
    expect(r.draft.learnings.map((l) => l.text).join("\n")).toContain("「이번 주 러닝 20km」는 이번 주 7.6km에 그쳤어요 — 지금 속도는 7.6km 안팎이에요.");
    expect(r.draft.learnings.map((l) => l.text).join("\n")).not.toContain("20km」은");
  });

  it("F3-1 시간 합 목표 돌아보기 글에 「시간」 단위", async () => {
    const t = await make(SUNDAY);
    await goal(t, { text: "이번 주 운동 4시간", level: "week", date: "2026-12-07" });
    expect((await t.call("POST", "/records/workout", { date: "2026-12-08", kind: "run", durationS: 5400 })).status).toBe(201);
    const r = await open(t);
    expect(r.draft.learnings.map((l) => l.text).join("\n")).toContain("1.5시간에 그쳤어요 — 지금 속도는 1.5시간 안팎이에요.");
  });

  it("G1-6 운동 횟수 목표 돌아보기 글: 세는 말과 받침에 맞는 조사", async () => {
    const t = await make(SUNDAY);
    const g = await goal(t, { text: "이번 주 운동 4번", level: "week", date: "2026-12-07" });
    await workout(t, "2026-12-08");
    const r = await open(t);
    const m = r.draft.missed.find((x) => x.id === g.id)!;
    expect(m.why).toContain("4번은 버거웠어요. 3번으로 줄여 이어가요.");
    expect(m.why).not.toMatch(/4은|3로/);
    const text = r.draft.learnings.map((l) => l.text).join("\n");
    expect(text).toContain("「이번 주 운동 4번」은 이번 주 1번에 그쳤어요 — 지금 속도는 1번 안팎이에요.");
    expect(text).not.toContain("1에 그쳤");
  });

  it("G1-6 받침 없이 끝나는 목표 문장(「…하기」) 뒤는 「는」", async () => {
    const t = await make(SUNDAY);
    await goal(t, { text: "이번 주 운동 4번 하기", level: "week", date: "2026-12-07" });
    await workout(t, "2026-12-08");
    const r = await open(t);
    const text = r.draft.learnings.map((l) => l.text).join("\n");
    expect(text).toContain("「이번 주 운동 4번 하기」는 이번 주 1번에 그쳤어요");
    expect(text).not.toContain("하기」은");
  });

  it("'줄이기' 는 goals 상태 shrunk + 다음 주에 줄인 목표값(4→3)으로 생긴다", async () => {
    const t = await make(SUNDAY);
    const g = await goal(t, { text: "운동 4번", level: "week", date: "2026-12-07" });
    await workout(t, "2026-12-08");
    const r = await open(t);
    const m = r.draft.missed.find((x) => x.id === g.id)!;
    expect(m).toMatchObject({ progress: "1/4", recommend: "shrink", shrinkTo: 3 });
    expect(r.draft.next).toContainEqual({ fromId: g.id, text: "운동 3번", choice: "shrink", target: 3 });
    expect((await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "shrink", target: 4 })).status).toBe(400);
    const d = await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "shrink" });
    expect(d.status).toBe(200);
    expect((await t.call("GET", `/plan/goals/${g.id}`)).body.goal.status).toBe("shrunk");
    const next = await nextWeek(t);
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ text: "운동 3번", source: "shrunk", fromId: g.id });
    expect(next[0]!.measure.target).toBe(3);
    expect(next[0]!.progress.text).toBe("0/3");
  });

  it("'내려놓기' 는 dropped 이고 다음 주 목표를 만들지 않는다", async () => {
    const t = await make(SUNDAY);
    const g = await goal(t, { text: "운동 4번", level: "week", date: "2026-12-07" });
    const r = await open(t);
    const d = await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "drop" });
    expect(d.status).toBe(200);
    expect(d.body.next).toBeNull();
    expect((await t.call("GET", `/plan/goals/${g.id}`)).body.goal.status).toBe("dropped");
    expect(await nextWeek(t)).toEqual([]);
  });

  it("그 주 완료 할 일·기록이 어느 위 목표에도 안 닿았으면 초안에 짚기 줄이 든다, 닿았으면 없다", async () => {
    const t = await make(SUNDAY);
    await goal(t, { text: "이번 달 책 2권", level: "month", date: "2026-12-01" });
    const todos = t.core.ctx.services.get("todos")!;
    t.set("2026-12-09T10:00:00");
    todos.complete(todos.create({ title: "장보기" }).todo.id);
    await workout(t, "2026-12-10");
    t.set(SUNDAY);
    let r = await open(t);
    expect(r.draft.untouched).toMatchObject({ flagged: true, todos: 1, records: 1, touched: 0, upperGoals: 1 });
    expect(r.draft.untouched.line).toBe("이번 주 끝낸 할 일 1개·기록 1개가 어느 위 목표(이번 달·올해)에도 닿지 않았어요.");
    expect(r.draft.body).toContain("어느 위 목표(이번 달·올해)에도 닿지 않았어요");
    // 이번 달 운동 목표가 생기면 운동 기록이 닿는다
    await goal(t, { text: "이번 달 운동 12번", level: "month", date: "2026-12-01" });
    r = await open(t);
    expect(r.draft.untouched.flagged).toBe(false);
    expect(r.draft.untouched.line).toBeNull();
  });

  it("주 목표가 위 목표에 묶여 있으면 그 목표에 묶인 할 일은 닿은 것으로 센다", async () => {
    const t = await make(SUNDAY);
    const month = await goal(t, { text: "건강 챙기기", level: "month", date: "2026-12-01", measure: { source: "check" } });
    const week = await goal(t, { text: "스트레칭 습관", level: "week", date: "2026-12-07", measure: { source: "check" }, parentId: month.id });
    const todos = t.core.ctx.services.get("todos")!;
    t.set("2026-12-11T09:00:00");
    todos.complete(todos.create({ title: "아침 스트레칭", goalId: week.id }).todo.id);
    t.set(SUNDAY);
    const r = await open(t);
    expect(r.draft.untouched).toMatchObject({ flagged: false, todos: 1, touched: 1 });
  });

  it("'알게 된 것' 하나를 확인하면 memory_facts 에 한 줄(두 번 눌러도 하나), 끝내면 이룬 목표는 done", async () => {
    const t = await make(SUNDAY);
    const done = await goal(t, { text: "운동 1번", level: "week", date: "2026-12-07" });
    await goal(t, { text: "일기 5편", level: "week", date: "2026-12-07" });
    await workout(t, "2026-12-08");
    const r = await open(t);
    expect(r.draft.learnings.length).toBeGreaterThanOrEqual(1);
    expect(r.draft.learnings.length).toBeLessThanOrEqual(2);
    expect(r.draft.done.goals.map((g) => g.id)).toEqual([done.id]);
    const l = r.draft.learnings[0]!;
    const facts = () => (t.db.prepare("SELECT COUNT(*) AS n FROM memory_facts").get() as { n: number }).n;
    const before = facts();
    const s = await t.call("POST", `/plan/reviews/${r.id}/learnings/${l.key}/save`);
    expect(s.status).toBe(200);
    expect(s.body.created).toBe(true);
    expect(facts()).toBe(before + 1);
    const row = t.db.prepare("SELECT text, source_type, source_id, created_by FROM memory_facts WHERE id = ?").get(s.body.factId) as Record<string, string>;
    expect(row).toEqual({ text: l.text, source_type: "plan_review", source_id: `${r.id}:${l.key}`, created_by: "me" });
    expect((await t.call("POST", `/plan/reviews/${r.id}/learnings/${l.key}/save`)).body.created).toBe(false);
    expect(facts()).toBe(before + 1);
    expect((await open(t)).draft.learnings.find((x) => x.key === l.key)?.factId).toBe(s.body.factId);
    // 끝내기
    const f = await t.call("POST", `/plan/reviews/${r.id}/finish`, { note: "다음 주는 아침에 몰아서" });
    expect(f.body.review).toMatchObject({ status: "done", note: "다음 주는 아침에 몰아서" });
    expect((await t.call("GET", `/plan/goals/${done.id}`)).body.goal.status).toBe("done");
    // 끝낸 돌아보기는 다시 열어도 초안을 바꾸지 않는다
    expect((await open(t)).status).toBe("done");
  });

  it("일요일 저녁 정리 재료의 돌아보기 자리에 주 돌아보기 요약이 든다", async () => {
    const t = await make(SUNDAY);
    await goal(t, { text: "운동 4번", level: "week", date: "2026-12-07" });
    const b = await t.core.ctx.services.get("briefings")!.preview("evening", "2026-12-13");
    const m = b.material as EveningMaterial;
    expect(m.review).toMatchObject({ slot: true, week: true, month: false });
    expect(m.review.draft).toMatchObject({ week: { level: "week", periodStart: "2026-12-07", missed: 1, url: "/#/plan/review/week/2026-12-07" } });
  });
});

describe("월 돌아보기", () => {
  it("31일 조용한 프로젝트가 보관 권함으로 들고, 10일 조용한 것·보관한 것은 안 든다", async () => {
    const t = await make("2026-12-31T20:00:00");
    const ins = t.db.prepare("INSERT INTO projects (id, name, kind, created_by, created_at, last_active_at, archived_at) VALUES (?, ?, 'manual', 'user', ?, ?, ?)");
    const ago = (d: number) => new Date(KST("2026-12-31T20:00:00") - d * 86_400_000).toISOString();
    ins.run("p-old", "오래된 실험", ago(60), ago(31), null);
    ins.run("p-new", "요즘 하는 것", ago(60), ago(10), null);
    ins.run("p-arc", "보관한 것", ago(90), ago(80), ago(40));
    const r = (await t.call("GET", "/plan/reviews?level=month")).body.review as Review;
    expect(r.periodStart).toBe("2026-12-01");
    expect(r.draft.archive).toEqual([{ projectId: "p-old", name: "오래된 실험", quietDays: 31, lastActiveAt: ago(31) }]);
    expect(r.draft.body).toContain("오래된 실험(31일 조용) — 보관할까요?");
    // 주 돌아보기에는 보관 권함이 없다
    expect(((await t.call("GET", "/plan/reviews?level=week")).body.review as Review).draft.archive).toEqual([]);
  });

  it("못 이룬 월 목표를 이어가면 다음 달에 생기고, 틀린 값은 400·없는 것은 404", async () => {
    const t = await make("2026-12-31T20:00:00");
    const g = await goal(t, { text: "이번 달 일기 20편", level: "month", date: "2026-12-01" });
    const r = (await t.call("GET", "/plan/reviews?level=month")).body.review as Review;
    expect((await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "maybe" })).status).toBe(400);
    expect((await t.call("POST", `/plan/reviews/${r.id}/goals/nope`, { choice: "carry" })).status).toBe(404);
    expect((await t.call("GET", "/plan/reviews?level=year")).status).toBe(400);
    expect((await t.call("GET", "/plan/reviews/999")).status).toBe(404);
    const d = await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "carry" });
    expect(d.body.next).toMatchObject({ level: "month", periodStart: "2027-01-01", text: "이번 달 일기 20편", source: "carried" });
  });
});

describe("G3-1 중간 보기·놓친 지난 기간", () => {
  const TUESDAY = "2026-12-08T10:00:00";

  it("주 중(화요일) 초안은 early — 못 한 것은 남은 날만, 줄이기·내려놓기 권함과 「그쳤어요」·「이뤘어요」 알게 된 것이 없다", async () => {
    const t = await make(TUESDAY);
    const g = await goal(t, { text: "이번 주 책 5번 읽기", level: "week", date: "2026-12-07" });
    await goal(t, { text: "운동 1번", level: "week", date: "2026-12-07" });
    await goal(t, { text: "운동 4번", level: "week", date: "2026-12-07" });
    await workout(t, "2026-12-07");
    const r = (await t.call("GET", "/plan/reviews?level=week")).body.review as Review;
    expect(r.periodStart).toBe("2026-12-07");
    expect(r).toMatchObject({ early: true, daysLeft: 5 });
    expect(r.draft).toMatchObject({ early: true, daysLeft: 5 });
    const m = r.draft.missed.find((x) => x.id === g.id)!;
    expect(m.why).toBe("0/5 — 아직 5일 남았어요.");
    for (const x of r.draft.missed) {
      expect(x.choices).toEqual([]);
      expect(x.why).not.toMatch(/버거웠|줄여|내려놓/);
    }
    expect(r.draft.next).toEqual([]);
    const all = [r.draft.body, ...r.draft.learnings.map((l) => l.text)].join("\n");
    expect(all).not.toMatch(/그쳤어요|이뤘어요|→ 줄이기|→ 내려놓기|→ 이어가기/);
    expect(r.draft.learnings).toEqual([]);
    expect(r.draft.body).toContain("중간 보기: 이번 주는 아직 5일 남았어요.");
  });

  it("주 중에는 고르기·알게 된 것 저장·끝내기가 409 이고 목표·돌아보기가 그대로다, 일요일이 되면 된다", async () => {
    const t = await make(TUESDAY);
    const g = await goal(t, { text: "운동 4번", level: "week", date: "2026-12-07" });
    const r = (await t.call("GET", "/plan/reviews?level=week")).body.review as Review;
    for (const choice of ["carry", "shrink", "drop"]) {
      const d = await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice });
      expect(d.status).toBe(409);
      expect(d.body.message).toContain("아직 5일 남았어요");
    }
    expect((await t.call("POST", `/plan/reviews/${r.id}/learnings/l0123abcd/save`)).status).toBe(409);
    const f = await t.call("POST", `/plan/reviews/${r.id}/finish`, { note: "x" });
    expect(f.status).toBe(409);
    expect(f.body.message).toMatch(/일요일.*끝낼 수 있어요/);
    expect((await t.call("GET", `/plan/goals/${g.id}`)).body.goal.status).toBe("active");
    expect((await t.call("GET", "/plan/goals?level=week&date=2026-12-14")).body.goals).toEqual([]);
    expect(((await t.call("GET", `/plan/reviews/${r.id}`)).body.review as Review).status).toBe("draft");
    // 마지막 날(일요일)이 되면 같은 돌아보기에서 고르기·끝내기가 된다
    t.set("2026-12-13T20:00:00");
    const sun = (await t.call("GET", "/plan/reviews?level=week")).body.review as Review;
    expect(sun).toMatchObject({ id: r.id, early: false, daysLeft: 0 });
    expect(sun.draft.missed[0]!.choices).toEqual(["carry", "shrink", "drop"]);
    expect((await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "drop" })).status).toBe(200);
    expect((await t.call("POST", `/plan/reviews/${r.id}/finish`, {})).status).toBe(200);
  });

  it("월 중에도 월 돌아보기는 early 이고 끝내기 409, 말일에는 200", async () => {
    const t = await make("2026-12-15T10:00:00");
    await goal(t, { text: "이번 달 일기 20편", level: "month", date: "2026-12-01" });
    const r = (await t.call("GET", "/plan/reviews?level=month")).body.review as Review;
    expect(r).toMatchObject({ early: true, daysLeft: 16 });
    const f = await t.call("POST", `/plan/reviews/${r.id}/finish`, {});
    expect(f.status).toBe(409);
    expect(f.body.message).toContain("이번 달은 아직 16일 남았어요 — 끝나는 날(말일)");
    t.set("2026-12-31T09:00:00");
    expect((await t.call("POST", `/plan/reviews/${r.id}/finish`, {})).status).toBe(200);
  });

  it("일요일을 넘긴 월요일에 GET /plan/reviews 가 안 끝낸 지난 주를 알리고, 그 주 돌아보기는 고르기·끝내기가 된다", async () => {
    const t = await make("2026-12-10T10:00:00");
    const g = await goal(t, { text: "운동 4번", level: "week", date: "2026-12-07" });
    await workout(t, "2026-12-08");
    t.set("2026-12-14T09:00:00"); // 월요일
    // 계획 지면용: 돌아보기 줄을 만들지 않고 안 끝낸 지난 주만 알린다
    const only = await t.call("GET", "/plan/reviews/pending");
    expect(only.status).toBe(200);
    expect((only.body.pending as { level: string; periodStart: string }[]).filter((p) => p.level === "week")).toEqual([{ level: "week", periodStart: "2026-12-07", periodEnd: "2026-12-13", url: "/#/plan/review/week/2026-12-07" }]);
    const now = await t.call("GET", "/plan/reviews?level=week");
    expect((now.body.review as Review).periodStart).toBe("2026-12-14");
    expect(now.body.pending).toEqual([{ level: "week", periodStart: "2026-12-07", periodEnd: "2026-12-13", url: "/#/plan/review/week/2026-12-07" }]);
    const last = await t.call("GET", "/plan/reviews?level=week&date=2026-12-07");
    const r = last.body.review as Review;
    expect(r).toMatchObject({ periodStart: "2026-12-07", early: false, daysLeft: 0 });
    // 지금 연 기간은 pending 에서 빠진다
    expect(last.body.pending).toEqual([]);
    expect(r.draft.missed[0]!.why).toContain("버거웠어요");
    const d = await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "shrink" });
    expect(d.status).toBe(200);
    expect(d.body.next).toMatchObject({ text: "운동 3번", periodStart: "2026-12-14", source: "shrunk" });
    expect((await t.call("POST", `/plan/reviews/${r.id}/finish`, {})).status).toBe(200);
    // 끝내면 더 알리지 않는다
    expect((await t.call("GET", "/plan/reviews?level=week")).body.pending).toEqual([]);
  });

  it("말일을 넘긴 1일에 안 끝낸 지난 달을 알리고 그 달은 끝낼 수 있다, 목표도 돌아보기도 없던 기간은 알리지 않는다", async () => {
    const t = await make("2027-01-01T09:00:00");
    expect((await t.call("GET", "/plan/reviews?level=month")).body.pending).toEqual([]);
    t.set("2026-12-20T09:00:00");
    const g = await goal(t, { text: "이번 달 일기 20편", level: "month", date: "2026-12-01" });
    t.set("2027-01-01T09:00:00");
    const p = (await t.call("GET", "/plan/reviews?level=month")).body.pending as { level: string; periodStart: string }[];
    expect(p).toContainEqual({ level: "month", periodStart: "2026-12-01", periodEnd: "2026-12-31", url: "/#/plan/review/month/2026-12-01" });
    const r = (await t.call("GET", "/plan/reviews?level=month&date=2026-12-01")).body.review as Review;
    expect(r.early).toBe(false);
    expect((await t.call("POST", `/plan/reviews/${r.id}/goals/${g.id}`, { choice: "carry" })).body.next).toMatchObject({ periodStart: "2027-01-01" });
    expect((await t.call("POST", `/plan/reviews/${r.id}/finish`, {})).status).toBe(200);
    expect(((await t.call("GET", "/plan/reviews?level=month")).body.pending as { level: string }[]).filter((x) => x.level === "month")).toEqual([]);
  });

  it("저녁 정리가 일요일에 만든 주 돌아보기 줄은 월요일에 pending 으로 남는다(목표가 없어도)", async () => {
    const t = await make("2026-12-13T20:00:00");
    await t.core.ctx.services.get("briefings")!.preview("evening", "2026-12-13");
    t.set("2026-12-14T09:00:00");
    const p = (await t.call("GET", "/plan/reviews?level=week")).body.pending as { level: string; periodStart: string }[];
    expect(p.map((x) => [x.level, x.periodStart])).toEqual([["week", "2026-12-07"]]);
  });
});
