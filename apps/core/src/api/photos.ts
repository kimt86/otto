// 사진 API(U24) — web 리스너 /api/photos 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 감사 로그(actor me).
//   GET    /photos?recordKind&recordId&limit&offset   목록(메타)
//   POST   /photos                       올리기: multipart(file + takenAt·caption·recordKind·recordId·extId·width·height 칸)
//                                        또는 사진 바이트를 바로 담은 몸(칸은 쿼리로). 새로 쓰면 201, 같은 사진이 있으면 200 {created:false}
//   GET    /photos/:id                   메타
//   GET    /photos/:id/file              파일 바이트
//   GET    /photos/file/:y/:m/:name      파일 바이트(상대 경로로 — YYYY/MM/<sha256>.<ext> 모양만)
//   PATCH  /photos/:id                   {caption, takenAt, width, height, recordKind, recordId} — recordKind·recordId 를 null 로 주면 떼기
//   DELETE /photos/:id                   줄과 파일
// 경로 탈출 막기: 위 모양 밖의 /photos/* 는 모두 400(인코딩된 ../ 나 %2F 를 담은 조각 포함), 파일 읽기는 PhotoStore.resolveFile 한 곳만.
// (주소에 그대로 쓴 /api/photos/../../etc 는 URL 해석이 라우팅 전에 /etc 로 접어 이 경로까지 오지 않는다 — 사진 폴더 밖을 내주지 않는 것은 같다)
import { Hono, type Context } from "hono";
import { PhotoError, type PhotoStore } from "../photos/store.ts";
import { t } from "../i18n.ts";

const STATUS: Record<PhotoError["code"], 400 | 404 | 413 | 415> = { invalid: 400, bad_path: 400, not_found: 404, too_large: 413, unsupported: 415 };

function fail(c: Context, e: unknown) {
  if (e instanceof PhotoError) return c.json({ error: e.code, message: e.message }, STATUS[e.code]);
  throw e;
}

const ID_RE = /^[1-9]\d{0,15}$/;
const badPath = (c: Context) => c.json({ error: "bad_path", message: t("coreApi.notPhotoPath") }, 400);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** multipart 칸 값 → 글자(파일이면 undefined) */
const field = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

export function photoRoutes(photos: PhotoStore): Hono {
  const app = new Hono();

  const sendFile = (c: Context, rel: string) => {
    try {
      const f = photos.readFile(rel);
      return c.body(new Uint8Array(f.bytes), 200, { "content-type": f.mime, "cache-control": "private, max-age=31536000, immutable", "x-content-type-options": "nosniff" });
    } catch (e) {
      return fail(c, e);
    }
  };

  app.get("/photos", (c) => {
    const q = c.req.query();
    const recordId = q.recordId ? Number(q.recordId) : undefined;
    if (recordId !== undefined && !(Number.isInteger(recordId) && recordId > 0)) return c.json({ error: "invalid", message: t("coreApi.recordIdIsLineNo") }, 400);
    return c.json({
      photos: photos.list({
        ...(q.recordKind ? { recordKind: q.recordKind } : {}),
        ...(recordId !== undefined ? { recordId } : {}),
        ...(q.limit ? { limit: Number(q.limit) || 200 } : {}),
        ...(q.offset ? { offset: Number(q.offset) || 0 } : {}),
      }),
    });
  });

  app.post("/photos", async (c) => {
    const ct = c.req.header("content-type") ?? "";
    const len = Number(c.req.header("content-length") ?? 0);
    if (len > 60 * 1024 * 1024) return c.json({ error: "too_large", message: t("coreApi.tooLarge") }, 413);
    let bytes: Uint8Array;
    let meta: Record<string, unknown>;
    if (ct.startsWith("multipart/form-data")) {
      const body = await c.req.parseBody().catch(() => null);
      if (!body) return c.json({ error: "invalid", message: t("coreApi.multipartUnreadable") }, 400);
      const file = body.file;
      if (!(file instanceof File)) return c.json({ error: "invalid", message: t("coreApi.needFileField") }, 400);
      bytes = new Uint8Array(await file.arrayBuffer());
      meta = Object.fromEntries(Object.entries(body).filter(([k]) => k !== "file").map(([k, v]) => [k, field(v)]));
    } else {
      bytes = new Uint8Array(await c.req.arrayBuffer());
      meta = c.req.query();
    }
    try {
      const { extId, sourceLineId, takenAt, caption, recordKind, recordId, width, height } = meta;
      const r = photos.add({ bytes, takenAt, caption, recordKind, recordId, width, height }, { actor: "me", extId, sourceLineId });
      return c.json(r, r.created ? 201 : 200);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/photos/file/:y/:m/:name", (c) => sendFile(c, `${c.req.param("y")}/${c.req.param("m")}/${c.req.param("name")}`));

  app.get("/photos/:id", (c) => {
    const s = c.req.param("id");
    if (!ID_RE.test(s)) return badPath(c);
    const p = photos.get(Number(s));
    return p ? c.json({ photo: p }) : c.json({ error: "not_found" }, 404);
  });

  app.get("/photos/:id/file", (c) => {
    const s = c.req.param("id");
    if (!ID_RE.test(s)) return badPath(c);
    const p = photos.get(Number(s));
    return p ? sendFile(c, p.path) : c.json({ error: "not_found" }, 404);
  });

  app.patch("/photos/:id", async (c) => {
    const s = c.req.param("id");
    if (!ID_RE.test(s)) return badPath(c);
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const p = photos.update(Number(s), b, { actor: "me" });
      return p ? c.json({ photo: p }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.delete("/photos/:id", (c) => {
    const s = c.req.param("id");
    if (!ID_RE.test(s)) return badPath(c);
    return photos.delete(Number(s), { actor: "me" }) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  // 위 모양 밖은 모두 경로 오류(/photos/a/b/c/d, /photos/..%2F..%2Fetc 등)
  app.all("/photos/*", (c) => badPath(c));

  return app;
}
