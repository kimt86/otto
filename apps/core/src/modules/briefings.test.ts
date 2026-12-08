// 아침 브리핑·저녁 정리 모듈 시험(U31): 실제 모듈 목록으로 core 를 만들고(시계 고정, OTTO_BACKGROUND=off)
// 가짜 모델(CoachWriter)·가짜 캘린더를 끼워 재료·제안·누르기·저녁 정리 나눔·후보 일괄·띠·알림을 본다. 시험 자료는 가짜.
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { BRIEFING_CHANNELS, suggestionKey, type BriefingKind, type EveningMaterial, type MorningMaterial } from "../rhythm/briefing.ts";
import { MODULES } from "./index.ts";

const KST = (s: string) => Date.parse(`${s}+09:00`);
let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

/** 가짜 모델: 받은 재료 글을 남기고 정해 둔 답을 준다 */
function fakeWriter(answer: (kind: BriefingKind) => string) {
  const prompts: { kind: BriefingKind; prompt: string }[] = [];
  return { prompts, writer: { write: async (kind: BriefingKind, prompt: string) => (prompts.push({ kind, prompt }), answer(kind)) } };
}

const MORNING_ANSWER = [
  "오늘은 10:00 팀 회의가 있어요. 운동은 1/4 라 3번 남았어요.",
  "점심 전에 한 번 넣으면 주말이 편해요. 넣어 둘까요?",
  "",
  "## 제안",
  "- 점심 전 달리기 30분 [g1]",
  "- 회의 자료 훑기",
  "- 저녁 스트레칭 [g1]",
  "- 책 20쪽",
  "- 물 2리터",
].join("\n");

