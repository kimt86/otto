// 기록 API(U22) — web 리스너 /api/records 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 모두 감사 로그(actor me).
//   GET    /records/apps                    레지스트리(앱 이름·아이콘·칸 정의)
//   GET    /records/gaps?date=              그날 「기록 빈 곳」(daily 앱 중 기록 없는 것)
//   GET    /records/ledger/summary?month=   가계부 한 달 합계(지출은 expense 만)
//   POST   /records/lines                   한 줄 남기기 {text, via, parsed?, status?}
//   GET    /records/lines                   최근 한 줄
//   GET    /records/lines/:id               한 줄 + 그 줄로 만든 기록(앱마다)
//   POST   /records/line · /records/line/:id/undo   한 줄 갈라 넣기·되돌리기(U28 — api/record-lines.ts, first 로 받아 맨 앞에)
//   GET    /records/:app?from&to&line&limit&offset   목록(날짜 범위·한 줄로 고르기)
//   GET    /records/:app/:id
//   POST   /records/:app                    만들기 {fields, extId?, sourceLineId?} 또는 칸을 바로 담은 몸
//   PUT    /records/:app/ext/:extId         ext_id 로 넣거나 고치기 {fields}
//   PATCH  /records/:app/:id                고치기(준 칸만)
//   DELETE /records/:app/:id
import { Hono, type Context } from "hono";
import type { RecordRegistry } from "../records/registry.ts";
import { RecordError, type LineStatus, type LineVia, type RecordStore } from "../records/store.ts";
import { t } from "../i18n.ts";

function fail(c: Context, e: unknown) {
  if (e instanceof RecordError) {
    const status = e.code === "invalid" ? 400 : 404;
    return c.json({ error: e.code, message: e.message, problems: e.problems }, status);
  }
  throw e;
}

const intParam = (s: string | undefined): number | undefined => {
  if (s === undefined || s === "") return undefined;
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : NaN;
};

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** 몸 → {fields, extId, sourceLineId}. {fields:{…}} 꼴과 칸을 바로 담은 꼴 둘 다 받는다 */
function splitBody(b: Record<string, unknown>): { fields: Record<string, unknown>; extId?: unknown; sourceLineId?: unknown } {
  const { fields, extId, sourceLineId, ...rest } = b;
  return { fields: isObj(fields) ? fields : rest, extId, sourceLineId };
}

export function recordRoutes(store: RecordStore, registry: RecordRegistry, first?: Hono): Hono {
  const app = new Hono();
  // 앱 이름 경로(/records/:app)에 잡히면 안 되는 경로(U28 /records/line*)를 먼저
  if (first) app.route("/", first);

  app.get("/records/apps", (c) => c.json({ apps: registry.list() }));

  app.get("/records/gaps", (c) => {
    try {
      return c.json({ date: c.req.query("date"), gaps: store.gaps(c.req.query("date") ?? "") });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/records/ledger/summary", (c) => {
    try {
      return c.json(store.ledgerMonth(c.req.query("month") ?? "", c.req.query("currency") || "KRW"));
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/records/lines", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b) || typeof b.text !== "string") return c.json({ error: "invalid", message: t("coreApi.needFieldYo", { field: "text" }) }, 400);
    try {
      const line = store.addLine({
        text: b.text,
        via: (b.via ?? "text") as LineVia,
        ...(b.parsed === undefined ? {} : { parsed: b.parsed }),
        ...(typeof b.status === "string" ? { status: b.status as LineStatus } : {}),
      });
      return c.json({ line }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/records/lines", (c) => c.json({ lines: store.listLines(Number(c.req.query("limit") ?? 50) || 50) }));

  app.get("/records/lines/:id", (c) => {
    const id = intParam(c.req.param("id"));
    const line = id ? store.getLine(id) : undefined;
    if (!line) return c.json({ error: "not_found" }, 404);
    return c.json({ line, records: store.recordsByLine(line.id) });
  });

  app.get("/records/:app", (c) => {
    try {
      const line = intParam(c.req.query("line"));
      if (Number.isNaN(line)) return c.json({ error: "invalid", message: t("coreApi.lineIsLineNo") }, 400);
      const q = c.req.query();
      const records = store.list(c.req.param("app"), {
        ...(q.from ? { from: q.from } : {}),
        ...(q.to ? { to: q.to } : {}),
        ...(line ? { sourceLineId: line } : {}),
        ...(q.limit ? { limit: Number(q.limit) || 500 } : {}),
        ...(q.offset ? { offset: Number(q.offset) || 0 } : {}),
      });
      return c.json({ records });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/records/:app/:id", (c) => {
    try {
      const id = intParam(c.req.param("id"));
      const r = id ? store.get(c.req.param("app"), id) : undefined;
      return r ? c.json({ record: r }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/records/:app", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const { fields, extId, sourceLineId } = splitBody(b);
      return c.json({ record: store.create(c.req.param("app"), fields, { actor: "me", extId, sourceLineId }) }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.put("/records/:app/ext/:extId", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const { fields, sourceLineId } = splitBody(b);
      const r = store.upsertByExtId(c.req.param("app"), c.req.param("extId"), fields, { actor: "me", sourceLineId });
      return c.json(r, r.created ? 201 : 200);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.patch("/records/:app/:id", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b)) return c.json({ error: "invalid", message: t("coreApi.needJsonBody") }, 400);
    try {
      const id = intParam(c.req.param("id"));
      const r = id ? store.update(c.req.param("app"), id, splitBody(b).fields, { actor: "me" }) : (store.app(c.req.param("app")), undefined);
      return r ? c.json({ record: r }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.delete("/records/:app/:id", (c) => {
    try {
      const id = intParam(c.req.param("id"));
      const ok = id ? store.delete(c.req.param("app"), id, { actor: "me" }) : (store.app(c.req.param("app")), false);
      return ok ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
    } catch (e) {
      return fail(c, e);
    }
  });

  return app;
}
