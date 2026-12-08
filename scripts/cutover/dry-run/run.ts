// 바꿔치기 dry-run(U49) 본체. CLI 는 ../dry-run.mjs. 운영(8800·8801·모모 8780…)은 건드리지 않는다.
// 하는 일(docs/cutover.md 「0. 미리 해 보기」):
//   1. 임시 폴더(os 임시 폴더 아래 otto-dry-run-XXXX)를 만들고, 모모 DB 를 마련한다:
//      합성(기본 — 에이전트는 이것만) 또는 사용자가 준 사본 경로(--momo-db — 모모 운영 data 폴더 안 파일은 거절).
//   2. 이어받기(inherit-momo) → 기록 가져오기(import-google-records) → 보관함·사진(import-google-vault-photos) → 할 일(import-tasks)
//      네 스크립트를 임시 폴더의 OTTO data 에 --apply 로 돌린다. Google 은 언제나 가짜(합성 나날로그·할 일) — 실제 Google 읽기는
//      각 가져오기 스크립트의 기본 --dry-run 으로 따로(cutover.md 4절).
//   3. 그 DB 로 otto-core 를 자식 프로세스로 띄운다: OTTO_SECRETS=memory·OTTO_BACKGROUND=off·OTTO_TEST_MODE=1·OTTO_ACCESS=off,
//      web·machine·relay 세 리스너는 28800~28899 중 빈 포트(lsof 로 LISTEN 없음 + 실제로 묶어 봄), HOME·TMPDIR 도 임시 폴더 안.
//      자식에는 no-network.mjs 를 --import 로 걸어 바깥 연결을 막고 적는다(본 프로세스도 같은 막기를 건다).
//   4. 주요 API(/api/today·/api/plan·/api/records/ledger·/api/projects 등)가 200 인지 본다.
//   5. 세 포트를 lsof 로 찾은 PID(= 띄운 자식만)로 끄고, 그 포트에 LISTEN 이 없는지 다시 본다.
//   6. 임시 폴더를 지운다(--keep 이면 남김).
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { MemorySecrets } from "../../../apps/core/src/memory-secrets.ts";
import { formatKey, generateKey, VAULT_KEY_NAME } from "../../../apps/core/src/vault/crypto.ts";
import { main as importRecords } from "../import-google-records.mjs";
import { main as importVaultPhotos } from "../import-google-vault-photos.mjs";
import { main as importTasks } from "../import-tasks.mjs";
import { main as inheritMomo } from "../inherit-momo.mjs";
import { makeSyntheticMomo, syntheticNanalog, syntheticTasks } from "./fixtures.ts";
// 자식 preload 와 같은 막기를 본 프로세스에도
import { installNoNetwork } from "./no-network.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "../../..");
const CORE_MAIN = path.join(REPO_ROOT, "apps/core/src/main.ts");
const PRELOAD = path.join(HERE, "no-network.mjs");

/** 시험 포트 칸(docs/migration.md §1.2) */
export const PORT_MIN = 28800;
export const PORT_MAX = 28899;
/** 운영 포트 — 인자로 와도 거절(OTTO web·machine·relay·받아쓰기·hook, 모모 web·machine·relay·받아쓰기·hook) */
export const FORBIDDEN_PORTS = [8800, 8801, 8802, 8803, 8810, 8780, 8781, 8782, 8783, 8790] as const;

export class DryRunError extends Error {}

/** 포트 하나 검사 — 운영 포트·칸 밖이면 던진다 */
export function checkPort(p: number): number {
  if (!Number.isInteger(p)) throw new DryRunError(`포트가 숫자가 아니에요: ${p}`);
  if ((FORBIDDEN_PORTS as readonly number[]).includes(p)) throw new DryRunError(`운영 포트 ${p} 는 dry-run 에 쓸 수 없어요(시험 칸 ${PORT_MIN}~${PORT_MAX} 만)`);
  if (p < PORT_MIN || p > PORT_MAX) throw new DryRunError(`포트 ${p} 는 시험 칸 ${PORT_MIN}~${PORT_MAX} 밖이에요`);
  return p;
}

