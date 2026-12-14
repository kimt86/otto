// 미리 보기 가짜 데이터 시험: 임시 폴더에 만들고 주요 표에 행이 있나, 날짜가 기준일 앞뒤 범위에 있나, 지어낸 기기·호스트만 쓰나.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPreview, type BuildResult } from "./build.ts";
import { parseArgs } from "./seed.ts";

const NOW = Date.parse("2026-12-09T05:00:00Z"); // 한국 14:00
let dir = "";
let r: BuildResult;
let db: DatabaseSync;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-preview-"));
  r = await buildPreview({ dataDir: dir, now: NOW });
  db = new DatabaseSync(r.dbPath);
});
afterAll(() => {
  db?.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const count = (sql: string, ...args: (string | number)[]) => (db.prepare(sql).get(...args) as { n: number }).n;

describe("가짜 데이터", () => {
  it("화면마다 쓰는 표에 행이 있다", () => {
    const want = [
      "goals", "life_areas", "life_plan", "projects", "project_goal_tags", "cc_sessions", "todos", "rec_calendar", "rec_ledger", "rec_diary", "rec_meal",
      "rec_reading", "rec_travel", "rec_memo", "rec_workout", "rec_workout_sets", "custom_apps", "custom_rows", "listen_conversations", "listen_segments",
      "listen_talk_summaries", "listen_suggestions", "listen_sounds", "listen_locations", "listen_place_names", "listen_songs", "candidates", "briefings",
      "plan_reviews", "notifications", "threads", "messages", "aside_chats", "memory_facts", "approvals",
    ];
    for (const t of want) expect(r.counts[t] ?? 0, t).toBeGreaterThan(0);
    expect(r.counts.vault_items ?? 0).toBeGreaterThanOrEqual(5); // 지어낸 열쇠로 잠근 지어낸 항목(D2-5)
    expect(r.posts).toBeGreaterThan(10);
    expect(fs.readdirSync(path.join(dir, "blog")).length).toBeGreaterThan(0);
    expect(fs.existsSync(path.join(dir, "voice", "samples.json"))).toBe(true);
  });

  it("오늘 할 일·오늘 일정·오늘 브리핑·이번 주 목표가 있다", () => {
    expect(count("SELECT COUNT(*) AS n FROM todos WHERE status = 'open' AND due_date = '2026-12-09'")).toBeGreaterThanOrEqual(5);
    expect(count("SELECT COUNT(*) AS n FROM todos WHERE status = 'open' AND due_date < '2026-12-09'")).toBeGreaterThan(0);
    expect(count("SELECT COUNT(*) AS n FROM todos WHERE repeat_rule IS NOT NULL")).toBeGreaterThan(0);
    expect(count("SELECT COUNT(*) AS n FROM rec_calendar WHERE date = '2026-12-09'")).toBeGreaterThanOrEqual(3);
    expect(count("SELECT COUNT(*) AS n FROM briefings WHERE kind = 'morning' AND date = '2026-12-09'")).toBe(1);
    expect(count("SELECT COUNT(*) AS n FROM goals WHERE level = 'week' AND period_start <= '2026-12-09' AND period_end >= '2026-12-09'")).toBeGreaterThanOrEqual(3);
    expect(count("SELECT COUNT(*) AS n FROM rec_workout WHERE source = 'health'")).toBeGreaterThan(10);
  });

  it("날짜는 기준일 앞 90일 ~ 뒤 30일 안(반복 일정의 시작·올해 책은 빼고), 지금 뒤의 대화·메시지는 없다", () => {
    expect(count("SELECT COUNT(*) AS n FROM rec_ledger WHERE date < '2026-09-09' OR date > '2026-12-09'")).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM rec_calendar WHERE repeat IS NULL AND (date < '2026-09-09' OR date > '2027-01-08')")).toBe(0);
    const nowIso = new Date(NOW).toISOString();
    expect(count("SELECT COUNT(*) AS n FROM listen_conversations WHERE ended_at > ?", nowIso)).toBe(0);
    expect(count("SELECT COUNT(*) AS n FROM messages WHERE created_at > ?", nowIso)).toBe(0);
  });

  it("지어낸 기기·호스트만 쓰고 메일 주소가 없다", () => {
    const hosts = db.prepare("SELECT DISTINCT host FROM cc_sessions").all() as { host: string }[];
    expect(hosts.map((h) => h.host)).toEqual(["demo-studio"]);
    const all = (db.prepare("SELECT body_md AS t FROM rec_diary UNION ALL SELECT text FROM listen_segments UNION ALL SELECT content FROM messages").all() as { t: string }[]).map((x) => x.t).join("\n");
    expect(all).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
  });

  it("오전에 만들어도 오늘 대화가 셋 이상(지금보다 앞), 회의 리뷰에는 회의록·프로젝트·기다리는 후보 둘", async () => {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "otto-preview-"));
    const morning = Date.parse("2026-12-09T01:15:00Z"); // 한국 10:15
    try {
      const r2 = await buildPreview({ dataDir: d2, now: morning });
      const db2 = new DatabaseSync(r2.dbPath);
      try {
        const today = (db2.prepare("SELECT id, ended_at FROM listen_conversations WHERE started_at >= '2026-12-08T15:00:00Z'").all() as { id: number; ended_at: string }[]);
        expect(today.length).toBeGreaterThanOrEqual(3);
        expect(today.every((c) => Date.parse(c.ended_at) < morning)).toBe(true);
        const meet = db2.prepare("SELECT group_id AS g, project_id AS p FROM listen_meetings").get() as { g: number; p: string };
        expect(today.some((c) => c.id === meet.g)).toBe(true);
        expect(meet.p).toBeTruthy();
        expect((db2.prepare("SELECT COUNT(*) AS n FROM candidates WHERE talk_ref = ? AND status = 'pending'").get(`talk:${meet.g}`) as { n: number }).n).toBe(2);
      } finally {
        db2.close();
      }
    } finally {
      fs.rmSync(d2, { recursive: true, force: true });
    }
  });

  it("같은 기준 시각·씨앗이면 같은 데이터", async () => {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "otto-preview-"));
    try {
      const r2 = await buildPreview({ dataDir: d2, now: NOW });
      expect(r2.counts).toEqual(r.counts);
    } finally {
      fs.rmSync(d2, { recursive: true, force: true });
    }
  });
});

