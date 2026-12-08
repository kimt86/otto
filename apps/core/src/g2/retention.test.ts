import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { MemoryStore } from "../memory/store.ts";
import { KEEP_MS, KEEP_SCORED_MS } from "./suggestions.ts";
import { cutoffDay, describeReport, planRetention, retentionConfig, runRetention, type RetentionConfig } from "./retention.ts";

// 2026-10-20 15:00 KST
const NOW = Date.parse("2026-10-20T06:00:00Z");
const ON: RetentionConfig = { audioDays: 7, transcriptDays: 30, delete: true };
const OFF: RetentionConfig = { ...ON, delete: false };

function put(file: string, bytes: number | string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof bytes === "number" ? Buffer.alloc(bytes, 1) : bytes);
}

/** data/g2 흉내: 오래된 날·경계 날·오늘, 그 밖의 파일 */
function g2Fixture() {
  const data = mkdtempSync(path.join(tmpdir(), "otto-retention-"));
  const g2 = path.join(data, "g2");
  // 두 기한 다 지남 — 다른 파일도 있어 폴더는 남는다
  put(path.join(g2, "2026-09-01", "101010-g2-aaaa.pcm"), 1000);
  put(path.join(g2, "2026-09-01", "transcript.jsonl"), 100);
  put(path.join(g2, "2026-09-01", "notes.txt"), "가짜민준이 둔 메모");
  // 두 기한 다 지남 — 소리·자막뿐이라 폴더째 치워진다
  put(path.join(g2, "2026-08-31", "090000-g2-aaaa.pcm"), 500);
  put(path.join(g2, "2026-08-31", "transcript.jsonl"), 50);
  // 소리만 지남(7일), 자막은 남음
  put(path.join(g2, "2026-10-12", "080000-g2-aaaa.pcm"), 2000);
  put(path.join(g2, "2026-10-12", "080500-g2-bbbb.pcm"), 3000);
  put(path.join(g2, "2026-10-12", "transcript.jsonl"), 200);
  // 경계: 소리 7일째 — 남음
  put(path.join(g2, "2026-10-13", "000100-g2-aaaa.pcm"), 4000);
  put(path.join(g2, "2026-10-20", "140000-g2-aaaa.pcm"), 5000);
  put(path.join(g2, "2026-10-20", "transcript.jsonl"), 300);
  // 날짜 폴더 밖·모르는 이름은 건드리지 않는다
  put(path.join(g2, "log.jsonl"), "{}\n");
  put(path.join(g2, "today.json"), "{}");
  put(path.join(g2, "misc", "old.pcm"), 10);
  put(path.join(g2, "2026-9-1", "old.pcm"), 10);
  // 심볼릭 링크는 따라가지 않는다(링크도, 가리키는 파일도 그대로)
  put(path.join(data, "outside.pcm"), 77);
  symlinkSync(path.join(data, "outside.pcm"), path.join(g2, "2026-09-01", "link.pcm"));
  return { data, g2 };
}

/** g2 날짜 폴더 밖 모든 파일의 내용 해시(skipDb: otto.db 는 표째 따로 비교) */
function snapshot(root: string, g2: string, skipDb = false): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (path.dirname(p) === g2 && /^\d{4}-\d{2}-\d{2}$/.test(e.name)) continue;
      if (skipDb && dir === root && e.name.startsWith("otto.db")) continue;
      if (e.isDirectory()) walk(p);
      else if (e.isFile()) out.set(path.relative(root, p), createHash("sha256").update(readFileSync(p)).digest("hex"));
    }
  };
  walk(root);
  return out;
}

describe("보관 기한 설정", () => {
  it("기본: 소리 7일·자막 30일·지우기 꺼짐(dry-run)", () => {
    expect(retentionConfig({})).toEqual({ audioDays: 7, transcriptDays: 30, delete: false });
  });

  it("환경 변수로 바꾸고, 스위치는 1·true·on 일 때만 켬", () => {
    expect(retentionConfig({ OTTO_RETENTION_AUDIO_DAYS: "3", OTTO_RETENTION_TRANSCRIPT_DAYS: "90", OTTO_RETENTION_DELETE: "1" })).toEqual({
      audioDays: 3,
      transcriptDays: 90,
      delete: true,
    });
    expect(retentionConfig({ OTTO_RETENTION_DELETE: "true" }).delete).toBe(true);
    expect(retentionConfig({ OTTO_RETENTION_DELETE: "on" }).delete).toBe(true);
    expect(retentionConfig({ OTTO_RETENTION_DELETE: "0" }).delete).toBe(false);
    expect(retentionConfig({ OTTO_RETENTION_DELETE: "" }).delete).toBe(false);
    expect(retentionConfig({ OTTO_RETENTION_DELETE: "please" }).delete).toBe(false);
  });

  it("값이 잘못되면 기본 기한으로, 스위치가 켜져 있어도 지우지 않음", () => {
    for (const bad of ["0", "-1", "7d", "1.5", "abc"]) {
      const c = retentionConfig({ OTTO_RETENTION_AUDIO_DAYS: bad, OTTO_RETENTION_DELETE: "1" });
      expect(c.audioDays).toBe(7);
      expect(c.delete).toBe(false);
      expect(c.error).toContain("OTTO_RETENTION_AUDIO_DAYS");
    }
  });
});

