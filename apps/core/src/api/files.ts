// 파일 탭 API(O-24, 명세 docs/ref/teo-files-tab.md 7절). web 리스너 /api 아래(Access 뒤 — core 의 Access JWT 문지기·같은 출처 쓰기 검사를 먼저 거친다)와
// machine 리스너 맨 위 /v/<열쇠>/<경로>(열쇠 보기 — otto-api, Access 없음. 열쇠만이 자격. 화면과 다른 출처라 칸의 하위 요청이 Access 쿠키에 기대지 않는다).
//
//   GET  …/files?dir=&fresh=1         폴더 하나(빈 값이면 뿌리)            400 모양 · 403 .git · 409 오프라인·옛 relay
//   GET  …/files/find?q=              이름 찾기                            400
//   GET  …/files/file?path=           글 읽기(앞 256KB)                     404 · 403
//   GET  …/files/raw?path=&download=1&from=cwd 원본 바이트(20MB, 소리·영상 4GB. Range) 413 · 404 · 403 · 416
//     file·raw 의 path 는 Claude Code 스크래치 절대 경로(/tmp/claude-<uid>/…)도 받는다(O-50 — 읽기만, 비밀 이름 403, 옛 relay 409 old_relay)
//     dir·path 는 홈 아래 `~/…` 도 받는다(O-97 — 읽기만, Library·로그인 정보가 든 점 폴더·비밀 이름 403). 찾기·보기 주소·편집은 받지 않는다
//   GET  …/files/view/<경로>          바로 보기(스크립트 없음, Range)       415 · 416 · 413
//   POST …/files/view-token           보기 열쇠                            404
//   GET  /v/<열쇠>/<경로>[?otto-edit=1] 열쇠 보기 / 편집 모드               404(열쇠 문제 모두)
//   GET  …/files/edit-map?path=       글 조각 표                           415 · 413 · 400
//   POST …/files/edit                 글 조각 저장                         409 changed · 413 · 400
//   POST …/files/resolve {paths}      대화 글 경로 후보 → 레포 파일         409
//
// 경로식 주소(view·/v/)는 HTML 안 상대 주소가 같은 폴더 기준으로 풀리게 하려는 것. `..`·`%2e` 는 apps.ts 가 라우팅 전 날 주소에서 400 으로 막고,
// 여기서는 정규화 전 날 주소에서 경로를 뽑아 인코딩한 `/`·`\`(%2F·%5C)도 400 으로 막는다. 열쇠와 경로는 로그에 남기지 않는다.
import { createHash, randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { z } from "zod";
import {
  EDIT_BODY_MAX,
  EDIT_FILE_MAX,
  EDIT_MAX,
  EDIT_TEXT_MAX,
  EDIT_TOTAL_MAX,
  HostName,
  RESOLVE_MAX,
  RESOLVE_PATH_MAX,
  SESSION_ID_RE,
  Sha256,
  directViewType,
  isHtmlPath,
  isSecretFile,
  keyViewType,
  rawContentType,
} from "@otto/shared";
import { htmlPieces, isUtf8Text } from "@otto/shared/html-text";
import type { Config } from "../config.ts";
import type { Identify } from "../auth/access.ts";
import type { FilesFail, FilesService } from "../cc/files.ts";
import { editModeHtml } from "../cc/html-edit.ts";
import { contentDisposition } from "./cc.ts";
import { t as tr } from "../i18n.ts";

const EditBody = z.object({
  path: z.string().min(1).max(1000),
  baseSha256: Sha256,
  edits: z.array(z.object({ i: z.number().int().nonnegative(), old: z.string().max(EDIT_TEXT_MAX), text: z.string().max(EDIT_TEXT_MAX) })).min(1).max(EDIT_MAX),
});
const ResolveBody = z.object({ paths: z.array(z.string().min(1).max(RESOLVE_PATH_MAX)).max(RESOLVE_MAX) });

/** 실패 → 상태 코드·본문 */
export function failStatus(f: FilesFail): { status: 400 | 403 | 404 | 409 | 413 | 415 | 500; body: Record<string, unknown> } {
  switch (f.fail) {
    case "bad":
      return { status: 400, body: { error: "bad_request", message: f.message } };
    case "forbidden":
      return { status: 403, body: { error: "forbidden", message: f.message } };
    case "missing":
      return { status: 404, body: { error: "missing", message: f.message } };
    case "session":
      return { status: 404, body: { error: "session", message: f.message } };
    case "offline":
      return { status: 409, body: { error: "offline", message: f.message } };
    case "old":
      return { status: 409, body: { error: "old_relay", message: tr("coreApi.relayOutdated") } };
    case "too-large":
      return { status: 413, body: { error: "too_large", message: f.message, size: f.size } };
    case "type":
      return { status: 415, body: { error: "unsupported", message: f.message } };
    case "changed":
      return { status: 409, body: { error: "changed", code: "changed", message: f.message, sha256: f.sha256 } };
    case "error":
      return { status: 500, body: { error: "unavailable", message: f.message } };
  }
}

/** 두 보기 주소 공통 머리(오류 응답에도) */
export const VIEW_COMMON_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-store",
  "x-frame-options": "SAMEORIGIN",
};

