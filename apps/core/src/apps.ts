// otto-core 는 노출 범위가 다른 세 리스너를 띄운다(모모 apps.ts 에서 복사, U03 — docs/migration.md §1).
//  - web:     otto.akadia.app     → Cloudflare Access 뒤. 웹앱 정적 파일 + 앱 API(/api/*) + SSE.
//  - machine: otto-api.akadia.app → Access 우회. 공개 정적 페이지, 모듈이 붙이는 기계용 경로(/ingest/*·/mcp·/g2/*, 각자 토큰).
//  - relay:   터널에 연결하지 않는 루프백 전용. otto-relay WebSocket(U09 cc 모듈이 붙임).
// 한 리스너에 섞지 않는 이유: 호스트 헤더 실수 하나로 Access 없는 경로에 앱 API 가 열리는 일을 구조적으로 막기 위해.
// 모모는 createWebApp 이 서비스 30여 개를 직접 받았다. OTTO 는 모듈 등록 목록(core.ts)이 만든 라우터만 받는다.
import { existsSync } from "node:fs";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type MiddlewareHandler } from "hono";
import { t } from "./i18n.ts";
import { HOME_HTML, PRIVACY_HTML } from "./public/pages.ts";

export interface WebDeps {
  guard: MiddlewareHandler;
  /** /api 아래 붙일 라우터(모듈 목록 순서). 라우터 안 경로는 /api 를 뺀 것(예: /approvals) */
  api?: Hono[];
  /** 파일 탭 열쇠 보기 출처(machine 리스너) — 앱 CSP 의 frame-src·connect-src 에 더한다(O-24) */
  viewOrigins?: string[];
  /** 틀(frame-src)에만 더할 출처 — 원격 접속 화면(O-115) */
  frameOrigins?: string[];
  /** 웹앱 빌드 폴더(apps/web/dist). 없으면 정적 파일을 내지 않는다 */
  webDistDir?: string;
  /** GET /api/status 에 보일 값 */
  status?: () => Record<string, unknown>;
  /** 쓰기 요청(POST 등)을 받아 줄 Origin. 브라우저가 다른 사이트에서 보낸 요청은 막는다. */
  allowedOrigins?: string[];
  /** 로컬 시험(Access 끔)에서 http://localhost·127.0.0.1 Origin 도 받기 */
  allowLocalOrigins?: boolean;
  /** 자체 로그인(O-51 ②-1): 요청의 Host 와 같은 http://localhost·127.0.0.1 Origin 만 받기 */
  allowSelfLocalOrigin?: boolean;
}

/**
 * 다른 사이트발 쓰기 요청 막기(CSRF). Access 쿠키는 브라우저가 알아서 붙이므로, 다른 사이트의 폼·fetch 가 쓰기 API 를 부를 수 있다.
 * 브라우저는 다른 출처로 보내는 쓰기 요청에 Origin 을 붙이므로, Origin 이 있는데 우리 것이 아니면 거절한다.
 * Origin 이 없는 요청(curl·테스트)은 브라우저 요청이 아니므로 Access 검사만 받는다.
 */
export function sameOriginWrites(allowed: string[], allowLocal: boolean, allowSelfLocal = false): MiddlewareHandler {
  const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
  return async (c, next) => {
    if (c.req.method === "GET" || c.req.method === "HEAD" || c.req.method === "OPTIONS") return next();
    const origin = c.req.header("origin");
    const crossSite = c.req.header("sec-fetch-site") === "cross-site";
    const ok = !origin || allowed.includes(origin) || (allowLocal && local.test(origin)) || (allowSelfLocal && local.test(origin) && origin === `http://${c.req.header("host") ?? ""}`);
    if (!ok || crossSite) return c.json({ error: "forbidden_origin" }, 403);
    return next();
  };
}

