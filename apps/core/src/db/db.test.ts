import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { MIGRATIONS, MOMO_MIGRATIONS, migrate, migrateTo } from "./db.ts";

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
