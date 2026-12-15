// 공유 입구(O-60). machine POST /ingest/share — Authorization: Bearer <iPhone 알림 입구 토큰>(같은 폰·같은 단축어 앱이라 토큰 하나).
// 몸: JSON { url?, text?, title? } · 양식(multipart — 같은 칸 + 파일 칸 몇 개든) · 파일 바이트 그대로(단축어 본문 「파일」). 답은 바로 { threadId, started } — OTTO 답은 뒤에서 만들어 푸시로 알린다.
import { Hono } from "hono";
import type { NotifyToken } from "../phone-notify/store.ts";
import { MAX_SHARE_BYTES, readSharedFiles, type SharedFile } from "./files.ts";
import { MAX_SHARE_TEXT, parseShare, SHARE_PATH, ShareInputError, type ShareService } from "./service.ts";

export const VIDEO_SHARE_PATH = "/ingest/video";

/** 영상 글 서비스 중 공유가 쓰는 것(videos/service.ts VideoBlog.requestUrl) */
export interface VideoRequester {
  requestUrl(text: string, mode?: "auto", actor?: string): { ok: true; job: { title: string } } | { ok: false; error: "bad_url" | "has_post" | "busy"; job?: { title: string } };
}

type ShareBody = { body: Record<string, unknown>; files: SharedFile[] } | { error: string; status: 400 | 413 };

const TYPE_EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic", "image/gif": "gif", "image/webp": "webp", "application/pdf": "pdf", "text/plain": "txt" };

// i18n-ignore-start — 기계 입구 답
async function readBody(req: Request): Promise<ShareBody> {
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();
  if (Number(req.headers.get("content-length") ?? 0) > MAX_SHARE_BYTES) return { error: "100MB 를 넘음", status: 413 };
  if (ct.startsWith("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    if (!form) return { error: "양식을 읽을 수 없음", status: 400 };
    const body: Record<string, unknown> = {};
    const files: SharedFile[] = [];
    let total = 0;
    for (const [k, v] of form.entries()) {
      if (typeof v === "string") body[k] = v;
      else {
        total += v.size;
        if (total > MAX_SHARE_BYTES) return { error: "100MB 를 넘음", status: 413 };
        files.push({ name: v.name, bytes: Buffer.from(await v.arrayBuffer()) });
      }
    }
    return linkFile(body, files);
  }
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length > MAX_SHARE_BYTES) return { error: "100MB 를 넘음", status: 413 };
  if (bytes.length <= MAX_SHARE_TEXT * 4) {
    try {
      const j = JSON.parse(bytes.toString("utf8")) as unknown;
      if (j && typeof j === "object" && !Array.isArray(j)) return { body: j as Record<string, unknown>, files: [] };
    } catch {
      /* JSON 이 아니면 파일 바이트로 */
    }
  }
  if (!bytes.length || ct.startsWith("application/json") || ct.startsWith("application/x-www-form-urlencoded")) return { error: `JSON 아님(${bytes.length}바이트)`, status: 400 };
  const ext = TYPE_EXT[ct.split(";")[0]!.trim()];
  return linkFile({}, [{ name: `shared${ext ? `.${ext}` : ""}`, bytes }]);
}
// i18n-ignore-end

/**
 * 단축어 하나로 다 받으려고 text 칸과 file 칸에 같은 「단축어 입력」을 넣는다. 그래서 링크를 공유하면 file 칸에 같은 주소나 그 쪽 HTML 이 딸려 올 수 있다:
 * 링크가 있으면 글·HTML 꼴 파일은 버리고, 파일 칸에 주소만 있으면 링크로 본다.
 */
