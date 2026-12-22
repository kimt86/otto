// 탭·대화 안 문서 웹 길(O-77) — /api/tabs*, /api/docs*(웹 로그인 뒤). i18n-ignore-file — 오류 코드만(화면 글은 web)
// 문서 보기 응답만 HTML 이다. 자료실의 느슨한 CSP 를 쓰지 않는다(screen/doc-frame.ts DOC_CSP — 네트워크 전부 막음).
import { Hono, type Context } from "hono";
import { z } from "zod";
import { docFrame, DOC_HEADERS } from "../screen/doc-frame.ts";
import { DocError, DOC_ID_RE, type Doc, type DocStore } from "../screen/docs.ts";
import { HASH_MAX, TabError, TABS_MAX, type TabErrorCode, type TabStore } from "../screen/tabs.ts";

// 번호는 웹이 짓는다 — 누르자마자 그려 두고 나중에 보내도 같은 탭이다
const GoBody = z.object({ hash: z.string().max(HASH_MAX), title: z.string().max(400).default("") });
const OpenBody = GoBody.extend({ id: z.string().max(160), after: z.string().max(160).nullish() });
const OrderBody = z.object({ ids: z.array(z.string().max(160)).max(TABS_MAX * 2) });
const StateBody = z.object({ state: z.record(z.string().max(80), z.unknown()) });
const RestoreBody = z.object({ version: z.number().int().min(1), note: z.string().trim().max(120).default("") });

const TAB_STATUS: Record<TabErrorCode, 400 | 404 | 409> = { bad_target: 400, vault: 400, not_found: 404, full: 409 };

export function screenRoutes(d: { tabs: TabStore; docs: DocStore; changed: (id: string, why: string) => void }): Hono {
  const app = new Hono();
  const view = (doc: Doc) => ({ ...doc, versions: [...doc.versions].reverse() });

  app.get("/tabs", (c) => c.json({ tabs: d.tabs.list() }));

  const tabbed = (c: Context, run: () => void) => {
    try {
      run();
      return c.json({ tabs: d.tabs.list() });
    } catch (e) {
      if (e instanceof TabError) return c.json({ error: e.code }, TAB_STATUS[e.code]);
      throw e;
    }
  };

  app.post("/tabs", async (c) => {
    const b = OpenBody.safeParse(await c.req.json().catch(() => null));
    return b.success ? tabbed(c, () => d.tabs.open(b.data)) : c.json({ error: "bad_request" }, 400);
  });

  app.post("/tabs/order", async (c) => {
    const b = OrderBody.safeParse(await c.req.json().catch(() => null));
    return b.success ? tabbed(c, () => d.tabs.order(b.data.ids)) : c.json({ error: "bad_request" }, 400);
  });

  app.post("/tabs/:id/go", async (c) => {
    const b = GoBody.safeParse(await c.req.json().catch(() => null));
    return b.success ? tabbed(c, () => d.tabs.go(c.req.param("id"), b.data.hash, b.data.title)) : c.json({ error: "bad_request" }, 400);
  });

  app.delete("/tabs/:id", (c) => tabbed(c, () => d.tabs.close(c.req.param("id"))));

  app.get("/docs", (c) => c.json({ docs: d.docs.list(50).map(({ versions, ...x }) => ({ ...x, v: versions.at(-1)!.n })) }));

  // 모양이 틀린 id 는 400, 모양은 맞는데 없는 것만 404
  app.use("/docs/:id/*", async (c, next) => (DOC_ID_RE.test(c.req.param("id")) ? next() : c.json({ error: "bad_path" }, 400)));

  app.get("/docs/:id", (c) => {
    if (!DOC_ID_RE.test(c.req.param("id"))) return c.json({ error: "bad_path" }, 400);
    const doc = d.docs.get(c.req.param("id"));
    return doc ? c.json({ doc: view(doc) }) : c.json({ error: "not_found" }, 404);
  });

  /** 문서 띄우기: ?v= 판(없으면 마지막), ?daylight=night 어두운 테마 */
  app.get("/docs/:id/view", (c) => {
    const id = c.req.param("id");
    const v = c.req.query("v");
    if (v !== undefined && !/^\d{1,6}$/.test(v)) return c.json({ error: "bad_path" }, 400);
    const doc = d.docs.get(id);
    const html = doc ? d.docs.html(id, v === undefined ? undefined : Number(v)) : null;
    if (!doc || html === null) return c.json({ error: "not_found" }, 404);
    return c.body(docFrame({ html, state: d.docs.state(id), title: doc.title, daylight: c.req.query("daylight") === "night" ? "night" : "day" }), 200, { ...DOC_HEADERS });
  });

  const saving = async (run: () => Response | Promise<Response>, fallback: (code: DocError["code"]) => Response) => {
    try {
      return await run();
    } catch (e) {
      if (e instanceof DocError) return fallback(e.code);
      throw e;
    }
  };

  app.put("/docs/:id/state", async (c) => {
    const b = StateBody.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: "bad_request" }, 400);
    return saving(
      () => {
        d.docs.setState(c.req.param("id"), b.data.state);
        return c.json({ ok: true });
      },
      (code) => c.json({ error: code }, code === "not_found" ? 404 : 400),
    );
  });

  /** 옛 판으로 되돌리기 — 옛 판을 새 판으로 베낀다 */
  app.post("/docs/:id/restore", async (c) => {
    const b = RestoreBody.safeParse(await c.req.json().catch(() => null));
    if (!b.success) return c.json({ error: "bad_request" }, 400);
    return saving(
      () => {
        const doc = d.docs.restore(c.req.param("id"), b.data.version, b.data.note);
        d.changed(doc.id, "restore");
        return c.json({ doc: view(doc) });
      },
      (code) => c.json({ error: code }, 404),
    );
  });

  return app;
}
