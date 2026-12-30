// 지금 판의 지킴이가 없으면 떼어 띄운다. launchd·systemd 와 relay 가 부른다. 무거운 모듈(xterm·node-pty)을 부르지 않는다.
import { spawn } from "node:child_process";
import { closeSync, existsSync, openSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { encodeJson, FrameDecoder, KEEPER_PROTO, type KeeperHello, type KeeperOp, type KeeperResults } from "@otto/shared/keeper";
import { appBin, appLaunch, isApp, ownerOf } from "./app.ts";
import { baseEnv } from "./env.ts";
import { currentGen, keeperDir, logFile, prepareDirs, setCurrentGen, sockPath } from "./paths.ts";
import { foreignSource } from "./source.ts";
import { clearStarts, readStarts } from "./starts.ts";
import { mono } from "./time.ts";
import { generation } from "./version.ts";

/** 한 번 묻고 끊는다: hello 다음에 요청 하나 */
export function ask<O extends KeeperOp>(sock: string, op: O, args: Record<string, unknown> = {}, timeoutMs = 3000): Promise<{ hello: KeeperHello; result: KeeperResults[O] }> {
  return new Promise((resolve, reject) => {
    const s = net.connect(sock);
    const d = new FrameDecoder();
    const t = setTimeout(() => fail(new Error("keeper did not answer")), timeoutMs);
    let hello: KeeperHello | null = null;
    const fail = (e: Error): void => {
      clearTimeout(t);
      s.destroy();
      reject(e);
    };
    s.on("error", fail);
    s.on("close", () => fail(new Error("keeper closed the connection")));
    s.on("connect", () => s.write(encodeJson({ id: 1, op: "hello", proto: KEEPER_PROTO, client: "keeper-cli" })));
    s.on("data", (b) => {
      try {
        for (const f of d.push(b as Buffer)) {
          const v = (f.kind === "json" ? f.value : {}) as { id?: number; ok?: boolean; code?: string; error?: string };
          if (v.id === undefined) continue;
          if (!v.ok) return fail(Object.assign(new Error(v.error), { code: v.code }));
          if (v.id === 1) {
            hello = v as unknown as KeeperHello;
            if (op !== "hello") {
              s.write(encodeJson({ id: 2, op, ...args }));
              continue;
            }
          }
          clearTimeout(t);
          s.removeAllListeners("close");
          s.destroy();
          resolve({ hello: hello!, result: v as unknown as KeeperResults[O] });
          return;
        }
      } catch (e) {
        fail(e as Error);
      }
    });
  });
}

export type Ensured = { state: "running" | "started"; hello: KeeperHello } | { state: "halted"; at: number[] } | { state: "failed"; error: string };

export interface EnsureOptions {
  dir?: string;
  env?: NodeJS.ProcessEnv;
  /** 잇달아 죽어 멈춘 것을 풀고 다시 */
  retry?: boolean;
  /** 이 폴더를 쓰던 다른 소스(체크아웃)를 밀어내고 이 소스가 맡는다 */
  takeOver?: boolean;
  timeoutMs?: number;
}

/** SIGUSR1 을 받은 node 는 디버거 포트를 연다 — 그 포트로 누구든 지킴이 안에서 코드를 돌릴 수 있다. 옛 node 에는 끄는 말이 없다 */
const FLAGS = ["--disable-warning=ExperimentalWarning", ...(process.allowedNodeEnvironmentFlags.has("--disable-sigusr1") ? ["--disable-sigusr1"] : [])];

/** 여러 곳에서 함께 불러도 지킴이는 하나다: 뜨는 쪽이 세대 잠금을 잡고, 못 잡은 것은 그냥 끝난다 */
export async function ensureKeeper(o: EnsureOptions = {}): Promise<Ensured> {
  const env = o.env ?? process.env;
  const dir = o.dir ?? keeperDir(env);
  prepareDirs(dir);
  const gen = generation(env);
  const sock = sockPath(dir, gen);
  const hi = async (): Promise<KeeperHello | null> => (existsSync(sock) ? ask(sock, "hello").then((r) => r.hello, () => null) : null);
  const other = o.takeOver ? null : foreignSource(dir);
  if (other) {
    // 도는 지킴이가 있으면 그것을 그대로 쓴다(약속은 같다). 새 판을 띄우거나 새 세션 받는 세대를 바꾸지는 않는다
    const c = currentGen(dir);
    const h = c && existsSync(sockPath(dir, c)) ? await ask(sockPath(dir, c), "hello").then((r) => r.hello, () => null) : null;
    if (h) return { state: "running", hello: h };
    return { state: "failed", error: `${dir} is used by another checkout: ${other}. Start the keeper there, set OTTO_KEEPER_DIR to another folder, or run: keeper ensure --take-over` };
  }
  let up = await hi();
  const app = appBin(env);
  let launch: Awaited<ReturnType<typeof appLaunch>> = null;
  if (up && app && !isApp(await ownerOf(app, up.pid))) {
    // 앱을 깔기 전에 뜬 지킴이. 도는 프로세스의 신분은 바꿀 수 없다 → 세션이 없을 때만 앱으로 다시 띄운다(있으면 지킴이가 거절한다)
    launch = await appLaunch(app);
    if (launch && (await ask(sock, "shutdown").then(() => true, () => false))) {
      for (let i = 0; i < 60 && up; i++) {
        await new Promise((r) => setTimeout(r, 50));
        up = await hi();
      }
    }
  }
  if (up) {
    // 물러났던 판으로 되돌린 경우: 다시 새 세션을 받게 한다
    setCurrentGen(dir, gen);
    return { state: "running", hello: up };
  }
  if (o.retry) clearStarts(dir);
  const log = openSync(logFile(dir), "a", 0o600);
  // detached = setsid: 부른 쪽(launchd 작업·relay·터미널)이 끝나거나 묶음째 신호를 받아도 지킴이는 남는다
  if (app) launch ??= await appLaunch(app);
  const child = spawn(launch?.bin ?? process.execPath, [...(launch?.args ?? []), ...FLAGS, path.join(import.meta.dirname, "main.ts"), "run"], {
    detached: true,
    stdio: ["ignore", log, log],
    cwd: "/",
    env: { ...baseEnv(env), OTTO_KEEPER_DIR: dir, OTTO_KEEPER_GEN: gen },
  });
  closeSync(log);
  let code: number | null = null;
  child.on("exit", (c) => (code = c ?? -1));
  child.on("error", () => (code = -1));
  child.unref();
  const until = mono() + (o.timeoutMs ?? 15_000);
  while (mono() < until) {
    await new Promise((r) => setTimeout(r, 50));
    const h = await hi();
    if (h) {
      if (h.pid === child.pid || (launch?.parent && (await ownerOf(launch.bin, h.pid))?.ppid === child.pid)) return { state: "started", hello: h };
      // 다른 쪽이 먼저 떴다. 늦게 뜨는 내 것은 거둔다 — 남겨 두면 그 지킴이가 곧 끝났을 때 아무도 부르지 않은 것이 뜬다
      if (code === null) child.kill("SIGTERM");
      return { state: "running", hello: h };
    }
    if (code === EXIT_HALTED) return { state: "halted", at: readStarts(dir)?.at ?? [] };
    if (code !== null && code !== 0) return { state: "failed", error: `keeper exited with ${code}, see ${logFile(dir)}` };
  }
  return { state: "failed", error: `keeper did not come up, see ${logFile(dir)}` };
}

export const EXIT_HALTED = 3;
