import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, MOMO_MIGRATIONS, migrate, migrateTo, V46_UNDO, V50_UNDO, V51_UNDO, V52_UNDO, V53_UNDO, V54_UNDO } from "./db.ts";

const FIXTURE = new URL("./fixtures/momo-schema-v26.sql", import.meta.url);

function version(db: DatabaseSync): number {
  return (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;
}
/** scripts/momo-schema-snapshot.mjs 와 같은 방식: sql 이 있는 줄만 문자열 순으로 */
function schema(db: DatabaseSync): string {
  const rows = (db.prepare("SELECT sql FROM sqlite_master WHERE sql IS NOT NULL").all() as { sql: string }[]).map((r) => r.sql).sort();
  return rows.map((s) => `${s};\n`).join("\n");
}

/** 모모 마이그레이션 개수(1~26 은 모모 것 그대로, OTTO 표는 27 부터) */
const MOMO_VERSION = 26;

describe("마이그레이션", () => {
  it("모모 마이그레이션이 그대로 26개고 OTTO 표는 27 부터 이어 붙는다", () => {
    expect(MOMO_MIGRATIONS).toBe(26);
    expect(MIGRATIONS.length).toBeGreaterThan(MOMO_MIGRATIONS);
  });

  it("빈 메모리 DB 를 26 까지 올리면 표 구조가 모모 고정본과 같다", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, MOMO_MIGRATIONS);
    expect(version(db)).toBe(26);
    expect(schema(db)).toBe(readFileSync(FIXTURE, "utf8"));
  });

  it("migrateTo(10) 뒤 26 까지 이어 오르면 구조가 같고, migrate 는 OTTO 표까지 오른다", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, 10);
    expect(version(db)).toBe(10);
    migrateTo(db, MOMO_MIGRATIONS);
    expect(version(db)).toBe(26);
    expect(schema(db)).toBe(readFileSync(FIXTURE, "utf8"));
    migrate(db);
    expect(version(db)).toBe(MIGRATIONS.length);
  });

  it("모모 DB(v26)를 열면 OTTO 기록 표가 더해지고 모모 표는 그대로다", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, MOMO_MIGRATIONS);
    db.prepare("INSERT INTO kv (key, value) VALUES ('momo.x', '1')").run();
    migrate(db);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(["rec_ledger", "rec_diary", "rec_calendar", "rec_meal", "rec_reading", "rec_travel", "rec_memo", "record_lines", "rec_workout", "rec_workout_sets", "custom_apps", "custom_rows"]));
    expect(db.prepare("SELECT value FROM kv WHERE key = 'momo.x'").get()).toEqual({ value: "1" });
  });

  it("이미 올라간 DB 에 migrateTo 를 낮은 값으로 불러도 내리지 않는다", () => {
    const db = new DatabaseSync(":memory:");
    migrate(db);
    migrateTo(db, 3);
    expect(version(db)).toBe(MIGRATIONS.length);
  });

  it("없는 버전은 거절한다", () => {
    const db = new DatabaseSync(":memory:");
    expect(() => migrateTo(db, MIGRATIONS.length + 1)).toThrow();
    expect(() => migrateTo(db, -1)).toThrow();
  });

  it("v27(U20): 모모 DB(v26)에 이어 오르면 프로젝트 표 셋과 project_id 칸 셋이 생기고 모모 줄은 그대로", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, MOMO_VERSION);
    db.exec("INSERT INTO aside_chats (id, title, status, created_at, updated_at) VALUES ('c1', '가짜 맡긴 일', 'done', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z')");
    migrateTo(db, 27);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(["projects", "project_repos", "project_goal_tags"]));
    const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);
    for (const t of ["aside_chats", "aside_scripts", "listen_talk_summaries"]) expect(cols(t)).toContain("project_id");
    expect(db.prepare("SELECT id, project_id FROM aside_chats").get()).toEqual({ id: "c1", project_id: null });
    expect(() => db.exec("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES ('p', 'x', 'other', 'auto', 'now')")).toThrow();
  });
  it("v32(U26): v31 DB 에 이어 오르면 목표·인생 표가 생기고, 느슨한 goal_id 는 비워지고, 이제 goals.id 만 받는다", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateTo(db, 31);
    db.exec("INSERT INTO projects (id, name, kind, created_by, created_at) VALUES ('p', '가짜', 'manual', 'user', 'now')");
    db.exec("INSERT INTO project_goal_tags (project_id, goal_id, created_at) VALUES ('p', 'loose', 'now')");
    db.exec("INSERT INTO todos (title, goal_id, created_at, updated_at) VALUES ('가짜', 'loose', 'now', 'now')");
    migrateTo(db, 32);
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    expect(tables).toEqual(expect.arrayContaining(["goals", "life_plan", "life_areas", "plan_tag_seen"]));
    expect(db.prepare("SELECT goal_id FROM todos").get()).toEqual({ goal_id: null });
    expect(db.prepare("SELECT COUNT(*) AS n FROM project_goal_tags").get()).toEqual({ n: 0 });
    expect(() => db.exec("INSERT INTO project_goal_tags (project_id, goal_id, created_at) VALUES ('p', 'loose', 'now')")).toThrow(/goal_not_found/);
    expect(() => db.exec("UPDATE todos SET goal_id = 'loose'")).toThrow(/goal_not_found/);
    db.exec("INSERT INTO goals (id, level, period_start, period_end, text, created_at, updated_at) VALUES ('g', 'week', '2026-12-07', '2026-12-13', '가짜', 'now', 'now')");
    db.exec("UPDATE todos SET goal_id = 'g'");
    db.exec("INSERT INTO project_goal_tags (project_id, goal_id, created_at) VALUES ('p', 'g', 'now')");
    expect(() => db.exec("INSERT INTO goals (id, level, period_start, period_end, text, created_at, updated_at) VALUES ('h', 'day', '2026-12-07', '2026-12-07', 'x', 'now', 'now')")).toThrow();
    expect(() => db.exec("INSERT INTO life_plan (id, direction_md, updated_at) VALUES (2, 'x', 'now')")).toThrow();
  });
});