describe("보관 기한 대상", () => {
  it("한국 날짜 기준 기한보다 앞인 날짜 폴더만", () => {
    expect(cutoffDay(NOW, 7)).toBe("2026-10-13");
    expect(cutoffDay(NOW, 30)).toBe("2026-09-20");
    // 한국 자정 직후(UTC 로는 전날)도 한국 날짜로
    expect(cutoffDay(Date.parse("2026-10-20T15:30:00Z"), 7)).toBe("2026-10-14");
  });

  it("소리는 7일, 자막은 30일 지난 것만 — 그 밖의 파일·링크·폴더는 대상이 아님", () => {
    const { g2 } = g2Fixture();
    const t = planRetention(g2, NOW, ON);
    expect(t.map((x) => `${x.kind} ${x.file} ${x.bytes}`)).toEqual([
      "audio 2026-08-31/090000-g2-aaaa.pcm 500",
      "transcript 2026-08-31/transcript.jsonl 50",
      "audio 2026-09-01/101010-g2-aaaa.pcm 1000",
      "transcript 2026-09-01/transcript.jsonl 100",
      "audio 2026-10-12/080000-g2-aaaa.pcm 2000",
      "audio 2026-10-12/080500-g2-bbbb.pcm 3000",
    ]);
  });

  it("기한 0 이하로 들어와도 오늘 폴더는 안 건드림(1일로 봄)", () => {
    const { g2 } = g2Fixture();
    const t = planRetention(g2, NOW, { audioDays: 0, transcriptDays: 0 });
    expect(t.some((x) => x.day === "2026-10-20")).toBe(false);
  });

  it("data/g2 가 없으면 대상 없음", () => {
    expect(planRetention(path.join(tmpdir(), "otto-retention-none", "g2"), NOW, ON)).toEqual([]);
  });
});

describe("보관 기한 실행", () => {
  it("dry-run(기본): 수·크기만 알리고 아무것도 안 지움", () => {
    const { data, g2 } = g2Fixture();
    const before = snapshot(data, g2);
    const files = (d: string) => readdirSync(path.join(g2, d)).sort();
    const days = ["2026-08-31", "2026-09-01", "2026-10-12", "2026-10-13", "2026-10-20"];
    const listed = days.map(files);
    const r = runRetention({ g2Dir: g2, cfg: OFF, now: NOW });
    expect(r.dryRun).toBe(true);
    expect(r.audio).toEqual({ files: 4, bytes: 6500, days: ["2026-08-31", "2026-09-01", "2026-10-12"] });
    expect(r.transcript).toEqual({ files: 2, bytes: 150, days: ["2026-08-31", "2026-09-01"] });
    expect(r.deleted).toEqual({ files: 0, bytes: 0, segments: 0, logLines: 0 });
    expect(days.map(files)).toEqual(listed);
    expect(snapshot(data, g2)).toEqual(before);
    expect(describeReport(r)).toContain("dry-run — 지우지 않음");
    expect(describeReport(r)).toContain("소리 4개 6.35KB");
  });

  it("스위치를 켜면 대상만 지우고, 비워진 날짜 폴더는 치우고, 나머지는 그대로", () => {
    const { data, g2 } = g2Fixture();
    const before = snapshot(data, g2);
    const r = runRetention({ g2Dir: g2, cfg: ON, now: NOW });
    expect(r.dryRun).toBe(false);
    expect(r.deleted).toEqual({ files: 6, bytes: 6650, segments: 0, logLines: 0 });
    expect(r.failed).toEqual([]);
    expect(existsSync(path.join(g2, "2026-08-31"))).toBe(false);
    expect(readdirSync(path.join(g2, "2026-09-01")).sort()).toEqual(["link.pcm", "notes.txt"]);
    expect(readdirSync(path.join(g2, "2026-10-12"))).toEqual(["transcript.jsonl"]);
    expect(readdirSync(path.join(g2, "2026-10-13"))).toEqual(["000100-g2-aaaa.pcm"]);
    expect(readdirSync(path.join(g2, "2026-10-20")).sort()).toEqual(["140000-g2-aaaa.pcm", "transcript.jsonl"]);
    expect(readFileSync(path.join(data, "outside.pcm")).length).toBe(77);
    expect(snapshot(data, g2)).toEqual(before);
    // 두 번째는 할 일 없음
    expect(runRetention({ g2Dir: g2, cfg: ON, now: NOW }).deleted.files).toBe(0);
  });
});

