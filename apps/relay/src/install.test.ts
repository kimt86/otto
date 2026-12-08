// relay 설치 시험(U07): 임시 HOME 과 가짜 실행기로만 돈다. 실제 HOME·Keychain·launchd 는 건드리지 않는다.
// 기본은 파일만(launchd 실행기 기록 0건), --load 를 줄 때만 launchd 실행기에 bootstrap 이 기록된다.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  InstallError,
  KEYCHAIN_SERVICE,
  LABEL,
  LAUNCHD_TOOL,
  install,
  parseArgs,
  pathsFor,
  realFiles,
  refreshHooks,
  uninstall,
  type FileOps,
  type InstallCtx,
  type Runner,
} from "./install.ts";
import { hookUrl } from "./settings-hooks.ts";
import { TEE_COMMAND } from "./statusline-tee.ts";

const repo = path.resolve(import.meta.dirname, "../../..");
const TOKEN = "A".repeat(43);
const USER_LINE = { type: "command", command: "bash ~/.claude/statusline-command.sh", padding: 0 };
const OTHER_HOOK = { matcher: "", hooks: [{ type: "command", command: "herdr hook stop" }] };

type Call = { cmd: string; args: string[]; input?: string };

let home: string;
let realHomeBefore: Record<string, boolean>;
const realWatch = () => {
  const h = os.homedir();
  return Object.fromEntries(
    [path.join(h, ".otto-relay"), path.join(h, "Library/LaunchAgents", `${LABEL}.plist`)].map((p) => [p, existsSync(p)]),
  );
};

beforeEach(() => {
  home = realpathSync(mkdtempSync(path.join(os.tmpdir(), "otto-install-home-")));
  realHomeBefore = realWatch();
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  // 실제 HOME 의 relay 폴더·plist 는 시험 전과 같다
  expect(realWatch()).toEqual(realHomeBefore);
});

function makeCtx(over: Partial<InstallCtx> = {}) {
  const execCalls: Call[] = [];
  const launchdCalls: Call[] = [];
  const written: string[] = [];
  const rec =
    (into: Call[]): Runner =>
    (cmd, args, opts) => {
      into.push({ cmd, args, ...(opts?.input ? { input: opts.input } : {}) });
      // print 은 「서비스 없음」으로 — 기다리는 고리를 바로 빠져나오게
      return { status: args[0] === "print" ? 113 : 0, stderr: "" };
    };
  const files: FileOps = {
    write: (f, d, m) => (written.push(f), realFiles.write(f, d, m)),
    mkdir: (d, m) => (written.push(d), realFiles.mkdir(d, m)),
    copy: (a, b) => (written.push(b), realFiles.copy(a, b)),
    remove: (p) => (written.push(p), realFiles.remove(p)),
  };
  const a = parseArgs(["install", "mbp", "--home", home], {});
  const ctx: InstallCtx = {
    home: a.home,
    relayDir: a.relayDir,
    repo,
    uid: 501,
    exec: rec(execCalls),
    launchd: rec(launchdCalls),
    files,
    log: () => {},
    now: () => new Date("2026-12-08T03:00:00Z"),
    ...over,
  };
  return { ctx, execCalls, launchdCalls, written, p: pathsFor(ctx) };
}

const seedSettings = () => {
  mkdirSync(path.join(home, ".claude"), { recursive: true });
  writeFileSync(path.join(home, ".claude/settings.json"), JSON.stringify({ model: "opus", statusLine: USER_LINE, hooks: { Stop: [OTHER_HOOK] } }));
};
const readJson = (f: string) => JSON.parse(readFileSync(f, "utf8")) as Record<string, unknown>;
const okVerify = async () => {};

describe("명령줄", () => {
  it("대상 HOME: --home > OTTO_INSTALL_HOME > 실제 HOME, relay 폴더는 그 아래 .otto-relay(OTTO_RELAY_DIR 이 이김)", () => {
    expect(parseArgs(["install", "mbp", "--home", "/t/h"], { OTTO_INSTALL_HOME: "/e/h" }, "/r/h")).toEqual({ cmd: "install", host: "mbp", home: "/t/h", relayDir: "/t/h/.otto-relay", load: false });
    expect(parseArgs(["hooks"], { OTTO_INSTALL_HOME: "/e/h" }, "/r/h")).toMatchObject({ cmd: "hooks", home: "/e/h", relayDir: "/e/h/.otto-relay" });
    expect(parseArgs(["uninstall", "--load"], {}, "/r/h")).toMatchObject({ home: "/r/h", load: true });
    expect(parseArgs(["install", "mbp", "--home=/t/h"], { OTTO_RELAY_DIR: "/d" }, "/r/h")).toMatchObject({ home: "/t/h", relayDir: "/d" });
    expect(() => parseArgs(["install", "mbp", "--force"], {})).toThrow(InstallError);
    expect(() => parseArgs(["install", "mbp", "--home="], {})).toThrow(InstallError);
  });
});

