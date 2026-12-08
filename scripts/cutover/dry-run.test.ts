// 바꿔치기 dry-run(U49) 시험 — 합성 모모 DB·가짜 Google 만 쓴다. 시험 서버는 28800~28899 의 빈 포트, 운영 포트(8800·8780 …)는 거절.
// 실제 모모 DB·Keychain·Google·Cloudflare·launchd 는 건드리지 않는다.
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { main, parseArgs } from "./dry-run.mjs";
import { assertNotLiveMomo, checkPort, DryRunError, FORBIDDEN_PORTS, listenPids, PORT_MAX, PORT_MIN, serverEnv } from "./dry-run/run.ts";
import { installNoNetwork, type NetEntry } from "./dry-run/no-network.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "../..");
const PRELOAD = path.join(HERE, "dry-run", "no-network.mjs");

describe("포트 인자", () => {
  it("운영 포트(OTTO 8800·8801·8802·8803·8810, 모모 8780·8781·8782·8783·8790)는 모두 거절", () => {
    expect([...FORBIDDEN_PORTS].sort()).toEqual([8780, 8781, 8782, 8783, 8790, 8800, 8801, 8802, 8803, 8810]);
    for (const p of FORBIDDEN_PORTS) {
      expect(() => checkPort(p)).toThrow(/운영 포트/);
      for (const ports of [`${p},28801,28802`, `28800,${p},28802`, `28800,28801,${p}`]) expect(() => parseArgs(["--ports", ports])).toThrow(/운영 포트/);
    }
  });

  it("운영 포트를 받은 main 은 임시 폴더도 만들기 전에 거절", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "otto-dry-reject-"));
    try {
      for (const p of FORBIDDEN_PORTS) await expect(main(["--ports", `28800,28801,${p}`, "--tmp-root", root], { log: () => {} })).rejects.toThrow(DryRunError);
      expect(fs.readdirSync(root)).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("시험 칸 28800~28899 밖·숫자 아님·개수 틀림·겹침도 거절", () => {
    expect(PORT_MIN).toBe(28800);
    expect(PORT_MAX).toBe(28899);
    for (const bad of ["28799,28800,28801", "28800,28801,28900", "80,28800,28801", "a,28800,28801", "28800,28801", "28800,28800,28801"])
      expect(() => parseArgs(["--ports", bad])).toThrow(DryRunError);
    expect(parseArgs(["--ports", "28807,28808,28809"]).ports).toEqual([28807, 28808, 28809]);
  });

  it("모모 운영 data 폴더 안의 DB 는 받지 않는다(사본만)", () => {
    const home = "/Users/fakeuser";
    expect(() => assertNotLiveMomo("/Users/fakeuser/Projects/momo/data/momo.db", home)).toThrow(/사본/);
    expect(() => assertNotLiveMomo("/Users/fakeuser/backup/momo-copy.db", home)).not.toThrow();
    expect(() => parseArgs(["--momo-data", "/x"])).toThrow(/--momo-db/);
  });
});