async function make(start: string) {
  let now = KST(start);
  const dir = mkdtempSync(path.join(tmpdir(), "otto-brief-"));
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
  const svc = c.ctx.services.get("briefings")!;
  const w = fakeWriter((k) => (k === "morning" ? MORNING_ANSWER : "오늘 목표에 닿은 일 하나, 안 닿은 일 하나예요.\n남은 후보도 한 번 봐 주세요."));
  svc.setWriter(w.writer);
  svc.setEvents(async (day) => (day === "2026-12-08" ? [{ start: "10:00", end: "11:00", title: "팀 회의" }] : []));
  const todoCount = () => (c.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM todos").get() as { n: number }).n;
  return { core: c, call, sent, svc, w, todoCount, set: (s: string) => void (now = KST(s)) };
}

/** 이번 주 '운동 4번' 목표 + 운동 기록 하나(1/4) */
async function weekGoal(t: Awaited<ReturnType<typeof make>>) {
  const g = await t.call("POST", "/plan/goals", { text: "운동 4번", level: "week" });
  expect(g.status).toBe(201);
  expect((await t.call("POST", "/records/workout", { date: "2026-12-07", kind: "run" })).status).toBe(201);
  return g.body.goal as { id: string; text: string };
}

describe("아침 브리핑", () => {
  it("재료에 주 목표 '운동 4번' 1/4 와 오늘 일정이 들어가고, 제안은 3개를 넘지 않는다", async () => {
    const t = await make("2026-12-08T07:30:00"); // 화요일
    const goal = await weekGoal(t);
    t.core.ctx.services.get("todos")!.create({ title: "장보기" });
    const b = await t.svc.compose("morning", "2026-12-08");
    const m = b.material as MorningMaterial;
    expect(m.weekGoals).toEqual([expect.objectContaining({ id: goal.id, text: "운동 4번", progress: "1/4", current: 1, target: 4, remaining: 3, done: false })]);
    expect(m.events).toEqual([{ start: "10:00", end: "11:00", title: "팀 회의" }]);
    expect(m.todos.map((x) => x.title)).toEqual(["장보기"]);
    // 모델이 받은 재료 글
    expect(t.w.prompts).toHaveLength(1);
    expect(t.w.prompts[0]!.prompt).toContain("[g1] 운동 4번 — 1/4, 남은 3");
    expect(t.w.prompts[0]!.prompt).toContain("10:00~11:00 팀 회의");
    // 모델이 5개를 줘도 3개까지, [g1] 은 그 목표로 묶임
    expect(b.by).toBe("model");
    expect(b.suggestions).toHaveLength(3);
    expect(b.suggestions).toEqual([
      { key: suggestionKey("점심 전 달리기 30분"), title: "점심 전 달리기 30분", goalId: goal.id, todoId: null },
      { key: suggestionKey("회의 자료 훑기"), title: "회의 자료 훑기", goalId: null, todoId: null },
      { key: suggestionKey("저녁 스트레칭"), title: "저녁 스트레칭", goalId: goal.id, todoId: null },
    ]);
    expect(b.body).not.toContain("제안");
  });

  it("제안을 누르기 전에는 todos 가 늘지 않고, 누르면 source=briefing 으로 하나 는다(두 번 눌러도 하나)", async () => {
    const t = await make("2026-12-08T07:30:00");
    const goal = await weekGoal(t);
    const before = t.todoCount();
    const b = await t.svc.compose("morning", "2026-12-08");
    expect(t.todoCount()).toBe(before);
    expect((await t.call("GET", `/briefings/${b.id}`)).body.briefing.suggestions).toHaveLength(3);
    expect(t.todoCount()).toBe(before);
    const k0 = b.suggestions[0]!.key;
    const r = await t.call("POST", `/briefings/${b.id}/suggestions/${k0}/accept`);
    expect(r.status).toBe(200);
    expect(r.body.todo).toMatchObject({ title: "점심 전 달리기 30분", source: "briefing", sourceRef: `briefing:${b.id}:${k0}`, goalId: goal.id, dueDate: "2026-12-08" });
    expect(r.body.briefing.suggestions[0].todoId).toBe(r.body.todo.id);
    expect(t.todoCount()).toBe(before + 1);
    const again = await t.call("POST", `/briefings/${b.id}/suggestions/${k0}/accept`);
    expect(again.body.created).toBe(false);
    expect(t.todoCount()).toBe(before + 1);
    // 번호로는 받지 않는다(옛 목록의 번호가 다른 제안을 가리킬 수 있어서), 없는 열쇠도 404
    expect((await t.call("POST", `/briefings/${b.id}/suggestions/0/accept`)).status).toBe(404);
    expect((await t.call("POST", `/briefings/${b.id}/suggestions/${suggestionKey("없는 제안")}/accept`)).status).toBe(404);
    expect((await t.call("POST", `/briefings/99999/suggestions/${k0}/accept`)).status).toBe(404);
    // 다시 써도 누른 제안은 남는다
    const re = await t.svc.compose("morning", "2026-12-08");
    expect(re.suggestions[0]).toMatchObject({ title: "점심 전 달리기 30분", todoId: r.body.todo.id });
    expect(re.suggestions.length).toBeLessThanOrEqual(3);
  });

  it("0번이 아닌 제안을 누른 뒤 다시 쓰고(자리가 밀림) 남은 제안을 누르면 할 일이 둘", async () => {
    const t = await make("2026-12-08T06:10:00");
    t.svc.setWriter(null);
    await weekGoal(t);
    expect((await t.call("POST", "/plan/goals", { text: "가짜 책 정리", level: "week" })).status).toBe(201);
    const before = t.todoCount();
    const first = await t.svc.preview("morning", "2026-12-08");
    expect(first.suggestions.map((s) => s.title).sort()).toEqual(["가짜 책 정리", "운동 4번 — 오늘 한 번"]);
    const a = first.suggestions[0]!;
    const b = first.suggestions[1]!;
    // 1번(0번이 아닌 것)을 누른다
    const r1 = await t.call("POST", `/briefings/${first.id}/suggestions/${b.key}/accept`);
    expect(r1.body.todo).toMatchObject({ title: b.title, sourceRef: `briefing:${first.id}:${b.key}` });
    // 3분 뒤 미리 보기가 다시 만들어지며 누른 제안이 앞으로 옮겨진다(자리가 밀림)
    t.set("2026-12-08T06:13:00");
    const second = await t.svc.preview("morning", "2026-12-08");
    expect(second.suggestions.map((s) => s.title)).toEqual([b.title, a.title]);
    // 화면이 옛 목록(첫 미리 보기)의 열쇠로 남은 제안을 눌러도 그 제안이 들어간다
    const r2 = await t.call("POST", `/briefings/${first.id}/suggestions/${a.key}/accept`);
    expect(r2.status).toBe(200);
    expect(r2.body.created).toBe(true);
    expect(r2.body.todo).toMatchObject({ title: a.title, source: "briefing", sourceRef: `briefing:${first.id}:${a.key}` });
    expect(t.todoCount()).toBe(before + 2);
    const after = t.svc.get(first.id)!.suggestions;
    expect(Object.fromEntries(after.map((s) => [s.title, s.todoId]))).toEqual({ [b.title]: r1.body.todo.id, [a.title]: r2.body.todo.id });
    // 07:30 확정 compose 도 누른 두 제안을 그대로 둔다
    t.set("2026-12-08T07:30:00");
    const fin = await t.svc.compose("morning", "2026-12-08");
    expect(fin.suggestions.filter((s) => s.todoId !== null)).toHaveLength(2);
    expect(t.todoCount()).toBe(before + 2);
  });

  it("늦게 끝난 미리 보기가 확정본을 덮지 않는다(확정 중이면 저장도 건너뜀)", async () => {
    const t = await make("2026-12-08T07:29:00");
    await weekGoal(t);
    // 첫 캘린더 호출(미리 보기)만 멈춰 둔다
    let release!: () => void;
    let calls = 0;
    t.svc.setEvents(async () => {
      if (calls++ === 0) await new Promise<void>((r) => (release = r));
      return [{ start: "10:00", end: "11:00", title: "팀 회의" }];
    });
    const late = t.svc.preview("morning", "2026-12-08");
    const fin = await t.svc.compose("morning", "2026-12-08");
    expect(fin).toMatchObject({ final: true, by: "model" });
    release();
    const p = await late;
    expect(p).toMatchObject({ id: fin.id, final: true, by: "model", body: fin.body });
    expect(t.svc.find("morning", "2026-12-08")).toMatchObject({ final: true, by: "model", body: fin.body });
    // 2분 넘게 지나도 확정본 그대로
    t.set("2026-12-08T07:40:00");
    expect(await t.svc.preview("morning", "2026-12-08")).toMatchObject({ final: true, by: "model" });

    // 코치 턴이 도는 중에 띠를 열면(묵은 미리 보기가 있음) 미리 보기를 다시 쓰지 않는다
    t.set("2026-12-08T20:00:00");
    const old = await t.svc.preview("evening", "2026-12-08");
    let finish!: (s: string) => void;
    t.svc.setWriter({ write: () => new Promise<string>((r) => (finish = r)) });
    const going = t.svc.compose("evening", "2026-12-08");
    t.set("2026-12-08T20:05:00");
    expect(await t.svc.preview("evening", "2026-12-08")).toMatchObject({ id: old.id, updatedAt: old.updatedAt, final: false });
    for (let i = 0; i < 20 && !finish; i++) await new Promise((r) => setTimeout(r, 5));
    finish("코치 저녁 정리예요.");
    expect(await going).toMatchObject({ final: true, by: "model", body: "코치 저녁 정리예요." });
  });

  it("모델이 실패하면 규칙 글 — 덜 찬 주 목표로 제안 하나, 모델 없이도 3개를 넘지 않는다", async () => {
    const t = await make("2026-12-08T07:30:00");
    await weekGoal(t);
    t.svc.setWriter({ write: async () => Promise.reject(new Error("401")) });
    const b = await t.svc.compose("morning", "2026-12-08");
    expect(b.by).toBe("rules");
    expect(b.body).toContain("주 목표 「운동 4번」 1/4 — 3번 남았어요.");
    expect(b.body).toContain("일정 1개: 10:00 팀 회의");
    expect(b.suggestions).toEqual([expect.objectContaining({ title: "운동 4번 — 오늘 한 번" })]);
  });
});

describe("F3-1 합 목표 단위", () => {
  it("거리 합 목표: 규칙 글은 「12.4km 남았어요」, 제안은 「오늘 한 번」 없이 목표 문장, 재료 글에 단위", async () => {
    const t = await make("2026-12-08T07:30:00");
    const g = await t.call("POST", "/plan/goals", { text: "이번 주 러닝 20km", level: "week" });
    expect(g.status).toBe(201);
    expect(g.body.goal.measure).toMatchObject({ source: "workout", agg: "sum", field: "distance", target: 20 });
    expect((await t.call("POST", "/records/workout", { date: "2026-12-07", kind: "run", distanceM: 7600 })).status).toBe(201);
    t.svc.setWriter(null);
    const b = await t.svc.compose("morning", "2026-12-08");
    expect(b.body).toContain("7.6/20km — 12.4km 남았어요.");
    expect(b.body).not.toContain("번 남았어요");
    expect(b.suggestions.map((x) => x.title)).toEqual(["이번 주 러닝 20km"]);
    expect(JSON.stringify(b.suggestions)).not.toContain("오늘 한 번");
    const m = (await t.svc.material("morning", "2026-12-08")) as MorningMaterial;
    expect(m.weekGoals[0]).toMatchObject({ unit: "km", sum: true, remaining: 12.4 });
    expect(t.svc.prompt(m)).toContain("[g1] 이번 주 러닝 20km — 7.6/20km, 남은 12.4km");
  });

  it("0.1+0.2 꼴 꼬리(12.4 기록, 20 목표)는 소수 한 자리로", async () => {
    const t = await make("2026-12-08T07:30:00");
    await t.call("POST", "/plan/goals", { text: "이번 주 러닝 20km", level: "week" });
    await t.call("POST", "/records/workout", { date: "2026-12-07", kind: "run", distanceM: 6200 });
    await t.call("POST", "/records/workout", { date: "2026-12-08", kind: "run", distanceM: 6200 });
    t.svc.setWriter(null);
    const b = await t.svc.compose("morning", "2026-12-08");
    expect(b.body).toContain("12.4/20km — 7.6km 남았어요.");
    expect(b.body).not.toMatch(/7\.6\d/);
  });

  it("H2-2: 방향 말 없는 지출 목표 「이번 주 지출 20만원」은 atMost — 「남았어요」로 더 쓰라고 하지 않고 제안도 없다", async () => {
    const t = await make("2026-12-08T07:30:00");
    const g = await t.call("POST", "/plan/goals", { text: "이번 주 지출 20만원", level: "week" });
    expect(g.status).toBe(201);
    expect(g.body.goal.measure).toMatchObject({ source: "expense", agg: "sum", target: 200_000, direction: "atMost" });
    expect(g.body.goal.explain).toBe("가계부 지출 합, 월~일, 20만원 이하면 달성");
    expect((await t.call("POST", "/records/ledger", { date: "2026-12-07", kind: "expense", amount: 50_000, memo: "가짜 장보기" })).status).toBe(201);
    t.svc.setWriter(null);
    const b = await t.svc.compose("morning", "2026-12-08");
    expect(b.body).toContain("주 목표 「이번 주 지출 20만원」 50,000/200,000원.");
    expect(b.body).not.toContain("남았어요");
    expect(b.suggestions).toEqual([]);
    const m = (await t.svc.material("morning", "2026-12-08")) as MorningMaterial;
    expect(m.weekGoals[0]).toMatchObject({ remaining: null, done: false });
    expect(t.svc.prompt(m)).toContain("- [g1] 이번 주 지출 20만원 — 50,000/200,000원\n");
  });

  it("횟수 목표(운동 4번 중 1번)는 예전 글 그대로", async () => {
    const t = await make("2026-12-08T07:30:00");
    await weekGoal(t);
    t.svc.setWriter(null);
    const b = await t.svc.compose("morning", "2026-12-08");
    expect(b.body).toContain("1/4 — 3번 남았어요.");
    expect(b.suggestions.map((x) => x.title)).toEqual(["운동 4번 — 오늘 한 번"]);
  });
});

describe("저녁 정리", () => {
  it("목표 묶인 완료 할 일은 reached, 안 묶인 것은 notReached. 남은 후보 수와 빈 기록 앱 이름이 재료에 있다", async () => {
    const t = await make("2026-12-08T21:30:00");
    const goal = await weekGoal(t);
    const todos = t.core.ctx.services.get("todos")!;
    const a = todos.create({ title: "달리기", goalId: goal.id }).todo;
    const b = todos.create({ title: "세탁소 들르기" }).todo;
    todos.create({ title: "아직 안 한 일" });
    todos.complete(a.id);
    todos.complete(b.id);
    for (const text of ["가짜 거래처에 견적 보내기", "책 반납"]) expect((await t.call("POST", "/candidates", { kind: "todo", text })).status).toBe(201);
    // 가계부는 썼고 일기는 비었다
    expect((await t.call("POST", "/records/ledger", { date: "2026-12-08", kind: "expense", amount: 5000, memo: "점심" })).status).toBe(201);
    const w = await t.svc.compose("evening", "2026-12-08");
    const m = w.material as EveningMaterial;
    expect(m.reached).toEqual([{ id: a.id, title: "달리기", goalId: goal.id, goalText: "운동 4번" }]);
    expect(m.notReached).toEqual([{ id: b.id, title: "세탁소 들르기", goalId: null, goalText: null }]);
    expect(m.left).toBe(1);
    expect(m.candidates.count).toBe(2);
    expect(m.gaps.map((g) => g.label)).toContain("일기");
    expect(m.gaps.map((g) => g.label)).not.toContain("가계부");
    expect(m.review).toMatchObject({ slot: false, week: false, month: false });
    expect(w.suggestions).toEqual([]);
    const p = t.w.prompts.find((x) => x.kind === "evening")!.prompt;
    expect(p).toContain("- 달리기 → 운동 4번");
    expect(p).toContain("## 남은 후보 2개");
    expect(p).toContain("일기");
  });

  it("일요일 저녁 정리에 review 자리 플래그가 켜진다(말일이면 month)", async () => {
    const t = await make("2026-12-13T21:30:00"); // 일요일
    const sun = await t.svc.material("evening", "2026-12-13");
    // draft 는 U32 돌아보기 요약(그 주 돌아보기 줄)
    expect(sun.review).toMatchObject({ slot: true, week: true, month: false, draft: { week: { level: "week", periodStart: "2026-12-07" } } });
    expect((await t.svc.material("evening", "2026-12-08")).review.draft).toBeNull();
    expect((await t.svc.material("evening", "2026-12-31")).review).toMatchObject({ slot: true, week: false, month: true });
    expect((await t.svc.material("evening", "2026-12-08")).review.slot).toBe(false);
    t.svc.setWriter(null);
    expect((await t.svc.compose("evening", "2026-12-13")).body).toContain("이번 주 돌아보기 자리가 열려요.");
    // 일요일이면서 말일(2026-05-31)이면 둘 다
    const both = await t.svc.material("evening", "2026-05-31");
    expect(both.review).toMatchObject({ slot: true, week: true, month: true, draft: { week: { periodStart: "2026-05-25" }, month: { periodStart: "2026-05-01" } } });
    expect(t.svc.rules(both).body).toContain("이번 주·이번 달 돌아보기 자리가 열려요.");
  });

  it("규칙 글의 빈 기록 줄은 조사 없이 「아직 빈 기록: …」", () => {
    return make("2026-12-08T21:30:00").then(async (t) => {
      const m = await t.svc.material("evening", "2026-12-08");
      const body = t.svc.rules({ ...m, gaps: [{ app: "diary", label: "일기" }, { app: "ledger", label: "가계부" }] }).body;
      expect(body).toContain("아직 빈 기록: 일기·가계부.");
      expect(body).not.toMatch(/일기이|가계부이/);
    });
  });

  it("미뤄진 권유가 재료에 들어간다", async () => {
    const t = await make("2026-12-08T20:00:00");
    t.core.ctx.repo.setKv("notify.suggest_cap", "0");
    await t.core.ctx.notify.notify({ kind: "suggest", title: "스트레칭 어때요?" });
    expect((await t.svc.material("evening", "2026-12-08")).deferred).toEqual([expect.objectContaining({ title: "스트레칭 어때요?" })]);
  });
});

describe("후보 일괄 넣기·버리기 API", () => {
  it("고른 후보만 바꾼다", async () => {
    const t = await make("2026-12-08T21:30:00");
    const ids: number[] = [];
    for (const text of ["후보 하나", "후보 둘", "후보 셋", "후보 넷"]) ids.push((await t.call("POST", "/candidates", { kind: "todo", text })).body.candidate.id);
    const before = t.todoCount();
    const acc = await t.call("POST", "/candidates/bulk", { ids: [ids[0], ids[2]], action: "accept" });
    expect(acc.status).toBe(200);
    expect(acc.body.results.map((r: { id: number; ok: boolean }) => [r.id, r.ok])).toEqual([
      [ids[0], true],
      [ids[2], true],
    ]);
    expect(acc.body.pending).toBe(2);
    expect(t.todoCount()).toBe(before + 2);
    const drop = await t.call("POST", "/candidates/bulk", { ids: [ids[1], ids[0]], action: "drop" });
    // 이미 넣은 것은 그 줄만 실패(conflict), 나머지는 버림
    expect(drop.body.results).toEqual([expect.objectContaining({ id: ids[1], ok: true }), expect.objectContaining({ id: ids[0], ok: false, error: "conflict" })]);
    const status = Object.fromEntries(((await t.call("GET", "/candidates?status=all")).body.candidates as { id: number; status: string }[]).map((c) => [c.id, c.status]));
    expect(status).toEqual({ [ids[0]!]: "accepted", [ids[1]!]: "dropped", [ids[2]!]: "accepted", [ids[3]!]: "pending" });
    for (const body of [{ ids: [], action: "accept" }, { ids: [ids[3]], action: "keep" }, { ids: ["1"], action: "drop" }, null])
      expect((await t.call("POST", "/candidates/bulk", body)).status, JSON.stringify(body)).toBe(400);
    expect(status[ids[3]!]).toBe("pending");
  });
});

describe("보내는 곳·오늘 띠·스케줄러", () => {
  it("브리핑 전달 채널에 g2 가 없다(안경·목소리로 보내지 않음) — 브리핑 코드는 g2 를 부르지 않는다", () => {
    expect(BRIEFING_CHANNELS).toEqual(["push", "strip"]);
    expect(BRIEFING_CHANNELS as readonly string[]).not.toContain("g2");
    for (const f of ["../rhythm/briefing.ts", "../rhythm/coach-writer.ts", "./briefings.ts", "../api/briefings.ts"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/from\s+["'][^"']*\bg2\b[^"']*["']/);
      expect(src, f).not.toMatch(/services\.get\(["']g2/);
    }
  });

  it("오늘 띠 API 가 시각 전에도 오늘 브리핑 초안을 돌려준다(모델은 안 부름)", async () => {
    const t = await make("2026-12-08T06:10:00");
    await weekGoal(t);
    const r = await t.call("GET", "/today/strip");
    expect(r.status).toBe(200);
    expect(r.body.briefing.sent).toBe(false);
    expect(r.body.briefing.draft).toMatchObject({ title: "아침 브리핑", items: ["운동 4번 — 오늘 한 번"], briefing: { kind: "morning", date: "2026-12-08", final: false, by: "rules" } });
    expect(r.body.briefing.draft.body).toContain("일정 1개: 10:00 팀 회의");
    expect(r.body.wrap.draft).toMatchObject({ title: "저녁 정리", briefing: { kind: "evening" } });
    expect(t.w.prompts).toHaveLength(0);
    // 미리 보기 제안도 누를 수 있다
    const id = r.body.briefing.draft.briefing.id as number;
    const key = r.body.briefing.draft.briefing.suggestions[0].key as string;
    expect((await t.call("POST", `/briefings/${id}/suggestions/${key}/accept`)).body.todo).toMatchObject({ source: "briefing" });
    expect((await t.call("GET", "/briefings/today?kind=morning")).body.briefing.id).toBe(id);
  });

  it("정한 시각에 스케줄러가 코치 글로 확정하고 알림 하나(push), 띠는 확정본을 보인다. 「바로 한 번」은 /api/otto/briefing", async () => {
    const t = await make("2026-12-08T07:30:05");
    await weekGoal(t);
    await t.core.ctx.services.get("rhythm")!.scheduler.tick();
    expect(t.w.prompts.map((p) => p.kind)).toEqual(["morning"]);
    const n = t.core.ctx.notify.byRef("rhythm:briefing:2026-12-08");
    expect(n).toMatchObject({ kind: "briefing", title: "아침 브리핑", status: "sent" });
    expect(n!.body).toContain("10:00 팀 회의");
    expect(t.sent.map((s) => s.title)).toEqual(["아침 브리핑"]);
    const strip = await t.call("GET", "/today/strip");
    expect(strip.body.briefing).toMatchObject({ sent: true, draft: { briefing: { final: true, by: "model" } } });
    expect(strip.body.briefing.draft.items).toHaveLength(3);
    // 30초 뒤 다시 돌아도 다시 안 씀
    t.set("2026-12-08T07:30:35");
    await t.core.ctx.services.get("rhythm")!.scheduler.tick();
    expect(t.w.prompts).toHaveLength(1);
    // 바로 한 번
    const otto = await t.call("GET", "/otto");
    expect(otto.body.features.briefing).toBe(true);
    expect((await t.call("POST", "/otto/briefing", {})).status).toBe(200);
    for (let i = 0; i < 20 && t.w.prompts.length < 2; i++) await new Promise((r) => setTimeout(r, 5));
    expect(t.w.prompts.map((p) => p.kind)).toEqual(["morning", "morning"]);
    expect(t.sent).toHaveLength(1);
  });

  it("시각 전 「바로 한 번」으로 코치 글이 확정됐으면 정한 시각 스케줄러는 다시 쓰지 않고 알림만 낸다", async () => {
    const t = await make("2026-12-08T07:00:00");
    await weekGoal(t);
    expect((await t.call("POST", "/otto/briefing", {})).status).toBe(200);
    for (let i = 0; i < 20 && !t.svc.find("morning", "2026-12-08")?.final; i++) await new Promise((r) => setTimeout(r, 5));
    expect(t.w.prompts).toHaveLength(1);
    t.set("2026-12-08T07:30:05");
    await t.core.ctx.services.get("rhythm")!.scheduler.tick();
    expect(t.w.prompts).toHaveLength(1);
    expect(t.core.ctx.notify.byRef("rhythm:briefing:2026-12-08")).toMatchObject({ kind: "briefing", title: "아침 브리핑", status: "sent" });
    expect(t.sent.map((s) => s.title)).toEqual(["아침 브리핑"]);
  });
});