/** 바로 보기 CSP: 스크립트 없음, 그 세션 files/view/ 아래만 */
export function directViewCsp(base: string): string {
  return [`sandbox allow-same-origin`, `default-src 'none'`, `script-src 'none'`, `img-src ${base}`, `style-src ${base} 'unsafe-inline'`, `font-src ${base}`, `media-src ${base}`, `frame-ancestors 'self'`].join("; ");
}
/** 열쇠 보기 CSP(5.3 — 지켜야 할 것): sandbox allow-scripts 만, 네트워크·양식·팝업·하위 칸·워커 막음, 바깥 https CSS·글꼴만 허용 */
export function keyViewCsp(base: string, appOrigin: string): string {
  return [
    `sandbox allow-scripts`,
    `default-src 'none'`,
    `script-src ${base} 'unsafe-inline'`,
    `style-src ${base} 'unsafe-inline' https:`,
    `font-src ${base} data: https:`,
    `img-src ${base} data:`,
    `media-src ${base}`,
    `connect-src 'none'`,
    `frame-src 'none'`,
    `worker-src 'none'`,
    `form-action 'none'`,
    `base-uri 'none'`,
    `frame-ancestors ${appOrigin}`,
  ].join("; ");
}

/** 정규화 전 날 요청 주소(node 서버). 시험(app.request)은 c.req.url */
function rawTarget(c: Context): string {
  const raw = (c.env as { incoming?: { url?: string } } | undefined)?.incoming?.url;
  if (raw) return raw;
  const u = new URL(c.req.url);
  return u.pathname + u.search;
}
/** 날 경로 조각 → 레포 상대 경로. 인코딩한 `/`·`\` 나 깨진 인코딩이면 null */
export function decodeRawPath(rest: string): string | null {
  if (!rest) return null;
  const out: string[] = [];
  for (const seg of rest.split("/")) {
    if (/%2f|%5c/i.test(seg)) return null;
    try {
      out.push(decodeURIComponent(seg));
    } catch {
      return null;
    }
  }
  return out.join("/");
}

/** 날 경로에 . · .. 조각(%2e 포함)이 있나 — machine 리스너에는 웹 리스너의 막기 미들웨어가 없다 */
export function keyViewDotted(rest: string): boolean {
  return rest.split("/").some((seg) => /^(\.|%2e){1,2}$/i.test(seg));
}

