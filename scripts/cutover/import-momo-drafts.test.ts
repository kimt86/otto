// 모모 나날로그 초안 → 일기 가져오기 시험 — 합성 초안만 쓴다(실제 자료 0).
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../../apps/core/src/db/db.ts";
import { main, parseArgs } from "./import-momo-drafts.mjs";
import { CustomStore } from "../../apps/core/src/records/custom.ts";
import { Repo } from "../../apps/core/src/db/repo.ts";
import { composeDiary, sheetDate, type Draft } from "./momo-drafts/run.ts";

let dir: string;
let dbPath: string;
let lines: string[];

const sha = (p: string) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const diary = () => {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return db.prepare("SELECT date, title, body_md, tags, people, ext_id, created_at, updated_at FROM rec_diary ORDER BY date, id").all() as Record<string, string>[];
  } finally {
    db.close();
  }
};

const MEETING_HEADER = ["날짜", "제목", "참석자", "안건", "결정사항", "장소", "회의 전문", "ID"];
const ACTION_HEADER = ["날짜", "할 일", "담당", "마감", "상태", "완료", "ID"];
const DIARY_HEADER = ["날짜", "제목", "기분", "날씨", "장소", "사람", "태그", "본문", "ID"];

// 이미 옮긴 날: 일기 행이 있음
const DONE_DAY: Draft = {
  date: "2030-01-02",
  createdAt: "2030-01-02T21:00:00.000Z",
  notes: ["가짜 메모"],
  apps: [
    {
      app: "일기",
      tab: "일기",
      header: DIARY_HEADER,
      body: { column: 7, columnName: "본문" },
      rows: [{ id: "d1", values: ["2030-01-02", "가짜 하루", "", "", "", "", "", "", "d1"], status: "written", body: { text: "가짜 일기 본문 첫 줄\n둘째 줄" } }],
    },
  ],
};
// 다른 날: 일기 행이 있지만 rec_diary 본문이 다름
const DIFF_DAY: Draft = {
  ...DONE_DAY,
  date: "2030-01-03",
  apps: [{ ...DONE_DAY.apps![0]!, rows: [{ ...DONE_DAY.apps![0]!.rows![0]!, body: { text: "초안 쪽 다른 본문" } }] }],
};
// 본문 없는 일기 행(시트 날짜가 일련번호, 본문 칸 빔) — 제목만 대 본다
const NOBODY_DAY: Draft = {
  ...DONE_DAY,
  date: "2030-01-01",
  apps: [{ ...DONE_DAY.apps![0]!, rows: [{ id: "d0", values: [47119, "가짜 제목만", "", "", "", "", "", "", "d0"], status: "written" }] }],
};
// 옮길 날: 회의록 2개(하나는 지움)·액션 아이템·일정 후보·메모
const MEET_DAY: Draft = {
  date: "2030-01-04",
  createdAt: "2030-01-04T21:00:30.000Z",
  events: [
    { title: "가짜 점검", date: "2030-01-10", time: "14:00", endTime: "15:00", place: "가짜 회의실", note: "회의에서 나옴", uncertain: true, status: "new" },
    { title: "지운 일정", date: "2030-01-11", status: "removed" },
  ],
  notes: ["가짜 확인할 것"],
  apps: [
    {
      id: "appM",
      app: "회의록",
      tab: "회의록",
      header: MEETING_HEADER,
      body: { column: 6, columnName: "회의 전문" },
      rows: [
        { id: "m1", values: ["2030-01-04", "가짜 주간 회의", "가 · 나", "안건 하나\n안건 둘", "결정 하나", "", "", "m1"], status: "new", body: { docName: "x", text: "가짜 회의 전문 내용" } },
        { id: "m2", values: ["2030-01-04", "지운 회의", "", "", "", "", "", "m2"], status: "removed" },
      ],
    },
    {
      id: "appA",
      app: "회의록",
      tab: "액션 아이템",
      header: ACTION_HEADER,
      rows: [
        { id: "a1", values: ["2030-01-04", "가짜 자료 보내기", "가", "2030-01-08", "하는 중", false, "a1"], status: "new" },
        { id: "a2", values: ["2030-01-04", "가짜 끝난 일", "", "", "", true, "a2"], status: "written" },
        { id: "a3", values: [47490, "가짜 목록 밖 상태", "", "", "보류", false], status: "new" },
      ],
    },
  ],
};
// 일정 후보만 있는 날
const EVENT_DAY: Draft = { date: "2030-01-05", createdAt: "2030-01-05T21:00:00.000Z", events: [{ title: "가짜 병원", date: "2030-01-06", time: null, status: "new" }], notes: [], written: [] };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-momo-drafts-"));
  dbPath = path.join(dir, "otto.db");
  const db = openDb(dbPath);
  const kv = db.prepare("INSERT INTO kv (key, value) VALUES (?, ?)");
  for (const d of [NOBODY_DAY, DONE_DAY, DIFF_DAY, MEET_DAY, EVENT_DAY]) kv.run(`nanalog.draft:${d.date}`, JSON.stringify(d));
  const ins = db.prepare("INSERT INTO rec_diary (date, title, body_md, tags, ext_id, created_at, updated_at) VALUES (?, ?, ?, '[]', ?, 't', 't')");
  ins.run("2030-01-01", "가짜 제목만", "OTTO 쪽에만 있는 본문", "nanalog:diary:x0");
  ins.run("2030-01-02", "가짜 하루", "가짜 일기 본문 첫 줄  \n둘째 줄\n", "nanalog:diary:x1");
  ins.run("2030-01-03", "가짜 하루", "OTTO 쪽 본문", "nanalog:diary:x2");
  // 합성 사용자 앱(운영 앱과 같은 칸 꼴)
  const custom = new CustomStore(new Repo(db));
  custom.createApp({
    name: "회의록 · 회의록",
    spec: {
      format: 1,
      date: "date",
      cols: [
        { key: "date", header: "날짜", kind: "date", required: true },
        { key: "title", header: "제목", kind: "text", required: true },
        { key: "attendees", header: "참석자", kind: "list" },
        { key: "topic", header: "안건", kind: "longtext" },
        { key: "decision", header: "결정사항", kind: "longtext" },
        { key: "place", header: "장소", kind: "text" },
        { key: "minutes", header: "회의 전문", kind: "doc" },
      ],
    },
  });
  custom.createApp({
    name: "회의록 · 액션 아이템",
    spec: {
      format: 1,
      date: "date",
      cols: [
        { key: "date", header: "날짜", kind: "date", required: true },
        { key: "item", header: "할 일", kind: "text", required: true },
        { key: "owner", header: "담당", kind: "text" },
        { key: "due", header: "마감", kind: "date" },
        { key: "status", header: "상태", kind: "select", options: ["할 일", "하는 중", "끝"] },
        { key: "done", header: "완료", kind: "check" },
      ],
    },
  });
  db.close();
  lines = [];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("parseArgs", () => {
  it("기본은 dry-run", () => {
    expect(parseArgs([])).toEqual({ apply: false, db: null });
    expect(parseArgs(["--apply", "--db", "x.db"])).toEqual({ apply: true, db: "x.db" });
    expect(() => parseArgs(["--nope"])).toThrow(/모르는 옵션/);
  });
});

