// 루틴 읽기(O-45): 때 글 · 가짜 ~/.aside state.db 에서 프로필 가르기 · 지운 것 빼기 · 깨진 표.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readRoutines, whenText } from "./routines.ts";

const at = "DTSTART;TZID=Asia/Seoul:20261208T085400\nRRULE:";
describe("whenText", () => {
  it.each([
    [`${at}FREQ=WEEKLY;BYDAY=TU`, "매주 화요일 08:54"],
    [`${at}FREQ=WEEKLY;BYDAY=FR,TU`, "매주 화·금 08:54"],
    [`${at}FREQ=WEEKLY;INTERVAL=2;BYDAY=SA`, "2주마다 토요일 08:54"],
    [`${at}FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=7;BYMINUTE=5`, "평일 07:05"],
    [`${at}FREQ=DAILY`, "매일 08:54"],
    [`${at}FREQ=DAILY;INTERVAL=3`, "3일마다 08:54"],
    [`${at}FREQ=MONTHLY`, "매월 8일 08:54"],
    [`${at}FREQ=HOURLY;INTERVAL=2`, "2시간마다"],
    [`${at}FREQ=DAILY;COUNT=1`, "한 번"],
    [`${at}FREQ=MONTHLY;BYDAY=2TU`, ""],
    ["이상한 글", ""],
  ])("%s → %s", (r, t) => expect(whenText(r)).toBe(t));
});

describe("readRoutines", () => {
  let home: string;
  beforeEach(() => (home = fs.mkdtempSync(path.join(os.tmpdir(), "otto-routines-"))));
  afterEach(() => fs.rmSync(home, { recursive: true, force: true }));
  const open = (u: number) => {
    const dir = path.join(home, ".aside", "u", String(u));
    fs.mkdirSync(dir, { recursive: true });
    return new DatabaseSync(path.join(dir, "state.db"));
  };
  it("실행·만든 세션의 프로필로 가르고, 모르면 계정 첫 프로필. 지운 것은 빼고 쉬는 것은 뒤로", () => {
    const db = open(0);
    db.exec(`
      CREATE TABLE routines (id TEXT, name TEXT, rrule TEXT, status TEXT, next_run_at TEXT, paused_at INTEGER, deleted_at INTEGER, parent_session_id TEXT);
      CREATE TABLE sessions (id TEXT, routine_id TEXT, status TEXT, browser_binding TEXT, created_at INTEGER, updated_at INTEGER);
      INSERT INTO sessions VALUES ('run0','r1','idle','{"profileId":"bb"}',100,110), ('run1','r1','idle','{"profileId":"bb"}',200,250), ('par',NULL,'idle','{"profileId":"bb"}',1,1);
      INSERT INTO routines VALUES
        ('p','쉬는 것','x','paused',NULL,5,NULL,NULL),
        ('r1','나중','${at}FREQ=DAILY','active','2026-12-18T00:00:00.000Z',NULL,NULL,NULL),
        ('r2','먼저','${at}FREQ=DAILY','active','2026-12-15T00:00:00.000Z',NULL,NULL,'par'),
        ('d','지운 것','x','deleted',NULL,NULL,9,NULL);`);
    db.close();
    const r = readRoutines(home, ["u0:aa", "u0:bb", "u3:cc"]);
    expect(r.failed).toEqual([]);
    expect(r.routines.map((x) => [x.name, x.account, x.paused])).toEqual([
      ["먼저", "u0:bb", false],
      ["나중", "u0:bb", false],
      ["쉬는 것", "u0:aa", true],
    ]);
    expect(r.routines[1]!.last).toEqual({ at: new Date(200_000).toISOString(), running: false, session: "run1", updatedAt: 250 });
  });
  it("표 꼴이 다르면 던지지 않고 failed", () => {
    open(1).close();
    expect(readRoutines(home, ["u1:aa"])).toEqual({ routines: [], failed: ["u1"] });
  });
});
