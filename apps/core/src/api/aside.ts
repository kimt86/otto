// 맡긴 일 API(U34 — 모모 api/tasks.ts 를 옮겨 이름을 aside.ts 로. 모모 첫 판 2026-12-03 — tasks/service.ts, web 리스너 /api/*, Access 뒤). 사용자가 앱에서 누르는 것만 받는다(승인 카드 없음, 감사 로그는 서비스가).
// 경로는 /api/aside/*(모모에서 /api/tasks 는 Google 할 일이 썼다 — OTTO 할 일은 /api/todos).
// OTTO 에서 더한 것: 맡길 때 projectId(없으면 「그 밖」), 권하기 POST /aside/project-suggest, 옮기기 PUT /aside/chats/:id/project,
// 프로젝트 방 띠 GET /aside/projects/:id, 「그 밖」 GET /aside/others. 그림(GET /aside/image?path=)은 Aside 답 마크다운의 로컬 스크린샷 경로를 내준다 — ~/.aside/u/*/sessions/* 아래 그림 파일만, realpath 로 다시 확인.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { asideImagePath, CODE_MAX, NAME_MAX, TaskError, TEXT_MAX, type TaskService } from "../tasks/service.ts";
import { t } from "../i18n.ts";

const Text = z.object({ text: z.string({ error: () => t("coreApi.asideNoText") }).trim().min(1, { error: () => t("coreApi.asideEmptyText") }).max(TEXT_MAX, { error: () => t("coreApi.asideTextMax", { max: TEXT_MAX.toLocaleString("en-US") }) }) });
const Start = Text.extend({ account: z.string().max(64).nullable().optional(), projectId: z.string().max(64).nullable().optional() });
const ScriptBody = z.object({
  name: z.string({ error: () => t("coreApi.asideNoName") }).trim().min(1, { error: () => t("coreApi.nameEmpty") }).max(NAME_MAX, { error: () => t("coreApi.nameMax", { max: NAME_MAX }) }),
  code: z.string({ error: () => t("coreApi.asideNoScript") }).min(1, { error: () => t("coreApi.asideEmptyScript") }).max(CODE_MAX, { error: () => t("coreApi.asideScriptMax", { max: CODE_MAX.toLocaleString("en-US") }) }),
  chatId: z.string().max(64).nullable().optional(),
});
const ScriptPatch = z
  .object({
    name: z.string().trim().min(1, { error: () => t("coreApi.nameEmpty") }).max(NAME_MAX, { error: () => t("coreApi.nameMax", { max: NAME_MAX }) }).optional(),
    code: z.string().min(1, { error: () => t("coreApi.asideEmptyScript") }).max(CODE_MAX, { error: () => t("coreApi.asideScriptMax", { max: CODE_MAX.toLocaleString("en-US") }) }).optional(),
  })
  .refine((b) => b.name !== undefined || b.code !== undefined, { error: () => t("coreApi.nothingToChange") });
const ChatPatch = z
  .object({ title: z.string().trim().min(1, { error: () => t("coreApi.nameEmpty") }).max(NAME_MAX, { error: () => t("coreApi.nameMax", { max: NAME_MAX }) }).optional(), pinned: z.boolean().optional() })
  .refine((b) => b.title !== undefined || b.pinned !== undefined, { error: () => t("coreApi.nothingToChange") });
const Id = z.coerce.number().int().positive();
const ChatId = z.string().regex(/^[0-9a-f-]{36}$/);

const IMAGE_TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
const IMAGE_MAX = 20 * 1024 * 1024;

const first = (issues: readonly { message: string }[]) => issues[0]?.message ?? t("coreApi.badFormat");

