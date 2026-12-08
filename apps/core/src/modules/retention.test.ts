// 보관 모듈(U12) 시험: 기한이 지난 자막 파일은 지우고, 기본(dry-run)은 안 지우며, 뒤 작업 타이머는 시작 1분 뒤 돈다.
// 임시 data 폴더만 쓴다(모모 data 아님).
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadConfig } from "../config.ts";
import type { CoreCtx } from "../core.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { retentionConfig } from "../g2/retention.ts";
import { MODULES } from "./index.ts";
import { RETENTION_EVERY_MS, RETENTION_FIRST_MS, retentionModule, runRetentionOnce } from "./retention.ts";

const NOW = Date.parse("2026-12-08T03:00:00Z");

function fixture(env: Record<string, string>) {
  const dataDir = mkdtempSync(path.join(tmpdir(), "otto-retmod-"));
  const g2 = path.join(dataDir, "g2");
  const oldDir = path.join(g2, "2026-10-01");
  const newDir = path.join(g2, "2026-12-07");
  mkdirSync(oldDir, { recursive: true });
  mkdirSync(newDir, { recursive: true });
  writeFileSync(path.join(oldDir, "transcript.jsonl"), "{}\n");
  writeFileSync(path.join(oldDir, "a.pcm"), "x");
  writeFileSync(path.join(newDir, "transcript.jsonl"), "{}\n");
  const cfg = loadConfig({ OTTO_DATA_DIR: dataDir, ...env });
  const repo = new Repo(openDb(":memory:"));
  const logs: string[] = [];
  const ctx = { cfg, repo, log: (m: string) => logs.push(m) } as unknown as CoreCtx;
  return { dataDir, oldDir, newDir, ctx, repo, logs };
}

afterEach(() => vi.useRealTimers());

describe("retention 모듈", () => {
  it("보관 기한이 지난 자막 파일은 지우고 남길 것은 남긴다(+감사 로그)", () => {
    const f = fixture({ OTTO_RETENTION_DELETE: "1" });
    const r = runRetentionOnce(f.ctx, NOW);
    expect(r?.deleted.files).toBeGreaterThan(0);
    expect(existsSync(path.join(f.oldDir, "transcript.jsonl"))).toBe(false);
    expect(existsSync(path.join(f.oldDir, "a.pcm"))).toBe(false);
    expect(existsSync(path.join(f.newDir, "transcript.jsonl"))).toBe(true);
    expect(f.repo.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'g2.retention.deleted'").get()).toEqual({ n: 1 });
  });

  it("기본(OTTO_RETENTION_DELETE 없음)은 dry-run 이라 아무것도 안 지운다", () => {
    const f = fixture({});
    const r = runRetentionOnce(f.ctx, NOW);
    expect(r?.deleted.files).toBe(0);
    expect(existsSync(path.join(f.oldDir, "transcript.jsonl"))).toBe(true);
  });

  it("뒤 작업: 시작 1분 뒤 한 번, 이후 6시간마다. 멈추면 더 안 돈다", () => {
    vi.useFakeTimers({ now: NOW });
    const f = fixture({ OTTO_RETENTION_DELETE: "1" });
    const stop = retentionModule.background!(f.ctx) as () => void;
    expect(existsSync(path.join(f.oldDir, "transcript.jsonl"))).toBe(true);
    vi.advanceTimersByTime(RETENTION_FIRST_MS);
    expect(existsSync(path.join(f.oldDir, "transcript.jsonl"))).toBe(false);
    const n = f.logs.length;
    vi.advanceTimersByTime(RETENTION_EVERY_MS);
    expect(f.logs.length).toBe(n + 1);
    stop();
    vi.advanceTimersByTime(RETENTION_EVERY_MS * 2);
    expect(f.logs.length).toBe(n + 1);
  });

  it("모듈 목록에 등록돼 있다", () => {
    expect(MODULES.map((m) => m.name)).toContain("retention");
  });

  it("config.ts 에는 retentionConfig 정의가 없고 g2/retention 에서 가져온다", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync(path.join(import.meta.dirname, "../config.ts"), "utf8");
    expect(src).not.toMatch(/function retentionConfig|const retentionConfig/);
    expect(src).toMatch(/import \{[^}]*retentionConfig[^}]*\} from "\.\/g2\/retention\.ts"/);
    expect(loadConfig({}).retention).toEqual(retentionConfig({}));
  });
});
