// 대시보드(O-81): 정의 검사, 날마다 세기, 도구(띄우기·고치기·되돌리기·두기), 모아 보기 차례, 웹 길, 바깥 턴 봉인. 자료는 모두 지어낸 것.
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { externalBlock, resultText, type TurnDoc } from "../agent/registry.ts";
import { boardsRoutes } from "../api/boards.ts";
import { openDb } from "../db/db.ts";
import { recordDaily, recordLines, recordStats } from "../pages/records.ts";
import { boardText, checkSpec, partData, SpecError } from "./spec.ts";
import { BoardStore, SHELF_KEY, ShelfOrder } from "./store.ts";
import { BOARDS_GROUP, boardTools } from "./tools.ts";

const TODAY = "2030-03-10";
const T0 = Date.parse("2030-03-10T03:00:00Z");
const AT = "2030-03-01T00:00:00Z";
let dir = "";
let now = T0;
beforeEach(() => {
  now = T0;
  dir = mkdtempSync(path.join(tmpdir(), "otto-boards-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function world() {
  const db = openDb(":memory:");
  const led = db.prepare("INSERT INTO rec_ledger (date, amount, kind, category, memo, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (const [d, a, k, c, m] of [
    ["2030-02-05", 30000, "expense", "식비", "김밥"],
    ["2030-02-20", 50000, "expense", "쇼핑", "가짜 양말"],
    ["2030-03-02", 12000, "expense", "식비", "국수"],
    ["2030-03-02", 3000, "expense", "교통", "버스"],
    ["2030-03-03", 90000, "income", "용돈", "받음"],
    ["2030-03-20", 99999, "expense", "식비", "앞날"],
  ] as const)
    led.run(d, a, k, c, m, AT, AT);
  const run = db.prepare("INSERT INTO rec_workout (date, kind, title, distance_m, created_at, updated_at) VALUES (?, ?, '', ?, ?, ?)");
  run.run("2030-02-26", "run", 12000, AT, AT);
  run.run("2030-03-05", "run", 4000, AT, AT);
  run.run("2030-03-06", "weight", null, AT, AT);
  const meal = db.prepare("INSERT INTO rec_meal (date, slot, food, created_at, updated_at) VALUES (?, ?, ?, ?, ?)");
  for (const [d, s] of [["2030-02-27", "snack"], ["2030-03-05", "snack"], ["2030-03-06", "snack"], ["2030-03-06", "lunch"]] as const) meal.run(d, s, "가짜 국수", AT, AT);
  db.prepare("INSERT INTO custom_apps (id, name, spec_json, created_at, updated_at) VALUES (7, '물', ?, ?, ?)").run(JSON.stringify({ format: 1, cols: [{ key: "ml", header: "양", kind: "number" }, { key: "memo", header: "글", kind: "text" }], record: { title: "{ml}ml {memo}" } }), AT, AT);
  db.prepare("INSERT INTO custom_rows (app_id, date, data_json, created_at, updated_at) VALUES (7, '2030-03-01', '{\"ml\":200,\"memo\":\"아침\"}', ?, ?), (7, '2030-03-01', '{\"ml\":300}', ?, ?)").run(AT, AT, AT, AT);
  const kv = new Map<string, string>();
  const store = new BoardStore(path.join(dir, "otto-boards"), () => now);
  const order = new ShelfOrder({ getKv: (k) => kv.get(k), setKv: (k, v) => void kv.set(k, v) }, () => now);
  const events: string[] = [];
  const deps = { db, store, order, today: () => TODAY, changed: (_: string, why: string) => void events.push(why) };
  const shown: TurnDoc[] = [];
  const tools = boardTools(deps);
  const call = async (name: string, args: unknown) => {
    const t = tools.find((x) => x.name === name)!;
    const r = await (t as unknown as { run(a: unknown, c: unknown): Promise<{ isError?: boolean }> }).run(args, { threadId: "t", attachDoc: (d: TurnDoc) => shown.push(d) });
    return { text: resultText(r as never), error: !!r.isError };
  };
  return { db, kv, store, order, events, deps, shown, tools, call, app: boardsRoutes(deps) };
}
const LEDGER = { unit: "month", spans: [3, 6], span: 3, parts: [{ kind: "number", q: { app: "ledger", field: "amount" }, compare: true }, { kind: "bars", q: { app: "ledger", field: "amount" }, split: "category" }] };
const PAIR = { unit: "week", spans: [4], span: 4, parts: [{ kind: "pair", a: { app: "workout", field: "distance_km", kind: "run" }, b: { app: "meal", slot: "snack", label: "야식" }, at: 10 }] };

describe("정의와 셈", () => {
  it("틀린 정의를 거른다", () => {
    const bad = (x: unknown) => expect(() => checkSpec(x)).toThrow(SpecError);
    bad({ ...LEDGER, span: 4 });
    bad({ ...LEDGER, unit: "year", spans: [40], span: 40 });
    bad({ ...LEDGER, parts: [{ kind: "bars", q: { app: "ledger" }, split: "exercise" }] });
    bad({ ...LEDGER, parts: [{ kind: "bars", q: { app: "diary" }, split: "category" }] });
    bad({ ...LEDGER, parts: [] });
    bad(null);
    expect(checkSpec({ ...LEDGER, spans: [6, 3, 3] }).spans).toEqual([3, 6]);
  });
  it("날마다 · 갈래마다 센다. 가계부는 지출만, 앞날은 뺀다", () => {
    const { db } = world();
    expect(recordDaily(db, { app: "ledger", field: "amount", from: "2030-03-01", to: TODAY }, "category")).toEqual({ op: "sum", field: "amount", rows: [["2030-03-02", "교통", 3000, 1], ["2030-03-02", "식비", 12000, 1]], last: "2030-03-02" });
    // 기간 밖이어도 마지막 날은 안다
    expect(recordDaily(db, { app: "workout", kind: "run", from: "2030-03-08", to: TODAY })).toMatchObject({ rows: [], last: "2030-03-05" });
    expect(recordDaily(db, { app: "workout", kind: "run,weight", from: "2030-03-01", to: TODAY }).rows).toHaveLength(2);
    expect(recordDaily(db, { app: "custom:7", field: "ml", to: TODAY }).rows).toEqual([["2030-03-01", "", 500, 2]]);
    expect(() => recordDaily(db, { app: "custom:7", field: "memo" })).toThrow("ml(양)");
    expect(() => recordDaily(db, { app: "custom:7", field: "ml') --" })).toThrow();
    expect(() => recordDaily(db, { app: "vault" })).toThrow();
    // 같은 조각을 쓰는 records_stats 도 그대로
    expect(recordStats(db, { app: "meal", slot: "snack", group: "month" }).rows.map((r) => r.value)).toEqual([2, 1]);
  });
  it("최근 줄: 내가 만든 기록은 정의의 제목 모양으로", () => {
    const { db } = world();
    expect(recordLines(db, { app: "custom:7", to: TODAY }, 5).map((l) => l.line)).toEqual(["300ml", "200ml 아침"]);
    expect(recordLines(db, { app: "ledger", to: TODAY }, 1)[0]).toMatchObject({ date: "2030-03-02", key: "교통" });
  });
  it("모델에게 주는 숫자: 앞 기간은 같은 날수, 기록이 없으면 없다고", () => {
    const { db } = world();
    const text = (raw: unknown) => {
      const s = checkSpec(raw);
      return boardText(s, s.parts.map((p) => partData(db, s, p, TODAY)), TODAY);
    };
    expect(text(LEDGER)).toContain("지금 기간 15,000, 앞 기간 같은 날수(2030-02-01~2030-02-10) 30,000");
    expect(text(PAIR)).toContain("기준 10 이상 1개 기간의 야식 평균 1, 아닌 1개 기간 2");
    expect(text({ ...PAIR, parts: [{ kind: "pair", a: { app: "diary" }, b: { app: "meal" } }] })).toContain("견줄 수 없다");
    expect(text({ ...LEDGER, parts: [{ kind: "number", q: { app: "diary" } }] })).toContain("이 기간 기록 없음");
  });
});

describe("도구", () => {
  it("띄우기 → 고치기 → 되돌리기 → 두기", async () => {
    const { call, shown, store, events } = world();
    const made = await call("board_show", { title: "이번 달 씀씀이", spec: LEDGER });
    expect(made.text).toContain("15,000");
    const id = shown[0]!.id;
    expect(shown[0]).toEqual({ id, v: 1, title: "이번 달 씀씀이", kind: "board" });
    expect(store.get(id)!.kept).toBe(false);
    store.setState(id, { span: 6, at: { "0": 3 }, off: ["교통"] });
    await call("board_update", { id, spec: { ...LEDGER, parts: LEDGER.parts.slice(1) }, note: "숫자 뺌" });
    expect(store.get(id)).toMatchObject({ state: { off: ["교통"] }, versions: [{ n: 1 }, { n: 2, note: "숫자 뺌" }] });
    expect(store.get(id)!.state.at).toBeUndefined();
    await call("board_update", { id, restore: 1 });
    expect(store.get(id)!.versions.at(-1)).toMatchObject({ n: 3, spec: { parts: [{ kind: "number" }, { kind: "bars" }] } });
    expect((await call("board_keep", { id, keep: true })).error).toBe(false);
    expect((await call("board_read", { id })).text).toContain('"off":["교통"]');
    expect((await call("board_list", {})).text).toContain("모아 보기에 둠");
    expect(events).toEqual(["create", "update", "update", "keep"]);
  });
  it("틀린 칸·없는 번호는 만들지 않고 오류로", async () => {
    const { call, store, shown } = world();
    expect((await call("board_show", { title: "가", spec: { ...LEDGER, parts: [{ kind: "number", q: { app: "ledger", field: "kcal" } }] } })).error).toBe(true);
    expect((await call("board_update", { id: "zzzzzzzzzz", title: "나" })).error).toBe(true);
    expect((await call("board_update", { id: "zzzzzzzzzz" })).error).toBe(true);
    expect(store.list()).toEqual([]);
    expect(shown).toEqual([]);
  });
  it("바깥 에이전트 턴에서는 묶음째 닫힌다", () => {
    const { tools } = world();
    for (const t of tools) expect(externalBlock(BOARDS_GROUP, t)).toBeTruthy();
  });
});

describe("저장소", () => {
  it("링크와 틀린 번호는 읽지 않는다. 파일은 나만", () => {
    const { store } = world();
    const b = store.create("가", checkSpec(LEDGER));
    writeFileSync(path.join(dir, "밖.json"), readFileSync(path.join(store.dir, `${b.id}.json`)));
    symlinkSync(path.join(dir, "밖.json"), path.join(store.dir, "aaaaaaaaaa.json"));
    expect(store.get("aaaaaaaaaa")).toBeNull();
    expect(store.get("../밖")).toBeNull();
    expect(store.list().map((x) => x.id)).toEqual([b.id]);
    expect(existsSync(store.dir)).toBe(true);
  });
});

describe("모아 보기", () => {
  const keys = async (app: ReturnType<typeof world>["app"]) => ((await (await app.request("/shelf")).json()) as { items: { key: string }[] }).items.map((x) => x.key);
  it("적은 적 있는 기록 화면 + 둔 대시보드. 많이 연 것부터, 끌어서 정하면 그 차례", async () => {
    const { app, store, order, kv } = world();
    const b = store.create("러닝과 야식", checkSpec(PAIR));
    expect(await keys(app)).toEqual(["lens:body", "lens:food", "lens:money", "lens:custom-7"]);
    store.keep(b.id, true);
    order.open("lens:custom-7");
    expect((await keys(app))[0]).toBe("lens:custom-7");
    // 금방 다시 연 것은 한 번으로, 오래되면 옅어진다
    expect(order.open("lens:custom-7")).toBe(false);
    now += 28 * 86_400_000;
    expect(order.score("lens:custom-7")).toBeCloseTo(0.25);
    await app.request("/shelf/order", { method: "POST", body: JSON.stringify({ keys: ["lens:money", "lens:body", "lens:food", "lens:custom-7", "이상한 것"] }) });
    expect(JSON.parse(kv.get(SHELF_KEY)!).order).toHaveLength(4);
    // 차례를 정한 뒤 새로 둔 것은 맨 앞
    expect((await keys(app)).slice(0, 2)).toEqual([`board:${b.id}`, "lens:money"]);
    await app.request("/shelf/order", { method: "POST", body: JSON.stringify({ keys: null }) });
    expect(order.fixed).toBe(false);
  });
  it("웹 길: 읽기 · 고른 것 저장 · 두기 · 잘못된 요청", async () => {
    const { app, store } = world();
    const b = store.create("가", checkSpec(LEDGER));
    const at = `/boards/${b.id}`;
    const got = (await (await app.request(at)).json()) as { data: { kind: string }[]; today: string; board: { spec: { unit: string }; versions: object[] } };
    expect([got.data.map((x) => x.kind), got.today, got.board.spec.unit]).toEqual([["series", "series"], TODAY, "month"]);
    expect(got.board.versions[0]).not.toHaveProperty("spec");
    expect((await app.request(`${at}/state`, { method: "PUT", body: JSON.stringify({ state: { span: 6, x: 1 } }) })).status).toBe(200);
    expect(store.get(b.id)!.state).toEqual({ span: 6 });
    expect((await app.request(`${at}/state`, { method: "PUT", body: "{" })).status).toBe(400);
    expect((await app.request(`${at}/keep`, { method: "POST", body: "{}" })).status).toBe(400);
    expect((await app.request("/boards/zzzzzzzzzz")).status).toBe(404);
    expect((await app.request("/boards/..%2Fx/state", { method: "PUT", body: "{}" })).status).toBe(400);
    expect((await app.request("/shelf/open", { method: "POST", body: JSON.stringify({ key: "lens:../x" }) })).status).toBe(400);
  });
});