/** "--ports a,b,c" → [web, machine, relay] */
export function parsePorts(s: string): [number, number, number] {
  const ps = s.split(",").map((x) => x.trim()).filter(Boolean).map(Number);
  if (ps.length !== 3) throw new DryRunError(`--ports 는 web,machine,relay 세 개(받은 것: ${s})`);
  for (const p of ps) checkPort(p);
  if (new Set(ps).size !== 3) throw new DryRunError("--ports 세 값이 서로 달라야 해요");
  return ps as [number, number, number];
}

/** 그 포트에 LISTEN 중인 PID(lsof -ti tcp:PORT -sTCP:LISTEN). 없으면 [] */
export function listenPids(port: number): number[] {
  try {
    const out = execFileSync("lsof", ["-ti", `tcp:${port}`, "-sTCP:LISTEN"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return [...new Set(out.split(/\s+/).filter(Boolean).map(Number))];
  } catch {
    return []; // lsof 는 찾은 것이 없으면 1 로 끝난다
  }
}

/** 127.0.0.1:port 에 실제로 묶어 본다(lsof 가 못 보는 다른 사용자 프로세스·막 열리는 중인 포트까지) */
function canBind(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen({ host: "127.0.0.1", port, exclusive: true }, () => s.close(() => resolve(true)));
  });
}

export async function isPortFree(port: number): Promise<boolean> {
  checkPort(port);
  return listenPids(port).length === 0 && (await canBind(port));
}

/** 시험 칸에서 빈 포트 n 개(작은 번호부터) */
export async function pickPorts(n: number, isFree: (p: number) => Promise<boolean> = isPortFree): Promise<number[]> {
  const out: number[] = [];
  for (let p = PORT_MIN; p <= PORT_MAX && out.length < n; p++) if (await isFree(p)) out.push(p);
  if (out.length < n) throw new DryRunError(`시험 칸 ${PORT_MIN}~${PORT_MAX} 에 빈 포트가 ${n}개 없어요`);
  return out;
}

/** 모모 운영 data 폴더(~/Projects/momo/data) 안이면 거절 — 사본만 받는다 */
export function assertNotLiveMomo(file: string, home = os.homedir()): void {
  const live = path.join(home, "Projects", "momo", "data") + path.sep;
  if (path.resolve(file).startsWith(live)) throw new DryRunError(`모모 운영 data 폴더의 파일은 받지 않아요 — sqlite3 .backup 으로 사본을 다른 곳에 만들어 주세요: ${file}`);
}

export interface DryRunOptions {
  /** 사용자 사본 모모 DB(없으면 합성 DB). 에이전트는 쓰지 않는다 */
  momoDb?: string | null;
  momoData?: string | null;
  /** [web, machine, relay]. 없으면 빈 포트를 고른다 */
  ports?: [number, number, number] | null;
  /** 끝난 뒤 임시 폴더를 남김 */
  keep?: boolean;
  /** 임시 폴더를 만들 곳(기본 os.tmpdir()) */
  tmpRoot?: string;
  /** 서버가 뜨기를 기다리는 최대 시간 */
  startTimeoutMs?: number;
  log?: (line: string) => void;
}

export interface StepReport {
  name: string;
  /** 스크립트 이름(inherit-momo·import-google-records …) */
  script: string;
  ok: boolean;
  error?: string;
  lines: string[];
}

export interface CheckReport {
  listener: "web" | "machine" | "relay";
  path: string;
  status: number;
  /** 응답 요약(배열 길이 등 — 값은 적지 않음) */
  note: string;
}

export interface BlockedCall {
  kind: string;
  target: string;
  at: string;
  where: "dry-run" | "core";
}

export interface DryRunReport {
  ok: boolean;
  source: "synthetic" | "copy";
  workDir: string;
  kept: boolean;
  steps: StepReport[];
  ports: { web: number; machine: number; relay: number } | null;
  /** 자식에 넘긴 환경 중 안전 스위치 */
  serverEnv: { OTTO_SECRETS: string; OTTO_BACKGROUND: string; OTTO_TEST_MODE: string; OTTO_ACCESS: string } | null;
  serverPid: number | null;
  checks: CheckReport[];
  /** /api/status 의 background 값(false 여야 함) */
  background: boolean | null;
  /** 끈 PID(lsof 로 찾은 것) */
  killedPids: number[];
  /** 끈 뒤 세 포트에 LISTEN 이 없나 */
  portsFreeAfter: boolean | null;
  /** 막은 바깥 호출(0 이어야 함) */
  blocked: BlockedCall[];
  /** 가짜 Google 이 받은 요청 수(네트워크 아님) */
  fakeGoogleCalls: number;
  errors: string[];
}

