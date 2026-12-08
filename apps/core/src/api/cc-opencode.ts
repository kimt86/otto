// opencode 로 이어 하기 API(2026-11-04, research/2026-11-04-opencode-이어하기/계획.md — web 리스너 /api/*, Access 뒤).
// 상태(OcState)를 읽고, opencode 모드를 켜고 끈다. 명령 보내기·멈추기는 원래 길(/cc/sessions/:host/:sessionId/prompt·interrupt)이
// 그 세션이 opencode 모드면 opencode 로 보낸다(api/cc.ts). 바뀌면 bus cc.opencode_updated {host, sessionId}.
import { Hono } from "hono";
import { z } from "zod";
import { HostName, SESSION_ID_RE } from "@otto/shared";
import type { OpencodeService } from "../cc/opencode.ts";

const OnBody = z.object({ on: z.boolean("on 이 필요합니다") });

export function ccOpencodeRoutes(deps: { opencode: Pick<OpencodeService, "state" | "setOn"> }): Hono {
  const { opencode } = deps;
  const app = new Hono();

  /** → OcState(읽기만 — 감사 로그 없음) */
  app.get("/cc/sessions/:host/:sessionId/opencode", async (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    return c.json(await opencode.state(host.data, sessionId));
  });

  /** {on} → OcState. 켜기는 옮기지 않는다(첫 명령 때). 쓸 수 없는 세션(다른 맥·기능 꺼짐)을 켜려 하면 409 {ok:false, message}. 감사 로그 cc.opencode.on/off */
  app.post("/cc/sessions/:host/:sessionId/opencode", async (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const body = OnBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_request", message: body.error.issues[0]?.message ?? "형식이 맞지 않습니다" }, 400);
    const r = await opencode.setOn(host.data, sessionId, body.data.on, "me");
    return r.ok ? c.json(r.state) : c.json({ ok: false, message: r.error }, 409);
  });

  return app;
}