describe("log.jsonl 보관 기한(30일, 사용자 10-27)", () => {
  // NOW = 2026-10-20 06:00Z → 기한 2026-09-20 06:00Z 앞의 줄
  const lines = [
    { at: "2026-09-01T00:00:00.000Z", t: "connected", deviceId: "g2-aaaa" },
    { at: "2026-09-20T05:59:59.999Z", t: "dropped", text: "놓친 말" },
    { at: "2026-09-20T06:00:00.000Z", t: "file", file: "2026-09-20/x.pcm" },
    { at: "2026-10-20T05:00:00.000Z", t: "connected" },
  ].map((l) => JSON.stringify(l));
  const fixture = () => {
    const data = mkdtempSync(path.join(tmpdir(), "otto-retlog-"));
    const g2 = path.join(data, "g2");
    put(path.join(g2, "log.jsonl"), `${lines.join("\n")}\n이건 JSON 아님\n{"t":"at 없음"}\n`);
    return g2;
  };
  it("dry-run: 기한 앞 줄을 세기만(한국 날짜), 파일 그대로", () => {
    const g2 = fixture();
    const before = readFileSync(path.join(g2, "log.jsonl"), "utf8");
    const r = runRetention({ g2Dir: g2, cfg: OFF, now: NOW });
    expect(r.log).toMatchObject({ rows: 2, days: ["2026-09-01", "2026-09-20"], before: "2026-09-20T06:00:00.000Z" });
    expect(r.log.bytes).toBe(Buffer.byteLength(lines[0]!) + Buffer.byteLength(lines[1]!) + 2);
    expect(readFileSync(path.join(g2, "log.jsonl"), "utf8")).toBe(before);
    expect(describeReport(r)).toContain("기록(log.jsonl) 2줄(2026-09-01~2026-09-20)");
  });
  it("스위치를 켜면 기한 앞 줄만 지움 — 경계 줄·at 을 못 읽는 줄은 남고, 권한 600, 두 번째는 할 일 없음", () => {
    const g2 = fixture();
    const r = runRetention({ g2Dir: g2, cfg: ON, now: NOW });
    expect(r.deleted.logLines).toBe(2);
    expect(r.failed).toEqual([]);
    const file = path.join(g2, "log.jsonl");
    expect(readFileSync(file, "utf8")).toBe(`${lines[2]}\n${lines[3]}\n이건 JSON 아님\n{"t":"at 없음"}\n`);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(readdirSync(g2)).toEqual(["log.jsonl"]);
    expect(runRetention({ g2Dir: g2, cfg: ON, now: NOW }).deleted.logLines).toBe(0);
  });
  it("log.jsonl 이 없으면 0줄", () => {
    const g2 = path.join(mkdtempSync(path.join(tmpdir(), "otto-retlog-")), "g2");
    mkdirSync(g2);
    expect(runRetention({ g2Dir: g2, cfg: ON, now: NOW }).log.rows).toBe(0);
  });
});