describe("설치(기본: 파일만)", () => {
  it("launchd 실행기는 한 번도 불리지 않고, 쓰기는 모두 임시 HOME 안이다", async () => {
    seedSettings();
    const { ctx, launchdCalls, execCalls, written } = makeCtx();
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    expect(launchdCalls).toEqual([]);
    expect(execCalls.map((c) => c.cmd)).toEqual(["security", "plutil"]);
    expect(execCalls.some((c) => c.cmd === LAUNCHD_TOOL)).toBe(false);
    expect(written.length).toBeGreaterThan(0);
    expect(written.filter((f) => !f.startsWith(`${home}/`))).toEqual([]);
  });

  it("config(8802·8810)·hook·상태줄 중계·plist 를 파일로 쓴다", async () => {
    seedSettings();
    const { ctx, p } = makeCtx();
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    expect(p.config).toBe(path.join(home, ".otto-relay/config.json"));
    expect(readJson(p.config)).toMatchObject({ host: "mbp", coreUrl: "ws://127.0.0.1:8802/relay", hookPort: 8810 });
    expect(statSync(p.config).mode & 0o777).toBe(0o600);

    const s = readJson(p.settingsFile) as { model: string; statusLine: unknown; hooks: Record<string, { hooks: { url?: string }[] }[]> };
    expect(s.model).toBe("opus");
    expect(s.statusLine).toEqual({ ...USER_LINE, command: TEE_COMMAND });
    expect(s.hooks.Stop).toContainEqual(OTHER_HOOK);
    expect(s.hooks.Stop!.some((g) => g.hooks.some((h) => h.url === hookUrl(8810)))).toBe(true);
    expect(JSON.stringify(s)).not.toContain(":8790/");
    // 원래 상태줄 보관본·중계 스크립트
    expect(readJson(p.originalJson)).toEqual(USER_LINE);
    expect(readFileSync(p.originalCmd, "utf8")).toBe(USER_LINE.command);
    expect(statSync(p.teeScript).mode & 0o111).not.toBe(0);
    // settings.json 백업은 같은 폴더에
    expect(existsSync(`${p.settingsFile}.otto-backup-2026-12-08T03-00-00-000Z`)).toBe(true);

    const plist = readFileSync(p.plist, "utf8").replace(/<!--[\s\S]*?-->/g, "");
    expect(p.plist).toBe(path.join(home, "Library/LaunchAgents/com.akadia.otto-relay.plist"));
    expect(plist).toContain(`<string>${LABEL}</string>`);
    expect(plist).toContain(`${repo}/scripts/run-relay.sh`);
    expect(plist).toContain(`${home}/Library/Logs/otto/relay.log`);
    expect(readFileSync(p.plist, "utf8")).not.toMatch(/__REPO__|__HOME__|momo/);
    expect(existsSync(p.logsDir)).toBe(true);
  });

  it("Keychain 은 otto-relay-token 이름, 토큰은 실행 인자가 아니라 표준입력으로만", async () => {
    const { ctx, execCalls } = makeCtx();
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    const sec = execCalls.find((c) => c.cmd === "security")!;
    expect(KEYCHAIN_SERVICE).toBe("otto-relay-token");
    expect(sec.args).toEqual(["-i"]);
    expect(sec.args.join(" ")).not.toContain(TOKEN);
    expect(sec.input).toBe(`add-generic-password -U -s otto-relay-token -a otto -w ${TOKEN}\n`);
  });

  it("토큰 확인이 실패하거나 값이 틀리면 아무 파일도 쓰지 않는다", async () => {
    const { ctx, written, execCalls } = makeCtx();
    await expect(install(ctx, { host: "mbp", token: TOKEN, load: false, verify: async () => Promise.reject(new Error("토큰이 틀렸거나")) })).rejects.toThrow("토큰이 틀렸거나");
    await expect(install(ctx, { host: "MBP!", token: TOKEN, load: false, verify: okVerify })).rejects.toThrow(InstallError);
    await expect(install(ctx, { host: "mbp", token: "short", load: false, verify: okVerify })).rejects.toThrow("너무 짧");
    await expect(install(ctx, { host: "mbp", token: `${TOKEN};rm`, load: false, verify: okVerify })).rejects.toThrow("형식");
    expect(written).toEqual([]);
    expect(execCalls).toEqual([]);
  });

  it("두 번 설치해도 hook·중계가 겹치지 않고, 원래 상태줄 보관본은 처음 것 그대로", async () => {
    seedSettings();
    const { ctx, p } = makeCtx();
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    const once = readFileSync(p.settingsFile, "utf8");
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    expect(readFileSync(p.settingsFile, "utf8")).toBe(once);
    expect(readJson(p.originalJson)).toEqual(USER_LINE);
    expect(refreshHooks(ctx)).toBe("same");
  });

  it("hooks: 설치 전이면 거절, hook 이 지워졌으면 다시 쓴다(launchd 는 안 부름)", async () => {
    const { ctx, p, launchdCalls } = makeCtx();
    expect(() => refreshHooks(ctx)).toThrow("설치되어 있지 않습니다");
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    writeFileSync(p.settingsFile, "{}");
    expect(refreshHooks(ctx)).toBe("updated");
    expect(readFileSync(p.settingsFile, "utf8")).toContain(hookUrl(8810));
    expect(launchdCalls).toEqual([]);
  });
});

