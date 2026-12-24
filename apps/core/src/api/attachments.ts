// 본문 첨부 파일(O-113) — 나날로그 일기·여행에 걸려 있던 동영상·녹음·PDF. web 리스너 /api/attachments 아래(Access 뒤), 읽기만.
//   GET /attachments/<sha256>.<ext>   Range 를 받는다 — Safari 는 206 이 아니면 동영상을 틀지 않는다
// 파일은 <dataDir>/attachments 한 층에만 있고 이름 모양(64자 16진수 + 정한 확장자)으로만 찾는다 — 경로 조각이 들어올 자리가 없다.
// 수백 MB 짜리가 있어 메모리에 통째로 올리지 않고 흘려 보낸다.
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { Hono } from "hono";

/** .mov 도 video/mp4 로 — 크롬은 video/quicktime 이면 풀 수 있는 파일도 틀지 않는다 */
const MIME: Record<string, string> = { mov: "video/mp4", mp4: "video/mp4", m4a: "audio/mp4", pdf: "application/pdf" };
const NAME_RE = /^[0-9a-f]{64}\.(mov|mp4|m4a|pdf)$/;

/** Range 머리 → [처음, 끝]. 없거나 못 읽는 꼴·여러 구간이면 null(전체), 범위 밖이면 "bad" */
export function parseRange(header: string | undefined, size: number): [number, number] | "bad" | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header?.trim() ?? "");
  if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from >= size || from > to ? "bad" : [from, to];
}

export function attachmentRoutes(dataDir: string): Hono {
  const app = new Hono();
  const root = path.resolve(dataDir, "attachments");
  app.get("/attachments/:name", async (c) => {
    const name = c.req.param("name");
    if (!NAME_RE.test(name)) return c.json({ error: "bad_path" }, 400);
    const file = path.join(root, name);
    const st = await lstat(file).catch(() => null);
    if (!st?.isFile()) return c.json({ error: "not_found" }, 404);
    const headers: Record<string, string> = {
      "content-type": MIME[name.slice(65)]!,
      "accept-ranges": "bytes",
      "cache-control": "private, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    };
    const range = parseRange(c.req.header("range"), st.size);
    if (range === "bad") return c.body(null, 416, { ...headers, "content-range": `bytes */${st.size}` });
    const [start, end] = range ?? [0, st.size - 1];
    headers["content-length"] = String(end - start + 1);
    if (range) headers["content-range"] = `bytes ${start}-${end}/${st.size}`;
    if (c.req.method === "HEAD") return c.body(null, range ? 206 : 200, headers);
    return c.body(Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream, range ? 206 : 200, headers);
  });
  return app;
}
