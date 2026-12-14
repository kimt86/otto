// 한 줄 갈라 넣기 API(U28) — web 리스너 /api/records/line 아래(Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이, 쓰기는 모두 감사 로그(actor me).
//   POST /records/line            {text, via?: text|voice|command, force?: true} → 201 {line, made, notice, records} / 못 읽으면 422 {error:"unparsed", line, notice}
//                                 묻는 말 꼴(@otto/shared/ask isQuestion)이면 force 없이는 아무것도 만들지 않고 422 {error:"question", line:null, notice}(J5-1 다듬기 — 화면 규칙이 어긋나도 기록이 새지 않는 둘째 겹)
//   POST /records/line/:id/undo   그 줄로 만든 기록 모두 지우기 → {line, deleted, notice}(없는 줄 404, applied 가 아니면 409)
// 기록 모듈의 /records/:app 보다 먼저 붙어야 해서 records 모듈이 이 경로를 맨 앞에 붙인다(modules/records.ts) — 레지스트리 RESERVED 에 "line".
import { isQuestion } from "@otto/shared/ask";
import { Hono, type Context } from "hono";
import { LineError, type LineService } from "../records/line.ts";
import { LINE_VIAS, RecordError, type LineVia, type RecordStore } from "../records/store.ts";
import { t } from "../i18n.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(c: Context, e: unknown) {
  if (e instanceof RecordError) return c.json({ error: e.code, message: e.message, problems: e.problems }, e.code === "invalid" ? 400 : 404);
  if (e instanceof LineError) return c.json({ error: e.code, message: e.message }, e.code === "not_found" ? 404 : 409);
  throw e;
}

export function recordLineRoutes(lines: LineService, records: RecordStore): Hono {
  const app = new Hono();

  app.post("/records/line", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b) || typeof b.text !== "string") return c.json({ error: "invalid", message: t("coreApi.needFieldYo", { field: "text" }) }, 400);
    const via = (b.via ?? "text") as LineVia;
    if (!LINE_VIAS.includes(via)) return c.json({ error: "invalid", message: t("coreApi.fieldIsNeun", { field: "via", values: LINE_VIAS.join("·") }) }, 400);
    // 묻는 말은 기록이 아니다 — 사람이 「적기」를 직접 골랐을 때만 화면이 force 를 보낸다
    if (b.force !== true && isQuestion(b.text)) return c.json({ error: "question", line: null, notice: t("coreApi.questionNotRecorded") }, 422);
    try {
      const r = await lines.submit(b.text, { via, actor: "me" });
      if (r.line.status !== "applied") return c.json({ error: "unparsed", line: r.line, notice: r.notice }, 422);
      return c.json({ ...r, records: records.recordsByLine(r.line.id) }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/records/line/:id/undo", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "not_found" }, 404);
    try {
      return c.json(lines.undo(id, "me"));
    } catch (e) {
      return fail(c, e);
    }
  });

  return app;
}
