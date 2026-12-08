// Google 할 일·나날로그 할 일 가져오기(U48) 시험 — 가짜 Google 할 일 응답·가짜 나날로그 시트만 쓴다(실제 Google·Keychain 호출 0).
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDb } from "../../apps/core/src/db/db.ts";
import { fakeGoogle, rangeFor, type FakeGoogle } from "./google-records/fake-google.ts";
import { main, parseArgs, realDeps } from "./import-tasks.mjs";
import { realDeps as recordsDeps } from "./import-google-records.mjs";
import { fakeTasks, type FakeTasks } from "./tasks/fake.ts";

let dir: string;
let dbPath: string;
let tasks: FakeTasks;
let sheets: FakeGoogle;
let lines: string[];

const sha = (p: string) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const rows = (p = dbPath) => {
  const db = new DatabaseSync(p, { readOnly: true });
  try {
    return db.prepare("SELECT title, notes, due_date, due_time, status, done_at, source, source_ref FROM todos ORDER BY source, source_ref").all() as Record<string, string | null>[];
  } finally {
    db.close();
  }
};
const count = (p = dbPath) => rows(p).length;

// 나날로그 할 일 시트 한 탭 — 칸: 할 일·마감일·시각·완료·완료일·목록·중요·메모·ID
const NANALOG_ROWS = [
  ["가짜 장보기 목록 정리", "2026-12-20", "09:30", false, "", "집", true, "우유 사기", "nrow-1"],
  ["가짜 보고서 초안", "", "", false, "", "일", false, "", "nrow-2"],
];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-import-tasks-"));
  dbPath = path.join(dir, "otto.db");
  openDb(dbPath).close();
  lines = [];
  tasks = fakeTasks([
    {
      list: { id: "L1", title: "가짜 개인" },
      tasks: [
        { id: "t1", title: "가짜 책 반납", notes: "도서관", status: "needsAction", due: "2026-12-15T00:00:00.000Z" },
        { id: "t2", title: "가짜 청소", status: "needsAction" },
        { id: "t3", title: "가짜 끝난 일", status: "completed", completed: "2026-12-01T03:00:00.000Z", due: "2026-11-30T00:00:00.000Z" },
      ],
    },
    {
      list: { id: "L2", title: "가짜 일" },
      tasks: [
        { id: "t4", title: "가짜 메일 답장", notes: "A 팀", status: "needsAction", due: "2026-12-31T00:00:00.000Z" },
        { id: "t5", title: "가짜 정산", status: "needsAction" },
      ],
    },
  ]);
  sheets = fakeGoogle([{ id: "sheet-todo", name: "가짜 나날로그 할 일", prop: "todo", ranges: { [rangeFor("할 일", 8)]: NANALOG_ROWS } }]);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const run = (args: string[] = []) => main(["--db", dbPath, ...args], { tasksApi: () => tasks.api, nanalogApi: () => sheets.api, log: (s) => lines.push(s) });

describe("--apply", () => {
  it("끝난 것을 뺀 6줄이 source 별로 생기고, 두 번 돌려도 6줄이다", async () => {
    const rep = await run(["--apply"]);
    const r = rows();
    expect(r).toHaveLength(6);
    expect(r.filter((x) => x.source === "google")).toHaveLength(4);
    expect(r.filter((x) => x.source === "nanalog")).toHaveLength(2);
    expect(rep.sources.map((s) => [s.source, s.created])).toEqual([["google", 4], ["nanalog", 2]]);
    expect(r.every((x) => x.status === "open")).toBe(true);

    const rep2 = await run(["--apply"]);
    expect(count()).toBe(6);
    expect(rep2.sources.map((s) => [s.created, s.existing])).toEqual([[0, 4], [0, 2]]);
  });

  it("가져온 할 일은 시각이 있어도 알림 시각(remind_at)이 null 그대로다(G3-3)", async () => {
    await run(["--apply"]);
    const db = new DatabaseSync(dbPath);
    try {
      const r = db.prepare("SELECT due_time, remind_at FROM todos").all() as { due_time: string | null; remind_at: string | null }[];
      expect(r.some((x) => x.due_time === "09:30")).toBe(true);
      expect(r.every((x) => x.remind_at === null)).toBe(true);
    } finally {
      db.close();
    }
  });

  it("마감 날짜가 due_date 로, 시각이 due_time 으로, 목록 이름이 메모 앞머리로 옮겨진다", async () => {
    await run(["--apply"]);
    const by = (ref: string) => rows().find((x) => x.source_ref === ref)!;
    expect(by("L1:t1")).toMatchObject({ title: "가짜 책 반납", due_date: "2026-12-15", notes: "[가짜 개인] 도서관", source: "google" });
    expect(by("L1:t2")).toMatchObject({ due_date: null, notes: "[가짜 개인]" });
    expect(by("L2:t4")).toMatchObject({ due_date: "2026-12-31", notes: "[가짜 일] A 팀" });
    expect(by("nrow-1")).toMatchObject({ source: "nanalog", due_date: "2026-12-20", due_time: "09:30", notes: "[집 ★] 우유 사기" });
    expect(by("nrow-2")).toMatchObject({ due_date: null, due_time: null, notes: "[일]" });
  });

  it("--include-done 이면 끝난 것까지 7줄, 끝난 줄은 done·done_at", async () => {
    await run(["--apply", "--include-done"]);
    expect(count()).toBe(7);
    const done = rows().find((x) => x.source_ref === "L1:t3")!;
    expect(done).toMatchObject({ status: "done", due_date: "2026-11-30", done_at: "2026-12-01T03:00:00.000Z" });
    // 끝난 것 없이 먼저 돌린 뒤 --include-done 으로 다시 돌려도 중복 없이 1줄만 늘어난다
  });

  it("먼저 기본으로 돌린 뒤 --include-done 을 돌리면 끝난 1줄만 더해진다", async () => {
    await run(["--apply"]);
    await run(["--apply", "--include-done"]);
    expect(count()).toBe(7);
  });

  it("이미 있는 줄은 고치지 않는다(OTTO 에서 고친 것을 덮지 않음)", async () => {
    await run(["--apply"]);
    const db = new DatabaseSync(dbPath);
    db.prepare("UPDATE todos SET title = '내가 고친 제목', status = 'done' WHERE source_ref = 'L1:t1'").run();
    db.close();
    await run(["--apply"]);
    expect(rows().find((x) => x.source_ref === "L1:t1")).toMatchObject({ title: "내가 고친 제목", status: "done" });
  });

  it("--only 로 출처를 고른다", async () => {
    await run(["--apply", "--only", "nanalog"]);
    expect(rows().map((x) => x.source)).toEqual(["nanalog", "nanalog"]);
    expect(tasks.calls).toHaveLength(0);
  });

  it("쪽을 나누어 와도 모두 읽는다", async () => {
    tasks = fakeTasks(
      [{ list: { id: "L1", title: "가짜 개인" }, tasks: Array.from({ length: 5 }, (_, i) => ({ id: `p${i}`, title: `가짜 ${i}`, status: "needsAction" as const })) }],
      { pageSize: 2 },
    );
    await run(["--apply", "--only", "google"]);
    expect(count()).toBe(5);
  });

  it("ID 없는 나날로그 줄·제목 빈 줄은 건너뛰고 알린다", async () => {
    sheets = fakeGoogle([
      { id: "s", name: "가짜", prop: "todo", ranges: { [rangeFor("할 일", 8)]: [["가짜 ID 없음", "", "", false, "", "", false, "", ""], ["", "", "", false, "", "", true, "메모만", "nrow-9"]] } },
    ]);
    const rep = await run(["--apply", "--only", "nanalog"]);
    expect(count()).toBe(0);
    expect(rep.sources[0]!.skipped).toHaveLength(2);
  });

  it("나날로그 할 일 파일이 안 보이면 주의만 알리고 Google 쪽은 그대로 한다", async () => {
    sheets = fakeGoogle([]);
    const rep = await run(["--apply"]);
    expect(count()).toBe(4);
    expect(rep.sources[1]!.warnings[0]).toMatch(/안 보여요/);
  });
});