/** Range 머리 하나(여러 범위는 받지 않음 — 처음 것만이 아니라 전체로) */
export function parseRange(h: string | undefined, size: number): { start: number; end: number } | "bad" | null {
  if (!h) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(h.trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const n = Number(m[2]);
    if (n === 0) return "bad";
    return { start: Math.max(0, size - n), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size || end < start) return "bad";
  return { start, end };
}

/** Range 머리에서 크기를 몰라도 아는 만큼(첫 조각을 그 자리에서 받으려고). 끝에서 n 바이트는 크기를 먼저 알아야 해 한 바이트만 */
function askedRange(h: string | undefined): { start?: number; end?: number } {
  const m = /^bytes=(\d*)-(\d*)$/.exec(h?.trim() ?? "");
  if (!m || (!m[1] && !m[2])) return {};
  if (!m[1]) return { start: 0, end: 0 };
  const start = Number(m[1]);
  return m[2] && Number(m[2]) >= start ? { start, end: Number(m[2]) } : { start };
}
/** relay.rangeOutside(두 말) — 파일 끝을 넘은 자리 */
// i18n-ignore
const OUT_OF_RANGE = /범위|range/i;

type Opened = Extract<Awaited<ReturnType<FilesService["open"]>>, { ok: true }>["v"];
/** 조각 반복자 → 응답 몸(start 부터 length 바이트). 도중 실패면 끊는다(Content-Length 보다 짧게 끝나 브라우저가 실패로 안다) */
function bodyOf(o: Opened, length: number, log: (s: string) => void): ReadableStream<Uint8Array> {
  const it = o.chunks();
  let sent = 0;
  return new ReadableStream<Uint8Array>({
    async pull(ctl) {
      try {
        const r = await it.next();
        if (r.done) {
          // i18n-ignore — 스트림 내부 오류(로그)
          if (sent < length) ctl.error(new Error("크기가 맞지 않음"));
          else ctl.close();
          return;
        }
        const b = r.value.subarray(0, Math.max(0, length - sent));
        if (b.length) ctl.enqueue(new Uint8Array(b));
        sent += b.length;
        if (sent >= length) {
          ctl.close();
          void it.return(undefined);
        }
      } catch (e) {
        log(`파일 원본 보내기 끊음: ${e instanceof Error ? e.message : String(e)} (${sent}/${length}바이트)`);
        ctl.error(e);
      }
    },
    // 받는 쪽이 끊으면 남은 조각을 장비에 묻지 않는다
    cancel() {
      void it.return(undefined);
    },
  });
}

export interface FilesRouteDeps {
  files: FilesService;
  cfg: Pick<Config, "publicWebUrl" | "publicMachineUrl" | "machinePort" | "access">;
  identify: Identify;
  log: (s: string) => void;
}

/** 앱 출처(CSP 의 열쇠 주소·frame-ancestors·편집 칸의 부모 출처). Access 끔(시험)이면 요청 Host */
function appOrigin(c: Context, cfg: FilesRouteDeps["cfg"]): string {
  if (cfg.access.mode === "enforce") return cfg.publicWebUrl;
  const host = c.req.header("host") ?? "127.0.0.1";
  return `http://${host}`;
}

/** 열쇠 보기 출처(machine 리스너). 끔(시험)이면 웹 요청 Host 의 이름 + machine 포트 */
function keyOriginForIssue(c: Context, cfg: FilesRouteDeps["cfg"]): string {
  if (cfg.access.mode === "enforce") return cfg.publicMachineUrl;
  const host = (c.req.header("host") ?? "127.0.0.1").replace(/:\d+$/, "");
  return `http://${host}:${cfg.machinePort}`;
}

/** 열쇠 보기 요청이 들어온 출처(machine). 끔(시험)이면 요청 Host */
function keyOriginOfRequest(c: Context, cfg: FilesRouteDeps["cfg"]): string {
  if (cfg.access.mode === "enforce") return cfg.publicMachineUrl;
  return `http://${c.req.header("host") ?? "127.0.0.1"}`;
}

/** 열쇠를 모를 때(틀린 열쇠의 404·사전 요청) CORS 를 줄 화면 출처: 운영은 앱 주소 하나, 끔(시험)이면 루프백 http 만 */
function webOriginAllowed(origin: string | undefined, cfg: FilesRouteDeps["cfg"]): boolean {
  if (!origin) return false;
  if (cfg.access.mode === "enforce") return origin === cfg.publicWebUrl;
  return /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
}

const target = (c: Context) => {
  const host = HostName.safeParse(c.req.param("host"));
  const sessionId = c.req.param("sessionId") ?? "";
  return host.success && SESSION_ID_RE.test(sessionId) ? { host: host.data, sessionId } : null;
};

/** /api 아래 파일 탭 경로 */
export function filesRoutes(d: FilesRouteDeps): Hono {
  const app = new Hono();
  const { files } = d;
  const out = (c: Context, f: FilesFail) => {
    const s = failStatus(f);
    return c.json(s.body, s.status);
  };
  const P = "/cc/sessions/:host/:sessionId/files";

  app.get(P, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const r = await files.list(t.host, t.sessionId, c.req.query("dir") ?? "", c.req.query("fresh") === "1");
    return r.ok ? c.json(r.v) : out(c, r);
  });

  app.get(`${P}/find`, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const r = await files.find(t.host, t.sessionId, c.req.query("q") ?? "");
    return r.ok ? c.json(r.v) : out(c, r);
  });

  app.get(`${P}/file`, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const r = await files.file(t.host, t.sessionId, c.req.query("path") ?? "");
    if (!r.ok) return out(c, r);
    return c.json(r.v, 200, { "cache-control": r.secret ? "no-store" : "private, no-cache" });
  });

  app.get(`${P}/raw`, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const path = c.req.query("path") ?? "";
    const download = c.req.query("download") === "1";
    // 원본 길만 스크래치 절대 경로(O-50)를 받는다 — 바로 보기·열쇠 보기는 받지 않는다
    const base = { scratch: true, fromCwd: c.req.query("from") === "cwd" };
    const get = (o: { start?: number; end?: number }) => files.open(t.host, t.sessionId, path, { ...base, ...o });
    const rangeH = c.req.header("range");
    const want = askedRange(rangeH);
    let r = await get(want);
    if (!r.ok && r.fail === "forbidden" && (want.start ?? 0) > 0 && OUT_OF_RANGE.test(r.message)) return new Response(null, { status: 416, headers: { "content-range": "bytes */*" } });
    if (!r.ok) return out(c, r);
    const { size, mtime } = r.v;
    const etag = `"${size.toString(36)}-${Date.parse(mtime).toString(36)}"`;
    // 받아 둔 앞부분이 옛 파일의 것이면 처음부터 다시 준다
    const stale = c.req.header("if-range") !== undefined && c.req.header("if-range") !== etag;
    const range = stale ? null : parseRange(rangeH, size);
    if (r.v.secret) files.noteSecret(t.host, t.sessionId, path, download ? "download" : "raw");
    if (r.v.scratch) files.noteScratch(t.host, t.sessionId, path, download ? "download" : "raw");
    const headers: Record<string, string> = {
      "content-type": rawContentType(path),
      "x-content-type-options": "nosniff",
      "content-disposition": contentDisposition(path.slice(path.lastIndexOf("/") + 1), download),
      "cache-control": r.v.secret ? "no-store" : "private, no-cache",
      "accept-ranges": "bytes",
      etag,
      ...(r.v.at ? { "x-otto-path": encodeURIComponent(r.v.at) } : {}),
    };
    if (range === "bad") return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    if (!rangeH && c.req.header("if-none-match") === etag && !r.v.secret) return new Response(null, { status: 304, headers });
    const start = range?.start ?? 0;
    // 끝에서 n 바이트(bytes=-n)이거나 처음부터 다시 줄 때는 그 자리에서 다시 받는다
    if (start !== (want.start ?? 0) || (range ? range.end : size - 1) > (want.end ?? Infinity)) {
      r = await get(range ?? {});
      if (!r.ok) return out(c, r);
    }
    const length = range ? range.end - range.start + 1 : size;
    return new Response(bodyOf(r.v, length, d.log), {
      status: range ? 206 : 200,
      headers: { ...headers, "content-length": String(length), ...(range ? { "content-range": `bytes ${range.start}-${range.end}/${size}` } : {}) },
    });
  });

  // 바로 보기: 경로는 날 주소에서
  app.get(`${P}/view/*`, async (c) => {
    const t = target(c);
    const plain = (status: number, msg: string) => new Response(msg, { status, headers: { ...VIEW_COMMON_HEADERS, "content-type": "text/plain; charset=utf-8" } });
    if (!t) return plain(400, tr("coreApi.badAddress"));
    const raw = rawTarget(c).split("?")[0]!;
    const at = raw.indexOf("/files/view/");
    const path = at < 0 ? null : decodeRawPath(raw.slice(at + "/files/view/".length));
    if (!path) return plain(400, tr("coreApi.badPath"));
    const type = directViewType(path);
    if (!type) return plain(415, tr("coreApi.noPreviewType"));
    return serveView(c, { files, log: d.log }, t, path, type, {
      csp: directViewCsp(`${appOrigin(c, d.cfg)}/api/cc/sessions/${encodeURIComponent(t.host)}/${encodeURIComponent(t.sessionId)}/files/view/`),
      auto: false,
    });
  });

  app.post(`${P}/view-token`, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const who = await d.identify(c);
    if (!who) return c.json({ error: "unauthorized" }, 401);
    const s = files.sessionKnown(t.host, t.sessionId);
    if (!s) return c.json({ error: "session", message: tr("coreApi.sessionNotFound") }, 404);
    const g = files.tokens.issue(t.host, t.sessionId, who, appOrigin(c, d.cfg));
    // 열쇠 보기는 machine 리스너(다른 출처·Access 없음 — 칸의 하위 요청이 Access 쿠키에 기대지 않게)
    return c.json({ token: g.token, base: `${keyOriginForIssue(c, d.cfg)}/v/${g.token}/`, expiresAt: new Date(g.expiresAt).toISOString() });
  });

  app.get(`${P}/edit-map`, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const r = await files.editMap(t.host, t.sessionId, c.req.query("path") ?? "");
    return r.ok ? c.json(r.v, 200, { "cache-control": "no-store" }) : out(c, r);
  });

  app.post(`${P}/edit`, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const len = Number(c.req.header("content-length") ?? "0");
    if (len > EDIT_BODY_MAX) return c.json({ error: "too_large", message: tr("coreApi.editTooLarge") }, 413);
    const text = await c.req.text();
    if (Buffer.byteLength(text, "utf8") > EDIT_BODY_MAX) return c.json({ error: "too_large", message: tr("coreApi.editTooLarge") }, 413);
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // 아래에서 400
    }
    const b = EditBody.safeParse(json);
    if (!b.success) return c.json({ error: "bad_request", message: tr("coreApi.saveBadFormat") }, 400);
    const seen = new Set<number>();
    let total = 0;
    for (const e of b.data.edits) {
      if (seen.has(e.i)) return c.json({ error: "bad_request", message: tr("coreApi.dupChunk") }, 400);
      seen.add(e.i);
      total += e.old.length + e.text.length;
    }
    if (total > EDIT_TOTAL_MAX) return c.json({ error: "bad_request", message: tr("coreApi.editTotalTooLarge") }, 400);
    const r = await files.edit(t.host, t.sessionId, b.data.path, b.data.baseSha256, b.data.edits);
    return r.ok ? c.json(r.v) : out(c, r);
  });

  app.post(`${P}/resolve`, async (c) => {
    const t = target(c);
    if (!t) return c.json({ error: "bad_request" }, 400);
    const b = ResolveBody.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: "bad_request", message: tr("coreApi.pathListBad") }, 400);
    const r = await files.resolve(t.host, t.sessionId, b.data.paths);
    return r.ok ? c.json(r.v) : out(c, r);
  });
  return app;
}

