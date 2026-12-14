// 세션 메모장 API(2026-11-02, research/2026-11-02-세션-메모/지시문-구현.md — web 리스너 /api/*, Access 뒤).
// 메모는 세션 것(호스트 + 세션 ID)이고 세션이 끝나도 남는다(DB v20 cc_notes). 쓸 때의 폴더(core 가 아는 세션 cwd)·워크스페이스 이름도 둔다.
// 쓰기·고치기·지우기·옮기기는 감사 로그에 남기지 않는다(사용자 혼자 쓰는 메모). 「세션에 보내기」는 웹이 기존 프롬프트 경로(/prompt — 감사 로그
// cc.prompt.sent)로 보낸 뒤 여기 sent:true 로 보낸 때만 적는다. 바뀌면 cc.notes_updated {host, sessionId} 를 낸다(웹이 목록 수·메모 칸을 다시 읽음).
import { Hono } from "hono";
import { z } from "zod";
import { HostName, SESSION_ID_RE } from "@otto/shared";
import type { CcNote, Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import type { CcService } from "../cc/service.ts";
import { t } from "../i18n.ts";

/** 메모 글 상한(자) */
export const NOTE_MAX = 2000;

const NoteText = z
  .string({ error: () => t("coreApi.noteNoText") })
  .trim()
  .min(1, { error: () => t("coreApi.noteEmpty") })
  .max(NOTE_MAX, { error: () => t("coreApi.noteMax", { max: NOTE_MAX.toLocaleString("en-US") }) });
const AddBody = z.object({ text: NoteText });
const PatchBody = z
  .object({ text: NoteText.optional(), done: z.boolean().optional(), sent: z.literal(true).optional() })
  .refine((b) => b.text !== undefined || b.done !== undefined || b.sent !== undefined, { error: () => t("coreApi.nothingToChange") });
const MoveBody = z.object({ host: HostName, sessionId: z.string().regex(SESSION_ID_RE) });
const NoteId = z.coerce.number().int().positive();

const firstMessage = (issues: readonly { message: string }[]) => issues[0]?.message ?? t("coreApi.badFormat");

export function ccNoteRoutes(deps: { repo: Repo; bus: EventBus; cc: Pick<CcService, "session"> }): Hono {
  const { repo, bus, cc } = deps;
  const app = new Hono();
  const changed = (n: Pick<CcNote, "host" | "sessionId">) => bus.publish("cc.notes_updated", { host: n.host, sessionId: n.sessionId });

  /**
   * 이 세션의 메모 → { notes, others }. notes: 이 세션 것 전부(안 끝낸 것 새것부터 → 끝낸 것). others: 같은 호스트·같은 폴더(core 가 아는 세션 cwd)의
   * 다른 세션(끝난 것 포함)의 안 끝낸 메모. core 가 모르는 세션도 남은 메모는 보인다(others 는 빈 목록). 읽기만.
   */
  app.get("/cc/sessions/:host/:sessionId/notes", (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const s = cc.session(host.data, sessionId);
    const others = s?.cwd ? repo.listCcNotesInFolder(host.data, s.cwd, sessionId) : [];
    return c.json({ notes: repo.listCcNotes(host.data, sessionId), others });
  });

  /** 메모 쓰기 → 201 { note }. 모르는 세션 404, 글이 비었거나 2000자 넘으면 400(한국어 까닭) */
  app.post("/cc/sessions/:host/:sessionId/notes", async (c) => {
    const host = HostName.safeParse(c.req.param("host"));
    const sessionId = c.req.param("sessionId");
    if (!host.success || !SESSION_ID_RE.test(sessionId)) return c.json({ error: "bad_request" }, 400);
    const body = AddBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_request", message: firstMessage(body.error.issues) }, 400);
    const s = cc.session(host.data, sessionId);
    if (!s) return c.json({ error: "not_found", message: t("coreApi.sessionNotFound") }, 404);
    const note = repo.addCcNote({ host: host.data, sessionId, cwd: s.cwd, workspace: s.workspace, text: body.data.text });
    changed(note);
    return c.json({ note }, 201);
  });

  /** 고치기 { text?, done?, sent? } → { note }. done: true 「했음」, false 되살림. sent: true 지금 보냄으로 적기. 없는 메모 404 */
  app.patch("/cc/notes/:id", async (c) => {
    const id = NoteId.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "bad_request" }, 400);
    const body = PatchBody.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: "bad_request", message: firstMessage(body.error.issues) }, 400);
    const note = repo.updateCcNote(id.data, body.data);
    if (!note) return c.json({ error: "not_found", message: t("coreApi.noteNotFound") }, 404);
    changed(note);
    return c.json({ note });
  });

  /** 지우기 → { ok }. 없는 메모 404 */
  app.delete("/cc/notes/:id", (c) => {
    const id = NoteId.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "bad_request" }, 400);
    const note = repo.getCcNote(id.data);
    if (!note || !repo.deleteCcNote(id.data)) return c.json({ error: "not_found", message: t("coreApi.noteNotFound") }, 404);
    changed(note);
    return c.json({ ok: true });
  });

  /**
   * 다른 세션으로 옮기기 { host, sessionId } → { note }(세션 ID·폴더·워크스페이스를 그 세션 것으로). 같은 호스트의 core 가 아는 세션만 —
   * 없는 메모·모르는 세션 404, 다른 호스트 409.
   */
  app.post("/cc/notes/:id/move", async (c) => {
    const id = NoteId.safeParse(c.req.param("id"));
    const body = MoveBody.safeParse(await c.req.json().catch(() => null));
    if (!id.success || !body.success) return c.json({ error: "bad_request" }, 400);
    const before = repo.getCcNote(id.data);
    if (!before) return c.json({ error: "not_found", message: t("coreApi.noteNotFound") }, 404);
    if (before.host !== body.data.host) return c.json({ error: "conflict", message: t("coreApi.noteOtherHost") }, 409);
    const s = cc.session(body.data.host, body.data.sessionId);
    if (!s) return c.json({ error: "not_found", message: t("coreApi.sessionNotFound") }, 404);
    const note = repo.moveCcNote(id.data, { host: s.host, sessionId: s.sessionId, cwd: s.cwd, workspace: s.workspace })!;
    changed(before);
    if (before.sessionId !== note.sessionId) changed(note);
    return c.json({ note });
  });

  return app;
}