it("v41: 실행마다 갈라진 자동 기록 이름만 모은다(토큰 수 그대로)", () => {
  const db = new DatabaseSync(":memory:");
  migrateTo(db, 40);
  const put = db.prepare("INSERT INTO cc_tokens (host, msg_id, session_id, project, model, at, input, cache_write, cache_read, output, sub) VALUES ('h', ?, 's', ?, 'm', '2026-12-01T00:00:00Z', 10, 0, 0, 1, 0)");
  ["kit-123 (자동)", "call-ab12cd_x (자동)", "akadia-studio (자동)", "akadia-studio", "kit-123", "kit-app (자동)", "call-center (자동)"].forEach((p, i) => put.run(`m${i}`, p));
  migrateTo(db, 41);
  expect(db.prepare("SELECT project, COUNT(*) AS n, SUM(input) AS t FROM cc_tokens GROUP BY project ORDER BY project").all().map((r) => ({ ...r }))).toEqual([
    { project: "akadia-studio", n: 1, t: 10 },
    { project: "akadia-studio (자동)", n: 3, t: 30 },
    { project: "call-center (자동)", n: 1, t: 10 },
    { project: "kit-123", n: 1, t: 10 },
    { project: "kit-app (자동)", n: 1, t: 10 },
  ]);
});

it("v42: ACP 대화 칸 표(acp_items) — 같은 칸은 바꿔 끼우고, 되돌리기는 표를 지운다", () => {
  const db = new DatabaseSync(":memory:");
  migrateTo(db, 42);
  const put = db.prepare("INSERT INTO acp_items (host, session_id, item_id, ord, rev, at, data) VALUES ('h', 's', ?, ?, ?, 'now', '{}') ON CONFLICT(host, session_id, item_id) DO UPDATE SET rev = excluded.rev");
  put.run("a1", 0, 1);
  put.run("a1", 0, 2);
  put.run("t:x", 1, 3);
  expect(db.prepare("SELECT item_id, rev FROM acp_items ORDER BY ord").all().map((r) => ({ ...r }))).toEqual([
    { item_id: "a1", rev: 2 },
    { item_id: "t:x", rev: 3 },
  ]);
  // 되돌리기(주석 그대로)
  db.exec("DROP TABLE acp_items; PRAGMA user_version = 41;");
  expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(41);
  migrateTo(db, 42);
  expect(db.prepare("SELECT COUNT(*) AS n FROM acp_items").get()).toEqual({ n: 0 });
});

