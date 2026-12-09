// 모모 DB·data/ 이어받기(U46) 시험 — OTTO db.ts migrateTo(25)로 만든 합성 모모 DB(가짜 이름·가짜 값)와 임시 폴더만 쓴다.
// 모모 실제 DB·data 는 열지 않는다.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS, migrateTo } from "../../apps/core/src/db/db.ts";
import { main, parseArgs } from "./inherit-momo.mjs";
import { agentSessionDir, claudeProjectDirName, isExcluded, sessionFromRow } from "./inherit/run.ts";

let dir: string;
let momoData: string;
let momoDb: string;
let ottoData: string;
let lines: string[];

const NOW = Date.parse("2026-12-08T03:00:00Z");
const sha = (p: string) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");
// 출력·DB 에 새면 안 되는 가짜 비밀값(구독 열쇠)
const FAKE_SECRETS = ["fake-p256dh-ZZQ1", "fake-auth-ZZQ1", "fake-p256dh-ZZQ2", "fake-auth-ZZQ2"];

function session(id: string, cwd: string, startedAt: string) {
  return {
    host: "fake-mac",
    sessionId: id,
    pane: null,
    tabId: null,
    title: `가짜 세션 ${id}`,
    cwd,
    state: "ended",
    stateAt: startedAt,
    lastPrompt: null,
    lastPromptAt: null,
    lastMessage: null,
    lastMessageAt: null,
    lastError: null,
    viaHerdr: true,
    startedAt,
    endedAt: startedAt,
    updatedAt: startedAt,
  };
}

/** 합성 모모 DB: user_version 25, 대화 2·메시지 3, cc_sessions 3줄(저장소 2개), push 2줄, 제안 3줄(대기 1) */
function makeMomoDb(file: string) {
  const db = new DatabaseSync(file);
  migrateTo(db, 25);
  const t = "2026-12-01T00:00:00.000Z";
  const ins = (sql: string, ...args: (string | number | null)[]) => db.prepare(sql).run(...args);
  ins("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id) VALUES ('th-1', '가짜 대화 하나', ?, ?, 'sdk-1')", t, t);
  ins("INSERT INTO threads (id, title, created_at, updated_at, sdk_session_id) VALUES ('th-2', '가짜 대화 둘', ?, ?, 'sdk-2')", t, t);
  ins("INSERT INTO messages (thread_id, role, content, created_at) VALUES ('th-1', 'user', '가짜 질문', ?)", t);
  ins("INSERT INTO messages (thread_id, role, content, created_at) VALUES ('th-1', 'assistant', '가짜 답', ?)", t);
  ins("INSERT INTO messages (thread_id, role, content, created_at) VALUES ('th-2', 'user', '가짜 질문 둘', ?)", t);
  const sessions = [
    // 아래 폴더 세션이 먼저 시작했어도 같은 저장소(alpha)로 묶인다(맨 위 폴더부터 보기)
    session("s-a2", "/Users/fakeuser/work/alpha/apps/web", "2026-11-01T00:00:00.000Z"),
    session("s-a1", "/Users/fakeuser/work/alpha", "2026-11-02T00:00:00.000Z"),
    session("s-b1", "/Users/fakeuser/work/beta/.claude/worktrees/feat", "2026-11-03T00:00:00.000Z"),
  ];
  for (const s of sessions)
    ins("INSERT INTO cc_sessions (host, session_id, pane, state, updated_at, data) VALUES (?, ?, NULL, ?, ?, ?)", s.host, s.sessionId, s.state, s.updatedAt, JSON.stringify(s));
  ins("INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES ('https://push.example.com/fake-1', ?, ?, ?)", FAKE_SECRETS[0]!, FAKE_SECRETS[1]!, t);
  ins("INSERT INTO push_subscriptions (endpoint, p256dh, auth, created_at) VALUES ('https://push.example.com/fake-2', ?, ?, ?)", FAKE_SECRETS[2]!, FAKE_SECRETS[3]!, t);
  const sug = (scene: string, kind: string, title: string, accepted: string | null, score: string | null, due: string | null = null) =>
    ins(
      `INSERT INTO listen_suggestions (scene, device_id, kind, title, due, due_time, confidence, quote, rule, said_at, created_at, accepted_at, score)
       VALUES (?, 'fake-dev', ?, ?, ?, ?, 0.9, '가짜 인용', 'fake', ?, ?, ?, ?)`,
      scene,
      kind,
      title,
      due,
      due ? "15:00" : null,
      t,
      t,
      accepted,
      score,
    );
  sug("commitment", "event", "가짜 회의 자료 보내기", null, null, "2026-12-10");
  sug("commitment", "task", "가짜 이미 담은 일", t, null);
  sug("keypoint", "point", "가짜 요점", null, null);
  db.close();
}

