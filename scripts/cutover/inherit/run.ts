// 모모 DB·data/ 이어받기(U46) 본체. CLI 는 ../inherit-momo.mjs. 바꿔치기 날 사용자가 돌린다(docs/cutover.md) — 에이전트는 합성 DB 로만.
// 하는 일(docs/migration.md §4.3):
//   1. 모모 DB 를 file:…?immutable=1 로 읽기만 해서 열고, node:sqlite backup(= sqlite .backup)으로 OTTO data 폴더에 사본을 만든다(모모 NOTES 35행 — WAL 이라 cp 금지).
//      immutable=1 은 -wal 을 읽지 않으므로 모모 DB 옆에 비지 않은 -wal 이 있으면 멈춘다(모모 core 를 먼저 끄거나 .backup 사본을 넣으라고).
//   2. 사본에 OTTO 마이그레이션(모모 user_version 다음부터 끝까지)을 돌린다.
//   3. projects 채우기: cc_sessions 의 data(JSON — CcSession)에서 cwd·workspace 를 읽어 ProjectsService.observe(U20 규칙 그대로)로.
//   4. push_subscriptions 비우기(주소가 otto.akadia.app 로 바뀌어 옛 구독은 못 씀).
//   5. 대기 중인 listen_suggestions(약속 장면, 아직 안 담고 「틀림」 아님) → candidates(task → todo, event → promise, talk_ref 「suggestion:<id>」).
//   6. data/ 의 memory·g2·videos·drafts·agent-workdir(+ momo-uploads·models·voice) 복사 — 이름이 account 로 시작하는 파일·폴더는 뺀다.
//   6b. 대화(threads)가 가리키는 에이전트 세션 기록 — sdk_session_started=1 인 thread 의 <sdk_session_id>.jsonl 만
//       모모 data/claude-config/projects/<모모 agent-workdir 폴더 이름>/ → OTTO data/claude-config/projects/<OTTO agent-workdir 폴더 이름>/ 로(있으면 건너뜀, C2-1).
//       이게 없으면 지난 대화에 이어 말할 때 resume 이 「No conversation found」로 실패한다. claude-config 전체(만 단위 파일)는 옮기지 않는다.
//   7. Keychain 짝 표(모모 이름 → OTTO 이름, 값 없음)를 출력.
// --dry-run(기본): 사본을 os 임시 폴더에 만들어 1~5 를 돌려 줄 수를 세고 지운다. data/ 는 파일 수·크기만 센다. OTTO data 폴더에는 아무것도 만들지 않는다.
// --apply: OTTO data 폴더에 「otto.db.inherit-tmp」로 만들어 끝까지 돈 뒤 otto.db 로 이름을 바꾼다(중간에 실패하면 지움). 이미 otto.db 가 있으면 --force 없이는 멈춘다.
// 출력에는 줄 수·경로·이름만 — 표의 값(구독 열쇠·대화 글 등)은 찍지 않는다.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { migrate } from "../../../apps/core/src/db/db.ts";
import { Repo } from "../../../apps/core/src/db/repo.ts";
import { ProjectsService } from "../../../apps/core/src/projects/service.ts";
import { projectRoot, type ProjSession } from "../../../apps/core/src/projects/rules.ts";

export const DB_FILE = "otto.db";
const TMP_SUFFIX = ".inherit-tmp";

/**
 * 옮길 data/ 아래 폴더. 앞 다섯은 docs/migration.md §4.3, momo-uploads(대화 첨부 — messages 가 가리킴)·models(Silero 모델)는 U46 기본값(docs/open-items/U46.md),
 * voice(목소리 샘플·붙인 이름 — g2/voices.ts 가 읽음)는 바꿔치기 뒤 빠진 것을 찾아 더함(C1-1).
 * 모모 data 의 samples·model-eval·backups 는 OTTO 코드가 읽지 않아 옮기지 않는다(backups 는 OTTO 가 제 것을 새로 씀).
 */
export const DATA_DIRS = ["memory", "g2", "videos", "drafts", "agent-workdir", "momo-uploads", "models", "voice"] as const;

/** Claude Code 가 세션 기록을 두는 프로젝트 폴더 이름(cwd 의 영숫자 밖 글자를 「-」로 — 예: /Users/a/x → -Users-a-x) */
export const claudeProjectDirName = (cwd: string): string => cwd.replace(/[^a-zA-Z0-9]/g, "-");

