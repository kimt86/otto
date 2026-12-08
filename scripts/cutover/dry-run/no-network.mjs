// 바꿔치기 dry-run(U49)의 바깥 네트워크 막기. 두 가지로 쓴다:
//   1) 시험 서버 자식 프로세스: node --import <이 파일> apps/core/src/main.ts — 환경 변수로 받은 포트만 열어 두고 나머지는 막고 적는다.
//      OTTO_DRYRUN_ALLOW_PORTS="28800,28801,28802"(127.0.0.1·localhost·::1 의 이 포트만 지나감), OTTO_DRYRUN_NET_LOG=<기록 파일(JSON 한 줄씩)>
//   2) dry-run 본 프로세스: installNoNetwork({ allowPorts, record }) — 끝나면 돌려준 restore() 로 되돌린다.
// 막는 자리: globalThis.fetch(가짜 fetch — 503 대신 오류를 던짐), net.connect·net.createConnection·tls.connect(TCP 연결 — undici·http·https 가 모두 여기를 지난다).
// 유닉스 소켓(path)은 네트워크가 아니라 지나가게 두되 기록에 kind "ipc" 로 남긴다.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import tls from "node:tls";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/** 연결 인자(net.connect 의 여러 꼴)에서 host·port·path 를 읽는다 */
export function connectTarget(args) {
  const [a, b] = args;
  if (a && typeof a === "object" && !Array.isArray(a)) {
    if (typeof a.path === "string") return { path: a.path };
    return { host: a.host ?? a.hostname ?? "localhost", port: Number(a.port) };
  }
  if (typeof a === "string" && Number.isNaN(Number(a))) return { path: a };
  return { host: typeof b === "string" ? b : "localhost", port: Number(a) };
}

export function isAllowed(host, port, allowPorts) {
  return LOOPBACK.has(String(host)) && allowPorts.has(Number(port));
}

/**
 * 막기를 건다. record(entry) 는 막은(또는 ipc) 호출마다 불린다. 돌려준 함수로 되돌린다.
 * entry: { kind: "fetch" | "tcp" | "ipc", target: string, at: ISO }
 */
export function installNoNetwork({ allowPorts, record }) {
  const allow = new Set([...allowPorts].map(Number));
  const origFetch = globalThis.fetch;
  const origConnect = net.connect;
  const origCreate = net.createConnection;
  const origTls = tls.connect;
  const at = () => new Date().toISOString();

  globalThis.fetch = async function guardedFetch(input, init) {
    const u = new URL(input instanceof Request ? input.url : String(input));
    const port = u.port ? Number(u.port) : u.protocol === "https:" ? 443 : 80;
    if (isAllowed(u.hostname, port, allow)) return origFetch(input, init);
    record({ kind: "fetch", target: `${init?.method ?? (input instanceof Request ? input.method : "GET")} ${u.protocol}//${u.host}${u.pathname}`, at: at() });
    throw new Error(`dry-run: 바깥 네트워크 호출을 막음 (${u.host})`);
  };

  const guard = (orig, kind) =>
    function guarded(...args) {
      const t = connectTarget(args);
      if (t.path) {
        record({ kind: "ipc", target: t.path, at: at() });
        return orig.apply(this, args);
      }
      if (isAllowed(t.host, t.port, allow)) return orig.apply(this, args);
      record({ kind, target: `${t.host}:${t.port}`, at: at() });
      throw new Error(`dry-run: 바깥 네트워크 연결을 막음 (${t.host}:${t.port})`);
    };
  net.connect = guard(origConnect, "tcp");
  net.createConnection = guard(origCreate, "tcp");
  tls.connect = guard(origTls, "tcp");
  // http.Agent 는 net.createConnection 을 모듈을 읽을 때 잡아 두므로 따로(https.Agent 는 tls.connect 를 그때그때 부른다)
  const origAgent = http.Agent.prototype.createConnection;
  http.Agent.prototype.createConnection = guard(origAgent, "tcp");

  return function restore() {
    globalThis.fetch = origFetch;
    net.connect = origConnect;
    net.createConnection = origCreate;
    tls.connect = origTls;
    http.Agent.prototype.createConnection = origAgent;
  };
}

// 1) 자식 프로세스 preload 로 불렸을 때
const envPorts = process.env.OTTO_DRYRUN_ALLOW_PORTS;
const envLog = process.env.OTTO_DRYRUN_NET_LOG;
if (envPorts && envLog) {
  const allowPorts = envPorts.split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
  installNoNetwork({ allowPorts, record: (e) => fs.appendFileSync(envLog, `${JSON.stringify(e)}\n`) });
}
