// 주제 쪽 웹 길(O-72) — /api/pages*. 웹 찾기 「주제」 묶음·쪽 시트·기록 앱 칩이 쓴다(웹 로그인 뒤).
// i18n-ignore-file — API 오류 코드만(화면 글은 web)
import { Hono } from "hono";
import { z } from "zod";
import { MergeError } from "../pages/merge.ts";
import { metricsHistory } from "../pages/metrics.ts";
import type { PagesService } from "../pages/service.ts";
import { PAGE_KINDS, type PageKind } from "../pages/store.ts";

const EditBody = z.object({ body: z.string().max(20_000), summary: z.string().max(300).optional() });
const DecideBody = z.object({ accept: z.boolean() });
const UndoBody = z.object({ note: z.string().max(200).optional() });

export function pagesRoutes(svc: PagesService): Hono {
  const app = new Hono();

  /** ?q= 찾기, 없으면 목록(최근에 고친 것부터). kind 로 거르기 */
  app.get("/pages", (c) => {
    const q = (c.req.query("q") ?? "").trim();
    const kind = c.req.query("kind");
    if (q.length > 200) return c.json({ error: "bad_request" }, 400);
    if (q) return c.json({ pages: svc.search(q, 12) });
    const list = svc.pages.list((PAGE_KINDS as readonly string[]).includes(kind ?? "") ? { kind: kind as PageKind } : {});
    return c.json({
      pages: list.map((p) => ({ id: p.id, kind: p.kind, title: p.title, summary: p.summary, sourceCount: svc.pages.sourceCount(p.id), pendingCount: svc.pages.pending(p.id).length, updatedAt: p.rewrittenAt ?? p.updatedAt })),
      proposals: svc.proposals(),
    });
  });

  app.get("/pages/proposals", (c) => c.json({ proposals: svc.proposals() }));

  app.post("/pages/proposals/:id", async (c) => {
    const b = DecideBody.safeParse(await c.req.json().catch(() => ({})));
    if (!b.success) return c.json({ error: "bad_request" }, 400);
    const id = Number(c.req.param("id"));
    if (!svc.proposals().some((p) => p.id === id)) return c.json({ error: "not_found" }, 404);
    return c.json({ ok: true, pageId: svc.decide(id, b.data.accept) });
  });

  /** 품질 지표(O-74 — 코드가 셈) + 하루 사본 최근 30일 */
  app.get("/pages/metrics", (c) => c.json({ metrics: svc.metrics(), history: metricsHistory(svc.pages.db, 30).map((h) => ({ day: h.day, duplicates: h.data.duplicates.rate, wrongMerges: h.data.merges.wrongRate, unused: h.data.sources.unusedRate, accuracy: h.data.attach.accuracyProxy })) }));

  /** 최근 합치기(O-74) */
  app.get("/pages/merges", (c) => c.json({ merges: svc.merges(30) }));

  /** 합치기 되돌리기(O-74) — 되돌릴 수 없으면 409 + 까닭 코드 */
  app.post("/pages/merges/:id/undo", async (c) => {
    const id = Number(c.req.param("id"));
    const b = UndoBody.safeParse(await c.req.json().catch(() => ({})));
    if (!Number.isInteger(id) || !b.success) return c.json({ error: "bad_request" }, 400);
    try {
      return c.json({ ok: true, pageId: svc.undoMerge(id, b.data.note ?? "") });
    } catch (e) {
      if (e instanceof MergeError) return c.json({ error: e.code }, e.code === "not_found" ? 404 : 409);
      throw e;
    }
  });

  /** 기록 앱·줄에 붙은 쪽: ?app=ledger[&id=12] */
  app.get("/pages/for-record", (c) => {
    const a = c.req.query("app") ?? "";
    const id = c.req.query("id");
    if (!/^(ledger|workout|meal|travel|reading|diary|memo|custom:\d+)$/.test(a) || (id !== undefined && !/^\d+$/.test(id))) return c.json({ error: "bad_request" }, 400);
    return c.json({ pages: svc.forRecord(a, id === undefined ? undefined : Number(id)) });
  });

  app.get("/pages/:id", (c) => {
    const id = Number(c.req.param("id"));
    const v = Number.isInteger(id) ? svc.view(id) : null;
    return v ? c.json(v) : c.json({ error: "not_found" }, 404);
  });

  /** 사용자가 본문 고침 — user 이력, 새 줄은 사용자 줄(밤 다시 쓰기가 그대로 둔다) */
  app.put("/pages/:id", async (c) => {
    const b = EditBody.safeParse(await c.req.json().catch(() => ({})));
    if (!b.success) return c.json({ error: "bad_request" }, 400);
    const p = svc.edit(Number(c.req.param("id")), b.data.body, b.data.summary);
    return p ? c.json(svc.view(p.id)) : c.json({ error: "not_found" }, 404);
  });

  return app;
}