function linkFile(body: Record<string, unknown>, files: SharedFile[]): ShareBody {
  const only = files.length === 1 && files[0]!.bytes.length < 4000 ? files[0]!.bytes.toString("utf8").trim() : "";
  if (!body.url && !body.text && /^https?:\/\/\S+$/i.test(only)) return { body: { ...body, url: only }, files: [] };
  const link = /https?:\/\/\S+/i.test(`${String(body.url ?? "")} ${String(body.text ?? "")}`);
  const echo = (f: SharedFile) => {
    const t = f.bytes.subarray(0, 2000).toString("utf8").trimStart();
    return !f.bytes.length || /^(<!doctype html|<html|https?:\/\/\S+\s*$)/i.test(t) || String(body.text ?? "").trim() === f.bytes.toString("utf8").trim();
  };
  return { body, files: link || files.length === 1 ? files.filter((f) => !(echo(f) && (link || !!body.text))) : files };
}

export function shareIngestRoutes(svc: ShareService, token: NotifyToken, log: (m: string) => void = () => {}, videos: () => VideoRequester | null = () => null): Hono {
  const app = new Hono();
  /** 「OTTO 영상 → 글」 공유(O-61): 링크를 바로 영상 → 글 차례에. 글이 다 되면 영상 글 쪽이 푸시한다 */
  app.post(VIDEO_SHARE_PATH, async (c) => {
    if (!token.check(c.req.header("authorization"))) {
      log("[otto-core] 영상 공유 입구 401");
      return c.json({ error: "unauthorized" }, 401);
    }
    let url: string | null;
    const got = await readBody(c.req.raw);
    try {
      url = "error" in got ? null : parseShare(got.body).url;
    } catch (e) {
      if (!(e instanceof ShareInputError)) throw e;
      url = null;
    }
    if (!url) return c.json({ error: "invalid", message: "영상 링크가 없다" }, 400); // i18n-ignore — 기계 입구 답
    const vb = videos();
    if (!vb) return c.json({ error: "unavailable", message: "영상 글이 꺼져 있다" }, 503); // i18n-ignore
    const r = vb.requestUrl(url, "auto", "phone");
    log(`[otto-core] 영상 공유 받음 → ${r.ok ? "차례에 넣음" : r.error}`);
    if (r.ok) return c.json({ ok: true, title: r.job.title }, 202);
    return c.json({ ok: false, error: r.error }, r.error === "bad_url" ? 400 : 409);
  });
  app.post(SHARE_PATH, async (c) => {
    if (!token.check(c.req.header("authorization"))) {
      log("[otto-core] 공유 입구 401");
      return c.json({ error: "unauthorized" }, 401);
    }
    const got = await readBody(c.req.raw);
    if ("error" in got) {
      log(`[otto-core] 공유 입구 ${got.status} — ${got.error}`);
      return c.json({ error: got.status === 413 ? "too_large" : "invalid", message: got.error }, got.status);
    }
    const files = got.files.length ? await readSharedFiles(got.files) : undefined;
    const hasLink = !!(got.body.url || got.body.text);
    if (files && !files.attachments.length && !files.media.length && !hasLink) {
      log(`[otto-core] 공유 입구 415 — 파일 ${files.skipped.length}개 모두 읽을 수 없음`);
      return c.json({ error: "unsupported", message: `읽을 수 없는 파일: ${files.skipped.join(", ")}` }, 415); // i18n-ignore — 기계 입구 답
    }
    try {
      const r = await svc.share(got.body, files);
      log(`[otto-core] 공유 받음 → 대화 ${r.threadId}${files ? ` · 파일 ${files.attachments.length}개·영상/소리 ${files.media.length}개${files.skipped.length ? `(못 읽음 ${files.skipped.length})` : ""}` : ""}${r.started ? "" : "(OTTO 꺼짐 — 답 없음)"}`);
      return c.json({ ...r, ...(files ? { files: files.attachments.length, media: files.media.length, skipped: files.skipped } : {}) }, 201);
    } catch (e) {
      if (e instanceof ShareInputError) {
        log(`[otto-core] 공유 입구 400 — ${e.message}`);
        return c.json({ error: "invalid", message: e.message }, 400);
      }
      throw e;
    }
  });
  return app;
}