describe("--load 를 줄 때만 launchd", () => {
  it("설치 --load: launchd 실행기에 bootout → bootstrap(gui/uid, plist) → kickstart 가 기록된다", async () => {
    const { ctx, launchdCalls, p, written } = makeCtx();
    await install(ctx, { host: "mbp", token: TOKEN, load: true, verify: okVerify });
    expect(launchdCalls.every((c) => c.cmd === LAUNCHD_TOOL)).toBe(true);
    const verbs = launchdCalls.map((c) => c.args[0]);
    expect(verbs).toEqual(["bootout", "print", "bootstrap", "kickstart"]);
    expect(launchdCalls.find((c) => c.args[0] === "bootstrap")!.args).toEqual(["bootstrap", "gui/501", p.plist]);
    expect(launchdCalls[0]!.args).toEqual(["bootout", `gui/501/${LABEL}`]);
    expect(written.filter((f) => !f.startsWith(`${home}/`))).toEqual([]);
  });

  it("해제(기본): launchd 는 안 부르고 plist·hook·relay 폴더를 지우며 상태줄을 원래대로", async () => {
    seedSettings();
    const { ctx, p, launchdCalls, execCalls, written } = makeCtx();
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    execCalls.length = 0;
    uninstall(ctx, { load: false });
    expect(launchdCalls).toEqual([]);
    expect(existsSync(p.plist)).toBe(false);
    expect(existsSync(ctx.relayDir)).toBe(false);
    expect(readJson(p.settingsFile)).toEqual({ model: "opus", statusLine: USER_LINE, hooks: { Stop: [OTHER_HOOK] } });
    expect(execCalls).toEqual([{ cmd: "security", args: ["delete-generic-password", "-s", "otto-relay-token", "-a", "otto"] }]);
    expect(written.filter((f) => !f.startsWith(`${home}/`))).toEqual([]);
  });

  it("해제 --load: 서비스 내리기(bootout)만 기록되고 bootstrap 은 없다", async () => {
    const { ctx, launchdCalls } = makeCtx();
    uninstall(ctx, { load: true });
    expect(launchdCalls.map((c) => c.args[0])).toEqual(["bootout"]);
  });

  it("모모가 걸어 둔 상태줄 중계는 원래 설정으로 보관해 이어 부르고, 해제하면 그것으로 돌아간다", async () => {
    const momoTee = { type: "command", command: "bash ~/.momo-relay/statusline-tee.sh" };
    mkdirSync(path.join(home, ".claude"), { recursive: true });
    writeFileSync(path.join(home, ".claude/settings.json"), JSON.stringify({ statusLine: momoTee }));
    const { ctx, p } = makeCtx();
    await install(ctx, { host: "mbp", token: TOKEN, load: false, verify: okVerify });
    expect(readFileSync(p.originalCmd, "utf8")).toBe(momoTee.command);
    uninstall(ctx, { load: false });
    expect(readJson(p.settingsFile)).toEqual({ statusLine: momoTee });
  });
});

describe("scripts/run-relay.sh", () => {
  const f = path.join(repo, "scripts/run-relay.sh");
  it("실행 가능, Keychain otto-relay-token → OTTO_RELAY_TOKEN, relay main.ts 를 띄운다(모모 이름 없음)", () => {
    expect(statSync(f).mode & 0o111).not.toBe(0);
    const t = readFileSync(f, "utf8");
    expect(t).toContain("find-generic-password -s otto-relay-token");
    expect(t).toContain("export OTTO_RELAY_TOKEN=");
    expect(t).toContain("apps/relay/src/main.ts");
    expect(t).not.toMatch(/momo|MOMO/);
  });
});