describe("시험 서버 환경", () => {
  it("OTTO_SECRETS=memory·OTTO_BACKGROUND=off·Access 끔(시험 모드), HOME·TMPDIR·data 는 임시 폴더 안, 부모 환경(비밀값)은 물려주지 않음", () => {
    const prev = process.env.CLAUDE_CODE_OAUTH_TOKEN;
    process.env.CLAUDE_CODE_OAUTH_TOKEN = "fake-token-must-not-pass";
    try {
      const env = serverEnv({ ports: { web: 28800, machine: 28801, relay: 28802 }, workDir: "/tmp/w", ottoData: "/tmp/w/otto-data", netLog: "/tmp/w/net.log" });
      expect(env).toMatchObject({ OTTO_SECRETS: "memory", OTTO_BACKGROUND: "off", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_WEB_PORT: "28800", OTTO_MACHINE_PORT: "28801", OTTO_RELAY_PORT: "28802" });
      expect(env.HOME).toBe("/tmp/w/home");
      expect(env.TMPDIR).toBe("/tmp/w/tmp");
      expect(env.OTTO_DATA_DIR).toBe("/tmp/w/otto-data");
      expect(env.OTTO_DRYRUN_ALLOW_PORTS).toBe("28800,28801,28802");
      expect(Object.values(env).join("\n")).not.toContain("fake-token-must-not-pass");
      expect(Object.keys(env).filter((k) => !k.startsWith("OTTO_") && !["PATH", "HOME", "TMPDIR"].includes(k))).toEqual([]);
    } finally {
      if (prev === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
      else process.env.CLAUDE_CODE_OAUTH_TOKEN = prev;
    }
  });
});

describe("바깥 네트워크 막기", () => {
  // 192.0.2.1 은 문서용 주소(TEST-NET-1) — 막기가 새도 실제 상대가 없다
  const TARGET = "192.0.2.1";

  it("본 프로세스: fetch·net.connect 바깥은 막고 적는다, 허용 포트의 127.0.0.1 은 지나간다, restore 로 되돌림", async () => {
    const srv = net.createServer((s) => s.end("HTTP/1.1 204 No Content\r\nconnection: close\r\n\r\n"));
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const port = (srv.address() as net.AddressInfo).port;
    const log: NetEntry[] = [];
    const origFetch = globalThis.fetch;
    const restore = installNoNetwork({ allowPorts: [port], record: (e) => log.push(e) });
    try {
      await expect(fetch(`http://${TARGET}/x`)).rejects.toThrow(/막음/);
      expect(() => net.connect(443, TARGET)).toThrow(/막음/);
      expect(() => net.connect({ host: "127.0.0.1", port: port + 1 })).toThrow(/막음/);
      const r = await fetch(`http://127.0.0.1:${port}/ok`);
      expect(r.status).toBe(204);
    } finally {
      restore();
      srv.close();
    }
    expect(globalThis.fetch).toBe(origFetch);
    expect(log.map((e) => `${e.kind} ${e.target}`)).toEqual([`fetch GET http://${TARGET}/x`, `tcp ${TARGET}:443`, `tcp 127.0.0.1:${port + 1}`]);
  });

  it("자식 preload(--import no-network.mjs): fetch·http·https·net 바깥 연결이 모두 막히고 기록 파일에 남는다", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-dry-net-"));
    try {
      const logFile = path.join(dir, "net.log");
      const probe = [
        "import http from 'node:http'; import https from 'node:https'; import net from 'node:net';",
        "const tries = [",
        `  () => fetch('https://${TARGET}/a'),`,
        `  () => new Promise((ok, no) => { try { http.get('http://${TARGET}/b', ok).on('error', no); } catch (e) { no(e); } }),`,
        `  () => new Promise((ok, no) => { try { https.get('https://${TARGET}/c', ok).on('error', no); } catch (e) { no(e); } }),`,
        `  () => new Promise((ok, no) => { try { net.connect(25, '${TARGET}').on('error', no).on('connect', ok); } catch (e) { no(e); } }),`,
        "];",
        "let blocked = 0;",
        "for (const t of tries) { try { await t(); } catch (e) { if (/막음/.test(String(e?.message))) blocked++; else console.log('다른 오류', String(e?.message)); } }",
        "console.log('blocked', blocked);",
      ].join("\n");
      const r = spawnSync(process.execPath, ["--import", pathToFileURL(PRELOAD).href, "--input-type=module", "-e", probe], {
        env: { PATH: process.env.PATH ?? "", OTTO_DRYRUN_ALLOW_PORTS: "28800", OTTO_DRYRUN_NET_LOG: logFile },
        encoding: "utf8",
        timeout: 20_000,
      });
      expect(r.stdout).toContain("blocked 4");
      const entries = fs.readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l) as NetEntry);
      expect(entries.filter((e) => e.kind !== "ipc").map((e) => e.target)).toEqual([`GET https://${TARGET}/a`, `${TARGET}:80`, `${TARGET}:443`, `${TARGET}:25`]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("합성 모모 DB 로 끝까지(에이전트 실행 경로)", () => {
  let tmpRoot: string;
  const repoSnapshot = () => String(execFileSync("git", ["status", "--porcelain", "--ignored"], { cwd: REPO }));
  const dataSnapshot = () => {
    const d = path.join(REPO, "data");
    if (!fs.existsSync(d)) return "(없음)";
    return fs.readdirSync(d, { recursive: true }).map(String).sort().join("\n");
  };
  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "otto-dry-full-"));
  });
  afterEach(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  it(
    "네 스크립트 → 시험 서버(memory·background off, 세 리스너 28800~28899) → 주요 API 200 → lsof PID 로 끔 → LISTEN 없음, 바깥 호출 0, 임시 폴더 밖 파일 없음",
    async () => {
      const before = { repo: repoSnapshot(), data: dataSnapshot() };
      const lines: string[] = [];
      // 합침·병렬 작업에서 받은 포트 칸만 쓰려면 OTTO_DRYRUN_TEST_PORTS="a,b,c"(없으면 28800~28899 에서 빈 포트를 고름)
      const portArgs = process.env.OTTO_DRYRUN_TEST_PORTS ? ["--ports", process.env.OTTO_DRYRUN_TEST_PORTS] : [];
      const rep = await main(["--tmp-root", tmpRoot, ...portArgs], { log: (s) => lines.push(s) });
      const out = lines.join("\n");

      expect(rep.errors, out).toEqual([]);
      expect(rep.source).toBe("synthetic");
      expect(rep.steps.map((s) => [s.script, s.ok])).toEqual([
        ["inherit-momo", true],
        ["import-google-records", true],
        ["import-google-vault-photos", true],
        ["import-tasks", true],
      ]);
      // 세 리스너 모두 시험 칸
      const ports = Object.values(rep.ports!);
      expect(ports).toHaveLength(3);
      for (const p of ports) {
        expect(p).toBeGreaterThanOrEqual(28800);
        expect(p).toBeLessThanOrEqual(28899);
      }
      expect(new Set(ports).size).toBe(3);
      // 안전 스위치로 떴다
      expect(rep.serverEnv).toEqual({ OTTO_SECRETS: "memory", OTTO_BACKGROUND: "off", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off" });
      expect(rep.background).toBe(false);
      // 주요 API 200
      const status = Object.fromEntries(rep.checks.map((c) => [`${c.listener} ${c.path}`, c.status]));
      for (const k of ["web /healthz", "machine /healthz", "relay /healthz", "web /api/today", "web /api/plan", "web /api/records/ledger", "web /api/projects"]) expect(status[k], k).toBe(200);
      expect(rep.checks.every((c) => c.status === 200)).toBe(true);
      // 가져온 합성 가계부 2줄이 시험 서버에 보인다
      expect(rep.checks.find((c) => c.path === "/api/records/ledger")?.note).toBe("records 2");
      // 띄운 자식만 lsof 로 찾아 껐고, 끈 뒤 LISTEN 없음
      expect(rep.killedPids).toEqual([rep.serverPid]);
      expect(rep.portsFreeAfter).toBe(true);
      for (const p of ports) expect(listenPids(p)).toEqual([]);
      // 바깥 네트워크 0(가짜 fetch 기록), 가짜 Google 요청은 있었음
      expect(rep.blocked.filter((b) => b.kind !== "ipc")).toEqual([]);
      expect(rep.fakeGoogleCalls).toBeGreaterThan(0);
      expect(rep.ok).toBe(true);
      // 임시 폴더는 지웠고, 그 밖(저장소·data/)에 만든 파일이 없다
      expect(fs.existsSync(rep.workDir)).toBe(false);
      expect(path.dirname(rep.workDir)).toBe(tmpRoot);
      expect(fs.readdirSync(tmpRoot)).toEqual([]);
      expect(repoSnapshot()).toBe(before.repo);
      expect(dataSnapshot()).toBe(before.data);
      // 출력에 가짜 비밀값(보관함 평문)이 없다
      expect(out).not.toContain("fake-pw-dryrun");
    },
    120_000,
  );
});
