// 들은 것 보관 모듈(U12): G2 원래 소리·자막·log.jsonl·DB 자막(listen_segments)의 보관 기한 정리.
// 모모 main.ts 의 retention 타이머를 모듈 background 로 옮긴 것. 시작 1분 뒤·6시간마다. 기본은 dry-run(대상 수·크기만 로그),
// OTTO_RETENTION_DELETE=1 일 때만 지운다. OTTO_BACKGROUND=off·시험에서는 돌지 않는다(타이머를 만들지 않음).
import path from "node:path";
import type { CoreCtx, OttoModule } from "../core.ts";
import { describeReport, runRetention, type RetentionReport } from "../g2/retention.ts";

export const RETENTION_FIRST_MS = 60_000;
export const RETENTION_EVERY_MS = 6 * 3600_000;

/** 한 번 돌린다(시험이 직접 부름). 실패해도 던지지 않고 로그만 */
export function runRetentionOnce(ctx: CoreCtx, now?: number): RetentionReport | null {
  try {
    const r = runRetention({ g2Dir: path.join(ctx.cfg.dataDir, "g2"), cfg: ctx.cfg.retention, db: ctx.repo.db, ...(now === undefined ? {} : { now }) });
    ctx.log(describeReport(r));
    if (r.deleted.files || r.deleted.segments || r.deleted.logLines || r.failed.length)
      ctx.repo.audit("core", "g2.retention.deleted", "g2", {
        audio: { files: r.audio.files, bytes: r.audio.bytes, days: r.audio.days },
        transcript: { files: r.transcript.files, bytes: r.transcript.bytes, days: r.transcript.days },
        segments: r.segments && { rows: r.segments.rows, conversations: r.segments.conversations, days: r.segments.days.map((d) => d.day) },
        log: { rows: r.log.rows, days: r.log.days },
        deleted: r.deleted,
        failed: r.failed.length,
      });
    return r;
  } catch (err) {
    ctx.log(`보관 기한 처리 실패: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export const retentionModule: OttoModule = {
  name: "retention",
  background(ctx) {
    const first = setTimeout(() => runRetentionOnce(ctx), RETENTION_FIRST_MS);
    const every = setInterval(() => runRetentionOnce(ctx), RETENTION_EVERY_MS);
    first.unref();
    every.unref();
    return () => {
      clearTimeout(first);
      clearInterval(every);
    };
  },
};