function makeMomoData(root: string) {
  const w = (rel: string, body: string) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  w("memory/profile.md", "# 가짜 기억\n");
  w("g2/conversations/1.jsonl", "{}\n");
  w("videos/state.json", "{}");
  w("drafts/fake-draft.html", "<p>가짜</p>");
  w("agent-workdir/note.txt", "가짜");
  w("agent-workdir/account.json", '{"fake":"account-state"}');
  w("voice/labels.json", '{"v1":"가짜 이름"}');
  w("voice/samples.json", "[]");
  w("voice/samples/v1.wav", "fake-wav");
  w("account", "fake-account-state");
  w("claude-config/fake.json", "{}");
}

const count = (file: string, table: string) => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    return Number((db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n);
  } finally {
    db.close();
  }
};

const run = (extra: string[]) => main(["--momo-db", momoDb, "--momo-data", momoData, "--otto-data", ottoData, ...extra], { log: (l) => lines.push(l), now: () => NOW });

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-inherit-test-"));
  momoData = path.join(dir, "momo-data");
  ottoData = path.join(dir, "otto-data");
  fs.mkdirSync(momoData);
  momoDb = path.join(momoData, "momo.db");
  makeMomoDb(momoDb);
  makeMomoData(momoData);
  lines = [];
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("inherit-momo --apply", () => {
  it("otto.db 가 최신 user_version 이고 projects 2·push 0·candidates 1, threads·messages 는 원본과 같다", async () => {
    const before = sha(momoDb);
    const rep = await run(["--apply"]);
    const otto = path.join(ottoData, "otto.db");
    expect(fs.existsSync(otto)).toBe(true);
    const db = new DatabaseSync(otto, { readOnly: true });
    try {
      expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(MIGRATIONS.length);
      expect(rep.fromVersion).toBe(25);
      expect(rep.toVersion).toBe(MIGRATIONS.length);
      const projects = db.prepare("SELECT name, kind, created_by FROM projects ORDER BY name").all();
      expect(projects).toEqual([
        { name: "alpha", kind: "repo", created_by: "auto" },
        { name: "beta", kind: "repo", created_by: "auto" },
      ]);
      expect(db.prepare("SELECT path FROM project_repos ORDER BY path").all().map((r) => (r as { path: string }).path)).toEqual([
        "/Users/fakeuser/work/alpha",
        "/Users/fakeuser/work/beta",
      ]);
      expect(count(otto, "push_subscriptions")).toBe(0);
      const cands = db.prepare("SELECT kind, text, due_date, due_time, talk_ref, status FROM candidates").all();
      expect(cands).toEqual([{ kind: "promise", text: "가짜 회의 자료 보내기", due_date: "2026-12-10", due_time: "15:00", talk_ref: "suggestion:1", status: "pending" }]);
    } finally {
      db.close();
    }
    expect(count(otto, "threads")).toBe(count(momoDb, "threads"));
    expect(count(otto, "messages")).toBe(count(momoDb, "messages"));
    expect(count(otto, "threads")).toBe(2);
    expect(count(otto, "messages")).toBe(3);
    expect(count(otto, "listen_suggestions")).toBe(3);
    // 원본 바이트 그대로, 원본 옆에 -wal·-shm 을 만들지 않음
    expect(sha(momoDb)).toBe(before);
    expect(fs.existsSync(`${momoDb}-wal`)).toBe(false);
    expect(fs.existsSync(`${momoDb}-shm`)).toBe(false);
    // 임시 파일이 남지 않음
    expect(fs.readdirSync(ottoData).filter((f) => f.includes("inherit-tmp"))).toEqual([]);
  });

  it("data/ 의 memory·g2·videos·drafts·agent-workdir·voice 를 복사하고 account 파일·다른 폴더는 뺀다", async () => {
    await run(["--apply"]);
    expect(fs.readFileSync(path.join(ottoData, "memory/profile.md"), "utf8")).toBe("# 가짜 기억\n");
    expect(fs.existsSync(path.join(ottoData, "g2/conversations/1.jsonl"))).toBe(true);
    expect(fs.existsSync(path.join(ottoData, "videos/state.json"))).toBe(true);
    expect(fs.existsSync(path.join(ottoData, "drafts/fake-draft.html"))).toBe(true);
    expect(fs.existsSync(path.join(ottoData, "agent-workdir/note.txt"))).toBe(true);
    expect(fs.existsSync(path.join(ottoData, "agent-workdir/account.json"))).toBe(false);
    // 목소리 샘플·붙인 이름(g2/voices.ts 가 <data>/voice 를 읽음) — 바꿔치기 때 빠졌던 것(C1-1)
    expect(fs.readFileSync(path.join(ottoData, "voice/labels.json"), "utf8")).toBe('{"v1":"가짜 이름"}');
    expect(fs.existsSync(path.join(ottoData, "voice/samples.json"))).toBe(true);
    expect(fs.readFileSync(path.join(ottoData, "voice/samples/v1.wav"), "utf8")).toBe("fake-wav");
    expect(fs.existsSync(path.join(ottoData, "account"))).toBe(false);
    expect(fs.existsSync(path.join(ottoData, "claude-config"))).toBe(false);
    // 원본 data 는 그대로
    expect(fs.existsSync(path.join(momoData, "agent-workdir/account.json"))).toBe(true);
  });

  it("대화(threads)가 가리키는 에이전트 세션 기록만 OTTO claude-config 프로젝트 폴더로 복사한다(있으면 건너뜀) — C2-1", async () => {
    const S1 = "11111111-1111-4111-8111-111111111111";
    const S2 = "22222222-2222-4222-8222-222222222222";
    const db = new DatabaseSync(momoDb);
    db.prepare("UPDATE threads SET sdk_session_id = ?, sdk_session_started = 1 WHERE id = 'th-1'").run(S1);
    db.prepare("UPDATE threads SET sdk_session_id = ?, sdk_session_started = 1 WHERE id = 'th-2'").run(S2);
    db.close();
    // 합성 세션 기록: th-1 것만 있고, 대화가 안 가리키는 것 하나
    const from = path.join(momoData, "claude-config", "projects", claudeProjectDirName(path.join(momoData, "agent-workdir")));
    fs.mkdirSync(from, { recursive: true });
    fs.writeFileSync(path.join(from, `${S1}.jsonl`), '{"type":"user","sessionId":"fake"}\n');
    fs.writeFileSync(path.join(from, "33333333-3333-4333-8333-333333333333.jsonl"), "{}\n");
    const old = new Date("2026-12-01T00:00:00Z");
    fs.utimesSync(path.join(from, `${S1}.jsonl`), old, old);

    const dry = await run([]);
    expect(dry.sessions).toMatchObject({ wanted: 2, found: 1, copied: 0, missing: [S2] });
    expect(fs.existsSync(ottoData)).toBe(false);

    const rep = await run(["--apply"]);
    const to = agentSessionDir(ottoData);
    expect(to).toBe(path.join(ottoData, "claude-config", "projects", path.join(ottoData, "agent-workdir").replace(/[^a-zA-Z0-9]/g, "-")));
    expect(rep.sessions).toMatchObject({ wanted: 2, found: 1, copied: 1, existed: 0, missing: [S2] });
    expect(fs.readdirSync(to)).toEqual([`${S1}.jsonl`]);
    expect(sha(path.join(to, `${S1}.jsonl`))).toBe(sha(path.join(from, `${S1}.jsonl`)));
    expect(fs.statSync(path.join(to, `${S1}.jsonl`)).mtimeMs).toBe(old.getTime());
    expect(lines.join("\n")).toContain("모모 쪽에 없음 1개");

    // 다시 돌려도 덮어쓰지 않는다
    fs.writeFileSync(path.join(to, `${S1}.jsonl`), "OTTO 가 이어 쓴 것\n");
    const again = await run(["--apply", "--force"]);
    expect(again.sessions).toMatchObject({ copied: 0, existed: 1 });
    expect(fs.readFileSync(path.join(to, `${S1}.jsonl`), "utf8")).toBe("OTTO 가 이어 쓴 것\n");
  });

  it("대상에 otto.db 가 이미 있으면 --force 없이 멈추고, --force 면 덮어쓴다", async () => {
    fs.mkdirSync(ottoData, { recursive: true });
    fs.writeFileSync(path.join(ottoData, "otto.db"), "이미 있는 가짜 파일");
    await expect(run(["--apply"])).rejects.toThrow(/--force/);
    expect(fs.readFileSync(path.join(ottoData, "otto.db"), "utf8")).toBe("이미 있는 가짜 파일");
    expect(fs.existsSync(path.join(ottoData, "memory"))).toBe(false);
    await run(["--apply", "--force"]);
    expect(count(path.join(ottoData, "otto.db"), "projects")).toBe(2);
  });

  it("모모 DB 옆 -wal 이 비어 있지 않으면 멈춘다(immutable=1 은 -wal 을 못 읽음)", async () => {
    fs.writeFileSync(`${momoDb}-wal`, "가짜 wal");
    await expect(run(["--apply"])).rejects.toThrow(/-wal/);
    expect(fs.existsSync(ottoData)).toBe(false);
  });
});

