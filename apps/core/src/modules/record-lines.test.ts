// 한 줄 갈라 넣기 모듈 시험(U28): 실제 모듈 목록으로 core 를 만들고 /api/records/line·되돌리기·후보함 kind=record 넣기·도구 record_line 을 부른다.
// 구독 토큰이 없어 모델은 붙지 않는다(규칙이 못 읽은 줄은 422). 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";

let core: Core;
beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-record-lines-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

const call = async (method: string, url: string, body?: unknown) => {
  const r = await core.web.request(`/api${url}`, {
    method,
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: r.status, body: (await r.json()) as Record<string, any> };
};
const count = (table: string) => (core.ctx.repo.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe("한 줄 API", () => {
  it("POST /records/line 이 /records/:app 에 잡히지 않고 갈라 넣는다, 되돌리기는 그 줄 것만", async () => {
    const other = await call("POST", "/records/ledger", { date: "2026-12-01", amount: 1000, memo: "가짜" });
    const r = await call("POST", "/records/line", { text: "점심 김치찌개 12,000원" });
    expect(r.status).toBe(201);
    expect(r.body.line.status).toBe("applied");
    expect(r.body.notice).toMatch(/가계부.*식사.*넣었어요/);
    expect(Object.keys(r.body.records).sort()).toEqual(["ledger", "meal"]);
    expect(r.body.records.meal[0].ledgerId).toBe(r.body.records.ledger[0].id);

    const u = await call("POST", `/records/line/${r.body.line.id}/undo`);
    expect(u.status).toBe(200);
    expect(u.body).toMatchObject({ deleted: 2, line: { status: "undone" } });
    expect((await call("GET", "/records/ledger")).body.records.map((x: { id: number }) => x.id)).toEqual([other.body.record.id]);
    expect(count("rec_meal")).toBe(0);
    expect((await call("POST", `/records/line/${r.body.line.id}/undo`)).status).toBe(409);
    expect((await call("POST", "/records/line/9999/undo")).status).toBe(404);
    const audit = core.ctx.repo.listAudit().filter((a) => a.target === `line:${r.body.line.id}`);
    expect(audit.every((a) => a.actor === "me")).toBe(true);
    expect(audit.map((a) => a.action)).toContain("records.line.undone");
  });

  it("운동·웨이트, 못 읽는 줄은 422(모델 없음)·잘못된 몸은 400", async () => {
    expect((await call("POST", "/records/line", { text: "5km 32분 뛰었어", via: "voice" })).body.records.workout[0]).toMatchObject({ kind: "run", distanceM: 5000, durationS: 1920 });
    const w = await call("POST", "/records/line", { text: "스쿼트 60kg 5회 3세트" });
    expect(count("rec_workout_sets")).toBe(3);
    expect(w.body.made[0].text).toContain("3세트");
    const bad = await call("POST", "/records/line", { text: "오늘 회의가 길어서 피곤했다" });
    expect(bad.status).toBe(422);
    expect(bad.body).toMatchObject({ error: "unparsed", line: { status: "failed" } });
    expect((await call("POST", "/records/line", { text: "커피 4,500원", via: "fax" })).status).toBe(400);
    expect((await call("POST", "/records/line", {})).status).toBe(400);
    expect((await call("POST", "/records/line", { text: "  " })).status).toBe(400);
  });

  it("묻는 말 꼴은 force 없이는 아무것도 만들지 않는다 — 422 question, 줄·기록 0(J5-1 다듬기)", async () => {
    const before = { lines: count("record_lines"), workout: count("rec_workout"), ledger: count("rec_ledger"), meal: count("rec_meal") };
    for (const q of ["오늘 운동 했나", "어제 5km 뛰었나", "오늘 러닝 30분 했니", "점심값 12,000원 맞나요", "오늘 몇 km 뛰었지?"]) {
      const r = await call("POST", "/records/line", { text: q });
      expect(r.status, q).toBe(422);
      expect(r.body, q).toMatchObject({ error: "question", line: null });
    }
    expect({ lines: count("record_lines"), workout: count("rec_workout"), ledger: count("rec_ledger"), meal: count("rec_meal") }).toEqual(before);
    // 사람이 「적기」를 직접 고르면 화면이 force 를 보낸다 — 그때는 넣는다
    const f = await call("POST", "/records/line", { text: "어제 5km 뛰었나", force: true });
    expect(f.status).toBe(201);
    expect(count("rec_workout")).toBe(before.workout + 1);
  });

  it("앱 이름 line 은 쓸 수 없다(경로 겹침)", () => {
    expect(() => core.ctx.services.get("records.registry")!.register({ app: "line", label: "x", icon: "x", fields: [] })).toThrow(/겹침/);
  });
});

describe("후보함 kind=record 넣기", () => {
  it("'커피 4,500원' 후보를 넣기 하면 rec_ledger 한 줄, 후보는 accepted, 그 줄을 되돌리면 기록이 지워진다", async () => {
    const c = await call("POST", "/candidates", { kind: "record", text: "커피 4,500원" });
    expect(c.status).toBe(201);
    const a = await call("POST", `/candidates/${c.body.candidate.id}/accept`);
    expect(a.status).toBe(200);
    expect(a.body.candidate).toMatchObject({ status: "accepted", recordLineId: a.body.recordLineId });
    const lineId = a.body.recordLineId as number;
    const ledger = (await call("GET", `/records/ledger?line=${lineId}`)).body.records;
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ kind: "expense", amount: 4500, category: "식비", memo: "커피" });
    const line = (await call("GET", `/records/lines/${lineId}`)).body.line;
    expect(line).toMatchObject({ via: "voice", status: "applied", parsed: { candidateId: c.body.candidate.id } });

    expect((await call("POST", `/records/line/${lineId}/undo`)).status).toBe(200);
    expect(count("rec_ledger")).toBe(0);
    expect((await call("GET", `/candidates?status=accepted`)).body.candidates.map((x: { id: number }) => x.id)).toEqual([c.body.candidate.id]);
    const acts = core.ctx.repo.listAudit().map((x) => x.action);
    expect(acts).toEqual(expect.arrayContaining(["candidates.added", "candidates.accepted", "records.line.added", "records.created", "records.line.applied", "records.deleted", "records.line.undone"]));
  });

  it("같은 후보를 (느린 모델로) 동시에 두 번 넣어도 줄·기록은 한 벌만", async () => {
    let calls = 0;
    core.ctx.services.get("records.line")!.setModel({
      parse: async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 50));
        return { records: [{ app: "ledger", fields: { date: "2026-12-08", kind: "expense", amount: 7000, memo: "가짜 물건" } }] };
      },
    });
    const c = await call("POST", "/candidates", { kind: "record", text: "그 가게에서 이것저것 샀다" });
    const id = c.body.candidate.id as number;
    const [a, b, d] = await Promise.all([call("POST", `/candidates/${id}/accept`), call("POST", `/candidates/${id}/accept`), call("POST", `/candidates/${id}/drop`)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(d.status).toBe(409);
    expect(calls).toBe(1);
    expect(count("rec_ledger")).toBe(1);
    expect(count("record_lines")).toBe(1);
    const ok = a.status === 200 ? a : b;
    expect(ok.body.candidate).toMatchObject({ status: "accepted", recordLineId: ok.body.recordLineId });
  });

  it("못 읽는 기록 후보는 400, 후보는 pending 그대로", async () => {
    const c = await call("POST", "/candidates", { kind: "record", text: "오늘 회의가 길어서 피곤했다" });
    const a = await call("POST", `/candidates/${c.body.candidate.id}/accept`);
    expect(a.status).toBe(400);
    expect(a.body.message).toMatch(/못 알아들었어요/);
    expect((await call("GET", "/candidates")).body.candidates[0]).toMatchObject({ id: c.body.candidate.id, status: "pending" });
  });
});

