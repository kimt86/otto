// G2 원래 소리·자막 원문 보관 기한(작업 #10, docs/DECISIONS.md D-18 · 작업 #22 DB 자막).
// i18n-ignore-file — 운영 정리 도구 — 남은 한글은 서버 기록·CLI 출력뿐(O-51 ②-2b).
// data/g2/<한국 날짜>/ 의 *.pcm(원래 소리)과 transcript.jsonl(확정 자막·번역), DB 자막 원문(listen_segments)만 지운다. 기본 소리 7일, 자막 30일(파일·DB 같게).
// - 날짜 폴더(녹음한 한국 날짜)가 "오늘 − N일" 보다 앞이면 대상 — 그날 녹음은 적어도 N일은 남는다. N 은 1 이상(오늘 쓰는 파일은 안 건드림).
//   DB 자막은 대화 하나째로: 대화가 끝난 한국 날짜가 자막 기한보다 앞이면 그 대화의 문장 전부(대화 줄 — 시각·수·판단 — 은 남김).
// - 기본은 dry-run: 대상 수·크기만 알리고 아무것도 안 지운다. OTTO_RETENTION_DELETE=1 일 때만 지운다.
// - data/g2/log.jsonl(G2 연결·파일·끊김 기록, Silero 가 놓친 말 글자 포함)은 자막 기한(30일, 사용자 10-27)이 지난 줄만 — 같은 스위치.
//   줄의 at(UTC ISO)이 "지금 − N일" 보다 앞이면 대상, at 을 못 읽는 줄은 남긴다. 지울 땐 남길 줄로 새 파일을 써 바꿔 놓는다.
// - 대화 정리 요약·항목(listen_talk_summaries)도 보고에 넣는다 — 그건 스위치와 따로 core 가 한 시간마다 지운다(glance.ts sweep, 자막 기한).
//   요약은 묶음이 끝난 지 N일(시각까지)이면 지워져 같은 대화의 DB 자막(한국 날짜 단위)보다 늘 먼저 간다.
// - 건드리지 않는 것: listen_segments 밖 DB 전부(모모 대화·기억·사실, listen_* 대화 줄·판단, 옛 힌트 기록 listen_suggestions — 2026-12-17 부터 읽고 쓰지 않음),
//   data/memory·backups 등 data/g2 밖, data/g2 바로 아래 다른 파일(today.json 등), 날짜 폴더 안 다른 파일. 심볼릭 링크는 따라가지 않는다.
import { localDay, zonedMs } from "@otto/shared/tz";
import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import path from "node:path";

export interface RetentionConfig {
  audioDays: number;
  transcriptDays: number;
  /** 켜져야 실제로 지운다(기본 꺼짐 = dry-run) */
  delete: boolean;
  /** 설정 값이 잘못됐으면 그 까닭 — 이때는 기본 기한으로 보고만 한다 */
  error?: string;
}

export const DEFAULT_AUDIO_DAYS = 7;
export const DEFAULT_TRANSCRIPT_DAYS = 30;
const DAY_MS = 86_400_000;
const DAY_DIR_RE = /^\d{4}-\d{2}-\d{2}$/;
const AUDIO_RE = /\.pcm$/;
const TRANSCRIPT_FILE = "transcript.jsonl";
const LOG_FILE = "log.jsonl";

/** 환경 변수 → 보관 기한. OTTO_RETENTION_AUDIO_DAYS·OTTO_RETENTION_TRANSCRIPT_DAYS(1 이상 정수), OTTO_RETENTION_DELETE(1·true·on 이면 지움) */
export function retentionConfig(env: NodeJS.ProcessEnv): RetentionConfig {
  const errors: string[] = [];
  const days = (name: string, def: number) => {
    const v = env[name]?.trim();
    if (!v) return def;
    if (!/^\d+$/.test(v) || Number(v) < 1) {
      errors.push(`${name}=${v} (1 이상 정수여야 함)`);
      return def;
    }
    return Number(v);
  };
  const audioDays = days("OTTO_RETENTION_AUDIO_DAYS", DEFAULT_AUDIO_DAYS);
  const transcriptDays = days("OTTO_RETENTION_TRANSCRIPT_DAYS", DEFAULT_TRANSCRIPT_DAYS);
  const on = /^(1|true|on|yes)$/i.test(env.OTTO_RETENTION_DELETE?.trim() ?? "");
  // 값이 잘못됐으면 생각보다 많이 지울 수 있으니 스위치를 무시한다
  if (errors.length) return { audioDays, transcriptDays, delete: false, error: `설정 오류 — 지우지 않음: ${errors.join(", ")}` };
  return { audioDays, transcriptDays, delete: on };
}