describe("--dry-run(기본)", () => {
  it("DB 를 바꾸지 않는다 — 파일 바이트가 같고, 보고는 넣을 줄 수를 낸다", async () => {
    const before = sha(dbPath);
    const rep = await run();
    expect(rep.apply).toBe(false);
    expect(sha(dbPath)).toBe(before);
    expect(count()).toBe(0);
    expect(rep.sources.reduce((n, s) => n + s.created, 0)).toBe(6);
    expect(lines[0]).toMatch(/dry-run/);
  });

  it("이미 가져온 DB 에 dry-run 하면 넣을 것 0, DB 는 그대로", async () => {
    await run(["--apply"]);
    const before = sha(dbPath);
    const rep = await run(["--dry-run"]);
    expect(sha(dbPath)).toBe(before);
    expect(rep.sources.reduce((n, s) => n + s.created, 0)).toBe(0);
  });

  it("DB 파일이 없으면 dry-run 은 만들지 않고, --apply 는 거절한다", async () => {
    fs.rmSync(dbPath);
    await run();
    expect(fs.existsSync(dbPath)).toBe(false);
    await expect(run(["--apply"])).rejects.toThrow(/OTTO DB 가 없어요/);
  });
});

describe("커넥터 주입", () => {
  it("실제 Google·Keychain 호출이 0건이고 가짜 fetch 는 읽기(GET)만 받는다", async () => {
    const realFetch = vi.spyOn(globalThis, "fetch");
    const k1 = vi.spyOn(realDeps, "tasksApi");
    const k2 = vi.spyOn(realDeps, "nanalogApi");
    const k3 = vi.spyOn(recordsDeps, "api");
    await run(["--apply", "--include-done"]);
    expect(realFetch).not.toHaveBeenCalled();
    expect(k1).not.toHaveBeenCalled();
    expect(k2).not.toHaveBeenCalled();
    expect(k3).not.toHaveBeenCalled();
    expect(tasks.calls.length).toBeGreaterThan(0);
    expect(sheets.calls.length).toBeGreaterThan(0);
    expect(tasks.tokenCalls()).toBe(tasks.calls.length);
    for (const c of [...tasks.calls, ...sheets.calls]) expect(c.method).toBe("GET");
    for (const c of tasks.calls) expect(new URL(c.url).host).toBe("tasks.googleapis.com");
  });
});

describe("옵션", () => {
  it("parseArgs", () => {
    expect(parseArgs([])).toEqual({ apply: false, includeDone: false, db: null, only: [] });
    expect(parseArgs(["--apply", "--include-done", "--only", "google"])).toMatchObject({ apply: true, includeDone: true, only: ["google"] });
    expect(() => parseArgs(["--nope"])).toThrow(/모르는 옵션/);
    expect(() => parseArgs(["--only", "x"])).toThrow(/모르는 출처/);
  });
});

describe("CLI", () => {
  it("모르는 옵션이면 exit 1", async () => {
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync(process.execPath, [fileURLToPath(new URL("./import-tasks.mjs", import.meta.url)), "--only", "nope"], { encoding: "utf8" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/모르는 출처/);
  });
});
