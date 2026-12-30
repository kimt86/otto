// ACP 에이전트를 relay 밖에서 붙잡는 작은 프로세스(O-120). 세션마다 하나, relay 가 떼어 띄운다.
// relay 는 자주 다시 켜진다(업데이트·죽음). 에이전트가 relay 의 자식이면 그때마다 도는 턴과 기다리는 승인이 끊긴다.
// 여기서 에이전트의 stdio 를 쥐고, 오간 줄을 모두 적어 두었다가(메모리), 다시 붙은 relay 에 처음부터 흘려 준다. 뜻은 모른다 — 줄만 옮긴다.
//
// 소켓(<relay 폴더>/acp/<열쇠>.sock, 0600 · 폴더 0700) 위의 JSON 줄:
//   → relay: { k:"hello", v, over } · { k:"j", at, d, l } (d: i 넣은 줄, o 나온 줄, x 끝난 까닭) … · { k:"live" } · 그 뒤로는 o·x 만
//   ← relay: { k:"w", l } 에이전트에 한 줄 · { k:"end" } 에이전트를 끝내고 나도 끝난다
// 옛 판의 이것이 새 relay 와 이야기할 수 있다(업데이트가 이것을 끄지 않는다). 모양을 바꾸면 v 를 올린다.
import { spawn } from "node:child_process";
import { chmodSync, existsSync, rmSync } from "node:fs";
import net from "node:net";

export const HOLD_V = 1;
export type HoldEntry = { at: string; d: "i" | "o" | "x"; l: string };
export type FromHold = { k: "hello"; v: number; over: boolean } | ({ k: "j" } & HoldEntry) | { k: "live" };
export type ToHold = { k: "w"; l: string } | { k: "end" };

/** 이보다 많이 오가면 앞을 버린다. 그때 relay 는 이어 그리지 않고 턴이 끝난 뒤 session/load 로 다시 부른다 */
const JOURNAL_MAX = Number(process.env.OTTO_ACP_JOURNAL_MAX) || 48 * 1024 * 1024;
/** relay 가 이만큼 붙지 않으면 스스로 끝난다(relay 를 지운 기기에 남지 않게) */
const ALONE_MS = 48 * 3600_000;

/** 줄로 나눈다 */
export function lines(on: (l: string) => void): (d: string) => void {
  let buf = "";
  return (d) => {
    const parts = (buf + d).split("\n");
    buf = parts.pop()!;
    for (const l of parts) if (l.trim()) on(l);
  };
}

/** 사진 내용은 적어 두지 않는다(다시 그릴 때 종류만 쓴다) */
function light(l: string): string {
  if (l.length < 20_000 || !l.includes('"session/prompt"')) return l;
  try {
    return JSON.stringify(JSON.parse(l), (k, v: unknown) => (k === "data" && typeof v === "string" ? "" : v));
  } catch {
    return l;
  }
}

function main(sock: string, cwd: string, bin: string, args: string[]): void {
  let journal: HoldEntry[] = [];
  let size = 0;
  let over = false;
  let relay: net.Socket | null = null;
  let dead = false;
  let ending = false;
  let alone: NodeJS.Timeout | undefined;
  const errTail: string[] = [];

  const agent = spawn(bin, args, { cwd, stdio: ["pipe", "pipe", "pipe"], env: process.env });
  const send = (m: FromHold) => relay?.write(`${JSON.stringify(m)}\n`);
  const note = (d: HoldEntry["d"], l: string) => {
    const e: HoldEntry = { at: new Date().toISOString(), d, l };
    journal.push(e);
    size += l.length;
    if (size > JOURNAL_MAX) {
      over = true;
      let n = 0;
      while (size > JOURNAL_MAX / 2 && n < journal.length - 1) size -= journal[n++]!.l.length;
      journal = journal.slice(n);
    }
    if (d !== "i") send({ k: "j", ...e });
  };
  const leave = () => {
    rmSync(sock, { force: true });
    process.exit(0);
  };
  const died = (why: string) => {
    if (dead) return;
    dead = true;
    if (ending) return leave();
    note("x", why);
  };
  const end = () => {
    if (dead) return leave();
    ending = true;
    agent.stdin.end();
    agent.kill("SIGTERM");
    setTimeout(() => agent.kill("SIGKILL"), 2000);
    setTimeout(leave, 4000);
  };
  const wait = () => {
    clearTimeout(alone);
    alone = setTimeout(end, ALONE_MS);
  };

  agent.stdout.setEncoding("utf8");
  agent.stdout.on("data", lines((l) => note("o", l)));
  agent.stderr.setEncoding("utf8");
  agent.stderr.on("data", lines((l) => {
    errTail.push(l.slice(0, 300));
    if (errTail.length > 20) errTail.shift();
  }));
  agent.stdin.on("error", () => {});
  agent.on("error", (e) => died(`spawn: ${e.message}`));
  // close: 마지막 출력까지 받은 뒤
  agent.on("close", (code, sig) => died(`exit ${code ?? sig ?? "?"}${errTail.length ? ` — ${errTail.at(-1)}` : ""}`));

  const server = net.createServer((s) => {
    relay?.destroy();
    relay = s;
    clearTimeout(alone);
    s.setEncoding("utf8");
    s.on("error", () => {});
    s.on("close", () => {
      if (relay !== s) return;
      relay = null;
      wait();
    });
    s.on("data", lines((l) => {
      if (relay !== s) return;
      let m: ToHold;
      try {
        m = JSON.parse(l) as ToHold;
      } catch {
        return;
      }
      if (m.k === "end") end();
      else if (m.k === "w" && !dead) {
        note("i", light(m.l));
        agent.stdin.write(`${m.l}\n`);
      }
    }));
    send({ k: "hello", v: HOLD_V, over });
    for (const e of journal) send({ k: "j", ...e });
    send({ k: "live" });
  });
  server.on("error", () => {
    agent.kill("SIGKILL");
    process.exit(1);
  });
  process.umask(0o077);
  server.listen(sock, () => chmodSync(sock, 0o600));
  process.on("SIGHUP", () => {});
  process.on("SIGTERM", end);
  process.on("SIGINT", end);
  wait();
  // 폴더째 지워졌으면 아무도 다시 붙지 못한다
  setInterval(() => !relay && !existsSync(sock) && end(), 60_000);
}

if (import.meta.main) {
  const [sock, cwd, bin, ...args] = process.argv.slice(2);
  if (sock && cwd && bin) main(sock, cwd, bin, args);
}