it("v44: 후보 종류·「나중에」·근거 문장 칸을 더하고 옛 줄은 그대로, 되돌리기(주석 그대로)는 옛 표로 돌린다", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateTo(db, 43);
  db.exec("INSERT INTO todos (id, title, created_at, updated_at) VALUES (7, '가짜 할 일', 'now', 'now')");
  const old = db.prepare("INSERT INTO candidates (kind, text, talk_ref, status, todo_id, created_at, decided_at) VALUES (?, ?, ?, ?, ?, 'now', ?)");
  old.run("todo", "가짜 할 일", "talk:1", "accepted", 7, "then");
  old.run("record", "가짜 기록", "talk:1", "pending", null, null);
  migrateTo(db, 44);
  expect(db.prepare("SELECT id, kind, text, status, todo_id, quote_seg_id, tentative, later_until FROM candidates ORDER BY id").all().map((r) => ({ ...r }))).toEqual([
    { id: 1, kind: "todo", text: "가짜 할 일", status: "accepted", todo_id: 7, quote_seg_id: null, tentative: 0, later_until: null },
    { id: 2, kind: "record", text: "가짜 기록", status: "pending", todo_id: null, quote_seg_id: null, tentative: 0, later_until: null },
  ]);
  const add = db.prepare("INSERT INTO candidates (kind, text, talk_ref, status, created_at, quote_seg_id, tentative, later_until) VALUES (?, ?, 'talk:1', ?, 'now', 5, 1, ?)");
  for (const k of ["decision", "fact", "question"]) add.run(k, `가짜 ${k}`, "pending", null);
  add.run("todo", "나중에 볼 것", "later", "2026-12-16T07:00:00+09:00");
  expect(() => add.run("todo", "가짜 할 일", "pending", null)).toThrow(); // 부분 UNIQUE 는 그대로
  expect(() => add.run("bogus", "x", "pending", null)).toThrow();
  expect(() => add.run("todo", "y", "bogus", null)).toThrow();
  const idx = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'candidates' AND sql IS NOT NULL ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  expect(idx).toEqual(["candidates_status", "candidates_talk", "candidates_talk_item"]);
  db.exec("INSERT INTO listen_speaker_names (group_id, speaker, name, updated_at) VALUES (1, '1', '가짜 이름', 'now')");
  expect(() => db.exec("INSERT INTO listen_speaker_names (group_id, speaker, name, updated_at) VALUES (1, '1', '또', 'now')")).toThrow();
  // 할 일을 지우면 todo_id 는 비운다(FK 그대로)
  db.exec("DELETE FROM todos WHERE id = 7");
  expect(db.prepare("SELECT todo_id FROM candidates WHERE id = 1").get()).toEqual({ todo_id: null });

  // 되돌리기(db.ts v44 주석 그대로)
  db.exec(`
    DELETE FROM candidates WHERE kind NOT IN ('todo', 'promise', 'record');
    UPDATE candidates SET status = 'pending', decided_at = NULL WHERE status = 'later';
    CREATE TABLE candidates_v33 (id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('todo', 'promise', 'record')), text TEXT NOT NULL,
      due_date TEXT, due_time TEXT, talk_ref TEXT, project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dropped')),
      todo_id INTEGER REFERENCES todos(id) ON DELETE SET NULL, record_line_id INTEGER, created_at TEXT NOT NULL, decided_at TEXT);
    INSERT INTO candidates_v33 (id, kind, text, due_date, due_time, talk_ref, project_id, status, todo_id, record_line_id, created_at, decided_at)
      SELECT id, kind, text, due_date, due_time, talk_ref, project_id, status, todo_id, record_line_id, created_at, decided_at FROM candidates;
    DROP TABLE candidates; ALTER TABLE candidates_v33 RENAME TO candidates;
    CREATE INDEX candidates_status ON candidates(status, created_at); CREATE INDEX candidates_talk ON candidates(talk_ref);
    CREATE UNIQUE INDEX candidates_talk_item ON candidates(talk_ref, kind, text) WHERE talk_ref IS NOT NULL;
    DROP TABLE listen_speaker_names; PRAGMA user_version = 43;
  `);
  expect(version(db)).toBe(43);
  expect(db.prepare("SELECT id, kind, status FROM candidates ORDER BY id").all().map((r) => ({ ...r }))).toEqual([
    { id: 1, kind: "todo", status: "accepted" },
    { id: 2, kind: "record", status: "pending" },
    { id: 6, kind: "todo", status: "pending" },
  ]);
  // 옛 v33 구조와 같다(빈 DB 를 43 까지 올린 것과 비교)
  const fresh = new DatabaseSync(":memory:");
  migrateTo(fresh, 43);
  const cand = (d: DatabaseSync) => (d.prepare("SELECT sql FROM sqlite_master WHERE tbl_name = 'candidates' AND sql IS NOT NULL ORDER BY name").all() as { sql: string }[]).map((r) => r.sql.replace(/\s+/g, " ").replace(/"/g, ""));
  expect(cand(db).slice(1)).toEqual(cand(fresh).slice(1)); // 색인 셋
  expect(() => db.exec("INSERT INTO candidates (kind, text, created_at) VALUES ('fact', 'x', 'now')")).toThrow();
  // 다시 올려도 된다
  migrateTo(db, 44);
  expect(version(db)).toBe(44);
});

it("v45: 목소리 장부를 더한다 — 문장이 지워지면 붙은 목소리도 지워지고, 되돌리기는 44 로", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  migrateTo(db, 45);
  db.exec("INSERT INTO listen_conversations (device_id, started_at, ended_at, status) VALUES ('d', 'a', 'b', 'open'); INSERT INTO listen_segments (conversation_id, start_at, end_at, text) VALUES (1, 'a', 'b', '가짜')");
  db.prepare("INSERT INTO voices (source, vec, created_at, last_at) VALUES ('heard', ?, 'a', 'a')").run(Buffer.alloc(4));
  db.exec("INSERT INTO voice_segments (segment_id, voice_id) VALUES (1, 1)");
  db.exec("DELETE FROM listen_segments");
  expect(db.prepare("SELECT COUNT(*) AS n FROM voice_segments").get()).toEqual({ n: 0 });
  db.exec("DROP TABLE voice_segments; DROP TABLE voices; PRAGMA user_version = 44;");
  expect(version(db)).toBe(44);
});

