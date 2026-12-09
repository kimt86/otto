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
    expect(r.counts.vault_items ?? 0).toBe(0);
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

describe("인자", () => {
  it("--data-dir 가 없거나 운영 data/ 자체면 거절", () => {
    expect(() => parseArgs([])).toThrow(/data-dir/);
    expect(() => parseArgs(["--data-dir", path.resolve(import.meta.dirname, "../../data")])).toThrow(/운영/);
    expect(parseArgs(["--data-dir", "/tmp/x", "--seed", "3"]).seed).toBe(3);
  });
});