/** 에이전트 세션 기록 폴더(data/claude-config/projects/<data/agent-workdir 이름>) — apps/core agent/runtime.ts agentDirs 와 같은 자리 */
export const agentSessionDir = (dataDir: string): string => path.join(dataDir, "claude-config", "projects", claudeProjectDirName(path.join(dataDir, "agent-workdir")));

export interface SessionReport {
  /** sdk_session_started=1 인 thread 수 */
  wanted: number;
  /** 모모 쪽에 파일이 있는 것 */
  found: number;
  /** 복사한 것(--apply) */
  copied: number;
  /** OTTO 쪽에 이미 있어 건너뛴 것 */
  existed: number;
  /** 모모 쪽에도 없는 세션 id */
  missing: string[];
  from: string;
  to: string;
}

/**
 * 6b: threads 가 가리키는 에이전트 세션 기록만 옮긴다(덮어쓰지 않음 — 있으면 건너뜀). 수정 시각은 그대로(토큰 읽기가 옛 파일을 새것으로 보지 않게).
 * ids: 이어받은 DB 의 sdk_session_started=1 인 thread 의 sdk_session_id.
 */
export function copyAgentSessions(momoData: string, ottoData: string, ids: readonly string[], apply: boolean): SessionReport {
  const from = agentSessionDir(momoData);
  const to = agentSessionDir(ottoData);
  const r: SessionReport = { wanted: ids.length, found: 0, copied: 0, existed: 0, missing: [], from, to };
  for (const id of ids) {
    if (!/^[0-9a-f-]{8,}$/i.test(id)) {
      r.missing.push(id);
      continue;
    }
    const src = path.join(from, `${id}.jsonl`);
    if (!fs.existsSync(src)) {
      r.missing.push(id);
      continue;
    }
    r.found++;
    const dest = path.join(to, `${id}.jsonl`);
    if (fs.existsSync(dest)) {
      r.existed++;
      continue;
    }
    if (!apply) continue;
    fs.mkdirSync(to, { recursive: true });
    fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
    const st = fs.statSync(src);
    fs.utimesSync(dest, st.atime, st.mtime);
    r.copied++;
  }
  return r;
}

/** 빼는 이름: 계정 상태 파일(account·account.json 등 — 계정 상태는 relay 쪽) */
export const isExcluded = (name: string): boolean => /^account/i.test(name);

/**
 * Keychain 짝 표(이름만). 모모 이름은 모모 코드(apps/core·relay·scripts)에서 읽은 것, OTTO 이름은 docs/migration.md §5.4.
 * 값은 이 스크립트가 읽지도 옮기지도 않는다 — 사용자가 넣는다(나날로그 열쇠는 copy-nanalog-keys.mjs).
 */
export const KEYCHAIN_PAIRS: readonly { momo: string | null; otto: string; note?: string }[] = [
  { momo: "momo.claude-oauth-token", otto: "otto-claude-oauth-token" },
  { momo: "momo.claude-token.<계정 id>", otto: "otto-claude-token-<계정 id>", note: "계정마다(config/accounts.json)" },
  { momo: "momo.soniox-api-key", otto: "otto-soniox-api-key" },
  { momo: "momo.kakao-rest-key", otto: "otto-kakao-rest-key" },
  { momo: "momo.audd-api-token", otto: "otto-audd-api-token" },
  { momo: "momo.google-oauth-client", otto: "otto-google-oauth-client" },
  { momo: "momo.google-oauth-grant", otto: "otto-google-oauth-grant" },
  { momo: "momo.nanalog-oauth-client", otto: "otto-nanalog-oauth-client", note: "copy-nanalog-keys.mjs" },
  { momo: "momo.nanalog-oauth-grant", otto: "otto-nanalog-oauth-grant", note: "copy-nanalog-keys.mjs" },
  { momo: "momo.webpush-vapid", otto: "otto-webpush-vapid", note: "구독은 비우므로 새 열쇠여도 됨" },
  { momo: "momo.relay-token", otto: "otto-relay-token" },
  { momo: "momo-openrouter", otto: "otto-openrouter" },
  { momo: "momo-aside-openrouter", otto: "otto-aside-openrouter", note: "값 꼴이 다름(OTTO 는 비밀 저장소 꼴) — 그대로 복사 금지" },
  { momo: "momo-opencode-server", otto: "otto-opencode-server" },
  { momo: null, otto: "otto-vault-key", note: "새로 — node scripts/vault-key.mjs" },
];

export interface InheritOptions {
  momoDb: string;
  momoData: string;
  ottoData: string;
  apply: boolean;
  force: boolean;
  log: (line: string) => void;
  /** 시험용 시각 */
  now?: () => number;
}