describe("v46: 기록 「회의록」 하나로 합침(O-64)", () => {
  const MEET = {
    format: 1,
    date: "date",
    record: { title: "{title}" },
    cols: [
      { key: "date", header: "날짜", kind: "date", required: true },
      { key: "title", header: "제목", kind: "text", required: true },
      { key: "attendees", header: "참석자", kind: "list" },
      { key: "decision", header: "결정사항", kind: "longtext" },
      { key: "minutes", header: "회의 전문", kind: "doc" },
    ],
    views: [{ tab: 0, kind: "table" }],
  };
  const ACT = {
    format: 1,
    date: "date",
    cols: [
      { key: "date", header: "날짜", kind: "date", required: true },
      { key: "item", header: "할 일", kind: "text", required: true },
      { key: "owner", header: "담당", kind: "text" },
      { key: "due", header: "마감", kind: "date" },
      { key: "status", header: "상태", kind: "select", options: ["할 일", "하는 중", "끝"] },
      { key: "done", header: "완료", kind: "check" },
      { key: "tags", header: "꼬리표", kind: "list", hidden: true },
    ],
  };
  function seed(db: DatabaseSync) {
    const app = db.prepare("INSERT INTO custom_apps (name, spec_json, ext_id, created_at, updated_at) VALUES (?, ?, ?, 't0', 't0')");
    app.run("회의록 · 회의록", JSON.stringify(MEET), "nanalog:app:x:0");
    app.run("회의록 · 액션 아이템", JSON.stringify(ACT), "nanalog:app:x:1");
    app.run("물 마시기", JSON.stringify({ format: 1, cols: [{ key: "ml", header: "양", kind: "number" }] }), null);
    const row = db.prepare("INSERT INTO custom_rows (app_id, date, data_json, ext_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
    row.run(1, "2030-01-04", JSON.stringify({ date: "2030-01-04", title: "가짜 주간 회의", attendees: ["가", "나"], minutes: "가짜 전문" }), "m1", "2030-01-04T01:00:00.000Z", "2030-01-04T01:00:00.000Z");
    row.run(1, "2030-01-04", JSON.stringify({ date: "2030-01-04", title: "가짜 오후 회의" }), "m2", "2030-01-04T05:00:00.000Z", "2030-01-04T05:00:00.000Z");
    row.run(1, "2030-01-05", JSON.stringify({ date: "2030-01-05", title: "가짜 점검" }), "m3", "2030-01-05T01:00:00.000Z", "2030-01-05T01:00:00.000Z");
    row.run(2, "2030-01-04", JSON.stringify({ date: "2030-01-04", item: "가짜 자료 보내기", owner: "가", due: "2030-01-08", status: "하는 중", done: false }), "a1", "2030-01-04T02:00:00.000Z", "2030-01-04T02:00:00.000Z");
    row.run(2, "2030-01-04", JSON.stringify({ date: "2030-01-04", item: "가짜 끝난 일", done: true, tags: ["급함", "밖"] }), "a2", "2030-01-04T03:00:00.000Z", "2030-01-04T03:00:00.000Z");
    row.run(2, "2030-01-06", JSON.stringify({ date: "2030-01-06", item: "회의 없는 날 할 일" }), "a3", "2030-01-06T09:00:00.000Z", "2030-01-06T09:00:00.000Z");
    row.run(3, null, JSON.stringify({ ml: 250 }), null, "2030-01-04T00:00:00.000Z", "2030-01-04T00:00:00.000Z");
  }
  const apps = (db: DatabaseSync) => db.prepare("SELECT id, name, archived_at IS NOT NULL AS archived, spec_json FROM custom_apps ORDER BY id").all() as { id: number; name: string; archived: number; spec_json: string }[];
  const rows = (db: DatabaseSync, app: number) =>
    (db.prepare("SELECT id, date, data_json, ext_id, created_at FROM custom_rows WHERE app_id = ? ORDER BY id").all(app) as { id: number; date: string; data_json: string; ext_id: string; created_at: string }[]).map((r) => ({ ...r, data: JSON.parse(r.data_json) as Record<string, unknown> }));

  it("두 앱을 「회의록」 하나로 — 액션 아이템은 그날 첫 회의 안 할 일 목록, 회의 없는 날은 새 줄, 액션 앱은 보관(줄은 그대로)", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, 45);
    seed(db);
    const before = JSON.stringify(rows(db, 2));
    migrateTo(db, 46);
    const a = apps(db);
    expect(a.map((x) => [x.name, x.archived])).toEqual([
      ["회의록", 0],
      ["회의록 · 액션 아이템", 1],
      ["물 마시기", 0],
    ]);
    const spec = JSON.parse(a[0]!.spec_json);
    expect(spec.cols.at(-1)).toEqual({ key: "actions", header: "액션 아이템", kind: "longtext" });
    expect(spec.cols).toHaveLength(6);
    expect(spec.meeting).toBe(true);
    expect(spec.merged).toEqual({ v: 46, from: "회의록 · 회의록", actionsApp: 2 });
    expect(spec.views).toEqual(MEET.views);
    const m = rows(db, 1);
    expect(m.map((r) => [r.date, r.data.title, r.data.actions ?? null, r.ext_id])).toEqual([
      ["2030-01-04", "가짜 주간 회의", "- [ ] 가짜 자료 보내기 (담당 가, 마감 2030-01-08, 상태 하는 중)\n- [x] 가짜 끝난 일 (꼬리표 급함, 밖)", "m1"],
      ["2030-01-04", "가짜 오후 회의", null, "m2"],
      ["2030-01-05", "가짜 점검", null, "m3"],
      ["2030-01-06", "액션 아이템", "- [ ] 회의 없는 날 할 일", "merge-v46:2030-01-06"],
    ]);
    expect(m[0]!.data.attendees).toEqual(["가", "나"]);
    expect(m[0]!.data.minutes).toBe("가짜 전문");
    expect(m[3]!.data.date).toBe("2030-01-06");
    expect(m[3]!.created_at).toBe("2030-01-06T09:00:00.000Z");
    expect(JSON.stringify(rows(db, 2))).toBe(before);
    expect(rows(db, 3)).toHaveLength(1);

    // 되돌리기(V46_UNDO 그대로)
    db.exec(V46_UNDO);
    expect(version(db)).toBe(45);
    const b = apps(db);
    expect(b.map((x) => [x.name, x.archived])).toEqual([
      ["회의록 · 회의록", 0],
      ["회의록 · 액션 아이템", 0],
      ["물 마시기", 0],
    ]);
    expect(JSON.parse(b[0]!.spec_json)).toEqual(MEET);
    expect(rows(db, 1).map((r) => r.data)).toEqual([
      { date: "2030-01-04", title: "가짜 주간 회의", attendees: ["가", "나"], minutes: "가짜 전문" },
      { date: "2030-01-04", title: "가짜 오후 회의" },
      { date: "2030-01-05", title: "가짜 점검" },
    ]);
    expect(JSON.stringify(rows(db, 2))).toBe(before);
    // 다시 올리면 같은 결과
    migrateTo(db, 46);
    expect(rows(db, 1).map((r) => r.data.actions ?? null)).toEqual(["- [ ] 가짜 자료 보내기 (담당 가, 마감 2030-01-08, 상태 하는 중)\n- [x] 가짜 끝난 일 (꼬리표 급함, 밖)", null, null, "- [ ] 회의 없는 날 할 일"]);
  });

  it("합칠 것이 없거나 「회의록」 이름이 이미 있으면 아무것도 바꾸지 않는다", () => {
    const empty = new DatabaseSync(":memory:");
    migrateTo(empty, 46);
    expect(version(empty)).toBe(46);
    expect(apps(empty)).toEqual([]);

    const db = new DatabaseSync(":memory:");
    migrateTo(db, 45);
    seed(db);
    db.prepare("INSERT INTO custom_apps (name, spec_json, created_at, updated_at) VALUES ('회의록', ?, 't0', 't0')").run(JSON.stringify(MEET));
    const before = JSON.stringify([apps(db), rows(db, 1), rows(db, 2)]);
    migrateTo(db, 46);
    expect(version(db)).toBe(46);
    expect(JSON.stringify([apps(db), rows(db, 1), rows(db, 2)])).toBe(before);
  });
});

