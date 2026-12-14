// 「오토야」 말 명령 API(U29) — web 리스너 /api 아래(Access 뒤). 받는 화면(들은 것 결과 줄·대화 시트·서비스 워커 되돌리기)은 U44.
//   POST /commands               {text, via?: input|glass|phone, wake?} → 처리 결과 {status, notice, run?, text?}
//                                 wake 를 안 주면 글이 「오토야」로 시작하는지(hint-command commandLike().startsWithWake)로 정한다.
//                                 규칙으로 못 읽으면 200 {status:"unknown"} — 화면은 그 글을 대화 시트로 보낸다(그 턴도 wake 면 쓰기 바로 실행).
//   GET  /commands?limit=        최근 명령(새 것 먼저)
//   POST /commands/undo-last     가장 최근 done 하나 되돌리기(「오토야 취소」와 같음) — 없으면 404 nothing
//   POST /commands/:id/undo      그 명령 되돌리기(알림의 「되돌리기」 동작) — 없으면 404, done 이 아니거나 되돌릴 수 없으면 409
import { Hono, type Context } from "hono";
import { COMMAND_VIAS, CommandError, type CommandService, type CommandVia } from "../command/service.ts";
import { commandLike } from "../g2/hint-command.ts";
import { t } from "../i18n.ts";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function fail(c: Context, e: unknown) {
  if (e instanceof CommandError) return c.json({ error: e.code, message: e.message }, e.code === "not_found" ? 404 : e.code === "conflict" ? 409 : 400);
  throw e;
}

export function commandRoutes(commands: CommandService): Hono {
  const app = new Hono();

  app.post("/commands", async (c) => {
    const b = await c.req.json().catch(() => null);
    if (!isObj(b) || typeof b.text !== "string" || !b.text.trim() || b.text.length > 2000) return c.json({ error: "bad_request", message: t("coreApi.needFieldYo", { field: "text" }) }, 400);
    const via = (b.via ?? "input") as CommandVia;
    if (!COMMAND_VIAS.includes(via)) return c.json({ error: "bad_request", message: t("coreApi.fieldIsNeun", { field: "via", values: COMMAND_VIAS.join("·") }) }, 400);
    const wake = typeof b.wake === "boolean" ? b.wake : !!commandLike(b.text)?.startsWithWake;
    try {
      return c.json(await commands.handle({ text: b.text, via, wake }));
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/commands", (c) => {
    const n = Number(c.req.query("limit") ?? 50);
    return c.json({ runs: commands.list(Number.isFinite(n) ? n : 50) });
  });

  app.post("/commands/undo-last", async (c) => {
    try {
      const r = await commands.undoLast("me");
      return r.status === "nothing" ? c.json({ error: "nothing", message: r.notice }, 404) : c.json(r);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/commands/:id/undo", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "not_found" }, 404);
    try {
      return c.json(await commands.undo(id, "me"));
    } catch (e) {
      return fail(c, e);
    }
  });

  return app;
}