/** 확인할 API. 처음 셋은 리스너마다 살아 있는지 */
export const CHECKS: { listener: CheckReport["listener"]; path: string }[] = [
  { listener: "web", path: "/healthz" },
  { listener: "machine", path: "/healthz" },
  { listener: "relay", path: "/healthz" },
  { listener: "web", path: "/api/status" },
  { listener: "web", path: "/api/today" },
  { listener: "web", path: "/api/plan" },
  { listener: "web", path: "/api/records/ledger" },
  { listener: "web", path: "/api/projects" },
  { listener: "web", path: "/api/records/apps" },
  { listener: "web", path: "/api/todos" },
];

/** 자식 otto-core 환경. process.env 를 물려주지 않는다(비밀값·운영 설정이 새지 않게) — PATH 만 */
export function serverEnv(o: { ports: { web: number; machine: number; relay: number }; workDir: string; ottoData: string; netLog: string }): Record<string, string> {
  const home = path.join(o.workDir, "home");
  return {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: home,
    TMPDIR: path.join(o.workDir, "tmp"),
    OTTO_SECRETS: "memory",
    OTTO_BACKGROUND: "off",
    OTTO_TEST_MODE: "1",
    OTTO_ACCESS: "off",
    OTTO_BIND_HOST: "127.0.0.1",
    OTTO_WEB_PORT: String(o.ports.web),
    OTTO_MACHINE_PORT: String(o.ports.machine),
    OTTO_RELAY_PORT: String(o.ports.relay),
    OTTO_DATA_DIR: o.ottoData,
    OTTO_DB_FILE: "otto.db",
    OTTO_VIDEO_BLOG_DIR: path.join(home, "video-blog"),
    OTTO_CLAUDE_PROJECTS: path.join(home, ".claude", "projects"),
    OTTO_ASIDE_BIN: "off",
    OTTO_OPENCODE_URL: "off",
    OTTO_G2_SOUND: "off",
    OTTO_OWNER_NAME: "가짜 사용자",
    OTTO_DRYRUN_ALLOW_PORTS: [o.ports.web, o.ports.machine, o.ports.relay].join(","),
    OTTO_DRYRUN_NET_LOG: o.netLog,
  };
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 응답 몸 요약 — 줄 수·열쇠 이름만(값은 적지 않음) */
function summarize(body: unknown): string {
  if (Array.isArray(body)) return `배열 ${body.length}`;
  if (body && typeof body === "object") {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(body as Record<string, unknown>)) if (Array.isArray(v)) parts.push(`${k} ${v.length}`);
    return parts.length ? parts.join(", ") : `칸 ${Object.keys(body as object).slice(0, 6).join("·")}`;
  }
  return typeof body;
}

async function waitReady(url: string, child: ChildProcess, timeoutMs: number): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (child.exitCode !== null || child.signalCode !== null) throw new DryRunError(`otto-core 가 뜨다가 끝났어요(code ${child.exitCode ?? child.signalCode})`);
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // 아직 안 열림
    }
    await sleep(200);
  }
  throw new DryRunError(`otto-core 가 ${timeoutMs}ms 안에 뜨지 않았어요`);
}

function waitExit(child: ChildProcess, ms: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    child.once("exit", () => {
      clearTimeout(t);
      resolve(true);
    });
  });
}

/** 네 스크립트 한 단계 — log 줄을 모으고, 던지면 오류로 적는다 */
async function step(name: string, steps: StepReport[], log: (s: string) => void, fn: (log: (s: string) => void) => Promise<unknown>): Promise<boolean> {
  const lines: string[] = [];
  const rec: StepReport = { name, script: /\b(inherit-momo|import-[a-z-]+)\b/.exec(name)?.[1] ?? name, ok: false, lines };
  steps.push(rec);
  log(`── ${name}`);
  try {
    await fn((s) => {
      lines.push(s);
      log(`   ${s}`);
    });
    rec.ok = true;
  } catch (e) {
    rec.error = errText(e);
    log(`   ✗ ${rec.error}`);
  }
  return rec.ok;
}