/** 요청 줄 경로(쿼리 앞)에 . 또는 .. 조각이 있나(%2e·%2E 인코딩도). 해석 못 하는 % 는 그대로 둔다 */
export function hasDotSegment(target: string): boolean {
  const p = target.split(/[?#]/, 1)[0]!;
  return p.split("/").some((seg) => {
    const s = seg.replace(/%2e/gi, ".");
    return s === "." || s === "..";
  });
}

export function createWebApp(deps?: WebDeps): Hono {
  const app = new Hono();
  app.get("/healthz", (c) => c.json({ ok: true, listener: "web" }));
  if (!deps) return app;

  // 경로 탈출 막기(U24 사진 읽기 API): 요청 줄의 날 경로에 . · .. 조각(%2e 인코딩 포함)이 있으면 400.
  // node 서버는 라우팅 전에 URL 해석으로 /api/photos/../../etc 를 /etc 로 접어 버려 경로마다의 검사에 닿지 않는다 — 접기 전 날 경로를 여기서 본다.
  app.use("*", async (c, next) => {
    const raw = (c.env as { incoming?: { url?: string } } | undefined)?.incoming?.url;
    if (raw && hasDotSegment(raw)) return c.json({ error: "bad_path", message: t("coreWork.workBadPath") }, 400);
    return next();
  });

  // 느린 요청 기록(2026-10-19: 웹 설정 화면이 수십 초 비던 것 — 어디서 멈추는지). /api/events(SSE)는 원래 길다
  app.use("/api/*", async (c, next) => {
    if (c.req.path === "/api/events") return next();
    const t0 = Date.now();
    const slow = setTimeout(() => console.log(`[otto-core] ${new Date().toISOString()} 느린 요청 아직 ${c.req.method} ${c.req.path} 10초+`), 10_000);
    try {
      await next();
    } finally {
      clearTimeout(slow);
      const ms = Date.now() - t0;
      if (ms > 2000) console.log(`[otto-core] ${new Date().toISOString()} 느린 요청 ${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`);
    }
  });
  app.use("/api/*", deps.guard);
  if (deps.allowedOrigins) app.use("/api/*", sameOriginWrites(deps.allowedOrigins, deps.allowLocalOrigins ?? false, deps.allowSelfLocalOrigin ?? false));
  // 웹이 겪은 연결 실패(502·503·504·530·네트워크 오류) 보고 — 언제 어떤 요청이 실패했는지 core 로그에 시각과 함께 남긴다(원인 찾기용)
  app.post("/api/client-errors", async (c) => {
    const b = (await c.req.json().catch(() => null)) as { items?: unknown } | null;
    const items = Array.isArray(b?.items) ? b.items.slice(0, 50) : [];
    for (const it of items) {
      const e = it as { at?: unknown; path?: unknown; status?: unknown; retried?: unknown; recovered?: unknown; message?: unknown };
      const line = {
        at: typeof e.at === "string" ? e.at.slice(0, 30) : null,
        path: typeof e.path === "string" ? e.path.slice(0, 120) : null,
        status: typeof e.status === "number" ? e.status : null,
        retried: typeof e.retried === "number" ? e.retried : null,
        recovered: e.recovered === true,
        // 화면 오류 카드(웹 ui/crash.tsx, 11-09): 오류 종류·글만(따옴표 안은 웹이 지워 보냄)
        ...(typeof e.message === "string" ? { message: e.message.slice(0, 200) } : {}),
      };
      console.log(`[otto-core] ${new Date().toISOString()} 웹 연결 실패 보고 ${JSON.stringify(line)}`);
    }
    return c.json({ ok: true });
  });
  /**
   * 다시 로그인: 웹의 "다시 로그인"이 여기로 이동한다. Access 세션이 끝났으면 Cloudflare 가 이 이동을 로그인 화면으로 돌리고,
   * 로그인하면 여기로 돌아와 첫 화면으로 보낸다. 그냥 새로 고치면 서비스 워커가 저장해 둔 화면을 띄워 로그인 화면으로 가지 않았다
   * (모모 2026-10-20 「로그인 만료되면 앱이 동작 안 함」). /api/ 는 서비스 워커가 가로채지 않는다(vite.config navigateFallbackDenylist).
   */
  app.get("/api/login", (c) => c.redirect("/", 302));
  app.get("/api/status", (c) => c.json(deps.status?.() ?? {}));
  for (const r of deps.api ?? []) app.route("/api", r);
  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
  // 기계용 경로(/g2/stream·/g2/app/* — machine 리스너 몫)는 web 리스너에 없다. SPA 대체(index.html)로 떨어지지 않게 먼저 막는다(U14b)
  app.all("/g2/*", (c) => c.json({ error: "not_found" }, 404));
  // 파일 탭 열쇠 보기 /v/ 는 machine 리스너 몫(O-24). 옛 화면이 웹 주소로 부르면 SPA index.html 대신 404
  app.all("/v/*", (c) => c.text(t("coreWork.workNotFound"), 404));

  // 웹앱 정적 파일 (apps/web/dist). SPA 이므로 모르는 경로는 index.html.
  if (deps.webDistDir && existsSync(deps.webDistDir)) {
    const root = path.relative(process.cwd(), deps.webDistDir);
    const headers =
      deps.viewOrigins?.length || deps.frameOrigins?.length
        ? { ...STATIC_SECURITY_HEADERS, "Content-Security-Policy": contentSecurityPolicy(deps.viewOrigins, deps.frameOrigins) }
        : STATIC_SECURITY_HEADERS;
    // 캐시 헤더는 응답이 만들어진 뒤에 붙인다(serveStatic 의 onFound 는 응답 생성 뒤에 불려서 런타임에 따라 헤더가 빠진다)
    // 보안 헤더(CSP 등, 계약 9)도 같은 자리에서 — 정적 응답 전부(찾지 못한 경로 포함)
    app.use("/*", async (c, next) => {
      await next();
      if (c.res.ok) c.res.headers.set("Cache-Control", staticCacheControl(c.req.path, c.res.headers.get("content-type")));
      for (const [k, v] of Object.entries(headers)) c.res.headers.set(k, v);
    });
    app.use("/*", serveStatic({ root }));
    app.get("/*", serveStatic({ root, path: "index.html" }));
  }
  return app;
}

/**
 * 정적 응답 보안 헤더(2026-10-21 S2a 계약 9, 설계서 §7.1).
 *  - 자기 출처(self)만: 스크립트·스타일·글꼴·연결(fetch·SSE·같은 출처 WebSocket)·서비스 워커·매니페스트.
 *  - <style> 요소는 허용(style-src-elem 'self' 'unsafe-inline'): 터미널 xterm.js 가 <style> 을 넣는다. 2026-10-21 메인 세션 결정 —
 *    1인용·Access 뒤라 CSS 주입 위험이 작다. HTML 의 style="…" 속성은 그대로 막힌다(style-src-attr 은 style-src 'self' 로 떨어짐) —
 *    스크립트가 CSSOM(el.style.x = …, React style={{}})으로 바꾸는 것만 된다(웹이 지켜야 함).
 *  - 사진: self·data:·blob:(붙여넣은 사진 미리보기·세션 기록의 base64 사진). media 도 같다.
 *  - 다른 사이트가 틀(frame)에 넣지 못하게, 다른 사이트로 Referer 를 보내지 않게, 형식 추측(sniff) 끔.
 *  - 틀(frame-src): 자기 출처 + 유튜브 재생 틀 youtube-nocookie 하나(모모 11-10 「앱 안에서 유튜브 영상 보기」).
 *    그 틀만 iframe referrerpolicy 로 출처(origin)만 보낸다 — 페이지 기본 no-referrer 면 유튜브 재생기가 거절한다(웹 videos-view.tsx).
 *  - viewOrigins: 파일 탭 열쇠 보기 출처(machine 리스너, O-24) — 틀(frame-src)과 미리 확인 fetch(connect-src)에만.
 *  - frameOrigins: 원격 접속 화면(내 테일넷의 7443, O-115) — 틀(frame-src)에만.
 */
export function contentSecurityPolicy(viewOrigins: readonly string[] = [], frameOrigins: readonly string[] = []): string {
  const v = viewOrigins.map((o) => ` ${o}`).join("");
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "style-src-elem 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${v}`,
    `frame-src 'self' https://www.youtube-nocookie.com${v}${frameOrigins.map((o) => ` ${o}`).join("")}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export const CONTENT_SECURITY_POLICY = contentSecurityPolicy();

export const STATIC_SECURITY_HEADERS: Record<string, string> = {
  "Content-Security-Policy": CONTENT_SECURITY_POLICY,
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "X-Frame-Options": "DENY",
};

/**
 * 정적 파일 캐시 헤더. 헤더가 없으면 Cloudflare 가 sw.js 를 몇 시간씩 캐시해서 배포가 PWA 에 늦게 닿는다.
 * 이름에 해시가 붙은 assets/ 만 오래 캐시하고, 나머지(index.html, sw.js, manifest 등)는 매번 다시 확인한다.
 */
export function staticCacheControl(urlPath: string, contentType: string | null): string {
  // 지난 배포의 해시 주소가 SPA 대체(index.html)로 떨어진 경우는 HTML 이므로 오래 캐시하지 않는다
  const hashed = /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.\w+$/.test(urlPath) && !contentType?.startsWith("text/html");
  return hashed ? "public, max-age=31536000, immutable" : "no-cache";
}

/** machine 리스너: 공개 정적 페이지 + 모듈이 붙인 기계용 경로. 앱 API(/api/*)는 없다 */
export function createMachineApp(opts: { routes?: Hono[] } = {}): Hono {
  const app = new Hono();
  app.get("/healthz", (c) => c.json({ ok: true, listener: "machine" }));
  // 공개 정적 페이지 (Google OAuth 동의 화면용 홈페이지·개인정보처리방침).
  app.get("/", (c) => c.html(HOME_HTML));
  app.get("/privacy", (c) => c.html(PRIVACY_HTML));
  // 앱 API 는 이 리스너에 절대 붙지 않는다 — 모듈이 실수로 /api 경로를 내도 먼저 막는다
  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
  for (const r of opts.routes ?? []) app.route("/", r);
  return app;
}

/** relay 리스너: 루프백 전용(터널 없음). WebSocket 은 모듈이 서버 upgrade 로 붙인다(U09) */
export function createRelayApp(opts: { routes?: Hono[] } = {}): Hono {
  const app = new Hono();
  app.get("/healthz", (c) => c.json({ ok: true, listener: "relay" }));
  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
  for (const r of opts.routes ?? []) app.route("/", r);
  return app;
}