describe("v47: 「지금 상황」 쌓기·하루 흐름 표(O-66)", () => {
  it("v46 에서 올리면 두 표가 생기고, 되돌리기 SQL 로 걷힌다", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, 46);
    migrateTo(db, 47);
    expect(version(db)).toBe(47);
    db.prepare("INSERT INTO situation_lines (device_id, at, last_at, text, place) VALUES ('g2-a', '2030-01-01T00:00:00.000Z', '2030-01-01T00:02:00.000Z', '가짜카페 · 이야기 중', '가짜카페')").run();
    db.prepare(`INSERT INTO situation_days (date, headline, body, lines, "from", created_at) VALUES ('2030-01-01', '가짜 하루.', '- 가짜', 1, 'otto', 'now')`).run();
    expect(() => db.prepare(`INSERT INTO situation_days (date, headline, body, lines, "from", created_at) VALUES ('2030-01-02', 'x', 'x', 1, 'nope', 'now')`).run()).toThrow();
    db.exec("DROP TABLE situation_days; DROP TABLE situation_lines; PRAGMA user_version = 46;");
    expect(version(db)).toBe(46);
    migrateTo(db, 47);
    expect((db.prepare("SELECT count(*) AS n FROM situation_lines").get() as { n: number }).n).toBe(0);
  });
});

describe("v48: iPhone 알림 읽기 바탕(O-65 P0)", () => {
  it("v47 에서 올리면 방·읽은 것 표가 생기고, 원문을 지우면 읽은 것도 지워지며, 되돌리기 SQL 로 걷힌다", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateTo(db, 47);
    migrateTo(db, 48);
    expect(version(db)).toBe(48);
    db.prepare("INSERT INTO phone_notifications (id, app, title, subtitle, body, received_at, source, hash, created_at) VALUES (1, '가짜톡', '홍길동', '가짜방', '내일 7시 어때?', 't', 's', 'h1', 't')").run();
    db.prepare("INSERT INTO notify_rooms (id, app, room_key, name, is_group, last_at, created_at) VALUES (1, '가짜톡', '가짜방', '가짜방', 1, 't', 't')").run();
    db.prepare("INSERT INTO notify_reads (notification_id, room_id, sender, kind, by, received_at, created_at, updated_at) VALUES (1, 1, '홍길동', 'meeting', 'rule', 't', 't', 't')").run();
    expect(() => db.prepare("INSERT INTO notify_reads (notification_id, kind, by, received_at, created_at, updated_at) VALUES (1, 'nope', 'rule', 't', 't', 't')").run()).toThrow();
    db.prepare("DELETE FROM phone_notifications WHERE id = 1").run();
    expect((db.prepare("SELECT count(*) AS n FROM notify_reads").get() as { n: number }).n).toBe(0);
    expect((db.prepare("SELECT count(*) AS n FROM notify_rooms").get() as { n: number }).n).toBe(1);
    db.exec("DROP TABLE notify_reads; DROP TABLE notify_rooms; PRAGMA user_version = 47;");
    expect(version(db)).toBe(47);
    migrateTo(db, 48);
    expect(version(db)).toBe(48);
  });
});

describe("v49: 곧 끝나는 것(O-65 F)", () => {
  it("v48 에서 올리면 표가 생기고 key 는 하나, 되돌리기 SQL 로 걷힌다", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, 48);
    migrateTo(db, 49);
    expect(version(db)).toBe(49);
    const ins = db.prepare("INSERT INTO notify_expiries (key, title, source, ends_on, created_at, updated_at) VALUES (?, '가짜 체험 종료', '가짜앱', '2030-01-05', 't', 't')");
    ins.run("k1");
    expect(() => ins.run("k1")).toThrow();
    expect(() => db.prepare("INSERT INTO notify_expiries (key, title, source, status, created_at, updated_at) VALUES ('k2', 'x', 'y', 'nope', 't', 't')").run()).toThrow();
    db.exec("DROP TABLE notify_expiries; PRAGMA user_version = 48;");
    expect(version(db)).toBe(48);
    migrateTo(db, 49);
    expect(version(db)).toBe(49);
  });
});