describe("가짜 데이터 — 어색한 줄 없애기(J5-5)", () => {
  /** 렌즈마다 찾기 결과 줄의 제목 칸(otto/find.tsx recordItems 가 쓰는 칸) */
  const TITLE_OF: [string, string][] = [
    ["rec_ledger", "memo"],
    ["rec_diary", "title"],
    ["rec_workout", "title"],
    ["rec_calendar", "title"],
    ["rec_memo", "title"],
    ["rec_reading", "title"],
    ["rec_travel", "title"],
  ];
  /** 같은 렌즈 안에서 같은 제목이 몇 번 나오나(많은 순) — where 로 좁힌다 */
  const dupes = (table: string, col: string, where = "1 = 1") =>
    db.prepare(`SELECT ${col} AS t, COUNT(*) AS n FROM ${table} WHERE ${col} IS NOT NULL AND ${col} <> '' AND ${where} GROUP BY ${col} HAVING n > 2 ORDER BY n DESC`).all() as { t: string; n: number }[];

  it("찾기 「러닝」: 어느 렌즈에서도 같은 제목이 두 번 넘게 나오지 않는다", () => {
    for (const [table, col] of TITLE_OF) expect(dupes(table, col, `${col} LIKE '%러닝%'`), table).toEqual([]);
  });

  it("일기·워치 운동·지난 일정 제목은 날마다 다르다(같은 렌즈 안 겹침 2번까지)", () => {
    expect(dupes("rec_diary", "title")).toEqual([]);
    expect(dupes("rec_workout", "title", "source = 'health'")).toEqual([]);
    expect(dupes("rec_calendar", "title", "repeat IS NULL")).toEqual([]);
    expect(dupes("rec_ledger", "memo", "category = '건강'")).toEqual([]);
  });

  it("명령 줄의 알림 글에 넣은 것의 이름이 있다(「넣었어요」만 있는 줄이 없다)", () => {
    const runs = db.prepare("SELECT notice, created_at AS at FROM command_runs WHERE kind = 'write'").all() as { notice: string; at: string }[];
    expect(runs.length).toBeGreaterThan(0);
    for (const r of runs) expect(r.notice, r.notice).toMatch(/「.+」|\(.+\)에 넣었어요$/);
    // 오늘(한국 날짜) 시킨 일이 있어 듣는 중 미리 보기 명령 칸에 지어낸 회의 명령과 같이 선다
    expect(runs.filter((r) => r.at >= "2026-12-08T15:00:00Z").length).toBeGreaterThanOrEqual(2);
  });
});

describe("인자", () => {
  it("--data-dir 가 없거나 운영 data/ 자체면 거절", () => {
    expect(() => parseArgs([])).toThrow(/data-dir/);
    expect(() => parseArgs(["--data-dir", path.resolve(import.meta.dirname, "../../data")])).toThrow(/운영/);
    expect(parseArgs(["--data-dir", "/tmp/x", "--seed", "3"]).seed).toBe(3);
    expect(parseArgs(["--data-dir", "/tmp/x", "--lang", "en", "--tz", "America/New_York"])).toMatchObject({ lang: "en", timeZone: "America/New_York" });
    expect(() => parseArgs(["--data-dir", "/tmp/x", "--tz", "Mars/Base"])).toThrow(/IANA/);
  });
});

