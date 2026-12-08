// 기록 저장소 시험(U22). 시험 자료는 모두 가짜(실제 기록·이름 없음).
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import { migrate } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { CORE_APPS, RecordRegistry } from "./registry.ts";
import { RecordError, RecordStore, type RecordInput } from "./store.ts";

let repo: Repo;
let registry: RecordRegistry;
let store: RecordStore;

beforeEach(() => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrate(db);
  repo = new Repo(db);
  registry = new RecordRegistry();
  store = new RecordStore(repo, registry, new EventBus(repo));
});

/** 앱마다: 만들 값, 고칠 값(칸 하나) */
const SAMPLES: Record<string, { create: RecordInput; patch: RecordInput }> = {
  ledger: { create: { date: "2026-12-01", kind: "expense", amount: 12000, category: "식비", method: "신용카드", memo: "점심" }, patch: { amount: 13000 } },
  diary: { create: { date: "2026-12-01", title: "가짜 하루", mood: "🙂", people: ["가나"], tags: ["산책"], bodyMd: "# 오늘\n걷기" }, patch: { title: "고친 하루" } },
  calendar: { create: { title: "가짜 모임", date: "2026-12-03", startTime: "19:00", endDate: "2026-12-03", repeat: "매달" }, patch: { place: "어딘가" } },
  meal: { create: { date: "2026-12-01", slot: "점심", food: "김치찌개", kcal: 600, rating: 4 }, patch: { food: "된장찌개" } },
  reading: { create: { title: "가짜 책", author: "가짜 저자", status: "읽는 중", started: "2026-11-20" }, patch: { status: "done", finished: "2026-12-01" } },
  travel: { create: { title: "가짜 여행", startDate: "2026-11-28", endDate: "2026-11-30", place: "바닷가", tags: ["가족"] }, patch: { note: "비 옴" } },
  memo: { create: { title: "가짜 메모", bodyMd: "- 우유", tags: ["장보기"], pinned: true, date: "2026-12-01" }, patch: { pinned: false } },
};