export async function runDryRun(o: DryRunOptions = {}): Promise<DryRunReport> {
  const log = o.log ?? ((s: string) => console.log(s));
  if (o.ports) for (const p of o.ports) checkPort(p);
  if (o.momoDb) assertNotLiveMomo(o.momoDb);
  if (o.momoData) assertNotLiveMomo(path.join(o.momoData, "x"));

  const tmpRoot = path.resolve(o.tmpRoot ?? os.tmpdir());
  const workDir = fs.mkdtempSync(path.join(tmpRoot, "otto-dry-run-"));
  const ottoData = path.join(workDir, "otto-data");
  const netLog = path.join(workDir, "net.log");
  for (const d of ["home", "tmp"]) fs.mkdirSync(path.join(workDir, d), { recursive: true });

  const rep: DryRunReport = {
    ok: false,
    source: o.momoDb ? "copy" : "synthetic",
    workDir,
    kept: !!o.keep,
    steps: [],
    ports: null,
    serverEnv: null,
    serverPid: null,
    checks: [],
    background: null,
    killedPids: [],
    portsFreeAfter: null,
    blocked: [],
    fakeGoogleCalls: 0,
    errors: [],
  };

  // 포트를 먼저 정해야 본 프로세스 막기가 그 포트만 열어 둔다
  let ports: [number, number, number];
  try {
    ports = o.ports ?? ((await pickPorts(3)) as [number, number, number]);
    for (const p of ports) if (!(await isPortFree(p))) throw new DryRunError(`포트 ${p} 가 이미 쓰이고 있어요`);
  } catch (e) {
    fs.rmSync(workDir, { recursive: true, force: true });
    throw e;
  }
  rep.ports = { web: ports[0], machine: ports[1], relay: ports[2] };
  const restore = installNoNetwork({ allowPorts: ports, record: (e) => rep.blocked.push({ ...e, where: "dry-run" }) });

  let child: ChildProcess | null = null;
  try {
    log(`dry-run 임시 폴더: ${workDir}`);
    log(`모모 DB: ${o.momoDb ? `사본 ${o.momoDb}` : "합성(가짜 이름·가짜 값)"} · Google: 가짜(합성 나날로그·할 일)`);

    // 1. 모모 DB 마련
    let momoDb: string;
    let momoData: string;
    if (o.momoDb) {
      momoDb = path.resolve(o.momoDb);
      momoData = o.momoData ? path.resolve(o.momoData) : path.join(workDir, "momo-data-empty");
      fs.mkdirSync(momoData, { recursive: true });
    } else ({ momoDb, momoData } = makeSyntheticMomo(path.join(workDir, "momo")));

    // 2. 네 스크립트
    const nanalog = syntheticNanalog();
    const tasks = syntheticTasks();
    const db = path.join(ottoData, "otto.db");
    const inherited = await step("이어받기 inherit-momo --apply", rep.steps, log, (l) =>
      inheritMomo(["--momo-db", momoDb, "--momo-data", momoData, "--otto-data", ottoData, "--apply"], { log: l }),
    );
    if (!inherited) throw new DryRunError("이어받기가 실패해 뒤 단계를 건너뜀");
    await step("기록 가져오기 import-google-records --apply", rep.steps, log, (l) => importRecords(["--db", db, "--apply"], { api: () => nanalog.api, log: l }));
    const secrets = new MemorySecrets();
    await secrets.set(VAULT_KEY_NAME, formatKey(generateKey()));
    await step("보관함·사진 import-google-vault-photos --apply", rep.steps, log, (l) =>
      importVaultPhotos(["--db", db, "--data-dir", ottoData, "--apply"], { api: () => nanalog.api, secrets: () => secrets, log: l }),
    );
    await step("할 일 import-tasks --apply", rep.steps, log, (l) =>
      importTasks(["--db", db, "--apply"], { tasksApi: () => tasks.api, nanalogApi: () => nanalog.api, log: l }),
    );
    rep.fakeGoogleCalls = nanalog.calls.length + tasks.calls.length;

    // 3. 시험 서버
    const env = serverEnv({ ports: rep.ports, workDir, ottoData, netLog });
    rep.serverEnv = { OTTO_SECRETS: env.OTTO_SECRETS!, OTTO_BACKGROUND: env.OTTO_BACKGROUND!, OTTO_TEST_MODE: env.OTTO_TEST_MODE!, OTTO_ACCESS: env.OTTO_ACCESS! };
    log(`── 시험 서버 web ${ports[0]} · machine ${ports[1]} · relay ${ports[2]} (OTTO_SECRETS=memory·OTTO_BACKGROUND=off)`);
    const coreLog = fs.openSync(path.join(workDir, "core.log"), "a");
    child = spawn(process.execPath, ["--import", pathToFileURL(PRELOAD).href, CORE_MAIN], { cwd: REPO_ROOT, env, stdio: ["ignore", coreLog, coreLog] });
    fs.closeSync(coreLog);
    rep.serverPid = child.pid ?? null;
    const base = { web: `http://127.0.0.1:${ports[0]}`, machine: `http://127.0.0.1:${ports[1]}`, relay: `http://127.0.0.1:${ports[2]}` };
    await waitReady(`${base.web}/healthz`, child, o.startTimeoutMs ?? 30_000);

    // 4. API 확인
    for (const c of CHECKS) {
      let status = 0;
      let note = "";
      try {
        const r = await fetch(`${base[c.listener]}${c.path}`, { headers: { accept: "application/json" } });
        status = r.status;
        const body = (await r.json().catch(() => null)) as unknown;
        note = summarize(body);
        if (c.path === "/api/status" && body && typeof body === "object") rep.background = (body as { background?: boolean }).background ?? null;
      } catch (e) {
        note = errText(e);
      }
      rep.checks.push({ listener: c.listener, path: c.path, status, note });
      log(`   ${status === 200 ? "✓" : "✗"} ${c.listener} ${c.path} ${status} ${note}`);
    }
  } catch (e) {
    rep.errors.push(errText(e));
    log(`✗ ${errText(e)}`);
  } finally {
    // 5. 끄기 — lsof 로 찾은 PID 중 띄운 자식만
    if (child && rep.ports) {
      const found = [...new Set(ports.flatMap((p) => listenPids(p)))];
      for (const pid of found) {
        if (pid !== child.pid) {
          rep.errors.push(`포트에 모르는 PID ${pid} — 끄지 않음`);
          continue;
        }
        try {
          process.kill(pid, "SIGTERM");
          rep.killedPids.push(pid);
        } catch (e) {
          rep.errors.push(`PID ${pid} 끄기 실패: ${errText(e)}`);
        }
      }
      // 뜨다가 실패해 포트를 열지 못한 자식도 그 PID 로만 끈다
      if (!found.length && child.exitCode === null && child.pid) {
        try {
          process.kill(child.pid, "SIGTERM");
        } catch {
          // 이미 끝남
        }
      }
      if (!(await waitExit(child, 8000)) && child.pid) {
        try {
          process.kill(child.pid, "SIGKILL");
        } catch {
          // 이미 끝남
        }
        await waitExit(child, 3000);
      }
      rep.portsFreeAfter = ports.every((p) => listenPids(p).length === 0);
      log(`── 끔: PID ${rep.killedPids.join(",") || "없음"} · 끈 뒤 LISTEN ${rep.portsFreeAfter ? "없음" : "남음"}`);
    }
    restore();
    if (fs.existsSync(netLog)) {
      for (const line of fs.readFileSync(netLog, "utf8").split("\n").filter(Boolean)) {
        try {
          rep.blocked.push({ ...(JSON.parse(line) as Omit<BlockedCall, "where">), where: "core" });
        } catch {
          // 깨진 줄은 건너뜀
        }
      }
    }
  }

  const tcpBlocked = rep.blocked.filter((b) => b.kind !== "ipc");
  log(`바깥 네트워크 호출: ${tcpBlocked.length}건 막음${tcpBlocked.length ? ` — ${tcpBlocked.map((b) => `${b.where} ${b.target}`).join(", ")}` : ""} · 가짜 Google 요청 ${rep.fakeGoogleCalls}건(네트워크 아님)`);
  rep.ok =
    rep.errors.length === 0 &&
    rep.steps.length === 4 &&
    rep.steps.every((s) => s.ok) &&
    rep.checks.length === CHECKS.length &&
    rep.checks.every((c) => c.status === 200) &&
    rep.background === false &&
    tcpBlocked.length === 0 &&
    rep.portsFreeAfter === true;

  if (o.keep) log(`임시 폴더를 남김: ${workDir}`);
  else fs.rmSync(workDir, { recursive: true, force: true });
  log(rep.ok ? "dry-run 통과" : "dry-run 실패 — 위 ✗ 줄을 보세요");
  return rep;
}
