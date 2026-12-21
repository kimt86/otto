// 계획 상의 도구 시험(F1-3): 실제 모듈 목록으로 core 를 만들고(시계 고정) 레지스트리의 plan·candidates 묶음과 records_read 를 부른다.
// 시험 자료는 모두 가짜. 시계 2026-12-09(수) 12:00 KST — 이번 주 12-07~12-13.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { ACTION_CANDIDATE_ACCEPT, ACTION_CANDIDATE_DROP, CANDIDATES_GROUP, ledgerSpend, PLAN_GROUP, PLAN_INTERVIEW_HASH } from "../plan/tools.ts";
import { RECORDS_GROUP } from "../records/line-tools.ts";
import { formatKey, generateKey, VAULT_KEY_NAME } from "../vault/crypto.ts";
import { MODULES } from "./index.ts";

const NOW = Date.parse("2026-12-09T03:00:00Z");
let core: Core;
beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-plan-tools-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_POLICY_FILE: path.join(dir, "none.yaml") },
    modules: MODULES,
    log: () => {},
    now: () => NOW,
  });
});
afterEach(async () => {
  for (const m of core.modules) await m.close?.();
  core.ctx.repo.db.close();
});

const call = async (method: string, url: string, body?: unknown) => {
  const r = await core.web.request(`/api${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};
const tools = () => core.ctx.services.get("agent")!.tools;
const thread = () => core.ctx.repo.createThread("시험").id;
const invoke = async (group: string, name: string, args: unknown) => {
  const r = await tools().invoke(group, name, args, { threadId: thread() }, { approvals: core.ctx.approvals });
  return { text: r.content[0]!.text!, isError: !!r.isError };
};

describe("레지스트리", () => {
  it("plan 묶음(goal_*·review_read)·candidates 묶음·records 묶음의 records_read 가 보이고 종류가 정한 정책대로다", () => {
    const reg = tools();
    expect(reg.names()).toEqual(expect.arrayContaining([PLAN_GROUP, CANDIDATES_GROUP, RECORDS_GROUP]));
    expect(reg.tools(PLAN_GROUP).map((t) => [t.name, t.kind])).toEqual([
      ["goal_list", "read"],
      ["goal_add", "direct"],
      ["goal_update", "direct"],
      ["goal_drop", "direct"],
      ["review_read", "read"],
    ]);
    expect(reg.tools(CANDIDATES_GROUP).map((t) => [t.name, t.kind])).toEqual([
      ["candidate_list", "read"],
      ["candidate_accept", "write"],
      ["candidate_drop", "write"],
    ]);
    expect(reg.tools(RECORDS_GROUP).map((t) => [t.name, t.kind])).toEqual([
      ["record_line", "direct"],
      ["record_line_undo", "direct"],
      ["records_read", "read"],
      ["schedule_read", "read"],
    ]);
    expect(reg.find("mcp__plan__goal_list")?.group).toBe(PLAN_GROUP);
    // 안내 글(해요체)이 시스템 지시에 들어가고, 인터뷰는 주소 안내만
    const guides = Object.fromEntries(reg.guides().map((g) => [g.name, g.guide]));
    expect(guides[PLAN_GROUP]).toContain(PLAN_INTERVIEW_HASH);
    expect(guides[PLAN_GROUP]).toMatch(/요\.$/);
    expect(guides[CANDIDATES_GROUP]).toContain("승인 카드");
    expect(guides[RECORDS_GROUP]).toContain("records_read");
    // 후보함 쓰기 행동은 승인 서비스에 등록(정책 기본 ask)
    expect(core.ctx.approvals.listActions().filter((a) => a.id.startsWith("candidates.")).map((a) => [a.id, a.mode])).toEqual([
      [ACTION_CANDIDATE_ACCEPT, "ask"],
      [ACTION_CANDIDATE_DROP, "ask"],
    ]);
  });
});

describe("목표 도구", () => {
  it("goal_list 는 올해·이번 달·이번 주 목표와 진척 「2/4」·세는 법을 돌려준다", async () => {
    const year = await call("POST", "/plan/goals", { text: "올해 책 12권 읽기", level: "year" });
    const month = await call("POST", "/plan/goals", { text: "이번 달 일기 10번", level: "month", parentId: year.body.goal.id });
    expect(month.status).toBe(201);
    const week = await call("POST", "/plan/goals", { text: "이번 주 운동 4번" });
    expect(week.body.goal.level).toBe("week");
    for (const d of ["2026-12-07", "2026-12-08"]) expect((await call("POST", "/records/workout", { date: d, kind: "run" })).status).toBe(201);
    // 지난주 운동은 세지 않는다
    await call("POST", "/records/workout", { date: "2026-12-06", kind: "run" });

    const all = await invoke(PLAN_GROUP, "goal_list", {});
    expect(all.isError).toBe(false);
    expect(all.text).toContain("올해(2026-01-01~2026-12-31)");
    expect(all.text).toContain("이번 달(2026-12-01~2026-12-31)");
    expect(all.text).toContain("이번 주(2026-12-07~2026-12-13)");
    expect(all.text).toContain(`[${week.body.goal.id}] 이번 주 운동 4번 — 2/4 · 세는 법: 운동 기록 횟수, 월~일, 4번이면 달성`);
    expect(all.text).toContain(`[${year.body.goal.id}] 올해 책 12권 읽기`);
    expect(all.text).toContain(`위 목표 ${year.body.goal.id}`);
    // 층 하나만
    const w = await invoke(PLAN_GROUP, "goal_list", { level: "week" });
    expect(w.text).toContain("이번 주 운동 4번");
    expect(w.text).not.toContain("올해 책");
    expect((await invoke(PLAN_GROUP, "goal_list", { date: "2026-13-01" })).isError).toBe(true);
  });

  it("goal_add·goal_update·goal_drop 은 승인 카드 없이 바로(direct), 감사 로그 actor agent", async () => {
    const add = await invoke(PLAN_GROUP, "goal_add", { text: "이번 주 운동 3번" });
    expect(add.isError).toBe(false);
    expect(add.text).toContain("목표를 만들었어요");
    expect(add.text).toContain("0/3");
    const goal = core.ctx.services.get("plan")!.list({ level: "week" })[0]!;
    expect(goal).toMatchObject({ text: "이번 주 운동 3번", periodStart: "2026-12-07" });
    expect(core.ctx.repo.listApprovals({ status: "pending", limit: 10 })).toHaveLength(0);

    const up = await invoke(PLAN_GROUP, "goal_update", { id: goal.id, target: 2, text: "이번 주 운동 2번" });
    expect(up.isError).toBe(false);
    expect(up.text).toContain("0/2");
    expect(core.ctx.services.get("plan")!.get(goal.id)!.measure).toMatchObject({ source: "workout", target: 2 });

    const drop = await invoke(PLAN_GROUP, "goal_drop", { id: goal.id });
    expect(drop.text).toContain("내려놓았어요");
    expect(core.ctx.services.get("plan")!.get(goal.id)!.status).toBe("dropped");
    expect(core.ctx.services.get("plan")!.list({ level: "week" })).toHaveLength(0);
    // 되살리기
    await invoke(PLAN_GROUP, "goal_update", { id: goal.id, status: "active" });
    expect(core.ctx.services.get("plan")!.get(goal.id)!.status).toBe("active");

    const audit = core.ctx.repo.listAudit(1000).filter((a) => a.target === `goal:${goal.id}`);
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["plan.goal.create", "plan.goal.update"]));
    expect(audit.every((a) => a.actor === "agent")).toBe(true);
    expect(core.ctx.repo.listApprovals({ status: "pending", limit: 10 })).toHaveLength(0);

    // 틀린 입력은 도구 오류(바뀌지 않음)
    expect((await invoke(PLAN_GROUP, "goal_update", { id: "없는-목표", text: "x" })).isError).toBe(true);
    expect((await invoke(PLAN_GROUP, "goal_update", { id: goal.id })).isError).toBe(true);
    const calm = await invoke(PLAN_GROUP, "goal_add", { text: "마음 편히 지내기" });
    expect(calm.text).toContain("체크 전");
    const calmId = core.ctx.services.get("plan")!.list({ level: "week" }).find((g) => g.text === "마음 편히 지내기")!.id;
    expect((await invoke(PLAN_GROUP, "goal_update", { id: calmId, target: 3 })).isError).toBe(true);
    expect((await invoke(PLAN_GROUP, "goal_add", { text: "주 목표", level: "year", parent_id: goal.id })).isError).toBe(true);
  });

  it("주 목표가 상한을 넘으면 결과에 알린다", async () => {
    for (let i = 1; i <= 5; i++) await invoke(PLAN_GROUP, "goal_add", { text: `가짜 목표 ${i}`, level: "week" });
    const sixth = await invoke(PLAN_GROUP, "goal_add", { text: "가짜 목표 6", level: "week" });
    expect(sixth.text).toContain("권장 상한(5개)을 넘었어요");
  });
});

describe("돌아보기 읽기", () => {
  it("review_read 는 이번 주 초안 요약을 저장 없이 돌려준다", async () => {
    await call("POST", "/plan/goals", { text: "이번 주 운동 4번" });
    await call("POST", "/records/workout", { date: "2026-12-07", kind: "run" });
    const r = await invoke(PLAN_GROUP, "review_read", {});
    expect(r.isError).toBe(false);
    expect(r.text).toContain("주 돌아보기 2026-12-07~2026-12-13(아직 안 엶)");
    expect(r.text).toContain("이번 주 운동 4번");
    expect(r.text).toContain("1/4");
    expect(r.text).toContain("#/plan/review/week/2026-12-07");
    expect((core.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM plan_reviews").get() as { n: number }).n).toBe(0);
    const m = await invoke(PLAN_GROUP, "review_read", { level: "month" });
    expect(m.text).toContain("월 돌아보기 2026-12-01~2026-12-31");
  });
});

describe("후보함 도구", () => {
  it("candidate_list 는 기다리는 후보, 넣기·버리기는 승인 카드 — 승인하면 할 일이 생기고 감사 actor agent", async () => {
    const a = await call("POST", "/candidates", { kind: "todo", text: "가짜 보고서 보내기" });
    const b = await call("POST", "/candidates", { kind: "promise", text: "가짜 친구에게 연락" });
    expect(a.status).toBe(201);
    const list = await invoke(CANDIDATES_GROUP, "candidate_list", {});
    expect(list.text).toContain("기다리는 후보 2개");
    expect(list.text).toContain(`[${a.body.candidate.id}] 가짜 보고서 보내기 — 할 일`);

    const acc = await invoke(CANDIDATES_GROUP, "candidate_accept", { id: a.body.candidate.id });
    expect(acc.text).toContain("승인 요청을 올렸어요");
    expect(core.ctx.services.get("candidates")!.get(a.body.candidate.id)!.status).toBe("pending");
    expect(core.ctx.services.get("todos")!.listOpen()).toEqual([]);
    const drop = await invoke(CANDIDATES_GROUP, "candidate_drop", { id: b.body.candidate.id });
    expect(drop.text).toContain("승인 요청을 올렸어요");
    const pending = core.ctx.repo.listApprovals({ status: "pending", limit: 10 });
    expect(pending.map((p) => p.action).sort()).toEqual([ACTION_CANDIDATE_ACCEPT, ACTION_CANDIDATE_DROP]);

    for (const p of pending) expect((await core.ctx.approvals.approve(p.id)).execStatus).toBe("succeeded");
    expect(core.ctx.services.get("candidates")!.get(a.body.candidate.id)).toMatchObject({ status: "accepted" });
    expect(core.ctx.services.get("candidates")!.get(b.body.candidate.id)).toMatchObject({ status: "dropped" });
    expect(core.ctx.services.get("todos")!.listOpen().map((t) => t.title)).toEqual(["가짜 보고서 보내기"]);
    const audit = core.ctx.repo.listAudit(1000).filter((x) => x.action === "candidates.accepted" || x.action === "candidates.dropped");
    expect(audit.map((x) => x.actor)).toEqual(["agent", "agent"]);
    // 이미 정한 후보·없는 후보는 카드를 올리지 않는다
    expect((await invoke(CANDIDATES_GROUP, "candidate_accept", { id: a.body.candidate.id })).isError).toBe(true);
    expect((await invoke(CANDIDATES_GROUP, "candidate_drop", { id: 999 })).isError).toBe(true);
    expect(core.ctx.repo.listApprovals({ status: "pending", limit: 10 })).toHaveLength(0);
    expect((await invoke(CANDIDATES_GROUP, "candidate_list", {})).text).toContain("기다리는 후보 0개");
  });
});

describe("기록 읽기", () => {
  it("records_read: 앱 목록 → 이번 달 가계부와 지출 합계(범주별), 보관함은 읽히지 않는다", async () => {
    await call("POST", "/records/ledger", { date: "2026-12-02", amount: 12000, category: "식비", memo: "가짜 점심" });
    await call("POST", "/records/ledger", { date: "2026-12-05", amount: 8000, category: "식비", memo: "가짜 저녁" });
    await call("POST", "/records/ledger", { date: "2026-12-06", amount: 3000, category: "교통", memo: "가짜 버스" });
    await call("POST", "/records/ledger", { date: "2026-12-07", amount: 500000, kind: "income", category: "급여", memo: "가짜 월급" });
    await call("POST", "/records/ledger", { date: "2026-11-30", amount: 99000, category: "식비", memo: "지난달" });

    const apps = await invoke(RECORDS_GROUP, "records_read", {});
    const appIds = (JSON.parse(apps.text) as { apps: { app: string }[] }).apps.map((a) => a.app);
    expect(appIds).toContain("ledger");
    expect(appIds).not.toContain("vault");

    const r = await invoke(RECORDS_GROUP, "records_read", { app: "ledger", from: "2026-12-01", to: "2026-12-31" });
    expect(r.isError).toBe(false);
    const body = JSON.parse(r.text) as { records: { memo: string }[]; spend: { rows: number; byCurrency: { currency: string; total: number; byCategory: Record<string, number> }[] } };
    expect(body.records.map((x) => x.memo)).toEqual(["가짜 월급", "가짜 버스", "가짜 저녁", "가짜 점심"]);
    expect(body.spend.rows).toBe(4);
    expect(body.spend.byCurrency).toEqual([{ currency: "KRW", total: 23000, byCategory: { 식비: 20000, 교통: 3000 } }]);
    // 기간 없이는 합계를 붙이지 않는다
    expect(JSON.parse((await invoke(RECORDS_GROUP, "records_read", { app: "ledger", limit: 1 })).text)).not.toHaveProperty("spend");

    // 보관함 값: 레지스트리 앱이 아니라 records_read 로는 오류, 감사 vault.read 도 남지 않는다
    await core.ctx.secrets.set(VAULT_KEY_NAME, formatKey(generateKey()));
    const v = await call("POST", "/vault", { title: "가짜 와이파이", kind: "password", value: "가짜-값-records-needle" });
    expect(v.status).toBe(201);
    for (const app of ["vault", "vault_items"]) {
      const x = await invoke(RECORDS_GROUP, "records_read", { app });
      expect(x.isError).toBe(true);
      expect(x.text).not.toContain("needle");
    }
    expect(core.ctx.repo.listAudit(1000).filter((a) => a.action === "vault.read")).toHaveLength(0);
    expect((await invoke(RECORDS_GROUP, "records_read", { app: "ledger", from: "12-01" })).isError).toBe(true);
  });

  it("schedule_read: 매주 반복·3일 기간 일정을 날마다 펼쳐 시작 순으로, 기간 밖은 없고, 읽기 종류(H4-3)", async () => {
    expect(tools().tools(RECORDS_GROUP).find((t) => t.name === "schedule_read")?.kind).toBe("read");
    expect(tools().guides().find((g) => g.name === RECORDS_GROUP)?.guide).toContain("Google 일정 도구와 schedule_read");
    // 기록 캘린더에 아무것도 없으면 빈 결과(오류 아님)
    const empty = await invoke(RECORDS_GROUP, "schedule_read", { from: "2026-12-10", to: "2026-12-12" });
    expect(empty).toEqual({ text: "(해당 기간에 기록 일정 없음)", isError: false });
    // 2026-12-07 은 월요일. 매주 월 19:00 반복 + 12-10~12-12 종일 3일 + 12-11 09:00 하루짜리
    await call("POST", "/records/calendar", { title: "가짜 스터디", date: "2026-12-07", startTime: "19:00", endTime: "20:00", repeat: "weekly" });
    await call("POST", "/records/calendar", { title: "가짜 워크숍", date: "2026-12-10", endDate: "2026-12-12" });
    await call("POST", "/records/calendar", { title: "가짜 점심 약속", date: "2026-12-11", startTime: "09:00" });
    const r = await invoke(RECORDS_GROUP, "schedule_read", { from: "2026-12-10", to: "2026-12-15" });
    expect(r.isError).toBe(false);
    expect(r.text.split("\n")).toEqual([
      "2026-12-10 (목) 종일  가짜 워크숍 (2026-12-10 ~ 2026-12-12)",
      "2026-12-11 (금) 종일  가짜 워크숍 (2026-12-10 ~ 2026-12-12)",
      "2026-12-11 (금) 09:00  가짜 점심 약속",
      "2026-12-12 (토) 종일  가짜 워크숍 (2026-12-10 ~ 2026-12-12)",
      "2026-12-14 (월) 19:00 ~ 20:00  가짜 스터디",
    ]);
    // 기간 밖(12-13 하루)은 비고, 하루만 줘도 된다
    expect((await invoke(RECORDS_GROUP, "schedule_read", { from: "2026-12-13" })).text).toBe("(해당 기간에 기록 일정 없음)");
    expect((await invoke(RECORDS_GROUP, "schedule_read", { from: "2026-12-14" })).text).toContain("가짜 스터디");
    // 잘못된 날·거꾸로·상한 초과는 오류
    for (const a of [{ from: "12-10" }, { from: "2026-12-12", to: "2026-12-10" }, { from: "2026-12-01", to: "2027-01-31" }]) expect((await invoke(RECORDS_GROUP, "schedule_read", a)).isError).toBe(true);
  });

  it("ledgerSpend 는 지출만·통화별로 더한다", () => {
    expect(
      ledgerSpend([
        { kind: "expense", amount: 10, currency: "USD", category: "식비" },
        { kind: "expense", amount: 5, category: "" },
        { kind: "transfer", amount: 100 },
      ]),
    ).toEqual([
      { currency: "USD", total: 10, byCategory: { 식비: 10 } },
      { currency: "KRW", total: 5, byCategory: { "(범주 없음)": 5 } },
    ]);
  });
});