describe("v50: 예전에 따로 연 대화를 하나의 OTTO 대화로(O-70)", () => {
  const T = (id: string, title: string, archived = 0) => [id, title, archived] as const;
  function seed(db: DatabaseSync, withMain = true): void {
    const th = db.prepare("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id, archived) VALUES (?, ?, 't', 't', 's', ?)");
    for (const t of [T("main", "OTTO"), T("a", "가짜 회의 이야기"), T("b", "공유 · 가짜.com"), T("gone", "지운 대화", 1), T("iv", "계획 인터뷰"), T("ivdone", "계획 인터뷰")]) th.run(...t);
    if (withMain) db.prepare("INSERT INTO kv (key, value) VALUES ('momo.thread', 'main')").run();
    db.prepare("INSERT INTO kv (key, value) VALUES ('plan.interview.iv', ?), ('plan.interview.ivdone', ?)").run(JSON.stringify({ v: 3, step: "gate" }), JSON.stringify({ v: 3, step: "confirmed" }));
    const m = db.prepare("INSERT INTO messages (id, thread_id, role, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)");
    m.run("m1", "main", "user", "안녕", null, "2030-01-01T00:00:00.000Z");
    m.run("a1", "a", "user", "회의 정리해 줘", null, "2030-01-01T00:01:00.000Z");
    m.run("m2", "main", "assistant", "네", '{"warm":true,"costUsd":0.0103451}', "2030-01-01T00:02:00.000Z");
    m.run("a2", "a", "assistant", "정리했어요", '{"warm":false,"ttftMs":3869}', "2030-01-01T00:03:00.000Z");
    m.run("b1", "b", "user", "https://가짜.com", '{"shared":{"via":"ios-shortcut"}}', "2030-01-02T00:00:00.000Z");
    m.run("g1", "gone", "user", "지운 말", null, "2029-12-01T00:00:00.000Z");
    m.run("i1", "iv", "user", "돈", '{"interview":{"slot":"areas"}}', "2030-01-03T00:00:00.000Z");
    m.run("d1", "ivdone", "user", "끝", '{"interview":{"slot":"gate"}}', "2030-01-03T00:05:00.000Z");
    db.prepare("INSERT INTO approvals (id, source, thread_id, action, summary, detail, payload, status, created_at, expires_at) VALUES (?, 'agent', ?, 'x', 's', 'd', '{}', 'approved', 't', 't')").run("ap1", "a");
    db.prepare("INSERT INTO approvals (id, source, thread_id, action, summary, detail, payload, status, created_at, expires_at) VALUES (?, 'agent', ?, 'x', 's', 'd', '{}', 'approved', 't', 't')").run("ap2", "iv");
    db.prepare("INSERT INTO command_runs (id, utterance, via, action, kind, status, thread_id, created_at) VALUES (1, 'u', 'phone', 'x', 'read', 'done', 'b', 't')").run();
    db.prepare("INSERT INTO notifications (id, kind, title, url, day, created_at, deliver_at) VALUES (1, 'my_turn', '가짜', '/#/today?thread=b', 'd', 't', 't'), (2, 'my_turn', '가짜', '/#/today?thread=iv', 'd', 't', 't')").run();
  }
  const rows = (db: DatabaseSync, sql: string) => db.prepare(sql).all().map((r) => ({ ...r }));
  const where = (db: DatabaseSync) => Object.fromEntries((db.prepare("SELECT id, thread_id FROM messages").all() as { id: string; thread_id: string }[]).map((r) => [r.id, r.thread_id]));

  it("지우지 않은 다른 대화의 말을 시각 그대로 하나의 대화로 옮기고 출처를 meta.fromThread 에 — 지운 대화·끝나지 않은 인터뷰는 그대로", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateTo(db, 49);
    seed(db);
    migrateTo(db, 50);
    expect(version(db)).toBe(50);
    expect(where(db)).toEqual({ m1: "main", a1: "main", m2: "main", a2: "main", b1: "main", d1: "main", g1: "gone", i1: "iv" });
    // 시간순으로 섞인다
    expect(rows(db, "SELECT id FROM messages WHERE thread_id = 'main' ORDER BY created_at, rowid").map((r) => r.id)).toEqual(["m1", "a1", "m2", "a2", "b1", "d1"]);
    const meta = (id: string) => JSON.parse((db.prepare("SELECT meta FROM messages WHERE id = ?").get(id) as { meta: string }).meta);
    expect(meta("a1")).toEqual({ fromThread: { id: "a", title: "가짜 회의 이야기", v: 50, bare: 1 } });
    expect(meta("a2")).toEqual({ warm: false, ttftMs: 3869, fromThread: { id: "a", title: "가짜 회의 이야기", v: 50 } });
    expect(meta("b1").shared).toEqual({ via: "ios-shortcut" });
    expect(meta("m2")).toEqual({ warm: true, costUsd: 0.0103451 });
    expect(rows(db, "SELECT id, archived FROM threads ORDER BY id")).toEqual([
      { id: "a", archived: 1 }, { id: "b", archived: 1 }, { id: "gone", archived: 1 }, { id: "iv", archived: 0 }, { id: "ivdone", archived: 1 }, { id: "main", archived: 0 },
    ]);
    expect(rows(db, "SELECT id, thread_id FROM approvals ORDER BY id")).toEqual([{ id: "ap1", thread_id: "main" }, { id: "ap2", thread_id: "iv" }]);
    expect(rows(db, "SELECT thread_id FROM command_runs")).toEqual([{ thread_id: "main" }]);
    expect(rows(db, "SELECT id, url FROM notifications ORDER BY id")).toEqual([{ id: 1, url: "/#/today?thread=main" }, { id: 2, url: "/#/today?thread=iv" }]);
    const rec = JSON.parse((db.prepare("SELECT value FROM kv WHERE key = 'otto.merge.v50'").get() as { value: string }).value);
    expect(rec.main).toBe("main");
    expect(rec.threads.map((t: { id: string }) => t.id).sort()).toEqual(["a", "b", "ivdone"]);
    expect(rec.approvals).toEqual([["ap1", "a"]]);
    expect(rec.runs).toEqual([[1, "b"]]);
    expect(rec.notifications).toEqual([[1, "/#/today?thread=b"]]);
    expect(db.prepare("SELECT name FROM temp.sqlite_master WHERE name = 'v50_from'").get()).toBeUndefined();
    expect(rows(db, "PRAGMA foreign_key_check")).toEqual([]);
  });

  it("되돌리기(V50_UNDO 그대로): 말·대화·승인·명령 기록·알림 주소가 합치기 전과 같아진다", () => {
    const before = new DatabaseSync(":memory:");
    migrateTo(before, 49);
    seed(before);
    const snap = (db: DatabaseSync) => ({
      messages: rows(db, "SELECT id, thread_id, meta, created_at FROM messages ORDER BY id"),
      threads: rows(db, "SELECT id, archived, title FROM threads ORDER BY id"),
      approvals: rows(db, "SELECT id, thread_id FROM approvals ORDER BY id"),
      runs: rows(db, "SELECT id, thread_id FROM command_runs ORDER BY id"),
      notifications: rows(db, "SELECT id, url FROM notifications ORDER BY id"),
    });
    const want = snap(before);
    const db = new DatabaseSync(":memory:");
    migrateTo(db, 49);
    seed(db);
    migrateTo(db, 50);
    db.exec(V50_UNDO);
    expect(version(db)).toBe(49);
    expect(snap(db)).toEqual(want);
    expect(db.prepare("SELECT 1 FROM kv WHERE key = 'otto.merge.v50'").get()).toBeUndefined();
  });

  it("하나의 대화(kv momo.thread)가 없으면 아무것도 바꾸지 않는다", () => {
    const db = new DatabaseSync(":memory:");
    migrateTo(db, 49);
    seed(db, false);
    const before = where(db);
    migrateTo(db, 50);
    expect(version(db)).toBe(50);
    expect(where(db)).toEqual(before);
    expect(rows(db, "SELECT count(*) AS n FROM threads WHERE archived = 1")).toEqual([{ n: 1 }]);
    expect(db.prepare("SELECT 1 FROM kv WHERE key = 'otto.merge.v50'").get()).toBeUndefined();
  });
});

