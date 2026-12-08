import { execFileSync } from "node:child_process";

// grep 은 일치가 없으면 exit 1 — 그게 통과 조건이라 빈 문자열로 바꾼다
function safeGrep(cmd: string, args: string[], opts: Parameters<typeof execFileSync>[2]): string {
  try {
    return String(execFileSync(cmd, args, opts));
  } catch (e) {
    if ((e as { status?: number }).status === 1) return "";
    throw e;
  }
}
import path from "node:path";
import { describe, expect, test } from "vitest";
import { dbPath, KEYCHAIN_NAMES, KEYCHAIN_PREFIX, loadConfig } from "./config.ts";

describe("loadConfig 기본값(빈 환경)", () => {
  const cfg = loadConfig({});

  test("포트는 OTTO 운영 포트", () => {
    expect(cfg.webPort).toBe(8800);
    expect(cfg.machinePort).toBe(8801);
    expect(cfg.relayPort).toBe(8802);
  });

  test("DB 경로는 data/otto.db 로 끝난다", () => {
    expect(dbPath(cfg).endsWith(path.join("data", "otto.db"))).toBe(true);
  });

  test("공개 주소는 otto 도메인", () => {
    expect(cfg.publicWebUrl).toBe("https://otto.akadia.app");
    expect(cfg.publicMachineUrl).toBe("https://otto-api.akadia.app");
  });

  test("Keychain 이름은 모두 otto- 로 시작", () => {
    const names = Object.values(cfg.keychain);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(n.startsWith("otto-")).toBe(true);
    expect(KEYCHAIN_PREFIX).toBe("otto-");
  });

  test("보관 기한은 dry-run 기본", () => {
    expect(cfg.retention).toEqual({ audioDays: 7, transcriptDays: 30, delete: false });
  });
});

describe("환경 변수", () => {
  test("OTTO_ 변수로 바꾼다", () => {
    const cfg = loadConfig({ OTTO_WEB_PORT: "28800", OTTO_DB_FILE: "t.db", OTTO_SECRETS: "memory" });
    expect(cfg.webPort).toBe(28800);
    expect(cfg.dbFile).toBe("t.db");
    expect(cfg.secrets).toBe("memory");
  });

  test("안전 스위치: 바인드 127.0.0.1·뒤 작업 켬·시험 모드 끔이 기본, OTTO_BACKGROUND=off·OTTO_TEST_MODE=1·OTTO_ACCESS=off", () => {
    const d = loadConfig({});
    expect(d).toMatchObject({ bindHost: "127.0.0.1", background: true, testMode: false });
    expect(d.access.mode).toBe("enforce");
    const t = loadConfig({ OTTO_BACKGROUND: "off", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off" });
    expect(t).toMatchObject({ background: false, testMode: true });
    expect(t.access.mode).toBe("off");
    expect(loadConfig({ OTTO_ACCESS: "off", OTTO_ACCESS_MODE: "enforce" }).access.mode).toBe("enforce");
    expect(() => loadConfig({ OTTO_ACCESS: "of" })).toThrow();
  });

  test("모모 변수(MOMO_*)는 읽지 않는다", () => {
    expect(loadConfig({ MOMO_WEB_PORT: "8780" }).webPort).toBe(8800);
  });

  test("로컬 받아쓰기(whisper·qwen) 기본 포트는 8803(+1·+2·+5)이고 모모 8783 이 아니다", () => {
    const l = loadConfig({}).listen;
    expect(l.whisperPort).toBe(8803);
    expect([l.whisperPort + 1, l.whisperPort + 2, l.whisperPort + 5]).toEqual([8804, 8805, 8808]);
    expect(l.whisperPort).not.toBe(8783);
    expect(loadConfig({ OTTO_WHISPER_PORT: "28850" }).listen.whisperPort).toBe(28850);
    expect(loadConfig({ MOMO_WHISPER_PORT: "8783" }).listen.whisperPort).toBe(8803);
    expect(l.sonioxApiKey).toBe("");
    expect(loadConfig({ OTTO_SONIOX_API_KEY: "k" }).listen.sonioxApiKey).toBe("k");
    expect(KEYCHAIN_NAMES.sonioxApiKey).toBe("otto-soniox-api-key");
  });

  test("잘못된 보관 기한은 지우지 않는다", () => {
    const r = loadConfig({ OTTO_RETENTION_AUDIO_DAYS: "0", OTTO_RETENTION_DELETE: "1" }).retention;
    expect(r.delete).toBe(false);
    expect(r.error).toBeTruthy();
  });
});

describe("모모 포트가 기본값으로 남지 않았는지(저장소 검사)", () => {
  test("config.ts·.env.example·apps/asr 에 모모 포트가 없다(8784·8785·8788 = 모모 whisper +1·+2·+5 포함)", () => {
    const root = path.resolve(import.meta.dirname, "../../..");
    const pat = "\\b(8780|8781|8782|8783|8784|8785|8788|8790)\\b";
    const out = safeGrep("grep", ["-rnE", "--exclude-dir=.venv", "--exclude-dir=__pycache__", pat, "apps/core/src/config.ts", ".env.example", "apps/asr"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    expect(out).toBe("");
  });

  test("qwen_server.py 의 --port 기본값은 OTTO 8808 이다", () => {
    const root = path.resolve(import.meta.dirname, "../../..");
    const out = safeGrep("grep", ["-nE", "-e", "--port.*default=8808", "apps/asr/qwen_server.py"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    expect(out).not.toBe("");
  });
});