describe("도구 record_line", () => {
  it("묶음 records 에 direct 두 개(+ 읽기 records_read — F1-3), 부르면 바로 넣고 되돌린다(감사 actor agent)", async () => {
    const tools = core.ctx.services.get("agent")!.tools;
    expect(tools.tools("records").map((t) => [t.name, t.kind])).toEqual([
      ["record_line", "direct"],
      ["record_line_undo", "direct"],
      ["records_read", "read"],
      ["schedule_read", "read"],
    ]);
    expect(tools.guides().map((g) => g.name)).toContain("records");
    const r = await tools.invoke("records", "record_line", { text: "점심 김치찌개 12,000원" }, { threadId: "t1" });
    expect(r.isError).toBeFalsy();
    const lineId = Number(/\[줄 (\d+)\]/.exec(r.content[0]!.text!)![1]);
    expect(count("rec_ledger")).toBe(1);
    expect(core.ctx.repo.listAudit().filter((a) => a.action === "records.created").every((a) => a.actor === "agent")).toBe(true);
    const u = await tools.invoke("records", "record_line_undo", { line_id: lineId }, { threadId: "t1" });
    expect(u.content[0]!.text).toMatch(/2개를 지웠어요/);
    expect(count("rec_ledger") + count("rec_meal")).toBe(0);
    expect((await tools.invoke("records", "record_line_undo", { line_id: lineId }, { threadId: "t1" })).isError).toBe(true);
    expect((await tools.invoke("records", "record_line", { text: "오늘 회의가 길었다" }, { threadId: "t1" })).isError).toBe(true);
  });
});