describe("v51 자료 표(O-71)", () => {
  const tables = (db: DatabaseSync) => (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'trigger') ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  it("sources·chunks·chunks_fts·chunk_vecs 를 만들고, 조각을 지우면 트리거가 낱말 색인도 걷는다. V51_UNDO 는 v50 표 그대로로", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateTo(db, 50);
    const before = tables(db);
    migrateTo(db, 51);
    expect(tables(db)).toEqual(expect.arrayContaining(["sources", "chunks", "chunks_fts", "chunk_vecs", "chunks_fts_del"]));
    db.prepare("INSERT INTO sources (id, kind, ref, title, captured_at, text, hash, created_at, updated_at) VALUES (1, 'diary', 'rec_diary:1', '가짜', '2030-01-01', '치과 다녀옴', 'h', 't', 't')").run();
    db.prepare("INSERT INTO chunks (id, source_id, ord, text) VALUES (7, 1, 0, '치과 다녀옴')").run();
    db.prepare("INSERT INTO chunks_fts (rowid, terms) VALUES (7, '치과 다녀 녀옴')").run();
    expect(db.prepare("SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH '치과'").all()).toHaveLength(1);
    db.prepare("DELETE FROM chunks WHERE id = 7").run();
    expect(db.prepare("SELECT rowid FROM chunks_fts WHERE chunks_fts MATCH '치과'").all()).toHaveLength(0);
    expect(() => db.prepare("INSERT INTO sources (kind, ref, title, captured_at, text, hash, created_at, updated_at) VALUES ('diary', 'rec_diary:1', '', '', '', 'h', 't', 't')").run()).toThrow();
    db.prepare("INSERT INTO kv (key, value) VALUES ('sources.cursor.diary', 'x'), ('momo.thread', 'main')").run();
    db.exec(V51_UNDO);
    expect(version(db)).toBe(50);
    expect(tables(db)).toEqual(before);
    expect(db.prepare("SELECT key FROM kv").all().map((r) => (r as { key: string }).key)).toEqual(["momo.thread"]);
    migrateTo(db, 51);
    expect(version(db)).toBe(51);
  });
});

describe("v52 주제 쪽 표(O-72)", () => {
  const tables = (db: DatabaseSync) => (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  it("pages·별칭·근거·잇기·이력·고침·제안·기록 묶음을 만들고, V52_UNDO 는 v51 표 그대로로", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateTo(db, 51);
    const before = tables(db);
    migrateTo(db, 52);
    expect(tables(db)).toEqual(expect.arrayContaining(["pages", "page_aliases", "page_sources", "page_links", "page_revisions", "corrections", "page_proposals", "page_records"]));
    db.prepare("INSERT INTO pages (id, kind, title, seed_key, created_by, created_at, updated_at) VALUES (1, 'topic', '가짜 주제', 'facts:x', 'seed', 't', 't')").run();
    expect(() => db.prepare("INSERT INTO pages (kind, title, seed_key, created_by, created_at, updated_at) VALUES ('topic', '둘', 'facts:x', 'seed', 't', 't')").run()).toThrow();
    expect(() => db.prepare("INSERT INTO pages (kind, title, created_by, created_at, updated_at) VALUES ('thing', '틀린 종류', 'seed', 't', 't')").run()).toThrow();
    db.prepare("INSERT INTO sources (id, kind, ref, title, captured_at, text, hash, created_at, updated_at) VALUES (1, 'diary', 'rec_diary:1', '가짜', '2030-01-01', '글', 'h', 't', 't')").run();
    db.prepare("INSERT INTO chunks (id, source_id, ord, text) VALUES (7, 1, 0, '글')").run();
    db.prepare("INSERT INTO page_sources (page_id, role, source_id, chunk_id, marker, created_at) VALUES (1, 'cite', 1, 7, 'c:7', 't')").run();
    db.prepare("DELETE FROM chunks WHERE id = 7").run();
    expect(db.prepare("SELECT chunk_id, source_id, marker FROM page_sources").get()).toEqual({ chunk_id: null, source_id: 1, marker: "c:7" });
    db.prepare("INSERT INTO kv (key, value) VALUES ('pages.attach.cursor', '1'), ('momo.thread', 'main')").run();
    db.exec(V52_UNDO);
    expect(version(db)).toBe(51);
    expect(tables(db)).toEqual(before);
    expect(db.prepare("SELECT key FROM kv").all().map((r) => (r as { key: string }).key)).toEqual(["momo.thread"]);
    migrateTo(db, 52);
    expect(version(db)).toBe(52);
  });
});

