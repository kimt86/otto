#!/usr/bin/env node
// 지킴이 명령: ensure(없으면 띄움) · status · shutdown [--force] · run(본체 — ensure 가 부른다)
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { appBin, appStatus, isApp, ownerOf } from "./app.ts";
import { ask, ensureKeeper, EXIT_HALTED } from "./ensure.ts";
import { currentGen, generations, keeperDir, sockPath } from "./paths.ts";
import { foreignSource } from "./source.ts";
import { haltOver, MAX_CRASHES, readStarts } from "./starts.ts";
import { generation } from "./version.ts";

const USAGE = `usage: keeper <command>
  ensure [--retry] [--take-over]
                       start this version's keeper if it is not running (--retry: also after repeated crashes;
                       --take-over: even if another checkout uses this folder)
  status [--json]      list running keepers and their sessions
  shutdown [--force]   stop every keeper (--force: even if sessions are running — they are closed)
  run                  run in the foreground (used by ensure)`;

const [cmd, ...flags] = process.argv.slice(2);
const has = (f: string): boolean => flags.includes(f);
const dir = keeperDir();

async function run(): Promise<number | null> {
  const { Keeper } = await import("./keeper.ts");
  // 맥에서 이름을 바꾸면 LaunchServices 에 오른다. 앱 안에서는 「화면이 있는 앱」이 되어 로그아웃 때 끝내라는 물음을 받는데, 지킴이는 답하지 못한다
  if (path.basename(process.execPath) !== "otto-terminal") process.title = "otto-keeper";
  const k = new Keeper({ dir, gen: generation() });
  // 예외 하나로 모든 세션을 잃지 않는다
  process.on("uncaughtException", (e) => k.log(`잡지 못한 예외: ${e?.stack ?? String(e)}`));
  process.on("unhandledRejection", (e) => k.log(`잡지 못한 거절: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`));
  process.on("SIGHUP", () => {});
  process.on("SIGUSR2", () => {}); // 그대로 두면 죽는다
  process.on("SIGTERM", () => k.onTerm());
  process.on("SIGINT", () => k.onTerm());
  try {
    const r = await k.start();
    if (r === "ok") return null;
    if (r === "halted") {
      k.log(`${MAX_CRASHES}번 잇달아 죽어 더 띄우지 않는다. 풀려면 keeper ensure --retry`);
      return EXIT_HALTED;
    }
    return 0;
  } catch (e) {
    k.log(`뜨지 못함: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    console.error(e instanceof Error ? e.message : String(e));
    return 1;
  }
}

async function ensure(): Promise<number> {
  const r = await ensureKeeper({ dir, retry: has("--retry"), takeOver: has("--take-over") });
  if (r.state === "halted") {
    console.error(`keeper crashed ${r.at.length} times in a row and was stopped. Look at the log, then run: keeper ensure --retry (it also tries again by itself after 10 minutes)`);
    return EXIT_HALTED;
  }
  if (r.state === "failed") {
    console.error(r.error);
    return 1;
  }
  console.log(`${r.state} · version ${r.hello.version} · generation ${r.hello.gen} · pid ${r.hello.pid}`);
  return 0;
}

/** 리눅스: linger 가 꺼져 있으면 로그아웃(ssh 끊김) 때 systemd 가 세션을 모두 끝낸다 */
function lingerOff(): boolean {
  if (process.platform !== "linux") return false;
  const r = spawnSync("loginctl", ["show-user", os.userInfo().username, "--property=Linger"], { encoding: "utf8" });
  return r.status === 0 && /Linger=no/.test(r.stdout);
}

async function status(): Promise<number> {
  const current = currentGen(dir);
  const keepers = await Promise.all(
    generations(dir).map((g) =>
      ask(sockPath(dir, g), "list").then(
        ({ hello, result }) => ({ gen: g, current: g === current, up: true as const, version: hello.version, pid: hello.pid, sessions: result.sessions }),
        () => ({ gen: g, current: g === current, up: false as const }),
      ),
    ),
  );
  // 맥의 허락(문서·데스크탑…)은 지킴이를 띄운 앱에 붙는다
  const bin = appBin();
  const app = bin ? await appStatus(bin) : null;
  const outside = bin ? (await Promise.all(keepers.map(async (k) => (k.up && !isApp(await ownerOf(bin, k.pid)) ? [k.gen] : [])))).flat() : [];
  const starts = readStarts(dir);
  const halted = !!starts?.halted && !haltOver(starts);
  const source = foreignSource(dir);
  const linger = lingerOff();
  if (has("--json")) console.log(JSON.stringify({ dir, mine: generation(), halted, lingerOff: linger, otherSource: source, app: app && { ...app, outside }, keepers }, null, 2));
  else {
    if (!keepers.length) console.log("no keeper is running");
    for (const k of keepers) {
      if (!k.up) {
        console.log(`${k.gen}  not answering`);
        continue;
      }
      console.log(`${k.gen}  version ${k.version} · pid ${k.pid} · ${k.sessions.filter((s) => !s.exited).length} running, ${k.sessions.filter((s) => s.exited).length} ended${k.current ? " · takes new sessions" : " · old, stops when its sessions end"}`);
      for (const s of k.sessions) console.log(`  ${s.pane}  ${s.exited ? "ended" : s.busy ? "busy" : "quiet"}  ${s.cols}x${s.rows}  ${s.label ?? s.title}  ${s.cwd}`);
    }
    if (app) {
      const say = { granted: "allowed", denied: "not allowed", unknown: "not asked yet" };
      console.log(`permissions of ${app.path}: ${app.access ? Object.entries(app.access).map(([k, v]) => `${k} ${say[v]}`).join(" · ") : "unknown"}`);
      if (app.signed === "adhoc") console.log("warning: the app is signed adhoc — macOS forgets its permissions whenever it is rebuilt");
      if (app.signed === "broken") console.log("warning: the app's signature is broken. Run: scripts/otto-terminal-app.sh install");
      for (const g of outside) console.log(`warning: ${g} was not started by the app, so its sessions do not have these permissions. It is restarted by itself once it has no sessions`);
    } else if (process.platform === "darwin") console.log("warning: OTTO 터미널.app is not installed, so permissions go to node and are lost when node is upgraded. Run: scripts/otto-terminal-app.sh install"); // i18n-ignore — 앱 폴더 이름
    if (source) console.log(`this folder is used by another checkout: ${source}`);
    if (halted) console.log(`stopped after repeated crashes — run: keeper ensure --retry`);
    if (linger) console.log("warning: lingering is off, so sessions end when you log out. Run: loginctl enable-linger");
  }
  return keepers.some((k) => k.up && k.current) ? 0 : 1;
}

async function shutdown(): Promise<number> {
  let code = 0;
  for (const g of generations(dir)) {
    await ask(sockPath(dir, g), "shutdown", { force: has("--force") }, 15_000).then(
      () => console.log(`${g}  stopped`),
      (e: Error) => {
        console.error(`${g}  ${e.message}`);
        code = 1;
      },
    );
  }
  return code;
}

const table: Record<string, () => Promise<number | null>> = { run, ensure, status, shutdown };
const f = cmd ? table[cmd] : undefined;
if (!f) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  try {
    const code = await f();
    if (code !== null) process.exit(code);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
