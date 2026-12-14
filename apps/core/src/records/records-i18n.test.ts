// 기록·사진·Google·달력 고르기 영어판 시험(O-51 ②-2b). 주인 언어가 en 이면 앱·칸 이름, 오류 글, 한 줄 알림이 영어,
// ko 면 지금 글 그대로(바이트 같음). 한국어 이름으로 고른 값(「지출」)은 언어와 상관없이 받는다. 시험 자료는 모두 가짜.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { calEvents } from "../calendar-pick.ts";
import { describeGoogleError } from "../google/connector.ts";
import { rangeOf } from "../google/calendar-range.ts";
import { setLanguage } from "../i18n.ts";
import { CustomStore } from "./custom.ts";
import { LineService } from "./line.ts";
import { RecordRegistry } from "./registry.ts";
import { RecordError, RecordStore } from "./store.ts";
import { WORKOUT_APP, WORKOUT_KINDS, WorkoutStore } from "./workout.ts";

const NOW = Date.parse("2026-12-08T10:00:00+09:00");
let repo: Repo;
let registry: RecordRegistry;
let records: RecordStore;
let lines: LineService;

beforeEach(() => {
  repo = new Repo(openDb(":memory:"));
  registry = new RecordRegistry();
  registry.register(WORKOUT_APP);
  const bus = new EventBus(repo);
  records = new RecordStore(repo, registry, bus);
  const workout = new WorkoutStore(repo, records, bus);
  lines = new LineService({ repo, records, registry, workout, custom: new CustomStore(repo, bus), model: null, bus, now: () => NOW });
});

afterEach(() => {
  setLanguage("ko");
});

const errOf = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    if (e instanceof RecordError) return e.message;
    throw e;
  }
  throw new Error("오류가 나지 않음");
};

describe("영어판(en)", () => {
  it("앱·칸·고를 값 이름은 지금 언어 — JSON 에도 그대로 실리고, 언어를 바꾸면 다시 읽는다", () => {
    setLanguage("en");
    const ledger = registry.get("ledger")!;
    expect(ledger.label).toBe("Ledger");
    expect(ledger.fields.find((f) => f.key === "amount")).toMatchObject({ label: "Amount", unit: "KRW" });
    expect(ledger.fields.find((f) => f.key === "kind")!.options!.map((o) => o.label)).toEqual(["Expense", "Income", "Transfer"]);
    expect(JSON.parse(JSON.stringify(registry.get("workout")))).toMatchObject({ label: "Workouts", fields: expect.arrayContaining([expect.objectContaining({ key: "hr", label: "Heart rate", json: "metrics_json" })]) });
    expect(WORKOUT_KINDS.map((k) => k.label)).toEqual(["Run", "Weights", "Body", "Workout"]);
    setLanguage("ko");
    expect(ledger.label).toBe("가계부");
    expect(JSON.parse(JSON.stringify(ledger.fields[2]))).toMatchObject({ key: "amount", label: "금액", unit: "원" });
  });

  it("값 검사 오류가 영어이고, 한국어 이름(「지출」)·영어 이름(「Expense」)으로 고른 값을 둘 다 받는다", () => {
    setLanguage("en");
    expect(errOf(() => records.create("ledger", { date: "12/01", kind: "expense", amount: 1 }))).toBe("Date(date): Dates must be YYYY-MM-DD");
    expect(errOf(() => records.create("ledger", { date: "2026-12-01", kind: "expense" }))).toBe("Amount(amount): required");
    expect(errOf(() => records.create("ledger", { date: "2026-12-01", kind: "x", amount: 1 }))).toBe("Type(kind): Allowed values: Expense·Income·Transfer");
    expect(records.create("ledger", { date: "2026-12-01", kind: "지출", amount: 1 }).kind).toBe("expense");
    expect(records.create("ledger", { date: "2026-12-01", kind: "Income", amount: 1 }).kind).toBe("income");
    expect(errOf(() => records.list("nope"))).toBe("No such record app: nope");
  });

  it("한 줄 알림·되돌리기 글이 영어(셈 꼴 포함)", async () => {
    setLanguage("en");
    const r = await lines.submit("점심 김치찌개 12,000원", { via: "text" });
    expect(r.notice).toBe("Added to Ledger(Expense ₩12,000 식비 김치찌개) · Meals(Lunch 김치찌개)");
    expect(lines.undo(r.line.id).notice).toBe("Undone — deleted 2 records");
  });

  it("Google 오류·달력 범위·제목 없는 일정", () => {
    setLanguage("en");
    expect(rangeOf("2026-12-31", "2026-12-01")).toBe("to is earlier than from");
    expect(rangeOf("2026-12-01", "2027-02-01")).toBe("You can view up to 62 days at a time");
    expect(describeGoogleError(new Error("x"))).toBe("x");
    expect(calEvents([{ id: "a", start: { dateTime: "2026-12-08T12:00:00+09:00" }, end: { dateTime: "2026-12-08T13:00:00+09:00" } }], NOW)[0]!.title).toBe("(no title)");
  });
});

describe("한국어(ko) 글은 그대로", () => {
  it("알림·오류 글 바이트 같음", async () => {
    const r = await lines.submit("점심 김치찌개 12,000원", { via: "text" });
    expect(r.notice).toBe("가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요");
    expect(lines.undo(r.line.id).notice).toBe("되돌렸어요 — 기록 2개를 지웠어요");
    expect(errOf(() => records.create("ledger", { date: "2026-12-01", kind: "x", amount: 1 }))).toBe("종류(kind): 고를 수 있는 값: 지출·수입·이체");
    expect(rangeOf("2026-12-01", "2027-02-01")).toBe("한 번에 62일까지 볼 수 있습니다");
    expect(calEvents([{ id: "a", start: { dateTime: "2026-12-08T12:00:00+09:00" }, end: { dateTime: "2026-12-08T13:00:00+09:00" } }], NOW)[0]!.title).toBe("(제목 없음)");
  });
});