/** 보기 응답(바로 보기·열쇠 보기 공통): Range(206·416), 20MB, 공통 머리 */
async function serveView(
  c: Context,
  d: { files: FilesService; log: (s: string) => void },
  t: { host: string; sessionId: string },
  path: string,
  type: string,
  o: { csp: string; auto: boolean; extra?: Record<string, string> },
): Promise<Response> {
  const headers = (more: Record<string, string> = {}) => ({ ...VIEW_COMMON_HEADERS, "content-security-policy": o.csp, ...(o.extra ?? {}), ...more });
  const plain = (status: number, msg: string, more: Record<string, string> = {}) => new Response(msg, { status, headers: headers({ "content-type": "text/plain; charset=utf-8", ...more }) });
  const rangeH = c.req.header("range");
  // 시작 자리를 알아야 첫 조각을 그 자리에서 받는다(끝에서 n 바이트는 크기를 먼저 알아야 해서 0 부터)
  const pre = rangeH ? /^bytes=(\d+)-/.exec(rangeH.trim()) : null;
  const start0 = pre ? Number(pre[1]) : 0;
  let r = await d.files.open(t.host, t.sessionId, path, { auto: o.auto, start: start0 });
  if (!r.ok && r.fail === "forbidden" && start0 > 0 && OUT_OF_RANGE.test(r.message)) return plain(416, tr("coreApi.badRange"), { "content-range": "bytes */*" });
  if (!r.ok) {
    const s = failStatus(r);
    return plain(s.status, String(s.body.message ?? tr("coreApi.cantOpen")));
  }
  if (r.v.secret && !o.auto) d.files.noteSecret(t.host, t.sessionId, path, "view");
  const size = r.v.size;
  const range = parseRange(rangeH, size);
  if (range === "bad") return plain(416, tr("coreApi.badRange"), { "content-range": `bytes */${size}` });
  if (range && range.start !== start0) {
    // 끝에서 n 바이트(bytes=-n): 그 자리에서 다시 받는다
    r = await d.files.open(t.host, t.sessionId, path, { auto: o.auto, start: range.start });
    if (!r.ok) {
      const s = failStatus(r);
      return plain(s.status, String(s.body.message ?? tr("coreApi.cantOpen")));
    }
  }
  if (!range) return new Response(bodyOf(r.v, size, d.log), { status: 200, headers: headers({ "content-type": type, "content-length": String(size), "accept-ranges": "bytes" }) });
  const length = range.end - range.start + 1;
  return new Response(bodyOf(r.v, length, d.log), {
    status: 206,
    headers: headers({ "content-type": type, "content-length": String(length), "content-range": `bytes ${range.start}-${range.end}/${size}`, "accept-ranges": "bytes" }),
  });
}