describe("composeDiary", () => {
  it("회의록·액션 아이템·일정 후보·메모를 절로 묶고 지운 것은 뺀다", () => {
    const c = composeDiary(MEET_DAY)!;
    expect(c.title).toBe("가짜 주간 회의");
    expect(c.bodyMd).toContain("## 회의록 · 가짜 주간 회의");
    expect(c.bodyMd).toContain("- 참석자: 가 · 나");
    expect(c.bodyMd).toContain("- 안건:\n  안건 하나\n  안건 둘");
    expect(c.bodyMd).toContain("### 회의 전문\n\n가짜 회의 전문 내용");
    expect(c.bodyMd).toContain("- [ ] 가짜 자료 보내기 (담당 가, 마감 2030-01-08, 상태 하는 중)");
    expect(c.bodyMd).toContain("- [x] 가짜 끝난 일");
    expect(c.bodyMd).toContain("- 2030-01-10 14:00~15:00 가짜 점검 — 장소 가짜 회의실 · 회의에서 나옴 · 확실하지 않음");
    expect(c.bodyMd).toContain("## 확인 필요 메모\n\n- 가짜 확인할 것");
    expect(c.bodyMd).not.toContain("지운");
    expect(c.bodyMd.indexOf("## 회의록")).toBeLessThan(c.bodyMd.indexOf("## 액션 아이템"));
    expect(c.bodyMd.indexOf("## 액션 아이템")).toBeLessThan(c.bodyMd.indexOf("## 일정 후보"));
  });
  it("회의가 없으면 첫 일정 후보 제목, 쓸 것이 없으면 null", () => {
    expect(composeDiary(EVENT_DAY)!.title).toBe("가짜 병원");
    expect(composeDiary({ date: "2030-01-09", events: [{ title: "x", status: "removed" }] })).toBeNull();
  });
});