describe("모모 대화·기억·사실은 기한이 지나도 남는다", () => {
  it("1년 넘은 대화·사실·하루 요약·작업 기억 파일·G2 대화 판단·백업 — 소리·자막만 지워짐", () => {
    const { data, g2 } = g2Fixture();
    const db = openDb(path.join(data, "otto.db"));
    const repo = new Repo(db);
    const thread = repo.createThread("모모");
    repo.addMessage({ threadId: thread.id, role: "user", content: "엄마 생신은 3월 2일이야", status: "complete", model: null, meta: null });
    repo.addMessage({ threadId: thread.id, role: "assistant", content: "기억해 둘게요", status: "complete", model: "sonnet", meta: null });
    const fact = repo.addFact({
      kind: "person",
      subject: "엄마",
      text: "엄마 생신은 3월 2일",
      keywords: "엄마 생신",
      saidBy: "taekwang",
      sourceType: "message",
      sourceId: null,
      createdBy: "momo",
      validFrom: "2025-01-01T00:00:00.000Z",
    });
    repo.putDigest("2025-01-01", "엄마 생신 얘기", null);
    repo.setKv("momo.working", "작업 기억: 목요일까지 시안");
    // G2 대화·판단(음성 비서 판단 기록이 기대는 대화 번호)도 DB 라 건드리지 않는다
    const conv = repo.createConversation("g2-aaaa", "2025-01-01T00:00:00.000Z");
    repo.addSegment(conv.id, { startAt: "2025-01-01T00:00:00.000Z", endAt: "2025-01-01T00:00:03.000Z", text: "목요일까지 시안 보내 드릴게요", speaker: "1", stream: 1, lang: "ko" });
    repo.closeConversation(conv.id, "2025-01-01T00:02:00.000Z");
    repo.setDecision(conv.id, { decision: "keep", by: "rule", rule: "약속", reason: null, at: "2025-01-01T00:02:10.000Z" });
    // 모든 기록을 1년 넘게 묵힘
    const old = "2025-01-01T00:00:00.000Z";
    db.prepare("UPDATE messages SET created_at = ?").run(old);
    db.prepare("UPDATE memory_facts SET created_at = ?").run(old);
    const mem = new MemoryStore(path.join(data, "memory"));
    mem.write("core", "# core\n가짜민준은 가짜시에 산다\n");
    // data/g2 밖에 있는 소리·자막 모양 파일(백업 등)도 대상이 아니다
    put(path.join(data, "backups", "2025-01-01", "transcript.jsonl"), "{}\n");
    put(path.join(data, "backups", "2025-01-01", "000000-g2-aaaa.pcm"), 10);

    const rows = (r: Repo) => ({
      messages: r.listMessages(thread.id).map((m) => [m.content, m.createdAt]),
      fact: r.getFact(fact.id),
      digest: r.getDigest("2025-01-01")?.text,
      working: r.getKv("momo.working"),
      conversation: r.getConversation(conv.id),
      segments: r.listSegments(conv.id).map((s) => s.text),
    });
    const rowsBefore = rows(repo);
    const tablesBefore = dumpTables(db, ["listen_segments"]);
    // 닫아서 WAL 을 DB 파일로 — DB 밖 파일은 내용을 바이트째 비교
    db.close();
    const before = snapshot(data, g2, true);

    // 가장 짧은 기한·스위치 켬(core 처럼 DB 도 넘김)
    const db1 = openDb(path.join(data, "otto.db"));
    const r = runRetention({ g2Dir: g2, cfg: { audioDays: 1, transcriptDays: 1, delete: true }, now: NOW, db: db1 });
    db1.close();
    expect(r.deleted.files).toBeGreaterThan(0);
    expect(r.deleted.segments).toBe(1);
    expect(r.targets.every((t) => !path.isAbsolute(t.file) && /^\d{4}-\d{2}-\d{2}\//.test(t.file))).toBe(true);
    expect(existsSync(path.join(g2, "2026-08-31"))).toBe(false);

    expect(snapshot(data, g2, true)).toEqual(before);
    expect(statSync(path.join(data, "backups", "2025-01-01", "000000-g2-aaaa.pcm")).size).toBe(10);
    expect(mem.read("core")).toContain("가짜시");
    const db2 = openDb(path.join(data, "otto.db"));
    // DB 자막 원문만 빠지고 — 나머지 표는 모두 줄째 그대로(모모 대화·기억·사실·하루 요약·kv·G2 대화 줄·판단·감사 로그)
    expect(dumpTables(db2, ["listen_segments"])).toEqual(tablesBefore);
    expect(rows(new Repo(db2))).toEqual({ ...rowsBefore, segments: [] });
    expect(rowsBefore.messages).toHaveLength(2);
    expect(rowsBefore.messages[0]?.[1]).toBe(old);
    expect(rowsBefore.fact?.text).toBe("엄마 생신은 3월 2일");
    expect(rowsBefore.digest).toBe("엄마 생신 얘기");
    expect(rowsBefore.conversation?.decision).toBe("keep");
    expect(rowsBefore.segments).toEqual(["목요일까지 시안 보내 드릴게요"]);
    db2.close();
  });
});

/** 표마다 모든 줄(빼는 표 말고) — 지우기 전후 비교 */
function dumpTables(db: DatabaseSync, skip: string[]): Record<string, unknown[]> {
  const names = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[])
    .map((t) => t.name)
    .filter((n) => !skip.includes(n));
  return Object.fromEntries(names.map((n) => [n, db.prepare(`SELECT * FROM "${n}" ORDER BY rowid`).all()]));
}

const DAY = 86_400_000;

/** DB 흉내: 기한(자막 30일 → 2026-09-20 KST 앞) 둘레의 G2 대화·문장·요약·힌트 */
function dbFixture(file = ":memory:") {
  const db = openDb(file);
  const repo = new Repo(db);
  const conv = (startAt: string, endAt: string, texts: string[]) => {
    const c = repo.createConversation("g2-aaaa", startAt);
    const step = (Date.parse(endAt) - Date.parse(startAt)) / Math.max(1, texts.length - 1);
    const segs = texts.map((text, i) => {
      const at = new Date(Date.parse(startAt) + i * step).toISOString();
      return repo.addSegment(c.id, { startAt: at, endAt: at, text, speaker: "1", stream: 1, lang: "ko" });
    });
    repo.closeConversation(c.id, new Date(Date.parse(endAt) + 130_000).toISOString());
    return { id: c.id, segs };
  };
  // 09-01 KST 하루에 둘(지남), 09-19 23:59 KST 에 끝(지남 — 기한 전날 끝), 09-19 에 시작해 09-20 00:01 KST 에 끝(남음 — 끝난 날 기준),
  // 09-20 00:00 KST 끝(남음 — 경계), 오늘(남음)
  const a = conv("2026-09-01T01:00:00.000Z", "2026-09-01T01:05:00.000Z", ["가 하나", "가 둘"]);
  const b = conv("2026-09-01T05:00:00.000Z", "2026-09-01T05:01:00.000Z", ["나 하나"]);
  const c = conv("2026-09-19T14:50:00.000Z", "2026-09-19T14:59:59.000Z", ["다 하나", "다 둘", "다 셋"]);
  const d = conv("2026-09-19T14:58:00.000Z", "2026-09-19T15:01:00.000Z", ["라 하나", "라 둘"]);
  const e = conv("2026-09-19T15:00:00.000Z", "2026-09-19T15:00:00.000Z", ["마 하나"]);
  const f = conv("2026-10-20T05:00:00.000Z", "2026-10-20T05:10:00.000Z", ["바 하나"]);
  // 요약·항목: 묶음이 끝난 지 30일(시각까지)
  const summary = (x: { id: number }, endedAt: string) =>
    repo.saveTalkSummary({ firstConversationId: x.id, lastConversationId: x.id, startedAt: endedAt, endedAt, summary: "요약", model: "haiku", insights: '{"v":1}' }, endedAt);
  summary(a, "2026-09-01T01:05:00.000Z");
  summary(c, "2026-09-19T14:59:59.000Z");
  summary(d, new Date(NOW - 30 * DAY - 1000).toISOString()); // 30일 하고 1초 — 지울 것
  summary(e, new Date(NOW - 30 * DAY + 1000).toISOString()); // 30일이 안 됨
  summary(f, "2026-10-20T05:10:00.000Z");
  // 점수 매긴 힌트 기록(제 30일 규칙 — 보관 기한은 안 건드림)
  repo.addSuggestion({
    scene: "commitment",
    deviceId: "g2-aaaa",
    conversationId: a.id,
    segmentId: a.segs[0]!.id,
    kind: "task",
    title: "가",
    due: null,
    dueTime: null,
    confidence: 0.9,
    quote: "가 하나",
    rule: "v1:test",
    saidAt: "2026-09-01T01:00:00.000Z",
    createdAt: "2026-09-01T01:00:30.000Z",
    lagMs: 30_000,
  });
  return { db, repo, conv: { a, b, c, d, e, f } };
}

describe("DB 자막 원문·대화 정리 요약 보관 기한(작업 #22)", () => {
  it("dry-run: 자막 30일 지난 대화의 문장과 30일 지난 요약·항목을 날짜별로 세고, DB 는 그대로", () => {
    const { data, g2 } = g2Fixture();
    const { db, repo, conv } = dbFixture(path.join(data, "otto.db"));
    const before = dumpTables(db, []);
    const r = runRetention({ g2Dir: g2, cfg: OFF, now: NOW, db });
    expect(r.dryRun).toBe(true);
    expect(r.cutoff.transcript).toBe("2026-09-20");
    expect(r.segments).toEqual({
      rows: 6,
      conversations: 3,
      days: [
        { day: "2026-09-01", rows: 3, conversations: 2 },
        { day: "2026-09-19", rows: 3, conversations: 1 },
      ],
    });
    expect(r.summaries).toEqual({
      rows: 3,
      days: [
        { day: "2026-09-01", rows: 1 },
        { day: "2026-09-19", rows: 1 },
        { day: "2026-09-20", rows: 1 },
      ],
      before: new Date(NOW - 30 * DAY).toISOString(),
    });
    expect(r.deleted).toEqual({ files: 0, bytes: 0, segments: 0, logLines: 0 });
    expect(dumpTables(db, [])).toEqual(before);
    expect(repo.listSegments(conv.c.id)).toHaveLength(3);
    const line = describeReport(r);
    expect(line).toContain("dry-run — 지우지 않음");
    expect(line).toContain("DB 자막 6줄·대화 3개(2026-09-01~2026-09-19)");
    expect(line).toContain("요약·항목 3개(2026-09-01~2026-09-20)(스위치와 따로 늘 지움)");
    // 요약 세기는 core 의 요약 지우기(glance.ts sweep → deleteTalkSummariesBefore)와 같은 조건
    expect(repo.deleteTalkSummariesBefore(r.summaries!.before)).toBe(3);
    db.close();
  });

  it("dry-run 은 읽기 전용으로 연 DB 에서도 돈다(pnpm g2:retention — 운영 DB 에 안 씀)", () => {
    const { data, g2 } = g2Fixture();
    const file = path.join(data, "otto.db");
    dbFixture(file).db.close();
    const ro = new DatabaseSync(file, { readOnly: true });
    const r = runRetention({ g2Dir: g2, cfg: OFF, now: NOW, db: ro });
    expect(r.segments?.rows).toBe(6);
    expect(r.summaries?.rows).toBe(3);
    expect(() => ro.exec("DELETE FROM listen_segments")).toThrow();
    ro.close();
  });

  it("스위치를 켜면 기한 지난 대화의 문장만 지움 — 대화 줄·요약·힌트 기록·남는 대화는 그대로", () => {
    const { g2 } = g2Fixture();
    const { db, repo, conv } = dbFixture();
    const keep = dumpTables(db, ["listen_segments"]);
    const r = runRetention({ g2Dir: g2, cfg: ON, now: NOW, db });
    expect(r.dryRun).toBe(false);
    expect(r.deleted.segments).toBe(6);
    expect(r.failed).toEqual([]);
    for (const x of [conv.a, conv.b, conv.c]) expect(repo.listSegments(x.id)).toEqual([]);
    expect(repo.listSegments(conv.d.id).map((s) => s.text)).toEqual(["라 하나", "라 둘"]);
    expect(repo.listSegments(conv.e.id).map((s) => s.text)).toEqual(["마 하나"]);
    expect(repo.listSegments(conv.f.id).map((s) => s.text)).toEqual(["바 하나"]);
    // 대화 줄(시각·수·판단)·요약·힌트 기록은 이 정책으로 안 지움(요약은 glance sweep, 힌트는 제 30일 규칙)
    expect(dumpTables(db, ["listen_segments"])).toEqual(keep);
    expect(repo.getConversation(conv.a.id)?.segments).toBe(2);
    expect(describeReport(r)).toContain("DB 자막 6줄");
    // 두 번째는 할 일 없음
    const again = runRetention({ g2Dir: g2, cfg: ON, now: NOW, db });
    expect(again.segments?.rows).toBe(0);
    expect(again.deleted.segments).toBe(0);
  });

  it("기본값: 자막(파일·DB)·요약 30일, 지우기 꺼짐 — 힌트 기록 기한은 점수 없음·점수 매김 모두 30일(모모 2026-10-26 7일 → 30일)", () => {
    const c = retentionConfig({});
    expect(c).toEqual({ audioDays: 7, transcriptDays: 30, delete: false });
    expect(KEEP_MS).toBe(30 * DAY);
    expect(KEEP_SCORED_MS).toBe(30 * DAY);
  });

  it("DB 를 안 넘기면 DB 칸은 null(파일만)", () => {
    const { g2 } = g2Fixture();
    const r = runRetention({ g2Dir: g2, cfg: OFF, now: NOW });
    expect(r.segments).toBeNull();
    expect(r.summaries).toBeNull();
    expect(describeReport(r)).not.toContain("DB 자막");
  });
});
