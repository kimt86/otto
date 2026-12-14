// G2 보관 기한을 손으로 한 번 돌린다: pnpm g2:retention [--audio-days N] [--transcript-days N] [--json]
// i18n-ignore-file — 운영 정리 도구 — 남은 한글은 서버 기록·CLI 출력뿐(O-51 ②-2b).
// 기한·스위치는 core 와 같다(.env·환경 변수, g2/retention.ts). OTTO_RETENTION_DELETE=1 이 아니면 대상 수·크기만 보이고 지우지 않는다.
// --audio-days·--transcript-days 는 이번 한 번만 기한을 바꿔 본다(지울지는 여전히 스위치가 정함).
// DB(data/otto.db)는 dry-run 이면 읽기 전용으로 연다(마이그레이션도 안 돌림) — core 가 떠 있어도 된다.
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { dbPath, loadConfig } from "../config.ts";
import { describeReport, formatBytes, runRetention, type RetentionConfig } from "./retention.ts";

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = Number(args[i + 1]);
  if (!Number.isInteger(v) || v < 1) throw new Error(`${name} 는 1 이상 정수: ${args[i + 1]}`);
  return v;
};

const cfg = loadConfig();
const rc: RetentionConfig = {
  ...cfg.retention,
  audioDays: flag("--audio-days") ?? cfg.retention.audioDays,
  transcriptDays: flag("--transcript-days") ?? cfg.retention.transcriptDays,
};
const g2Dir = path.join(cfg.dataDir, "g2");
const dbFile = dbPath(cfg);
let db: DatabaseSync | undefined;
if (existsSync(dbFile)) {
  db = new DatabaseSync(dbFile, { readOnly: !rc.delete });
  db.exec("PRAGMA busy_timeout = 5000;");
}
let r;
try {
  r = runRetention({ g2Dir, cfg: rc, db });
} finally {
  db?.close();
}

if (args.includes("--json")) {
  console.log(JSON.stringify({ g2Dir, db: db ? dbFile : null, ...r, targets: undefined }, null, 2));
} else {
  console.log(`폴더: ${g2Dir}`);
  console.log(`DB: ${db ? `${dbFile}${rc.delete ? "" : "(읽기 전용)"}` : "없음 — DB 자막·요약은 안 셈"}`);
  console.log(describeReport(r));
  const byDay = new Map<string, { audio: number; audioBytes: number; transcript: number; transcriptBytes: number; segments: number; convs: number; summaries: number }>();
  const at = (day: string) => {
    const d = byDay.get(day) ?? { audio: 0, audioBytes: 0, transcript: 0, transcriptBytes: 0, segments: 0, convs: 0, summaries: 0 };
    byDay.set(day, d);
    return d;
  };
  for (const t of r.targets) {
    const d = at(t.day);
    if (t.kind === "audio") {
      d.audio++;
      d.audioBytes += t.bytes;
    } else {
      d.transcript++;
      d.transcriptBytes += t.bytes;
    }
  }
  for (const x of r.segments?.days ?? []) Object.assign(at(x.day), { segments: x.rows, convs: x.conversations ?? 0 });
  for (const x of r.summaries?.days ?? []) at(x.day).summaries = x.rows;
  for (const [day, d] of [...byDay].sort(([a], [b]) => a.localeCompare(b)))
    console.log(
      `  ${day}  소리 ${d.audio}개 ${formatBytes(d.audioBytes)} · 자막 ${d.transcript}개 ${formatBytes(d.transcriptBytes)}` +
        (db ? ` · DB 자막 ${d.segments}줄(대화 ${d.convs}개) · 요약·항목 ${d.summaries}개` : ""),
    );
  if (r.log.rows) console.log(`  log.jsonl  ${r.log.rows}줄 ${formatBytes(r.log.bytes)}(${r.log.days[0]}~${r.log.days[r.log.days.length - 1]}, ${r.log.before} 전)`);
  for (const f of r.failed) console.log(`  실패 ${f.file}: ${f.error}`);
  if (r.dryRun) console.log("지우려면 OTTO_RETENTION_DELETE=1 (core 는 .env 에 넣고 다시 켬). 요약·항목은 스위치와 따로 core 가 자막 기한에 지운다.");
}