describe("v53 점검·합치기·지표 표(O-74)", () => {
  const tables = (db: DatabaseSync) => (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  it("merge_log·page_lint·fact_sources·brain_metrics 를 만들고, V53_UNDO 는 v52 표 그대로로(합친 쪽은 v52 꼴로 남음)", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateTo(db, 52);
    const before = tables(db);
    migrateTo(db, 53);
    expect(tables(db)).toEqual(expect.arrayContaining(["merge_log", "page_lint", "fact_sources", "brain_metrics"]));
    db.prepare("INSERT INTO pages (id, kind, title, created_by, created_at, updated_at) VALUES (1, 'topic', '가', 'seed', 't', 't'), (2, 'topic', '나', 'seed', 't', 't')").run();
    db.prepare("UPDATE pages SET status = 'merged', merged_into = 1 WHERE id = 2").run();
    db.prepare("INSERT INTO merge_log (keep_page, gone_page, snapshot, created_at) VALUES (1, 2, '{}', 't')").run();
    expect(() => db.prepare("INSERT INTO page_lint (kind, page_id, first_at, last_at) VALUES ('nope', 1, 't', 't')").run()).toThrow();
    db.prepare("INSERT INTO page_lint (kind, page_id, other_page_id, first_at, last_at) VALUES ('duplicate', 1, 2, 't', 't')").run();
    db.prepare("INSERT INTO memory_facts (id, kind, subject, text, created_by, created_at, valid_from) VALUES (1, 'event', 's', 't', 'otto', 't', 't')").run();
    db.prepare("INSERT INTO sources (id, kind, ref, title, captured_at, text, hash, created_at, updated_at) VALUES (1, 'chat', 'messages:x', '', 't', '글', 'h', 't', 't')").run();
    db.prepare("INSERT INTO fact_sources (fact_id, source_id, how, created_at) VALUES (1, 1, 'turn', 't')").run();
    db.prepare("DELETE FROM sources WHERE id = 1").run();
    expect(db.prepare("SELECT count(*) AS n FROM fact_sources").get()).toEqual({ n: 0 });
    db.prepare("INSERT INTO kv (key, value) VALUES ('pages.lint.day', 'x'), ('pages.factsrc.cursor', '1'), ('pages.hints.v53', 'x'), ('pages.attach.cursor', '1')").run();
    db.exec(V53_UNDO);
    expect(version(db)).toBe(52);
    expect(tables(db)).toEqual(before);
    expect(db.prepare("SELECT key FROM kv").all().map((r) => (r as { key: string }).key)).toEqual(["pages.attach.cursor"]);
    expect(db.prepare("SELECT status, merged_into FROM pages WHERE id = 2").get()).toEqual({ status: "merged", merged_into: 1 });
    migrateTo(db, 53);
    expect(version(db)).toBe(53);
  });
});

describe("v54 바깥 에이전트 OAuth 표(O-75)", () => {
  const tables = (db: DatabaseSync) => (db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  it("클라이언트·코드·허가 표를 만들고(scope 는 read|write 만, 클라이언트를 지우면 딸린 줄도), V54_UNDO 는 v53 표 그대로로", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("PRAGMA foreign_keys = ON");
    migrateTo(db, 53);
    const before = tables(db);
    migrateTo(db, 54);
    expect(tables(db)).toEqual(expect.arrayContaining(["mcp_oauth_clients", "mcp_oauth_codes", "mcp_oauth_grants"]));
    db.prepare("INSERT INTO mcp_oauth_clients (id, name, redirect_uris, created_at) VALUES ('c1', '가짜', '[]', 't')").run();
    expect(() => db.prepare("INSERT INTO mcp_oauth_grants (id, client_id, scope, resource, access_hash, access_expires_at, refresh_hash, refresh_expires_at, created_at) VALUES ('g0', 'c1', 'admin', 'r', 'a0', 't', 'r0', 't', 't')").run()).toThrow();
    db.prepare("INSERT INTO mcp_oauth_grants (id, client_id, scope, resource, access_hash, access_expires_at, refresh_hash, refresh_expires_at, created_at) VALUES ('g1', 'c1', 'write', 'r', 'a1', 't', 'r1', 't', 't')").run();
    db.prepare("INSERT INTO mcp_oauth_codes (code_hash, client_id, redirect_uri, code_challenge, scope, resource, created_at, expires_at) VALUES ('h', 'c1', 'u', 'x', 'read', 'r', 't', 't')").run();
    db.prepare("DELETE FROM mcp_oauth_clients WHERE id = 'c1'").run();
    expect(db.prepare("SELECT (SELECT count(*) FROM mcp_oauth_grants) + (SELECT count(*) FROM mcp_oauth_codes) AS n").get()).toEqual({ n: 0 });
    db.exec(V54_UNDO);
    expect(version(db)).toBe(53);
    expect(tables(db)).toEqual(before);
    migrateTo(db, 54);
    expect(version(db)).toBe(54);
  });
});