/** 한국 날짜(service.ts day 와 같은 계산) */
const kstDay = (ms: number) => localDay(ms);
/** 이 날짜보다 앞인 폴더가 대상 */
export const cutoffDay = (now: number, days: number) => kstDay(now - days * DAY_MS);

export type RetentionKind = "audio" | "transcript";

export interface RetentionTarget {
  kind: RetentionKind;
  day: string;
  /** data/g2 기준 상대 경로 */
  file: string;
  bytes: number;
}

/** 지울 대상만 찾는다(아무것도 안 바꿈) */
export function planRetention(g2Dir: string, now: number, cfg: Pick<RetentionConfig, "audioDays" | "transcriptDays">): RetentionTarget[] {
  const cut = { audio: cutoffDay(now, Math.max(1, cfg.audioDays)), transcript: cutoffDay(now, Math.max(1, cfg.transcriptDays)) };
  let days: string[];
  try {
    days = readdirSync(g2Dir).filter((d) => DAY_DIR_RE.test(d)).sort();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const out: RetentionTarget[] = [];
  for (const day of days) {
    const dir = path.join(g2Dir, day);
    if (!lstatSync(dir).isDirectory()) continue;
    const audio = day < cut.audio;
    const transcript = day < cut.transcript;
    if (!audio && !transcript) continue;
    for (const name of readdirSync(dir).sort()) {
      const kind: RetentionKind | null = AUDIO_RE.test(name) ? "audio" : name === TRANSCRIPT_FILE ? "transcript" : null;
      if (!kind || (kind === "audio" ? !audio : !transcript)) continue;
      const st = lstatSync(path.join(dir, name));
      if (!st.isFile()) continue;
      out.push({ kind, day, file: path.join(day, name), bytes: st.size });
    }
  }
  return out;
}

export interface RetentionSum {
  files: number;
  bytes: number;
  /** 대상 날짜 폴더(앞 → 뒤) */
  days: string[];
}

/** DB 에서 지울(지워질) 줄 — 한국 날짜별(대화·묶음이 끝난 날) */
export interface DbRetentionDay {
  day: string;
  rows: number;
  /** 대화 수(DB 자막만) */
  conversations?: number;
}

export interface DbRetentionSum {
  rows: number;
  conversations?: number;
  days: DbRetentionDay[];
}

export interface RetentionReport {
  dryRun: boolean;
  config: RetentionConfig;
  /** 이 날짜보다 앞인 폴더가 대상 */
  cutoff: Record<RetentionKind, string>;
  audio: RetentionSum;
  transcript: RetentionSum;
  /** DB 자막 원문(listen_segments) — 스위치를 따름. DB 를 안 넘겼으면 null */
  segments: DbRetentionSum | null;
  /** 대화 정리 요약·항목(listen_talk_summaries) — 스위치와 따로 core 가 늘 지움(여기선 세기만). 이 시각보다 앞에 끝난 묶음 */
  summaries: (DbRetentionSum & { before: string }) | null;
  /** log.jsonl 에서 기한 지난 줄 — 스위치를 따름. 이 시각보다 앞의 줄(파일이 없으면 0줄) */
  log: LogRetentionSum;
  /** 실제로 지운 것(dry-run 이면 0). segments = DB 자막 줄 수, logLines = log.jsonl 줄 수 */
  deleted: { files: number; bytes: number; segments: number; logLines: number };
  failed: { file: string; error: string }[];
  targets: RetentionTarget[];
}

export interface LogRetentionSum {
  rows: number;
  bytes: number;
  /** 대상 줄의 한국 날짜(앞 → 뒤) */
  days: string[];
  before: string;
}

const lineAt = (line: string): string | null => {
  try {
    const at = (JSON.parse(line) as { at?: unknown }).at;
    return typeof at === "string" && !Number.isNaN(Date.parse(at)) ? new Date(Date.parse(at)).toISOString() : null;
  } catch {
    return null;
  }
};

/** log.jsonl 을 기한 앞 줄과 남길 줄로 가른다(아무것도 안 바꿈). 파일이 없으면 null */
function splitLog(file: string, before: string): { text: string; old: string[]; keep: string[] } | null {
  let text: string;
  try {
    if (!lstatSync(file).isFile()) return null;
    text = readFileSync(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
  const old: string[] = [];
  const keep: string[] = [];
  for (const line of text.split("\n")) {
    if (!line) continue;
    const at = lineAt(line);
    (at && at < before ? old : keep).push(line);
  }
  return { text, old, keep };
}

/** log.jsonl 대상 세기 */
export function planLog(g2Dir: string, before: string): LogRetentionSum {
  const r = splitLog(path.join(g2Dir, LOG_FILE), before);
  const old = r?.old ?? [];
  const days = [...new Set(old.map((l) => kstDay(Date.parse(lineAt(l)!))))].sort();
  return { rows: old.length, bytes: old.reduce((a, l) => a + Buffer.byteLength(l) + 1, 0), days, before };
}

/**
 * log.jsonl 에서 기한 앞 줄을 지운다: 남길 줄로 옆 파일을 써 바꿔 놓는다(권한 600).
 * 읽은 뒤 덧붙은 줄(core 가 쓰는 중)은 그대로 이어 붙인다 — core 안에선 둘 다 동기라 사이에 끼지 않는다. 지운 줄 수.
 */
function trimLog(g2Dir: string, before: string): number {
  const file = path.join(g2Dir, LOG_FILE);
  const r = splitLog(file, before);
  if (!r?.old.length) return 0;
  const size = Buffer.byteLength(r.text);
  let tail = "";
  const fd = openSync(file, "r");
  try {
    const extra = lstatSync(file).size - size;
    if (extra > 0) {
      const buf = Buffer.alloc(extra);
      readSync(fd, buf, 0, extra, size);
      tail = buf.toString("utf8");
    }
  } finally {
    closeSync(fd);
  }
  const tmp = `${file}.trim-${process.pid}`;
  writeFileSync(tmp, (r.keep.length ? `${r.keep.join("\n")}\n` : "") + tail, { mode: 0o600 });
  renameSync(tmp, file);
  return r.old.length;
}

function sum(ts: RetentionTarget[]): RetentionSum {
  return { files: ts.length, bytes: ts.reduce((a, t) => a + t.bytes, 0), days: [...new Set(ts.map((t) => t.day))] };
}

const hasTable = (db: DatabaseSync, name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
/** 이 한국 날짜 0시(UTC ISO) — DB 시각과 글자로 견준다 */
const dayStartIso = (day: string) => new Date(zonedMs(day)).toISOString();
const dbSum = (days: DbRetentionDay[]): DbRetentionSum => ({ rows: days.reduce((a, d) => a + d.rows, 0), days });

/** DB 자막: 끝난 한국 날짜가 cutoff 보다 앞인 대화의 문장(아무것도 안 바꿈) */
export function planSegments(db: DatabaseSync, cutoff: string): DbRetentionSum {
  if (!hasTable(db, "listen_segments")) return { rows: 0, conversations: 0, days: [] };
  const days = (
    db
      .prepare(
        `SELECT date(c.ended_at, '+9 hours') AS day, COUNT(*) AS n, COUNT(DISTINCT c.id) AS convs
         FROM listen_segments s JOIN listen_conversations c ON c.id = s.conversation_id
         WHERE c.ended_at < ? GROUP BY day ORDER BY day`,
      )
      .all(dayStartIso(cutoff)) as { day: string; n: number; convs: number }[]
  ).map((r) => ({ day: r.day, rows: Number(r.n), conversations: Number(r.convs) }));
  return { ...dbSum(days), conversations: days.reduce((a, d) => a + (d.conversations ?? 0), 0) };
}

/** 대화 정리 요약·항목: 묶음이 before 보다 앞에 끝난 것(glance.ts sweep 과 같은 조건, 세기만) */
export function planSummaries(db: DatabaseSync, before: string): DbRetentionSum {
  if (!hasTable(db, "listen_talk_summaries")) return { rows: 0, days: [] };
  const days = (
    db
      .prepare("SELECT date(ended_at, '+9 hours') AS day, COUNT(*) AS n FROM listen_talk_summaries WHERE ended_at < ? GROUP BY day ORDER BY day")
      .all(before) as { day: string; n: number }[]
  ).map((r) => ({ day: r.day, rows: Number(r.n) }));
  return dbSum(days);
}

/**
 * 대상을 찾고, 스위치가 켜져 있으면 지운다. 비워진 날짜 폴더는 치운다(다른 파일이 남아 있으면 둠).
 * db 를 넘기면 DB 자막·요약도 센다(지우는 것은 DB 자막만, 스위치가 켜졌을 때). dry-run 은 DB 에 쓰지 않는다(읽기 전용으로 연 DB 도 됨).
 */
export function runRetention(o: { g2Dir: string; cfg: RetentionConfig; now?: number; db?: DatabaseSync | undefined }): RetentionReport {
  const now = o.now ?? Date.now();
  const targets = planRetention(o.g2Dir, now, o.cfg);
  const dryRun = !o.cfg.delete;
  const transcriptDays = Math.max(1, o.cfg.transcriptDays);
  const cutoff = { audio: cutoffDay(now, Math.max(1, o.cfg.audioDays)), transcript: cutoffDay(now, transcriptDays) };
  const summariesBefore = new Date(now - transcriptDays * DAY_MS).toISOString();
  const report: RetentionReport = {
    dryRun,
    config: o.cfg,
    cutoff,
    audio: sum(targets.filter((t) => t.kind === "audio")),
    transcript: sum(targets.filter((t) => t.kind === "transcript")),
    segments: o.db ? planSegments(o.db, cutoff.transcript) : null,
    summaries: o.db ? { ...planSummaries(o.db, summariesBefore), before: summariesBefore } : null,
    log: planLog(o.g2Dir, summariesBefore),
    deleted: { files: 0, bytes: 0, segments: 0, logLines: 0 },
    failed: [],
    targets,
  };
  if (dryRun) return report;
  if (report.log.rows) {
    try {
      report.deleted.logLines = trimLog(o.g2Dir, summariesBefore);
    } catch (e) {
      report.failed.push({ file: LOG_FILE, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (o.db && report.segments?.rows) {
    try {
      report.deleted.segments = Number(
        o.db
          .prepare("DELETE FROM listen_segments WHERE conversation_id IN (SELECT id FROM listen_conversations WHERE ended_at < ?)")
          .run(dayStartIso(cutoff.transcript)).changes,
      );
    } catch (e) {
      report.failed.push({ file: "otto.db listen_segments", error: e instanceof Error ? e.message : String(e) });
    }
  }
  for (const t of targets) {
    try {
      unlinkSync(path.join(o.g2Dir, t.file));
      report.deleted.files++;
      report.deleted.bytes += t.bytes;
    } catch (e) {
      report.failed.push({ file: t.file, error: e instanceof Error ? e.message : String(e) });
    }
  }
  for (const day of new Set(targets.map((t) => t.day))) {
    const dir = path.join(o.g2Dir, day);
    try {
      if (readdirSync(dir).length === 0) rmdirSync(dir);
    } catch {
      // 폴더 치우기는 덤 — 실패해도 둔다
    }
  }
  return report;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 2 : 1)}${units[i]}`;
}

/** core 로그 한 줄 */
export function describeReport(r: RetentionReport): string {
  const c = r.config;
  const head = `보관 기한(${r.dryRun ? "dry-run — 지우지 않음" : "지움"}): 소리 ${c.audioDays}일(${r.cutoff.audio} 전)·자막 ${c.transcriptDays}일(${r.cutoff.transcript} 전)`;
  const part = (label: string, s: RetentionSum) => `${label} ${s.files}개 ${formatBytes(s.bytes)}${s.days.length ? `(${s.days[0]}~${s.days[s.days.length - 1]})` : ""}`;
  const span = (s: DbRetentionSum) => (s.days.length ? `(${s.days[0]!.day}~${s.days[s.days.length - 1]!.day})` : "");
  const db = [
    `기록(log.jsonl) ${r.log.rows}줄${r.log.days.length ? `(${r.log.days[0]}~${r.log.days[r.log.days.length - 1]})` : ""}`,
    r.segments && `DB 자막 ${r.segments.rows}줄·대화 ${r.segments.conversations ?? 0}개${span(r.segments)}`,
    r.summaries && `요약·항목 ${r.summaries.rows}개${span(r.summaries)}(스위치와 따로 늘 지움)`,
  ].filter(Boolean);
  const body = `대상 ${part("소리", r.audio)} · ${part("자막", r.transcript)}${db.map((x) => ` · ${x}`).join("")}`;
  const done = r.dryRun
    ? ""
    : ` · 지운 것 ${r.deleted.files}개 ${formatBytes(r.deleted.bytes)}·기록 ${r.deleted.logLines}줄${r.segments ? `·DB 자막 ${r.deleted.segments}줄` : ""}${r.failed.length ? ` · 실패 ${r.failed.length}개` : ""}`;
  return `${head} — ${body}${done}${c.error ? ` · ${c.error}` : ""}`;
}
