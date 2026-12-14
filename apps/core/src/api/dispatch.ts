// 「프로젝트에 시키기」 API(U42a) — projects/dispatch.ts DispatchService · projects/oneline.ts.
//   POST /projects/:id/dispatch   { text, dryRun?, choice?, account? }   id 는 프로젝트 id·이름·저장소 폴더 이름. 글 앞 '#이름' 은 떼고 본다.
//   POST /dispatch                { text: "#이름 …", dryRun?, choice?, account? }   입력칸 글 그대로(이름을 글에서 찾음)
//     → 200 DispatchResult { project, text, confident, score, via, reason, options[], route, dryRun, sent }
//     → 404 { error: "not_found", message, similar: [{id, name, archived}] }   없는 프로젝트(비슷한 이름 후보)
//     → 409 { error: "needs_choice", plan }   확신이 없는데 choice 없이 보내려 할 때
//   GET  /projects/:id/oneline    { projectId, summary: string[] | null, oneLine: string | null, from: "doc" | "otto" | null }
//     요약(CURRENT.md 「## 요약」)이 있으면 그것, 없으면 OTTO 한 줄(light 모델, 캐시).
//   GET  /projects/:id/brief          「지금 상황」(O-30) { projectId, sentences, from: otto|rule, at, refreshing, doc: {name,text,mtime}|null }
//     받아 둔 것을 바로(필요하면 뒤에서 다시 씀 — refreshing). POST /projects/:id/brief/refresh 는 다시 쓴 것을 기다려 준다.
// 이 API 로 보내는 것은 모두 사용자가 입력칸에서 직접 시킨 것(actor me — 승인 카드 없이 감사 로그만).
import { Hono, type Context } from "hono";
import { z } from "zod";
import { DISPATCH_TEXT_MAX } from "../projects/dispatch-rules.ts";
import type { BriefView } from "../projects/brief.ts";
import { DispatchError, type DispatchChoice, type DispatchService } from "../projects/dispatch.ts";
import { t } from "../i18n.ts";

const Choice = z.union([
  z.object({ target: z.literal("aside") }),
  z.object({ target: z.literal("session"), newSession: z.literal(true) }),
  z.object({ target: z.literal("session"), host: z.string().trim().min(1).max(100), sessionId: z.string().trim().min(1).max(100) }),
]);

const DispatchBody = z.object({
  text: z.string().trim().min(1, { error: () => t("coreApi.noTask") }).max(DISPATCH_TEXT_MAX),
  dryRun: z.boolean().optional(),
  choice: Choice.optional(),
  account: z.string().trim().min(1).max(200).nullable().optional(),
});

export interface OneLineView {
  projectId: string;
  summary: string[] | null;
  oneLine: string | null;
  from: "doc" | "otto" | null;
}

export interface BriefRouteView extends BriefView {
  projectId: string;
  /** 상태 문서 원문(웹 「CURRENT.md 원문」 접힘) */
  doc: { name: string; text: string; mtime: string | null } | null;
}

export interface DispatchRouteDeps {
  /** 「지금 상황」(없는 프로젝트면 null) */
  brief?: (key: string, force: boolean) => Promise<BriefRouteView | null>;
  dispatch: DispatchService;
  /** 프로젝트 요약·OTTO 한 줄(없는 프로젝트면 null) */
  oneLine: (key: string) => Promise<OneLineView | null>;
  /** 바깥 서비스 오류(TaskError·CcError 등) → 상태·글. 모르는 오류면 null(다시 던짐) */
  mapError?: (e: unknown) => { status: 400 | 404 | 409; message: string } | null;
}

export function dispatchRoutes(d: DispatchRouteDeps): Hono {
  const app = new Hono();

  const run = async (c: Context, key: string | null, raw: unknown): Promise<Response> => {
    const parsed = DispatchBody.safeParse(raw);
    if (!parsed.success) return c.json({ error: "bad_request", message: parsed.error.issues[0]?.message ?? t("coreApi.badFormat") }, 400);
    const b = parsed.data;
    let k = key;
    if (k === null) {
      const h = d.dispatch.splitHash(b.text);
      if (!h) return c.json({ error: "bad_request", message: t("coreApi.dispatchNeedHash") }, 400);
      k = h.name;
    }
    try {
      const r = await d.dispatch.dispatch(k, b.text, {
        actor: "me",
        ...(b.dryRun ? { dryRun: true } : {}),
        ...(b.choice ? { choice: b.choice as DispatchChoice } : {}),
        ...(b.account !== undefined ? { account: b.account } : {}),
      });
      return c.json(r);
    } catch (e) {
      if (e instanceof DispatchError) {
        return c.json({ error: e.code, message: e.message, ...(e.status === 404 ? { similar: e.similar } : {}), ...(e.plan ? { plan: e.plan } : {}) }, e.status);
      }
      const m = d.mapError?.(e);
      if (m) return c.json({ error: m.status === 404 ? "not_found" : m.status === 409 ? "conflict" : "bad_request", message: m.message }, m.status);
      throw e;
    }
  };

  app.post("/dispatch", async (c) => run(c, null, await c.req.json().catch(() => null)));
  app.post("/projects/:id/dispatch", async (c) => run(c, c.req.param("id"), await c.req.json().catch(() => null)));

  app.get("/projects/:id/brief", async (c) => {
    const v = d.brief ? await d.brief(c.req.param("id"), false) : null;
    return v ? c.json(v) : c.json({ error: "not_found" }, 404);
  });
  app.post("/projects/:id/brief/refresh", async (c) => {
    const v = d.brief ? await d.brief(c.req.param("id"), true) : null;
    return v ? c.json(v) : c.json({ error: "not_found" }, 404);
  });

  app.get("/projects/:id/oneline", async (c) => {
    const v = await d.oneLine(c.req.param("id"));
    return v ? c.json(v) : c.json({ error: "not_found" }, 404);
  });

  return app;
}