describe("inherit-momo --dry-run", () => {
  it("출력만 하고 대상 폴더에 파일을 만들지 않는다(기본값)", async () => {
    const before = sha(momoDb);
    const rep = await run([]);
    expect(rep.apply).toBe(false);
    expect(rep.wrote).toBeNull();
    expect(fs.existsSync(ottoData)).toBe(false);
    expect(rep.projects).toBe(2);
    expect(rep.pushCleared).toBe(2);
    expect(rep.candidates).toBe(1);
    expect(rep.tables.threads).toBe(2);
    expect(rep.tables.messages).toBe(3);
    const out = lines.join("\n");
    expect(out).toContain("미리 보기");
    expect(out).toContain("messages: 3");
    expect(out).toContain("memory/: 파일 1개");
    expect(out).toContain("voice/: 파일 3개");
    expect(out).toContain("momo.claude-oauth-token → otto-claude-oauth-token");
    expect(sha(momoDb)).toBe(before);
  });

  it("대상이 이미 있으면 알리기만 하고 그대로 둔다", async () => {
    fs.mkdirSync(ottoData, { recursive: true });
    fs.writeFileSync(path.join(ottoData, "otto.db"), "가짜");
    await run(["--dry-run"]);
    expect(lines.join("\n")).toMatch(/주의: .*--force/);
    expect(fs.readdirSync(ottoData)).toEqual(["otto.db"]);
  });
});