export interface DataReport {
  dir: string;
  exists: boolean;
  files: number;
  bytes: number;
  excluded: number;
}

export interface InheritReport {
  apply: boolean;
  fromVersion: number;
  toVersion: number;
  /** 원본 표별 줄 수 */
  tables: Record<string, number>;
  projects: number;
  projectRepos: number;
  pushCleared: number;
  candidates: number;
  /** 대기가 아니라 옮기지 않은 listen_suggestions 수 */
  suggestionsSkipped: number;
  data: DataReport[];
  /** 6b: 대화의 에이전트 세션 기록 */
  sessions: SessionReport;
  /** --apply 때 만든 DB 경로(dry-run 이면 null) */
  wrote: string | null;
}

export class InheritError extends Error {}

/** 원본을 읽기만 하는 연결(file:…?immutable=1 — 잠금·-wal·-shm 을 만들지 않는다) */
export function openSourceReadOnly(file: string): DatabaseSync {
  const u = pathToFileURL(path.resolve(file));
  u.searchParams.set("immutable", "1");
  return new DatabaseSync(u, { readOnly: true });
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

function tableCounts(db: DatabaseSync): Record<string, number> {
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[];
  const out: Record<string, number> = {};
  for (const { name } of names) out[name] = Number((db.prepare(`SELECT count(*) AS n FROM ${q(name)}`).get() as { n: number }).n);
  return out;
}

const userVersion = (db: DatabaseSync) => Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);

function walPending(file: string): boolean {
  try {
    return fs.statSync(`${file}-wal`).size > 0;
  } catch {
    return false;
  }
}

/** cc_sessions 한 줄 → ProjSession. 모모 data 는 CcSession JSON(워크스페이스는 모모 core 메모리에만 있어 보통 없음 — 있으면 쓴다) */
export function sessionFromRow(r: { host: string; session_id: string; data: string }): ProjSession | null {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(r.data) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!d || typeof d !== "object") return null;
  const ws = typeof d.workspace === "string" && d.workspace.trim() ? d.workspace.trim() : null;
  return { ...(d as unknown as ProjSession), host: r.host, sessionId: r.session_id, viaHerdr: d.viaHerdr === true, workspace: ws };
}