export function asideRoutes(svc: TaskService, opts: { home?: string } = {}): Hono {
  const home = opts.home ?? os.homedir();
  const app = new Hono();
  const fail = (c: Context, e: unknown) => {
    if (e instanceof TaskError) return c.json({ error: "task", message: e.message }, e.status);
    return c.json({ error: "aside", message: e instanceof Error ? e.message : String(e) }, 502);
  };
  const body = async <T>(c: Context, schema: z.ZodType<T>): Promise<{ ok: true; data: T } | { ok: false; res: Response }> => {
    const r = schema.safeParse(await c.req.json().catch(() => null));
    return r.success ? { ok: true, data: r.data } : { ok: false, res: c.json({ error: "bad_request", message: first(r.error.issues) }, 400) };
  };

  /** 목록: 대화(새것부터)와 대본. 읽을 때마다 놓친 대화 가져오기를 건다(15초에 한 번까지, 기다리지 않음 — 들어오면 tasks.updated) */
  app.get("/aside", (c) => {
    void svc.sync().catch(() => null);
    return c.json({ available: svc.available, chats: svc.homeErrands(), scripts: svc.listScripts() });
  });

  /** 심부름(O-31) 가벼운 읽기: 수(확인 필요 · 하는 중)와 최근 심부름 — 자리 줄 숫자·목차 단·찾기. Aside 를 부르지 않는다(가져오기 없음) */
  app.get("/aside/errands", (c) => {
    const n = Math.min(200, Math.max(1, Number(c.req.query("limit") ?? 60) || 60));
    return c.json({ ...svc.errandCounts(), errands: svc.errands(n) });
  });

  /** 놓친 대화 지금 가져오기 */
  app.post("/aside/sync", async (c) => {
    try {
      return c.json(await svc.sync(true));
    } catch (e) {
      return fail(c, e);
    }
  });

  /** Aside 계정·프로필 목록(?fresh=1 이면 캐시 없이) */
  app.get("/aside/profiles", async (c) => {
    try {
      return c.json(await svc.profiles(c.req.query("fresh") === "1"));
    } catch (e) {
      return fail(c, e);
    }
  });

  /** Aside 루틴(O-45, 보기만) */
  app.get("/aside/routines", async (c) => {
    try {
      return c.json(await svc.routines());
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/aside/chats", async (c) => {
    const b = await body(c, Start);
    if (!b.ok) return b.res;
    try {
      // 프로필 확인에 목록이 있어야 한다(캐시가 없으면 읽음). 못 읽으면 프로필을 고른 요청은 「모르는 프로필」, 안 고른 요청은 기본으로
      await svc.profiles().catch(() => null);
      return c.json({ chat: svc.start(b.data.text, b.data.account, { projectId: b.data.projectId ?? null }) }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  /** OTTO 권함: 맡길 말과 프로젝트 이름·저장소 폴더 낱말 겹침(많은 순 3개). 고르기는 사용자 — 권하기만 한다 */
  app.post("/aside/project-suggest", async (c) => {
    const b = await body(c, z.object({ text: z.string({ error: () => t("coreApi.asideNoText") }).max(TEXT_MAX) }));
    if (!b.ok) return b.res;
    return c.json({ picks: svc.suggestProjects(b.data.text) });
  });

  /** 프로젝트 방 「맡긴 일」 띠 */
  app.get("/aside/projects/:id", (c) => c.json({ chats: svc.byProject(c.req.param("id")) }));

  /** 「그 밖」: 프로젝트 없는 맡긴 일과 보고판 한 줄 수 */
  app.get("/aside/others", (c) => c.json({ chats: svc.others(), line: svc.othersLine() }));

  /** 대화를 다른 프로젝트로(null 은 「그 밖」) */
  app.put("/aside/chats/:id/project", async (c) => {
    const b = await body(c, z.object({ projectId: z.string().max(64).nullable() }));
    if (!b.ok) return b.res;
    try {
      return c.json({ chat: svc.setProject(c.req.param("id"), b.data.projectId) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/aside/chats/:id", (c) => {
    const id = ChatId.safeParse(c.req.param("id"));
    const chat = id.success ? svc.errand(id.data) : null;
    if (!chat) return c.json({ error: "not_found", message: t("coreApi.chatNotFound") }, 404);
    return c.json({ chat, messages: svc.messages(chat.id) });
  });

  /** 심부름 「확인함」 — 확인 필요를 끝남 묶음으로(Aside 에는 아무것도 보내지 않는다) */
  app.post("/aside/chats/:id/seen", (c) => {
    try {
      return c.json({ chat: svc.errandSeen(c.req.param("id")) });
    } catch (e) {
      return fail(c, e);
    }
  });

  /** 이름 바꾸기 · 고정(O-45) */
  app.patch("/aside/chats/:id", async (c) => {
    const b = await body(c, ChatPatch);
    if (!b.ok) return b.res;
    try {
      const id = c.req.param("id");
      if (b.data.title !== undefined) svc.rename(id, b.data.title);
      if (b.data.pinned !== undefined) svc.pin(id, b.data.pinned);
      return c.json({ chat: svc.errand(id) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/aside/chats/:id/say", async (c) => {
    const b = await body(c, Text);
    if (!b.ok) return b.res;
    try {
      return c.json({ chat: svc.say(c.req.param("id"), b.data.text) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/aside/chats/:id/steer", async (c) => {
    const b = await body(c, Text);
    if (!b.ok) return b.res;
    try {
      await svc.steer(c.req.param("id"), b.data.text);
      return c.json({ ok: true });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/aside/chats/:id/stop", async (c) => {
    try {
      await svc.stop(c.req.param("id"));
      return c.json({ ok: true });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/aside/scripts", async (c) => {
    const b = await body(c, ScriptBody);
    if (!b.ok) return b.res;
    try {
      return c.json({ script: svc.saveScript(b.data) }, 201);
    } catch (e) {
      return fail(c, e);
    }
  });

  app.get("/aside/scripts/:id", (c) => {
    const id = Id.safeParse(c.req.param("id"));
    const script = id.success ? svc.script(id.data) : null;
    if (!script) return c.json({ error: "not_found", message: t("coreApi.scriptNotFound") }, 404);
    return c.json({ script, runs: svc.runs(script.id) });
  });

  app.patch("/aside/scripts/:id", async (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found", message: t("coreApi.scriptNotFound") }, 404);
    const b = await body(c, ScriptPatch);
    if (!b.ok) return b.res;
    try {
      return c.json({ script: svc.updateScript(id.data, b.data) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.delete("/aside/scripts/:id", (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found", message: t("coreApi.scriptNotFound") }, 404);
    try {
      svc.deleteScript(id.data);
      return c.json({ ok: true });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/aside/scripts/:id/run", (c) => {
    const id = Id.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found", message: t("coreApi.scriptNotFound") }, 404);
    try {
      return c.json({ run: svc.runScript(id.data) }, 202);
    } catch (e) {
      return fail(c, e);
    }
  });

  /** 답 속 스크린샷. 경로 밖·그림 아닌 것·없는 것은 모두 404(어느 쪽인지 알려 주지 않는다) */
  app.get("/aside/image", async (c) => {
    const nf = () => c.json({ error: "not_found" }, 404);
    const p = asideImagePath(c.req.query("path") ?? "", home);
    if (!p) return nf();
    let real: string;
    let realHome: string;
    try {
      real = await fs.promises.realpath(p);
      realHome = await fs.promises.realpath(home);
    } catch {
      return nf();
    }
    if (!asideImagePath(real, realHome)) return nf();
    try {
      const st = await fs.promises.stat(real);
      if (!st.isFile() || st.size > IMAGE_MAX) return nf();
      const buf = await fs.promises.readFile(real);
      return c.body(new Uint8Array(buf), 200, {
        "content-type": IMAGE_TYPES[path.extname(real).toLowerCase()] ?? "application/octet-stream",
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
      });
    } catch {
      return nf();
    }
  });

  return app;
}