describe("출력", () => {
  it("비밀값 패턴이 없다(구독 열쇠·토큰 꼴)", async () => {
    await run([]);
    await run(["--apply"]);
    const out = lines.join("\n");
    for (const s of FAKE_SECRETS) expect(out).not.toContain(s);
    for (const re of [/sk-ant-[A-Za-z0-9_-]{10,}/, /GOCSPX-[A-Za-z0-9_-]{10,}/, /1\/\/0[A-Za-z0-9_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/])
      expect(out).not.toMatch(re);
    // 대화 본문도 찍지 않는다
    expect(out).not.toContain("가짜 질문");
  });
});

describe("도움 함수", () => {
  it("parseArgs: 기본 dry-run, --momo-data 기본은 DB 폴더, 필수 인자", () => {
    expect(parseArgs(["--momo-db", "/x/momo.db", "--otto-data", "/y"])).toEqual({ apply: false, force: false, momoDb: "/x/momo.db", momoData: "/x", ottoData: "/y" });
    expect(() => parseArgs(["--otto-data", "/y"])).toThrow(/--momo-db/);
    expect(() => parseArgs(["--momo-db", "/x"])).toThrow(/--otto-data/);
    expect(() => parseArgs(["--momo-db", "/x", "--otto-data", "/y", "--bogus"])).toThrow(/모르는 옵션/);
  });

  it("isExcluded: account 로 시작하는 이름만", () => {
    expect(isExcluded("account")).toBe(true);
    expect(isExcluded("account.json")).toBe(true);
    expect(isExcluded("accounts-state")).toBe(true);
    expect(isExcluded("my-account")).toBe(false);
  });

  it("sessionFromRow: 깨진 JSON 은 건너뛰고, data 의 workspace 가 있으면 쓴다", () => {
    expect(sessionFromRow({ host: "h", session_id: "s", data: "{" })).toBeNull();
    const s = sessionFromRow({ host: "h", session_id: "s", data: JSON.stringify({ cwd: "/a/b/c", workspace: " ws ", viaHerdr: true, state: "idle" }) });
    expect(s?.workspace).toBe("ws");
    expect(s?.host).toBe("h");
  });
});