/** 3. projects 채우기. 맨 위 폴더 세션부터(같은 저장소의 아래 폴더 세션이 따로 프로젝트가 되지 않게 — U20 「보이는 순서」 한계), 같으면 시작 순 */
export function fillProjects(db: DatabaseSync, now: () => number): { projects: number; repos: number } {
  const rows = db.prepare("SELECT host, session_id, data FROM cc_sessions").all() as { host: string; session_id: string; data: string }[];
  const sessions = rows.map(sessionFromRow).filter((s): s is ProjSession => s !== null);
  const depth = (s: ProjSession) => (projectRoot(s.cwd) ?? "").split("/").filter(Boolean).length;
  sessions.sort((a, b) => depth(a) - depth(b) || String(a.startedAt ?? "").localeCompare(String(b.startedAt ?? "")));
  const svc = new ProjectsService({ repo: new Repo(db), sessions: () => sessions, now });
  db.exec("BEGIN");
  try {
    svc.syncAll();
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  const n = (sql: string) => Number((db.prepare(sql).get() as { n: number }).n);
  return { projects: n("SELECT count(*) AS n FROM projects"), repos: n("SELECT count(*) AS n FROM project_repos") };
}

/** 대기 중인 제안: 약속 장면(commitment)의 할 일·일정, 안경에서 담지 않았고(accepted_at 없음) 「틀림」(bad) 점수가 아닌 것 */
export const PENDING_SUGGESTIONS =
  "scene = 'commitment' AND kind IN ('task', 'event') AND accepted_at IS NULL AND (score IS NULL OR score <> 'bad')";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

/** 5. 대기 listen_suggestions → candidates. 같은 제안은 talk_ref 「suggestion:<id>」 부분 UNIQUE 로 한 줄 */
export function moveSuggestions(db: DatabaseSync): { moved: number; skipped: number } {
  const all = Number((db.prepare("SELECT count(*) AS n FROM listen_suggestions").get() as { n: number }).n);
  const rows = db.prepare(`SELECT id, kind, title, due, due_time, created_at FROM listen_suggestions WHERE ${PENDING_SUGGESTIONS} ORDER BY id`).all() as {
    id: number;
    kind: "task" | "event";
    title: string;
    due: string | null;
    due_time: string | null;
    created_at: string;
  }[];
  const ins = db.prepare(
    "INSERT OR IGNORE INTO candidates (kind, text, due_date, due_time, talk_ref, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
  );
  let moved = 0;
  db.exec("BEGIN");
  try {
    for (const r of rows) {
      const text = r.title.trim().slice(0, 300);
      if (!text) continue;
      const due = r.due && DATE.test(r.due) ? r.due : null;
      const time = due && r.due_time && TIME.test(r.due_time) ? r.due_time : null;
      moved += Number(ins.run(r.kind === "event" ? "promise" : "todo", text, due, time, `suggestion:${r.id}`, r.created_at).changes);
    }
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return { moved, skipped: all - moved };
}

/** 폴더 안 파일 수·크기(빼는 이름 제외). 링크는 따라가지 않고 하나로 센다 */
function measure(dir: string): Omit<DataReport, "dir" | "exists"> {
  let files = 0;
  let bytes = 0;
  let excluded = 0;
  const walk = (p: string) => {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (isExcluded(e.name)) {
        excluded++;
        continue;
      }
      const full = path.join(p, e.name);
      if (e.isDirectory()) walk(full);
      else {
        files++;
        bytes += fs.lstatSync(full).size;
      }
    }
  };
  walk(dir);
  return { files, bytes, excluded };
}

function scanData(momoData: string): DataReport[] {
  return DATA_DIRS.map((d) => {
    const dir = path.join(momoData, d);
    const exists = fs.existsSync(dir) && fs.statSync(dir).isDirectory();
    return { dir: d, exists, ...(exists ? measure(dir) : { files: 0, bytes: 0, excluded: 0 }) };
  });
}

const human = (b: number) => (b >= 1 << 30 ? `${(b / (1 << 30)).toFixed(1)}GB` : b >= 1 << 20 ? `${(b / (1 << 20)).toFixed(1)}MB` : b >= 1024 ? `${(b / 1024).toFixed(1)}KB` : `${b}B`);

/** 1~5: 원본 → dest 사본(backup) → 마이그레이션 → 채우기·비우기·옮기기. dest 는 새 파일 */
async function buildDb(momoDb: string, dest: string, now: () => number) {
  const src = openSourceReadOnly(momoDb);
  let fromVersion: number;
  let tables: Record<string, number>;
  try {
    fromVersion = userVersion(src);
    tables = tableCounts(src);
    await backup(src, dest);
  } finally {
    src.close();
  }
  const db = new DatabaseSync(dest);
  try {
    db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
    migrate(db);
    const toVersion = userVersion(db);
    const p = fillProjects(db, now);
    const pushCleared = Number(db.prepare("DELETE FROM push_subscriptions").run().changes);
    const s = moveSuggestions(db);
    const sessionIds = (db.prepare("SELECT sdk_session_id FROM threads WHERE sdk_session_started = 1 ORDER BY updated_at").all() as { sdk_session_id: string }[]).map((r) => r.sdk_session_id);
    db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    return { fromVersion, toVersion, tables, projects: p.projects, projectRepos: p.repos, pushCleared, candidates: s.moved, suggestionsSkipped: s.skipped, sessionIds };
  } finally {
    db.close();
  }
}

const rmDb = (file: string) => {
  for (const f of [file, `${file}-wal`, `${file}-shm`, `${file}-journal`]) fs.rmSync(f, { force: true });
};

export async function inheritMomo(o: InheritOptions): Promise<InheritReport> {
  const now = o.now ?? Date.now;
  const log = o.log;
  const momoDb = path.resolve(o.momoDb);
  const momoData = path.resolve(o.momoData);
  const ottoData = path.resolve(o.ottoData);
  if (!fs.existsSync(momoDb)) throw new InheritError(`모모 DB 가 없어요: ${momoDb}`);
  if (path.dirname(momoDb) === ottoData || momoData === ottoData) throw new InheritError("OTTO data 폴더가 모모 폴더와 같아요 — 다른 폴더를 주세요");
  if (walPending(momoDb))
    throw new InheritError(`모모 DB 옆 -wal 이 비어 있지 않아요(${momoDb}-wal) — 모모 core 를 끄고(체크포인트) 다시 돌리거나 sqlite3 .backup 사본을 넣어 주세요`);
  const target = path.join(ottoData, DB_FILE);
  const conflicts: string[] = [];
  if (fs.existsSync(target)) conflicts.push(target);
  for (const d of DATA_DIRS) {
    const p = path.join(ottoData, d);
    if (fs.existsSync(p) && fs.readdirSync(p).length > 0) conflicts.push(p);
  }
  if (conflicts.length && !o.force) {
    const msg = `대상에 이미 있어요: ${conflicts.join(", ")} — 덮어쓰려면 --force`;
    if (o.apply) throw new InheritError(msg);
    log(`주의: ${msg}(--apply 때 멈춤)`);
  }

  log(`${o.apply ? "적용(--apply)" : "미리 보기(--dry-run) — OTTO data 폴더에 아무것도 쓰지 않음"}`);
  log(`모모 DB: ${momoDb} (읽기만, immutable=1)`);
  log(`모모 data: ${momoData}`);
  log(`OTTO data: ${ottoData}`);

  // 1~5
  let built: Awaited<ReturnType<typeof buildDb>>;
  let wrote: string | null = null;
  if (o.apply) {
    fs.mkdirSync(ottoData, { recursive: true });
    const tmp = target + TMP_SUFFIX;
    rmDb(tmp);
    try {
      built = await buildDb(momoDb, tmp, now);
      rmDb(target);
      fs.renameSync(tmp, target);
      rmDb(tmp);
      wrote = target;
    } catch (e) {
      rmDb(tmp);
      throw e;
    }
  } else {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-inherit-dry-"));
    try {
      built = await buildDb(momoDb, path.join(dir, DB_FILE), now);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  log("");
  log(`DB: user_version ${built.fromVersion} → ${built.toVersion}`);
  log("표별 줄 수(원본 — 그대로 이어짐):");
  for (const [t, n] of Object.entries(built.tables)) if (n > 0) log(`  ${t}: ${n}`);
  const empty = Object.values(built.tables).filter((n) => n === 0).length;
  if (empty) log(`  (빈 표 ${empty}개)`);
  log(`projects: ${built.projects}개 만듦(저장소 줄 ${built.projectRepos}) — cc_sessions ${built.tables.cc_sessions ?? 0}줄에서`);
  log(`push_subscriptions: ${built.pushCleared}줄 비움(주소가 바뀌어 다시 구독)`);
  log(`candidates: 대기 제안 ${built.candidates}줄 옮김(나머지 listen_suggestions ${built.suggestionsSkipped}줄은 기록으로만 남음)`);

  // 6
  const data = scanData(momoData);
  log("");
  log(`data/ ${o.apply ? "복사" : "복사할 것"}(이름이 account 로 시작하는 것은 뺌):`);
  for (const d of data) {
    if (!d.exists) log(`  ${d.dir}/: 없음`);
    else log(`  ${d.dir}/: 파일 ${d.files}개, ${human(d.bytes)}${d.excluded ? `, 뺀 것 ${d.excluded}개` : ""}`);
  }
  if (o.apply) {
    for (const d of data) {
      if (!d.exists) continue;
      const to = path.join(ottoData, d.dir);
      if (o.force) fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(path.join(momoData, d.dir), to, {
        recursive: true,
        verbatimSymlinks: true,
        preserveTimestamps: true,
        filter: (src) => !isExcluded(path.basename(src)),
      });
    }
  }

  // 6b
  const sessions = copyAgentSessions(momoData, ottoData, built.sessionIds, o.apply);
  log("");
  log(`대화의 에이전트 세션 기록(claude-config, 이어 말하기용): 대화 ${sessions.wanted}개 중 모모 쪽에 ${sessions.found}개 — ${o.apply ? `복사 ${sessions.copied}개` : "복사할 것"}${sessions.existed ? `, 이미 있음 ${sessions.existed}개` : ""}`);
  log(`  ${sessions.from} → ${sessions.to}`);
  if (sessions.missing.length) log(`  모모 쪽에 없음 ${sessions.missing.length}개(그 대화는 이어 말할 때 새 세션으로 연다): ${sessions.missing.join(", ")}`);

  // 7
  log("");
  log("Keychain 짝 표(이름만 — 값은 사용자가 넣음, docs/cutover.md):");
  for (const p of KEYCHAIN_PAIRS) log(`  ${p.momo ?? "(없음)"} → ${p.otto}${p.note ? `  — ${p.note}` : ""}`);
  log("");
  log(o.apply ? `끝: ${wrote}` : "미리 보기 끝 — 쓰려면 --apply");

  const { sessionIds: _ids, ...rest } = built;
  return { apply: o.apply, ...rest, data, sessions, wrote };
}
