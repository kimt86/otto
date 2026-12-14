// 자료실 API(2026-11-02 「시안 게시판」, 11-09 이름 「아티팩트」 — 주소는 그대로 /api/drafts): 목록·하나·파일. 읽기만(올리기는 같은 맥의 scripts/draft.mjs).
// 파일: 확장자로 정한 형식 · nosniff · 판은 바뀌지 않으니 오래 캐시(private) · Range(폰 영상 재생) ·
// HTML·SVG 는 CSP sandbox(불투명 출처 — OTTO 쿠키·API·저장소를 못 씀).
// 11-09 미리보기판(draft-previews.ts): 파일 주소에 ?p=thumb|view|poster|play 를 붙이면 미리보기 파일. 아직 없으면 thumb·view·play 는 원본을
// 짧은 캐시로(나중에 미리보기판으로 바뀌게), poster 는 404. 원본 주소(?p 없음)는 예전과 같다.
// OTTO(U40): 모양이 틀린 id·판·파일 이름(/·\\·NUL·점으로 시작 — 경로 탈출 시도)은 400 bad_path, 모양은 맞는데 없는 것만 404.
// 날 요청 줄의 . · .. 조각은 web 리스너 맨 앞(apps.ts hasDotSegment)이 먼저 400 으로 막는다. 읽는 곳은 DraftStore 폴더(data/drafts) 아래뿐.
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { DRAFT_FILE_RE, DRAFT_ID_RE, DRAFT_SANDBOX_CSP, SANDBOXED, type Draft, type DraftStore } from "../drafts.ts";
import { PREVIEW_KINDS, type DraftPreviews, type PreviewKind } from "../draft-previews.ts";
import { t } from "../i18n.ts";

const badPath = () => ({ error: "bad_path", message: t("coreApi.draftBadPath") }) as const;
/** 판 안 파일 이름으로 받을 수 있나: 경로 조각 없이(/·\\·NUL 없음), 점으로 시작하지 않음 */
export const draftNameOk = (name: string) => DRAFT_FILE_RE.test(name) && !name.startsWith(".");

export function draftRoutes(store: DraftStore, previews?: DraftPreviews): Hono {
  const app = new Hono();
  const withPreview = (d: Draft) =>
    previews ? { ...d, versions: d.versions.map((v) => ({ ...v, files: v.files.map((f) => ({ ...f, preview: previews.info(d.id, v.n, f) })) })) } : d;
  app.get("/drafts", (c) =>
    c.json({
      drafts: store.list().map((d) => {
        if (!previews || !d.cover) return d;
        const f = store.get(d.id)?.versions.find((v) => v.n === d.cover!.v)?.files.find((x) => x.name === d.cover!.name);
        return { ...d, cover: { ...d.cover, thumb: !!(f && previews.info(d.id, d.cover.v, f)?.thumb) } };
      }),
    }),
  );
  app.get("/drafts/:id", (c) => {
    if (!DRAFT_ID_RE.test(c.req.param("id"))) return c.json(badPath(), 400);
    const d = store.get(c.req.param("id"));
    return d ? c.json({ draft: withPreview(d) }) : c.json({ error: "not_found", message: t("coreApi.libraryItemNotFound") }, 404);
  });
  app.get("/drafts/:id/v/:n/:name", (c) => {
    const id = c.req.param("id");
    const n = Number(c.req.param("n"));
    const name = c.req.param("name");
    if (!DRAFT_ID_RE.test(id) || !/^\d{1,6}$/.test(c.req.param("n")) || !Number.isInteger(n) || n < 1 || !draftNameOk(name)) return c.json(badPath(), 400);
    const hit = store.file(id, n, name);
    if (!hit) return c.json({ error: "not_found", message: t("coreApi.fileNotFound") }, 404);
    const p = c.req.query("p");
    const kind = PREVIEW_KINDS.includes(p as PreviewKind) ? (p as PreviewKind) : null;
    const pv = kind && previews ? previews.file(id, n, name, kind) : null;
    if (kind === "poster" && !pv) return c.json({ error: "not_found", message: t("coreApi.posterNotYet") }, 404);
    const { size, type } = pv ?? hit.file;
    const filePath = pv?.path ?? hit.path;
    const headers: Record<string, string> = {
      "Content-Type": type,
      "X-Content-Type-Options": "nosniff",
      // 미리보기를 달라고 했는데 아직 없어 원본을 줄 땐 오래 캐시하지 않는다(다음엔 미리보기판이 가게)
      "Cache-Control": kind && !pv ? "private, max-age=60" : "private, max-age=31536000, immutable",
      "Accept-Ranges": "bytes",
      "Content-Disposition": `${c.req.query("download") === "1" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Referrer-Policy": "no-referrer",
    };
    if (SANDBOXED.has(type)) headers["Content-Security-Policy"] = DRAFT_SANDBOX_CSP;
    // Range: bytes=a-b / a- / -n (하나만)
    const m = /^bytes=(\d*)-(\d*)$/.exec(c.req.header("range") ?? "");
    let start = 0;
    let end = size - 1;
    let partial = false;
    if (m && (m[1] || m[2])) {
      if (m[1]) {
        start = Number(m[1]);
        end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      } else {
        start = Math.max(0, size - Number(m[2]));
      }
      if (start > end || start >= size) {
        return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      }
      partial = true;
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    headers["Content-Length"] = String(size === 0 ? 0 : end - start + 1);
    if (c.req.method === "HEAD" || size === 0) return new Response(null, { status: partial ? 206 : 200, headers });
    const body = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream<Uint8Array>;
    return new Response(body, { status: partial ? 206 : 200, headers });
  });
  return app;
}