describe("기록 저장소", () => {
  it("레지스트리가 7개 앱을 내고 할 일 앱은 없다", () => {
    expect(registry.list().map((a) => a.app)).toEqual(["ledger", "diary", "calendar", "meal", "reading", "travel", "memo"]);
    expect(registry.list().map((a) => a.label)).toEqual(["가계부", "일기", "캘린더", "식사", "독서", "여행", "메모"]);
    expect(registry.get("todo")).toBeUndefined();
    expect(registry.list().some((a) => /할 ?일|todo/i.test(a.app + a.label))).toBe(false);
    for (const a of registry.list()) {
      expect(a.icon).toBeTruthy();
      expect(a.fields.length).toBeGreaterThan(0);
      expect(a.table).toBe(`rec_${a.app}`);
    }
    expect(Object.keys(SAMPLES)).toEqual(CORE_APPS.map((a) => a.app));
  });

  it("레지스트리에 겹치는 이름·경로 낱말은 못 넣고, 뒤 단위 앱은 더할 수 있다", () => {
    expect(() => registry.register({ ...CORE_APPS[0]!, app: "ledger" })).toThrow();
    expect(() => registry.register({ app: "lines", label: "x", icon: "x", fields: [] })).toThrow();
    registry.register({ app: "videos", label: "영상 글", icon: "video", fields: [{ key: "title", col: "title", type: "text", label: "제목" }] });
    expect(registry.get("videos")?.label).toBe("영상 글");
    expect(() => store.list("videos")).toThrow(RecordError); // 표 없는 앱은 저장소로 못 씀
  });

  for (const app of Object.keys(SAMPLES)) {
    it(`${app}: 만들기 → 목록 → 고치기 → 지우기, 감사 로그`, () => {
      const s = SAMPLES[app]!;
      const made = store.create(app, s.create);
      expect(made.id).toBeGreaterThan(0);
      expect(made.extId).toBeNull();
      expect(store.list(app).map((r) => r.id)).toEqual([made.id]);
      const fixed = store.update(app, made.id, s.patch)!;
      for (const [k, v] of Object.entries(s.patch)) expect(fixed[k]).toEqual(v);
      expect(fixed.updatedAt >= made.updatedAt).toBe(true);
      expect(store.delete(app, made.id)).toBe(true);
      expect(store.list(app)).toEqual([]);
      expect(store.delete(app, made.id)).toBe(false);
      expect(store.update(app, made.id, s.patch)).toBeUndefined();
      const audit = repo.listAudit().filter((a) => a.target === `${app}:${made.id}`).map((a) => a.action);
      expect(audit).toEqual(expect.arrayContaining(["records.created", "records.updated", "records.deleted"]));
    });

    it(`${app}: 같은 ext_id 로 두 번 넣으면 한 줄만 남고 두 번째 값으로 고쳐진다`, () => {
      const s = SAMPLES[app]!;
      const a = store.upsertByExtId(app, "sheet-row-7", s.create);
      const b = store.upsertByExtId(app, " sheet-row-7 ", { ...s.create, ...s.patch });
      expect(a.created).toBe(true);
      expect(b.created).toBe(false);
      expect(b.record.id).toBe(a.record.id);
      expect(store.list(app)).toHaveLength(1);
      for (const [k, v] of Object.entries(s.patch)) expect(b.record[k]).toEqual(v);
      // 그냥 만들기로 같은 ext_id 는 거절, 빈 ext_id 는 겹쳐도 됨(UNIQUE 에서 빠짐)
      expect(() => store.create(app, s.create, { extId: "sheet-row-7" })).toThrow(RecordError);
      store.create(app, s.create, { extId: "" });
      store.create(app, s.create, { extId: "  " });
      expect(store.list(app)).toHaveLength(3);
      expect(store.list(app).filter((r) => r.extId === null)).toHaveLength(2);
    });

    it(`${app}: record_lines 의 줄로 만든 기록을 source_line_id 로 찾는다`, () => {
      const line = store.addLine({ text: "가짜 한 줄", via: "text" });
      const other = store.addLine({ text: "다른 줄", via: "voice" });
      const r = store.create(app, SAMPLES[app]!.create, { sourceLineId: line.id });
      store.create(app, SAMPLES[app]!.create, { sourceLineId: other.id });
      store.create(app, SAMPLES[app]!.create);
      expect(r.sourceLineId).toBe(line.id);
      expect(store.list(app, { sourceLineId: line.id }).map((x) => x.id)).toEqual([r.id]);
      expect(store.recordsByLine(line.id)).toEqual({ [app]: [r] });
      expect(() => store.create(app, SAMPLES[app]!.create, { sourceLineId: 9999 })).toThrow(RecordError);
    });
  }

  it("한 줄 하나로 여러 앱에 넣은 기록을 모두 찾고, 그 줄로 지울 수 있다", () => {
    const line = store.addLine({ text: "점심 김치찌개 12,000원", via: "text", parsed: { rule: "money" } });
    const l = store.create("ledger", SAMPLES.ledger!.create, { sourceLineId: line.id });
    const m = store.create("meal", { ...SAMPLES.meal!.create, ledgerId: l.id }, { sourceLineId: line.id });
    store.create("memo", SAMPLES.memo!.create);
    expect(Object.keys(store.recordsByLine(line.id)).sort()).toEqual(["ledger", "meal"]);
    expect(store.setLineStatus(line.id, "applied")?.status).toBe("applied");
    expect(store.getLine(line.id)).toMatchObject({ text: "점심 김치찌개 12,000원", via: "text", status: "applied", parsed: { rule: "money" } });
    expect(store.deleteByLine(line.id)).toBe(2);
    expect(store.get("meal", m.id)).toBeUndefined();
    expect(store.list("memo")).toHaveLength(1);
    expect(() => store.addLine({ text: "x", via: "fax" as "text" })).toThrow(RecordError);
  });

  it("가계부 월 합계는 그 달 지출만 더한다(수입·이체·다른 달·다른 통화 빠짐)", () => {
    const add = (date: string, kind: string, amount: number, currency = "KRW") => store.create("ledger", { date, kind, amount, currency });
    add("2026-12-01", "expense", 12000);
    add("2026-12-15", "지출", 8000); // 화면 글로도 받는다
    add("2026-12-31", "expense", 500);
    add("2026-12-10", "income", 3_000_000);
    add("2026-12-20", "transfer", 400_000);
    add("2026-11-30", "expense", 99_999);
    add("2027-01-01", "expense", 77_777);
    add("2026-12-05", "expense", 10, "USD");
    expect(store.ledgerMonth("2026-12")).toEqual({ month: "2026-12", currency: "KRW", expense: 20500, income: 3_000_000, net: 2_979_500, count: 5 });
    expect(store.ledgerMonth("2026-12", "USD").expense).toBe(10);
    expect(store.ledgerMonth("2026-02").expense).toBe(0);
    expect(() => store.ledgerMonth("2026-13")).toThrow(RecordError);
  });

  it("식사에 가계부 줄(ledger_id)을 붙이고, 없는 줄은 거절하고, 가계부를 지우면 끊긴다", () => {
    const l = store.create("ledger", SAMPLES.ledger!.create);
    const m = store.create("meal", { ...SAMPLES.meal!.create, ledgerId: l.id });
    expect(m.ledgerId).toBe(l.id);
    expect(store.update("meal", m.id, { ledgerId: null })!.ledgerId).toBeNull();
    expect(store.update("meal", m.id, { ledgerId: l.id })!.ledgerId).toBe(l.id);
    expect(() => store.create("meal", { ...SAMPLES.meal!.create, ledgerId: 9999 })).toThrow(/가계부 9999번이 없어요/);
    store.delete("ledger", l.id);
    expect(store.get("meal", m.id)!.ledgerId).toBeNull();
  });

  it("gaps(date): 일기·가계부가 없는 날은 두 앱, 하나 쓰면 남은 하나, 다 쓰면 빈 배열", () => {
    expect(store.gaps("2026-12-08").map((g) => g.app).sort()).toEqual(["diary", "ledger"]);
    store.create("meal", { date: "2026-12-08", slot: "아침", food: "토스트" }); // 식사는 빈 곳 대상이 아님
    store.create("diary", { date: "2026-12-07", title: "어제" }); // 다른 날
    expect(store.gaps("2026-12-08").map((g) => g.app).sort()).toEqual(["diary", "ledger"]);
    store.create("diary", { date: "2026-12-08", title: "오늘" });
    expect(store.gaps("2026-12-08")).toEqual([{ app: "ledger", label: "가계부", icon: "wallet" }]);
    store.create("ledger", { date: "2026-12-08", kind: "expense", amount: 1000 });
    expect(store.gaps("2026-12-08")).toEqual([]);
    expect(() => store.gaps("어제")).toThrow(RecordError);
  });

  it("날짜 범위: 가계부는 날짜 안, 캘린더·여행은 기간이 겹치는 것", () => {
    for (const d of ["2026-11-30", "2026-12-01", "2026-12-07", "2026-12-08"]) store.create("ledger", { date: d, kind: "expense", amount: 1 });
    expect(store.list("ledger", { from: "2026-12-01", to: "2026-12-07" }).map((r) => r.date)).toEqual(["2026-12-07", "2026-12-01"]);
    store.create("travel", { title: "걸친 여행", startDate: "2026-11-29", endDate: "2026-12-02" });
    store.create("travel", { title: "하루 여행", startDate: "2026-11-25" });
    expect(store.list("travel", { from: "2026-12-01", to: "2026-12-31" }).map((r) => r.title)).toEqual(["걸친 여행"]);
    expect(() => store.list("ledger", { from: "12월" })).toThrow(RecordError);
  });

  it("검사: 필수 칸·모르는 칸·틀린 값·0 이하 금액을 거절하고 화면 글은 코드로 바꾼다", () => {
    expect(() => store.create("ledger", { date: "2026-12-01", kind: "expense" })).toThrow(/금액/);
    expect(() => store.create("ledger", { date: "2026-12-01", amount: -5 })).toThrow(/0보다/);
    expect(() => store.create("diary", { date: "2026-02-30" })).toThrow(/날짜/);
    expect(() => store.create("memo", { nope: 1 })).toThrow(/모르는 칸/);
    expect(() => store.create("meal", { date: "2026-12-01", slot: "야식" })).toThrow(/아침·점심·저녁·간식/);
    expect(() => store.create("reading", { title: "x", rating: 6 })).toThrow(/1~5/);
    expect(() => store.update("calendar", store.create("calendar", SAMPLES.calendar!.create).id, { title: "" })).toThrow(/꼭/);
    const l = store.create("ledger", { date: "2026-12-01", amount: "12,000원" });
    expect(l).toMatchObject({ amount: 12000, kind: "expense", currency: "KRW", category: "" });
    expect(store.create("meal", { date: "2026-12-01", slot: "점심" }).slot).toBe("lunch");
    expect(store.create("calendar", SAMPLES.calendar!.create).repeat).toBe("monthly");
    expect(store.create("diary", { date: "2026-12-01", tags: "가, 나 ,가" }).tags).toEqual(["가", "나"]);
  });

  it("감사 로그에는 칸 이름만 남고 글 값(일기 본문)은 남지 않는다, 이벤트 records.changed", () => {
    const r = store.create("diary", { date: "2026-12-01", title: "비밀 제목", bodyMd: "아무도 몰라" });
    const a = repo.listAudit().find((x) => x.target === `diary:${r.id}`)!;
    expect(JSON.stringify(a)).not.toContain("아무도 몰라");
    expect(JSON.stringify(a)).not.toContain("비밀 제목");
    expect(repo.eventsAfter(0).some((e) => e.type === "records.changed")).toBe(true);
  });

  it("계획 셈: 기간 안 줄 수·합, where 칸 조건", () => {
    store.create("ledger", { date: "2026-12-01", amount: 1000, category: "식비" });
    store.create("ledger", { date: "2026-12-02", amount: 2000, category: "교통" });
    store.create("ledger", { date: "2026-11-02", amount: 4000, category: "식비" });
    expect(store.aggregate("ledger", { agg: "count", from: "2026-12-01", to: "2026-12-31" })).toBe(2);
    expect(store.aggregate("ledger", { agg: "sum", field: "amount", where: { category: "식비" } })).toBe(5000);
    expect(store.aggregate("reading", { agg: "count", where: { status: "완독" } })).toBe(0);
    expect(() => store.aggregate("ledger", { agg: "sum", field: "memo" })).toThrow(RecordError);
  });
});