describe("영어판(--lang en --tz America/New_York)", () => {
  it("사전에 없는 글이 없고, 화면 글 칸에 한글이 남지 않으며, 날짜·시각은 그 시간대 벽시계", async () => {
    const d2 = fs.mkdtempSync(path.join(os.tmpdir(), "otto-preview-"));
    const ny = Date.parse("2026-12-14T20:17:00Z"); // 뉴욕 15:17
    try {
      const r2 = await buildPreview({ dataDir: d2, now: ny, lang: "en", timeZone: "America/New_York" });
      expect(r2.untranslated).toEqual([]);
      const db2 = new DatabaseSync(r2.dbPath);
      try {
        const hangul = (sql: string) => (db2.prepare(sql).all() as { t: string | null }[]).filter((x) => /[가-힣]/.test(x.t ?? "")).map((x) => x.t);
        for (const sql of [
          "SELECT title AS t FROM todos", "SELECT title AS t FROM rec_calendar", "SELECT text AS t FROM goals", "SELECT body_md AS t FROM rec_diary",
          "SELECT text AS t FROM listen_segments", "SELECT insights AS t FROM listen_talk_summaries", "SELECT content AS t FROM messages", "SELECT body_md AS t FROM briefings",
        ])
          expect(hangul(sql), sql).toEqual([]);
        expect(fs.readFileSync(path.join(d2, "demo-relay.json"), "utf8")).not.toMatch(/[가-힣]/);
        // 오늘 점심 일정은 뉴욕 날짜(12-14)에, 시각 글 그대로
        expect(count2(db2, "SELECT COUNT(*) AS n FROM rec_calendar WHERE date = '2026-12-14' AND start_time = '12:30'")).toBe(1);
      } finally {
        db2.close();
      }
    } finally {
      fs.rmSync(d2, { recursive: true, force: true });
    }
  });
});

const count2 = (d: DatabaseSync, sql: string) => (d.prepare(sql).get() as { n: number }).n;

describe("가짜 데이터 — 기록 렌즈 B(D2-5 다듬기)", () => {
  it("보관함: 지어낸 열쇠 파일과 지어낸 항목 다섯 개 이상(값은 암호문)", () => {
    expect(fs.existsSync(path.join(dir, "preview-vault.key"))).toBe(true);
    expect(count("SELECT COUNT(*) n FROM vault_items")).toBeGreaterThanOrEqual(5);
  });
  it("영상 글: 글이 안 된 새 영상 셋(하나는 만드는 중), 제목에 「(2)」 꼬리 없음", () => {
    const latest = JSON.parse(fs.readFileSync(path.join(dir, "videos", "latest.json"), "utf8")) as Record<string, { videos: unknown[] }>;
    expect(Object.values(latest).flatMap((c) => c.videos).length).toBe(3);
    const jobs = JSON.parse(fs.readFileSync(path.join(dir, "videos", "jobs.json"), "utf8")) as { status: string }[];
    expect(jobs.map((j) => j.status)).toEqual(["running"]);
    const titles = fs.readdirSync(path.join(dir, "blog"), { recursive: true }).map(String).filter((f) => f.endsWith(".md"));
    expect(titles.length).toBeGreaterThan(10);
    expect(titles.some((f) => /\(\d+\)\.md$/.test(f))).toBe(false);
  });
  it("일기: 한 해 전 같은 날 일기(「지난해 오늘」)와 빈 줄로 나눈 긴 일기", () => {
    expect(count("SELECT COUNT(*) n FROM rec_diary WHERE date = '2025-12-09'")).toBe(1);
    expect(count("SELECT COUNT(*) n FROM rec_diary WHERE title = '여백이 일을 한다'")).toBe(1);
  });
});

describe("가짜 relay 「모든 파일」", () => {
  it("목록에 보이는 파일은 모두 글이 있고, 폴더 항목은 모두 열린다", async () => {
    const { demoRelay } = await import("./demo-relay.ts");
    const f = demoRelay(Date.parse("2026-12-09T03:00:00Z"));
    for (const [root, dirs] of Object.entries(f.dirs ?? {})) {
      const texts = f.docs[root]!.texts;
      for (const [dir, entries] of Object.entries(dirs)) {
        for (const e of entries) {
          const p = dir ? `${dir}/${e.name}` : e.name;
          if (e.dir) expect(dirs[p]?.length, p).toBeGreaterThan(0);
          else expect(Buffer.byteLength(texts[p] ?? ""), p).toBe(e.size);
        }
      }
    }
  });
});