/** machine 리스너 맨 위 /v/<열쇠>/<경로> — 열쇠 보기(5.1~5.3)와 편집 모드(6.4). 열쇠만이 자격이다(Access 없음) */
export function keyViewRoutes(d: FilesRouteDeps): Hono {
  const app = new Hono();
  const parse = (c: Context) => {
    const raw = rawTarget(c);
    const q = raw.indexOf("?");
    const pathPart = q < 0 ? raw : raw.slice(0, q);
    const m = /^\/v\/([^/]+)\/(.*)$/.exec(pathPart);
    return m ? { token: m[1]!, rest: m[2]!, query: q < 0 ? "" : raw.slice(q + 1) } : null;
  };
  /** CORS: 칸 안 요청(Origin: null)과 열쇠를 받은 화면(미리 확인 Range 요청)에만 */
  const corsFor = (c: Context, webOrigin: string | null): Record<string, string> => {
    const o = c.req.header("origin");
    if (o === "null") return { "access-control-allow-origin": "null", vary: "origin" };
    if (o && (o === webOrigin || (webOrigin === null && webOriginAllowed(o, d.cfg)))) return { "access-control-allow-origin": o, vary: "origin" };
    return {};
  };
  const notFound = (c: Context) =>
    new Response(tr("coreApi.notFoundPlain"), { status: 404, headers: { ...VIEW_COMMON_HEADERS, ...corsFor(c, null), "content-type": "text/plain; charset=utf-8" } });
  // 화면의 미리 확인(Range: bytes=0-0)이 사전 요청을 낼 때(Range 를 안전 머리로 안 보는 브라우저)
  app.options("/v/*", (c) => {
    const p = parse(c);
    const grant = p ? d.files.tokens.use(p.token) : null;
    const cors = corsFor(c, grant?.webOrigin ?? null);
    if (!cors["access-control-allow-origin"]) return notFound(c);
    return new Response(null, { status: 204, headers: { ...cors, "access-control-allow-methods": "GET", "access-control-allow-headers": "range", "access-control-max-age": "600" } });
  });
  app.get("/v/*", async (c) => {
    const p = parse(c);
    if (!p) return notFound(c);
    const { token, query } = p;
    const grant = d.files.tokens.use(token);
    // 없거나 틀리거나 지난 열쇠는 모두 똑같이 404
    if (!grant) return notFound(c);
    const origin = keyOriginOfRequest(c, d.cfg);
    const base = `${origin}/v/${token}/`;
    const csp = keyViewCsp(base, grant.webOrigin);
    // 칸의 글꼴·module 스크립트는 Origin: null CORS 요청. CORP 는 붙이지 않는다(붙이면 불투명 출처 칸의 CSS·그림이 막힌다)
    const extra = corsFor(c, grant.webOrigin);
    const plain = (status: number, msg: string) =>
      new Response(msg, { status, headers: { ...VIEW_COMMON_HEADERS, "content-security-policy": csp, ...extra, "content-type": "text/plain; charset=utf-8" } });
    // machine 리스너에는 웹 리스너의 「. · .. 조각 400」 미들웨어가 없다 — 여기서 날 경로로 본다
    const path = keyViewDotted(p.rest) ? null : decodeRawPath(p.rest);
    if (!path) return plain(400, tr("coreApi.badPath"));
    if (isSecretFile(path)) return plain(403, tr("coreApi.secretFile"));
    const type = keyViewType(path);
    if (!type) return plain(415, tr("coreApi.typeNotOpen"));
    const t = { host: grant.host, sessionId: grant.sessionId };
    // 편집 모드: 질의가 정확히 otto-edit=1 이고 HTML 일 때만. 그 밖에는 보통 보기와 응답 바이트가 같다
    if (query === "otto-edit=1" && isHtmlPath(path)) {
      const r = await d.files.open(t.host, t.sessionId, path, { auto: true, max: EDIT_FILE_MAX });
      if (!r.ok) {
        const s = failStatus(r);
        return plain(s.status, String(s.body.message ?? tr("coreApi.cantOpen")));
      }
      const parts: Buffer[] = [];
      try {
        for await (const b of r.v.chunks()) parts.push(b);
      } catch {
        return plain(500, tr("coreApi.fileFetchFailed"));
      }
      const bytes = Buffer.concat(parts);
      const src = isUtf8Text(bytes);
      if (src === null) return plain(400, tr("coreApi.notUtf8"));
      const sha = createHash("sha256").update(bytes).digest("hex");
      const html = editModeHtml(src, htmlPieces(src), { nonce: randomBytes(9).toString("base64url"), sha256: sha, parentOrigin: grant.webOrigin });
      return new Response(html, { status: 200, headers: { ...VIEW_COMMON_HEADERS, "content-security-policy": csp, ...extra, "content-type": "text/html; charset=utf-8" } });
    }
    return serveView(c, { files: d.files, log: d.log }, t, path, type, { csp, auto: true, extra });
  });
  return app;
}
