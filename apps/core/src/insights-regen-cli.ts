// 대화 정리의 옛 요약 중 묻는 글의 규칙 문장이 섞인 것("…는 주제만 남긴다")을 찾고 다시 만든다(작업 #23):
// i18n-ignore-file — 운영자 CLI 오류 글 — 화면에 안 나감
//   pnpm insights:regen [--apply] [--ids 35,42] [--db 파일] [--json]
// 기본은 찾기만 — DB(data/otto.db)를 읽기 전용으로 연다(마이그레이션 안 돌림, core 가 떠 있어도 된다).
// --apply: 먼저 같은 폴더의 backups/ 에 백업(sqlite backup → integrity_check)을 만들고 경로를 보인 뒤, 찾은 묶음마다
//   이 코드의 정리(거름 포함)로 가장 싼 모델에 한 번씩 다시 묻는다. 끝나면 다시 찾아 남은 수를 보인다.
//   core 는 볼 때마다 DB 를 읽으므로 다시 켤 필요 없다. DB 버전이 이 코드와 다르면 바꾸지 않는다.
//   모델 토큰은 core 처럼 Keychain 에서 환경 변수로만(Keychain otto-claude-oauth-token):
//   CLAUDE_CODE_OAUTH_TOKEN="$(security find-generic-password -s otto-claude-oauth-token -w)" pnpm insights:regen --apply
// --ids: 그 묶음(첫 대화 번호)만. 찾은 것이 아니어도 다시 만든다(--apply 일 때).
import { tzLabel, wallClock } from "@otto/shared/tz";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { askOnce } from "./agent/ask.ts";
import { childEnv } from "./agent/runtime.ts";
import { dbPath, loadConfig } from "./config.ts";
import { MIGRATIONS } from "./db/db.ts";
import { Repo } from "./db/repo.ts";
import { TalkSummarizer } from "./heard/day-view.ts";
import { InsightsService } from "./insights.ts";

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};
const apply = args.includes("--apply");
const json = args.includes("--json");
const ids = opt("--ids")
  ?.split(",")
  .map((x) => Number(x.trim()))
  .filter((x) => Number.isInteger(x) && x > 0);

const cfg = loadConfig();
const dbFile = path.resolve(opt("--db") ?? dbPath(cfg));
if (!existsSync(dbFile)) throw new Error(`DB 없음: ${dbFile}`);
const db = new DatabaseSync(dbFile, { readOnly: !apply });
db.exec("PRAGMA busy_timeout = 5000;");
const version = (d: DatabaseSync) => (d.prepare("PRAGMA user_version").get() as { user_version: number }).user_version;

const repo = new Repo(db);
const talkModel = process.env.OTTO_TALK_MODEL || cfg.models.chat; // modules/talks.ts 대화 정리와 같은 모델
const summarizer = new TalkSummarizer({
  repo,
  model: talkModel,
  ask: cfg.claudeOauthToken
    ? (system: string, prompt: string) =>
        askOnce({ model: talkModel, cwd: path.join(cfg.dataDir, "agent-workdir"), env: childEnv(cfg, path.join(cfg.dataDir, "claude-config")) }, system, prompt)
    : null,
  log: (m) => console.log(`  ${m}`),
  ownerName: cfg.ownerName,
  ownerProfile: cfg.ownerProfile,
});
const insights = new InsightsService({ repo, summarizer, transcriptDays: cfg.retention.transcriptDays });
const kst = (iso: string) => wallClock(Date.parse(iso)).toISOString().slice(0, 16).replace("T", " ");

try {
  const found = insights.leaks();
  if (json && !apply) {
    console.log(JSON.stringify({ db: dbFile, version: version(db), summaries: repo.listTalkSummaries().length, leaks: found }, null, 2));
  } else {
    console.log(`DB: ${dbFile}${apply ? "" : "(읽기 전용)"} · v${version(db)} · 요약 ${repo.listTalkSummaries().length}줄`);
    console.log(`규칙 문장이 섞인 요약: ${found.length}개`);
    for (const x of found) {
      console.log(`  묶음 ${x.id} (${kst(x.startedAt)}~${kst(x.endedAt).slice(11)} ${tzLabel()}, 만든 때 ${kst(x.updatedAt)})`);
      for (const f of x.found) console.log(`    ${f.where}: ${f.text}`);
    }
  }
  const targets = ids?.length ? ids : found.map((x) => x.id);
  if (!apply) {
    if (targets.length) console.log("다시 만들려면 --apply (먼저 백업을 만든다).");
  } else if (targets.length === 0) {
    console.log("다시 만들 것 없음 — DB 를 바꾸지 않았고 백업도 만들지 않음.");
  } else {
    if (version(db) !== MIGRATIONS.length) throw new Error(`DB v${version(db)} 이 이 코드(v${MIGRATIONS.length})와 다름 — 바꾸지 않음`);
    if (!cfg.claudeOauthToken) throw new Error("CLAUDE_CODE_OAUTH_TOKEN 없음 — 모델을 부를 수 없어 바꾸지 않음");
    const stamp = wallClock(Date.now()).toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
    const dest = path.join(path.dirname(dbFile), "backups", `otto-before-t23-regen-${stamp}.db`);
    mkdirSync(path.dirname(dest), { recursive: true });
    await backup(db, dest);
    const check = new DatabaseSync(dest, { readOnly: true });
    const ok = (check.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
    const rows = (check.prepare("SELECT count(*) AS n FROM listen_talk_summaries").get() as { n: number }).n;
    check.close();
    if (ok !== "ok") throw new Error(`백업 검사 실패(${ok}): ${dest}`);
    console.log(`백업: ${dest} (integrity ${ok}, 요약 ${rows}줄)`);
    for (const id of targets) {
      const before = repo.getTalkSummary(id);
      const v = await insights.regenerate(id);
      if (!v) {
        console.log(`  묶음 ${id}: 묶음을 못 찾음(보관 기한 지남?) — 건너뜀`);
        continue;
      }
      const lost = (before?.insights ? (JSON.parse(before.insights) as { todos?: { approvalId?: string }[] }).todos ?? [] : []).filter(
        (t) => t.approvalId && !v.insights?.todos.some((n) => n.approvalId === t.approvalId),
      ).length;
      console.log(`  묶음 ${id}: ${v.summaryState}/${v.insightsState} · ${v.summary ?? "(요약 없음)"}${lost ? ` · 승인 연결 ${lost}개 끊김(승인 카드는 남음)` : ""}`);
    }
    const left = insights.leaks().filter((x) => targets.includes(x.id));
    console.log(`다시 찾기: 다시 만든 묶음 중 규칙 문장 남은 것 ${left.length}개${left.length ? ` (${left.map((x) => x.id).join(", ")})` : ""}`);
    for (const x of left) for (const f of x.found) console.log(`    ${x.id} ${f.where}: ${f.text}`);
  }
} finally {
  db.close();
}
