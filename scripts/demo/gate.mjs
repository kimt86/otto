// 공개 데모의 문: 인터넷(cloudflared) → 여기(읽기만) → 상자 안의 가짜 데이터 core.
//   - GET·HEAD 만 넘긴다. 쓰기는 core 에 닿지 않고 403 과 안내 글로 끝난다(누가 와도 화면이 그대로다).
//   - core 는 시험 모드라 cf-ray 가 붙은 요청을 거절한다. 여기서 요청 머리를 새로 짜서 넘긴다(쿠키·Cloudflare 머리는 버린다).
//     그래도 되는 까닭: 이 core 는 core.sb 상자 안에서 지어낸 데이터만 읽고, 바깥으로 연결하지도 프로그램을 띄우지도 못한다.
//   - 첫 HTML 에 demo.js 를 끼운다(탭을 방문자마다 따로). 상자 안에서 답할 수 없는 것(루틴·마이크·Google 연결)은 overlay.json 으로 답한다.
//   - /llms.txt 는 화면 주소 목록(에이전트가 먼저 읽을 쪽). 검색에는 올리지 않는다(noindex).
//   - 날마다 새벽 4시(한국)에 스스로 끝난다 → launchd 가 다시 띄우며 데이터를 그날 날짜로 새로 만든다.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const READ_ONLY = { error: "demo_read_only", message: "데모는 보기 전용이에요. 바꾼 것은 저장되지 않아요." };
const PASS = ["accept", "accept-language", "range", "if-none-match", "if-modified-since", "last-event-id", "user-agent"];
const MAX_OPEN = 300;

/** 넘길 요청인가. null 이면 넘긴다, 아니면 그 상태 번호로 끝낸다 */
export function refuse(method, url) {
  if (method !== "GET" && method !== "HEAD") return 403;
  if (url.length > 4000) return 414;
  return null;
}

/** 다음 새벽 4시(한국)까지 ms */
export function untilFour(now) {
  const day = 86_400_000;
  const kst = now + 9 * 3_600_000;
  const left = 4 * 3_600_000 - (kst % day);
  return left > 0 ? left : left + day;
}

export function createGate({ corePort, llms, script = "", overlay = {}, merge = {} }) {
  let open = 0;
  return http.createServer((req, res) => {
    const url = req.url ?? "/";
    res.setHeader("x-robots-tag", "noindex");
    const no = refuse(req.method ?? "", url);
    if (no) {
      req.resume();
      res.writeHead(no, { "content-type": "application/json; charset=utf-8" });
      return void res.end(JSON.stringify(READ_ONLY));
    }
    if (url === "/llms.txt" || url === "/robots.txt") {
      res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
      return void res.end(url === "/robots.txt" ? "User-agent: *\nAllow: /\n" : llms);
    }
    const pathname = url.split("?")[0];
    if (pathname === "/demo.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" });
      return void res.end(script);
    }
    // 서비스 워커는 쓰지 않는다(옛 화면을 붙들고 있지 않게)
    if (pathname === "/sw.js") return void res.writeHead(404).end();
    if (Object.hasOwn(overlay, pathname)) {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      return void res.end(JSON.stringify(overlay[pathname]));
    }
    if (open >= MAX_OPEN) {
      res.writeHead(503, { "retry-after": "10" });
      return void res.end();
    }
    open++;
    const headers = { host: `127.0.0.1:${corePort}` };
    for (const k of PASS) if (req.headers[k]) headers[k] = req.headers[k];
    const up = http.request({ host: "127.0.0.1", port: corePort, method: req.method, path: url, headers }, (r) => {
      const h = { ...r.headers };
      delete h["set-cookie"];
      delete h.connection;
      const patch = Object.hasOwn(merge, pathname) ? merge[pathname] : null;
      const page = pathname === "/" || pathname === "/index.html";
      if (r.statusCode === 200 && req.method === "GET" && (page || patch)) {
        const parts = [];
        r.on("data", (d) => parts.push(d));
        r.on("end", () => {
          const text = Buffer.concat(parts).toString("utf8");
          const out = patch ? JSON.stringify({ ...JSON.parse(text), ...patch }) : text.replace("<script", '<script src="/demo.js"></script>\n    <script');
          delete h["content-length"];
          delete h.etag;
          delete h["last-modified"];
          res.writeHead(200, h);
          res.end(out);
        });
        return void r.on("error", () => res.destroy());
      }
      res.writeHead(r.statusCode ?? 502, h);
      r.pipe(res);
      r.on("error", () => res.destroy());
    });
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
      res.end();
    });
    res.on("close", () => {
      open--;
      up.destroy();
    });
    up.end();
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.OTTO_DEMO_PORT ?? 8830);
  const corePort = Number(process.env.OTTO_DEMO_CORE ?? port + 1);
  const pid = Number(process.env.OTTO_DEMO_CORE_PID ?? 0);
  const llms = fs.readFileSync(new URL("./llms.txt", import.meta.url), "utf8");
  const script = fs.readFileSync(new URL("./demo.js", import.meta.url), "utf8");
  const { overlay, merge } = JSON.parse(fs.readFileSync(path.join(process.env.OTTO_DEMO_DATA ?? "", "overlay.json"), "utf8"));
  createGate({ corePort, llms, script, overlay, merge }).listen(port, "127.0.0.1", () => console.log(`[demo] http://127.0.0.1:${port} → ${corePort}`));
  setTimeout(() => process.exit(0), untilFour(Date.now()));
  // core 가 죽으면 같이 끝나 launchd 가 둘 다 다시 띄운다
  if (pid)
    setInterval(() => {
      try {
        process.kill(pid, 0);
      } catch {
        process.exit(1);
      }
    }, 5000);
}