const customRows = () => {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    return (db.prepare("SELECT a.name, r.date, r.data_json, r.ext_id, r.created_at FROM custom_rows r JOIN custom_apps a ON a.id = r.app_id ORDER BY r.id").all() as Record<string, string>[]).map((r) => ({
      name: r.name,
      ext_id: r.ext_id,
      created_at: r.created_at,
      data: JSON.parse(r.data_json!) as Record<string, unknown>,
    }));
  } finally {
    db.close();
  }
};

describe("sheetDate", () => {
  it("시트 일련번호를 날짜로", () => {
    expect(sheetDate(46324)).toBe("2026-10-29");
    expect(sheetDate(" 2030-01-04 ")).toBe("2030-01-04");
  });
});

describe("main", () => {
  it("2단계: status new 인 회의록·액션 아이템만 사용자 앱에 written 행과 같은 꼴로, 다시 돌려도 한 번", async () => {
    await main(["--apply", "--db", dbPath], { log: (l) => lines.push(l) });
    const rows = customRows();
    expect(rows.map((r) => [r.name, r.ext_id])).toEqual([
      ["회의록 · 회의록", "momo-draft:2030-01-04:appM:m1"],
      ["회의록 · 액션 아이템", "momo-draft:2030-01-04:appA:a1"],
      ["회의록 · 액션 아이템", "momo-draft:2030-01-04:appA:a3"],
    ]);
    expect(rows[0]!.data).toEqual({
      date: "2030-01-04",
      title: "가짜 주간 회의",
      attendees: ["가 · 나"],
      topic: "안건 하나\n안건 둘",
      decision: "결정 하나",
      minutes: "가짜 회의 전문 내용",
    });
    expect(Object.keys(rows[0]!.data)).toEqual(["date", "title", "attendees", "topic", "decision", "minutes"]);
    expect(rows[1]!.data).toEqual({ date: "2030-01-04", item: "가짜 자료 보내기", owner: "가", due: "2030-01-08", status: "하는 중", done: false });
    expect(rows[0]!.created_at).toBe("2030-01-04T21:00:30.000Z");
    expect(rows[2]!.data).toEqual({ date: "2030-01-07", item: "가짜 목록 밖 상태", done: false });
    expect(lines.join("\n")).toMatch(/상태 값이 고를 수 있는 값 밖이라 비움/);

    const again = await main(["--apply", "--db", dbPath], { log: () => {} });
    expect(customRows()).toHaveLength(3);
    expect(again.rows.map((r) => r.action)).toEqual(["exists", "exists", "exists"]);
  });

  it("dry-run 은 원본 DB 를 바꾸지 않고 셈은 같다", async () => {
    const before = sha(dbPath);
    const r = await main(["--db", dbPath], { log: (l) => lines.push(l) });
    expect(sha(dbPath)).toBe(before);
    expect(r.apply).toBe(false);
    expect(r.days.map((d) => [d.date, d.action])).toEqual([
      ["2030-01-01", "same"],
      ["2030-01-02", "same"],
      ["2030-01-03", "differs"],
      ["2030-01-04", "created"],
      ["2030-01-05", "created"],
    ]);
    expect(diary()).toHaveLength(3);
    expect(r.days[0]!.note).toMatch(/제목만/);
    expect(lines[0]).toMatch(/dry-run/);
  });

  it("--apply 는 옮길 날만 넣고, 다시 돌려도 겹치지 않으며 있던 줄은 그대로", async () => {
    await main(["--apply", "--db", dbPath], { log: () => {} });
    const rows = diary();
    expect(rows).toHaveLength(5);
    const meet = rows.find((r) => r.ext_id === "momo-draft:2030-01-04")!;
    expect(meet.title).toBe("가짜 주간 회의");
    expect(JSON.parse(meet.tags!)).toEqual(["모모 초안"]);
    expect(JSON.parse(meet.people!)).toEqual([]);
    expect(meet.created_at).toBe("2030-01-04T21:00:30.000Z");
    expect(meet.updated_at).toBe("2030-01-04T21:00:30.000Z");
    expect(rows.find((r) => r.ext_id === "nanalog:diary:x2")!.body_md).toBe("OTTO 쪽 본문");
    expect(rows.some((r) => r.ext_id === "momo-draft:2030-01-02" || r.ext_id === "momo-draft:2030-01-03")).toBe(false);

    const again = await main(["--apply", "--db", dbPath], { log: () => {} });
    expect(diary()).toHaveLength(5);
    expect(again.days.filter((d) => d.action === "exists").map((d) => d.date)).toEqual(["2030-01-04", "2030-01-05"]);
  });
});
