// 직접 만드는 앱 저장소 시험(U23). 시험 자료는 모두 가짜.
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { checkCustomSpec, CustomStore } from "./custom.ts";
import { RecordRegistry } from "./registry.ts";
import { RecordError, RecordStore } from "./store.ts";

let repo: Repo;
let store: CustomStore;

beforeEach(() => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  repo = new Repo(db);
  store = new CustomStore(repo, new EventBus(repo));
});

const WATER = {
  cols: [
    { key: "date", header: "날짜", kind: "date", required: true },
    { key: "amount", header: "양", kind: "number", unit: "ml" },
  ],
  date: "date",
  record: { title: "{amount}ml" },
};

describe("직접 만드는 앱", () => {
  it("칸 두 개로 만들고 줄을 넣으면 spec 에 없는 칸은 거절된다", () => {
    const app = store.createApp({ name: "가짜 물 마시기", spec: WATER });
    expect(app.spec.cols.map((c) => [c.key, c.kind])).toEqual([
      ["date", "date"],
      ["amount", "number"],
    ]);
    const row = store.createRow(app.id, { date: "2026-12-08", amount: "500" });
    expect(row).toMatchObject({ appId: app.id, date: "2026-12-08", data: { date: "2026-12-08", amount: 500 } });
    let err: unknown;
    try {
      store.createRow(app.id, { date: "2026-12-08", amount: 300, cups: 2 });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RecordError);
    expect((err as RecordError).problems).toEqual(["정의에 없는 칸: cups"]);
    expect(() => store.updateRow(app.id, row.id, { mood: "좋음" })).toThrow(/정의에 없는 칸/);
    expect(store.listRows(app.id)).toHaveLength(1);
  });

  it("custom_rows 도 같은 ext_id 두 번 = 한 줄(앱마다 따로)", () => {
    const a = store.createApp({ name: "가짜 앱 A", spec: WATER });
    const b = store.createApp({ name: "가짜 앱 B", spec: WATER });
    expect(store.upsertRowByExtId(a.id, " r1 ", { date: "2026-12-01", amount: 100 }).created).toBe(true);
    expect(store.upsertRowByExtId(a.id, "r1", { amount: 200 }).created).toBe(false);
    expect(store.listRows(a.id).map((r) => r.data)).toEqual([{ date: "2026-12-01", amount: 200 }]);
    expect(store.upsertRowByExtId(b.id, "r1", { date: "2026-12-01", amount: 1 }).created).toBe(true);
    expect(() => store.createRow(a.id, { date: "2026-12-02" }, { extId: "r1" })).toThrow(/ext_id/);
    // 빈 ext_id 는 NULL(UNIQUE 에서 빠짐)
    store.createRow(a.id, { date: "2026-12-02" }, { extId: "  " });
    store.createRow(a.id, { date: "2026-12-03" }, { extId: "" });
    expect(store.listRows(a.id)).toHaveLength(3);
    expect(() => repo.db.prepare("INSERT INTO custom_rows (app_id, ext_id, created_at, updated_at) VALUES (?, 'r1', 'x', 'x')").run(a.id)).toThrow();
  });

  it("칸 종류 검사(나날로그 custom 칸 종류): 필수·select·rating·check·list·duration", () => {
    const app = store.createApp({
      name: "가짜 공부",
      spec: {
        cols: [
          { key: "day", header: "날짜", kind: "date" },
          { key: "subject", header: "과목", kind: "select", options: ["영어", "수학"], required: true },
          { key: "time", header: "시간", kind: "duration" },
          { key: "focus", header: "집중", kind: "rating", max: 3 },
          { key: "done", header: "끝", kind: "check" },
          { key: "tags", header: "태그", kind: "list" },
          { key: "body", header: "본문", kind: "doc" },
        ],
        date: "day",
        views: [{ type: "list", tab: 0 }],
      },
    });
    expect((app.spec as Record<string, unknown>).views).toEqual([{ type: "list", tab: 0 }]);
    const r = store.createRow(app.id, { day: "2026-12-08", subject: "영어", time: "1:30:00", focus: 3, done: true, tags: "단어, 듣기, 단어", body: "# 가짜" });
    expect(r.data).toEqual({ day: "2026-12-08", subject: "영어", time: 5400, focus: 3, done: true, tags: ["단어", "듣기"], body: "# 가짜" });
    expect(() => store.createRow(app.id, { day: "2026-12-08" })).toThrow(/꼭 채워야/);
    expect(() => store.createRow(app.id, { subject: "과학" })).toThrow(/고를 수 있는 값/);
    expect(() => store.createRow(app.id, { subject: "수학", focus: 4 })).toThrow(/1~3/);
    expect(() => store.createRow(app.id, { subject: "수학", done: "네" })).toThrow(/참·거짓/);
    // 빈 값으로 고치면 그 칸이 빠지고, 필수 칸은 못 비운다
    expect(store.updateRow(app.id, r.id, { tags: [] })!.data.tags).toBeUndefined();
    expect(() => store.updateRow(app.id, r.id, { subject: "" })).toThrow(/꼭 채워야/);
  });

  it("정의 검사: 칸 없음·겹침·모르는 종류·사진 칸·date 가 날짜 칸 아님·record 의 없는 칸", () => {
    const bad = (spec: unknown) => () => checkCustomSpec(spec);
    expect(bad({ cols: [] })).toThrow(/칸이 하나는/);
    expect(bad({ cols: [{ key: "a", header: "A", kind: "text" }, { key: "a", header: "B", kind: "text" }] })).toThrow(/겹쳐요/);
    expect(bad({ cols: [{ key: "a", header: "A", kind: "formula" }] })).toThrow(/kind/);
    expect(bad({ cols: [{ key: "p", header: "사진", kind: "files" }] })).toThrow(/kind/);
    expect(bad({ cols: [{ key: "Bad", header: "A", kind: "text" }] })).toThrow(/key/);
    expect(bad({ cols: [{ key: "a", header: "A", kind: "text" }], date: "a" })).toThrow(/date/);
    expect(bad({ cols: [{ key: "a", header: "A", kind: "select" }] })).toThrow(/options/);
    expect(bad({ cols: [{ key: "a", header: "A", kind: "text", unit: "ml" }] })).toThrow(/unit/);
    expect(bad({ cols: [{ key: "a", header: "A", kind: "text" }], record: { title: "{b}" } })).toThrow(/그런 칸이 없어요/);
    expect(checkCustomSpec({ cols: [{ key: "a", header: "A", kind: "text", hidden: true, required: true }, { key: "b", header: "B", kind: "text" }] }).cols[0]).toEqual({ key: "a", header: "A", kind: "text", hidden: true });
  });

  it("앱 이름은 겹치지 않고, 정의 고치기는 있던 칸을 못 지우고 종류도 못 바꾼다(숨기기는 됨)", () => {
    const app = store.createApp({ name: "가짜 물", spec: WATER });
    expect(() => store.createApp({ name: "가짜 물", spec: WATER })).toThrow(/같은 이름/);
    expect(() => store.updateApp(app.id, { spec: { cols: [WATER.cols[0]], date: "date" } })).toThrow(/지울 수 없어요/);
    expect(() => store.updateApp(app.id, { spec: { cols: [WATER.cols[0], { key: "amount", header: "양", kind: "text" }], date: "date" } })).toThrow(/종류/);
    const next = store.updateApp(app.id, { name: "가짜 물 2", spec: { cols: [WATER.cols[0], { ...WATER.cols[1], hidden: true }, { key: "cup", header: "컵", kind: "text" }], date: "date" } });
    expect(next.name).toBe("가짜 물 2");
    expect(next.spec.cols.map((c) => c.key)).toEqual(["date", "amount", "cup"]);
  });

  it("날짜 범위·보관·지우기(줄도 같이)·한 줄로 찾고 지우기·감사 로그", () => {
    const app = store.createApp({ name: "가짜 기록", spec: WATER });
    store.createRow(app.id, { date: "2026-12-01", amount: 1 });
    store.createRow(app.id, { date: "2026-12-05", amount: 2 });
    const records = new RecordStore(repo, new RecordRegistry());
    const line = records.addLine({ text: "가짜 물 3", via: "text" });
    const byLine = store.createRow(app.id, { date: "2026-12-09", amount: 3 }, { sourceLineId: line.id });
    expect(() => store.createRow(app.id, { date: "2026-12-09" }, { sourceLineId: 9999 })).toThrow(/없어요/);
    expect(store.listRows(app.id, { from: "2026-12-02", to: "2026-12-31" }).map((r) => r.data.amount)).toEqual([3, 2]);
    expect(store.countRows(app.id, { from: "2026-12-01", to: "2026-12-05" })).toBe(2);
    expect(store.rowsByLine(line.id).map((r) => r.id)).toEqual([byLine.id]);
    expect(store.deleteByLine(line.id)).toBe(1);
    expect(store.setArchived(app.id, true).archivedAt).not.toBeNull();
    expect(store.listApps()).toEqual([]);
    expect(store.listApps({ archived: true }).map((a) => a.id)).toEqual([app.id]);
    expect(store.deleteApp(app.id)).toBe(true);
    expect(repo.db.prepare("SELECT COUNT(*) AS n FROM custom_rows").get()).toEqual({ n: 0 });
    const actions = repo.listAudit().map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["custom.app.created", "records.created", "records.deleted", "custom.app.archived", "custom.app.deleted"]));
    // 감사 로그에 값은 남지 않는다(칸 이름만)
    expect(JSON.stringify(repo.listAudit())).not.toContain("2026-12-05");
  });
});
