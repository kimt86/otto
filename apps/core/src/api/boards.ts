// 대시보드·모아 보기 웹 길(O-81) — /api/boards*, /api/shelf*(웹 로그인 뒤). i18n-ignore-file — 오류 코드만
import { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { shelf } from "../boards/shelf.ts";
import { boardData } from "../boards/spec.ts";
import { BOARD_ID_RE, SHELF_ITEM_RE, specOf, type Board, type BoardStore, type ShelfOrder } from "../boards/store.ts";

const STATE_MAX = 16_000;
const KeepBody = z.object({ kept: z.boolean() });
const RestoreBody = z.object({ version: z.number().int().min(1), note: z.string().trim().max(120).default("") });
const OrderBody = z.object({ keys: z.array(z.string().max(60)).max(200).nullable() });
const OpenBody = z.object({ key: z.string().regex(SHELF_ITEM_RE) });

export interface BoardsDeps {
  db: DatabaseSync;
  store: BoardStore;
  order: ShelfOrder;
  today(): string;
  changed(id: string, why: string): void;
}

export function boardsRoutes(d: BoardsDeps): Hono {
  const app = new Hono();
  const head = (b: Board) => ({ id: b.id, title: b.title, updatedAt: b.updatedAt, kept: b.kept, v: b.versions.at(-1)!.n });
  const view = (b: Board) => {
    const today = d.today();
    const spec = specOf(b);
    return { board: { ...head(b), spec, state: b.state, versions: b.versions.map(({ spec: _s, ...v }) => v).reverse() }, data: boardData(d.db, spec, today), today };
  };

  app.get("/boards", (c) => c.json({ boards: d.store.list().slice(0, 200).map(head) }));
  app.use("/boards/:id/*", async (c, next) => (BOARD_ID_RE.test(c.req.param("id")) ? next() : c.json({ error: "bad_path" }, 400)));

  app.get("/boards/:id", (c) => {
    const b = d.store.get(c.req.param("id"));
    return b ? c.json(view(b)) : c.json({ error: "not_found" }, 404);
  });

  app.put("/boards/:id/state", async (c) => {
    const raw = await c.req.text();
    if (raw.length > STATE_MAX) return c.json({ error: "too_big" }, 400);
    let state: unknown;
    try {
      state = (JSON.parse(raw) as { state?: unknown }).state;
    } catch {
      return c.json({ error: "bad_request" }, 400);
    }
    return d.store.setState(c.req.param("id"), state) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  app.post("/boards/:id/keep", async (c) => {
    const p = KeepBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "bad_request" }, 400);
    const b = d.store.keep(c.req.param("id"), p.data.kept);
    if (!b) return c.json({ error: "not_found" }, 404);
    d.changed(b.id, "keep");
    return c.json({ board: head(b) });
  });

  app.post("/boards/:id/restore", async (c) => {
    const p = RestoreBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "bad_request" }, 400);
    const b = d.store.restore(c.req.param("id"), p.data.version, p.data.note);
    if (!b) return c.json({ error: "not_found" }, 404);
    d.changed(b.id, "restore");
    return c.json(view(b));
  });

  app.get("/shelf", (c) => c.json({ ...shelf(d, d.today()), today: d.today() }));

  /** keys: null 이면 자주 본 순서로 돌아간다 */
  app.post("/shelf/order", async (c) => {
    const p = OrderBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "bad_request" }, 400);
    d.order.set(p.data.keys);
    d.changed("", "order");
    return c.json({ ok: true });
  });

  app.post("/shelf/open", async (c) => {
    const p = OpenBody.safeParse(await c.req.json().catch(() => null));
    if (!p.success) return c.json({ error: "bad_request" }, 400);
    if (d.order.open(p.data.key)) d.changed("", "open");
    return c.json({ ok: true });
  });

  return app;
}
