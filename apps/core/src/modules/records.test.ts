// 기록 모듈·API 시험(U22): 실제 모듈 목록으로 core 를 만들고 /api/records 를 부른다. 시험 자료는 모두 가짜.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";

let core: Core;
beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-records-"));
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

describe("기록 API", () => {
  it("모듈이 등록되고 레지스트리 7개 앱(할 일 없음) + 뒤 단위 앱(U23 운동)을 낸다", async () => {
    expect(core.modules.map((m) => m.name)).toContain("records");
    const r = await call("GET", "/records/apps");
    expect(r.status).toBe(200);
    expect(r.body.apps.map((a: { app: string }) => a.app)).toEqual(["ledger", "diary", "calendar", "meal", "reading", "travel", "memo", "workout", "videos"]);
    expect(r.body.apps[0].fields.find((f: { key: string }) => f.key === "kind").options.map((o: { label: string }) => o.label)).toEqual(["지출", "수입", "이체"]);
  });

  it("만들기 → 목록 → 하나 → 고치기 → 지우기, 감사 로그 actor me", async () => {
    const made = await call("POST", "/records/diary", { date: "2026-12-08", title: "가짜 일기", bodyMd: "본문" });
    expect(made.status).toBe(201);
    const id = made.body.record.id as number;
    expect((await call("GET", "/records/diary?from=2026-12-01&to=2026-12-31")).body.records.map((r: { id: number }) => r.id)).toEqual([id]);
    expect((await call("GET", `/records/diary/${id}`)).body.record.title).toBe("가짜 일기");
    expect((await call("PATCH", `/records/diary/${id}`, { title: "고친 일기" })).body.record.title).toBe("고친 일기");
    expect((await call("DELETE", `/records/diary/${id}`)).status).toBe(200);
    expect((await call("GET", `/records/diary/${id}`)).status).toBe(404);
    expect((await call("DELETE", `/records/diary/${id}`)).status).toBe(404);
    const audit = core.ctx.repo.listAudit().filter((a) => a.target === `diary:${id}`);
    expect(audit.map((a) => a.action).sort()).toEqual(["records.created", "records.deleted", "records.updated"]);
    expect(audit.every((a) => a.actor === "me")).toBe(true);
  });

  it("검사 실패는 400, 없는 앱은 404(할 일 앱도 없음)", async () => {
    expect((await call("POST", "/records/ledger", { date: "2026-12-08" })).status).toBe(400);
    expect((await call("POST", "/records/ledger", { fields: { date: "2026-12-08", amount: 0 } })).body.problems.length).toBeGreaterThan(0);
    expect((await call("GET", "/records/todo")).status).toBe(404);
    expect((await call("POST", "/records/todo", { title: "x" })).status).toBe(404);
    expect((await call("GET", "/records/ledger?from=어제")).status).toBe(400);
  });

  it("ext_id 로 두 번 넣으면 한 줄(PUT /records/:app/ext/:extId)", async () => {
    const a = await call("PUT", "/records/reading/ext/sheet-3", { title: "가짜 책", status: "읽는 중" });
    const b = await call("PUT", "/records/reading/ext/sheet-3", { title: "가짜 책", status: "완독" });
    expect([a.status, b.status]).toEqual([201, 200]);
    expect(b.body.record.id).toBe(a.body.record.id);
    const list = (await call("GET", "/records/reading")).body.records;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ extId: "sheet-3", status: "done" });
  });

  it("한 줄 남기고 그 줄로 만든 기록을 찾는다, 식사에 가계부 잇기, 월 합계, gaps", async () => {
    const line = (await call("POST", "/records/lines", { text: "점심 김치찌개 12,000원", via: "text" })).body.line;
    expect(line.status).toBe("pending");
    const l = (await call("POST", "/records/ledger", { fields: { date: "2026-12-08", amount: 12000, category: "식비" }, sourceLineId: line.id })).body.record;
    const m = (await call("POST", "/records/meal", { fields: { date: "2026-12-08", slot: "점심", food: "김치찌개", ledgerId: l.id }, sourceLineId: line.id })).body.record;
    expect(m.ledgerId).toBe(l.id);
    const got = (await call("GET", `/records/lines/${line.id}`)).body;
    expect(Object.keys(got.records).sort()).toEqual(["ledger", "meal"]);
    expect((await call("GET", `/records/meal?line=${line.id}`)).body.records.map((r: { id: number }) => r.id)).toEqual([m.id]);
    expect((await call("GET", "/records/lines")).body.lines[0].id).toBe(line.id);

    await call("POST", "/records/ledger", { date: "2026-12-09", kind: "income", amount: 50000 });
    const sum = (await call("GET", "/records/ledger/summary?month=2026-12")).body;
    expect(sum).toMatchObject({ expense: 12000, income: 50000, count: 2 });
    expect((await call("GET", "/records/ledger/summary?month=12")).status).toBe(400);

    expect((await call("GET", "/records/gaps?date=2026-12-08")).body.gaps.map((g: { app: string }) => g.app)).toEqual(["diary"]);
    expect((await call("GET", "/records/gaps?date=2026-12-10")).body.gaps.map((g: { app: string }) => g.app).sort()).toEqual(["diary", "ledger"]);
    expect((await call("GET", "/records/gaps")).status).toBe(400);
  });
});
