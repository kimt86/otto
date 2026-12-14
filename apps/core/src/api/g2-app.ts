// machine 리스너의 G2 서버 판(/g2/app/*)·원격 코드 시험(/g2/probe.*) — 모모 apps.ts 에서 옮김(U03 에서 빼 두었던 것, U14b).
// 플러그인과의 약속(머리 x-momo-device, 전역 __momoProbe)은 모모 플러그인을 그대로 옮기므로(U15) 이름을 바꾸지 않는다.
// 새 머리 x-otto-device 도 같은 뜻으로 받는다.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Hono, type Context } from "hono";
import { t as tr } from "../i18n.ts";

/** G2 서버 판(플러그인 0.4.0~ 껍데기가 켤 때 받는 코드) 내주기 */
export interface G2AppDeps {
  /** apps/g2/dist-remote (remote.json·app.js) */
  dir: string;
  /** 페어링한 기기 + 맞는 토큰인가 */
  auth: (deviceId: string, token: string) => boolean;
  /** 시각 증명(0.4.1~ 껍데기의 마지막 방법): p = sha256(sha256(토큰) + ":" + ts), ts 가 10분 안 */
  proof?: (deviceId: string, ts: number, p: string) => boolean;
  /** 요청 한 줄 기록(방법·파일·결과) */
  log?: (m: string) => void;
}

/** /g2/app/* CORS — 껍데기는 Even 앱 안의 http://127.0.0.1:<포트> 에서 돈다(쿠키 없음, 머리로 인증) */
export const G2_APP_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-momo-device, x-otto-device",
  "Access-Control-Max-Age": "600",
};

export function g2AppRoutes(deps: G2AppDeps): Hono {
  const app = new Hono();
  const files: Record<string, string> = { "remote.json": "application/json; charset=utf-8", "app.js": "text/javascript; charset=utf-8" };
  const log = deps.log ?? (() => {});
  app.options("/g2/app/*", (c) => {
    log(`G2 서버 판 OPTIONS ${c.req.path} 204`);
    return c.body(null, 204, G2_APP_CORS);
  });
  // 인증 세 길(모모 11-05 0.4.1): POST text/plain 본문 {d,k}(사전 요청 없음) · GET 머리(authorization·x-momo-device) · GET ?d&ts&p 시각 증명
  const serve = async (c: Context, how: string, ok: (device: string) => boolean, device: string) => {
    const name = c.req.param("file") ?? "";
    const type = files[name];
    const head = { ...G2_APP_CORS, "Cache-Control": "no-store" };
    const done = (status: number) => log(`G2 서버 판 ${how} ${name} ${status} ${device.slice(0, 10)}`);
    if (!type) return done(404), c.body(tr("coreApi.g2NotFound"), 404, head);
    if (!ok(device)) return done(401), c.body(tr("coreApi.deviceCheckFailed"), 401, head);
    const file = path.join(deps.dir, name);
    if (!existsSync(file)) return done(404), c.body(tr("coreApi.noServerBuild"), 404, head);
    done(200);
    return c.body(readFileSync(file), 200, { ...head, "Content-Type": type });
  };
  app.get("/g2/app/:file", (c) => {
    const q = c.req.query();
    if (q.p && q.d && q.ts) {
      const ts = Number(q.ts);
      return serve(c, "proof", (d) => !!deps.proof && Number.isFinite(ts) && deps.proof(d, ts, q.p!), q.d);
    }
    const token = /^Bearer (.+)$/.exec(c.req.header("authorization") ?? "")?.[1] ?? "";
    return serve(c, "get", (d) => deps.auth(d, token), c.req.header("x-otto-device") ?? c.req.header("x-momo-device") ?? "");
  });
  app.post("/g2/app/:file", async (c) => {
    let b: { d?: unknown; k?: unknown } = {};
    try {
      const t = await c.req.text();
      b = t.length <= 2000 ? (JSON.parse(t) as typeof b) : {};
    } catch {
      b = {};
    }
    const d = typeof b.d === "string" ? b.d : "";
    const k = typeof b.k === "string" ? b.k : "";
    return serve(c, "post", (dev) => deps.auth(dev, k), d);
  });
  return app;
}

/** G2 원격 코드 시험(플러그인 0.3.15 probe.ts): 받은 코드가 도는지 표시만 남기는 몇 줄. 비밀·앱 기능 없음 */
export function g2ProbeRoutes(): Hono {
  const app = new Hono();
  const probeHeaders = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
  app.get("/g2/probe.js", (c) => {
    const k = /^[a-z]{1,10}$/.test(c.req.query("k") ?? "") ? c.req.query("k")! : "x";
    return c.body(`(globalThis.__momoProbe=globalThis.__momoProbe||[]).push(${JSON.stringify(k)});\n`, 200, { ...probeHeaders, "Content-Type": "text/javascript; charset=utf-8" });
  });
  app.get("/g2/probe.mjs", (c) => c.body(`export default "mjs";\n`, 200, { ...probeHeaders, "Content-Type": "text/javascript; charset=utf-8" }));
  return app;
}
