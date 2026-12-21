// 채팅 API. 턴 하나의 토큰 스트림은 POST 응답(SSE)으로 바로 내려 주고,
// 완료된 메시지는 DB 가 원본이다 — 연결이 끊겨도 클라이언트는 다시 불러오면 된다 (M1 기준 9).
// 여러 대화(모모 api/chat.ts → U04): 기본 대화(mainId — 소식 줄: 보고·브리핑·교대)와 사용자가 따로 연 대화들. 기본 대화는 지울 수 없다.
// OTTO 에서 더한 것: 보내기 몸통의 context {tab, screen} — 대화 시트를 연 탭·화면(frame 4차)을 턴 머리 <view> 로 넘긴다.
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { AgentRuntime } from "../agent/runtime.ts";
import type { TurnEvent } from "../agent/session.ts";
import { safeView, VIEW_KINDS } from "../agent/system-prompt.ts";
import type { Repo } from "../db/repo.ts";
import type { EventBus } from "../events/bus.ts";
import { commandLike } from "../g2/wake.ts";
import { AttachError, AttachmentIn, attachmentsOf, MAX_ATTACH, prepareAttachments, readAttachment, removeThreadAttachments, type Prepared } from "../otto/attachments.ts";
import { t as tr } from "../i18n.ts";

// 글 또는 첨부 하나는 있어야 한다(첨부만 보내면 글은 "")
/** 대화 시트를 연 곳(모든 탭 아래 입력칸). 화면 이름은 짧은 글만 */
export const ViewBody = z
  .object({
    tab: z.string().trim().min(1).max(40),
    screen: z.string().trim().max(120).optional(),
    // 지금 보는 것(O-77): 「이거」가 가리키는 대상. 이름은 자료로만 쓴다(system-prompt contextHeader)
    target: z
      .object({ kind: z.enum(VIEW_KINDS), id: z.string().trim().min(1).max(120), name: z.string().trim().max(200).optional(), date: z.string().regex(/^\d{4}(-\d\d){0,2}$/).optional() })
      .optional(),
  })
  .transform(safeView);
const SendBody = z
  .object({ text: z.string().trim().max(20_000).default(""), attachments: z.array(AttachmentIn).max(MAX_ATTACH).optional(), context: ViewBody.optional() })
  .refine((b) => b.text.length > 0 || (b.attachments?.length ?? 0) > 0);
const TitleBody = z.object({ title: z.string().trim().min(1).max(80) });
const FromBody = z.object({ fromMessage: z.string().min(1).max(100).optional() });

/** 보고 앞부분으로 대화 이름(꾸밈 뺀 첫 줄, 40자) */
export function reportTitle(content: string): string {
  const line = content
    .split("\n")
    .map((l) => l.replace(/^#{1,6}\s+|^[-*>]\s+|\*\*|__|`/g, "").trim())
    .find((l) => l && !/^단계\s*[:：]/.test(l));
  return (line ?? tr("coreApi.reportTitleFallback")).replace(/\s+/g, " ").slice(0, 40);
}

/** mainId: 소식 줄(없으면 모든 대화를 같게 다룬다 — 시험) */
/** uploadsDir: 대화 첨부를 두는 폴더(otto/attachments.ts). 없으면 첨부를 받지 않는다(시험) */
export function chatRoutes(repo: Repo, bus: EventBus, runtime: AgentRuntime, mainId: string | null = null, uploadsDir: string | null = null): Hono {
  const app = new Hono();
  /** 지운 대화는 없는 것으로(404) — 다른 기기에서 지운 뒤 열려 있던 화면이 계속 쓰지 못하게 */
  const live = (id: string) => {
    const t = repo.getThread(id);
    return t && !t.archived ? t : undefined;
  };

  /** 대화 목록: 기본 대화가 맨 앞, 나머지는 최근 것부터 */
  app.get("/threads", (c) => {
    const list = repo.listThreads().map((t) => ({ ...t, busy: runtime.isBusy(t.id), main: t.id === mainId }));
    return c.json([...list.filter((t) => t.main), ...list.filter((t) => !t.main)]);
  });

  /** 이름 바꾸기 */
  app.post("/threads/:id/title", async (c) => {
    const t = live(c.req.param("id"));
    if (!t) return c.json({ error: "not_found" }, 404);
    if (t.id === mainId) return c.json({ error: "main_thread", message: tr("coreApi.mainThreadRename") }, 409);
    const parsed = TitleBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request" }, 400);
    repo.setThreadTitle(t.id, parsed.data.title);
    repo.audit("me", "chat.thread.renamed", t.id, { title: parsed.data.title });
    bus.publish("chat.thread_updated", { threadId: t.id, title: parsed.data.title });
    return c.json({ ok: true });
  });

  /** 지우기 = 목록에서 빼기(원문은 DB 에 남는다). 기본 대화·답하는 중인 대화는 안 됨 */
  app.post("/threads/:id/archive", async (c) => {
    const t = live(c.req.param("id"));
    if (!t) return c.json({ error: "not_found" }, 404);
    if (t.id === mainId) return c.json({ error: "main_thread", message: tr("coreApi.mainThreadDelete") }, 409);
    if (runtime.isBusy(t.id)) return c.json({ error: "thread_busy", message: tr("coreApi.threadBusy") }, 409);
    runtime.closeThread(t.id);
    repo.archiveThread(t.id);
    if (uploadsDir) removeThreadAttachments(uploadsDir, t.id);
    repo.audit("me", "chat.thread.archived", t.id, { title: t.title });
    bus.publish("chat.thread_updated", { threadId: t.id, archived: true });
    return c.json({ ok: true });
  });

  /**
   * 새 대화. { fromMessage } 면 「소식」의 그 보고에서 이어 말하려고 여는 대화(2026-10-27 「이걸로 대화」):
   * 보고를 첫 메시지(assistant, meta.fromReport)로 옮겨 오고 이름은 보고 앞부분 — OTTO 는 그 대화 세션의 시스템 지시에서 보고를 받는다(runtime fromReport).
   */
  app.post("/threads", async (c) => {
    const body = FromBody.safeParse(await c.req.json().catch(() => ({})));
    const fromId = body.success ? body.data.fromMessage : undefined;
    const src = fromId ? repo.getMessage(fromId) : null;
    if (fromId && (!src || src.role !== "assistant" || (mainId !== null && src.threadId !== mainId))) return c.json({ error: "not_found", message: tr("coreApi.reportNotFound") }, 404);
    const t = repo.createThread(src ? reportTitle(src.content) : "");
    if (src) {
      repo.addMessage({ threadId: t.id, role: "assistant", content: src.content, status: "complete", model: src.model, meta: { fromReport: { threadId: src.threadId, messageId: src.id } } });
      repo.audit("me", "chat.thread.from_report", t.id, { messageId: src.id });
    }
    bus.publish("chat.thread_created", { threadId: t.id });
    return c.json(repo.getThread(t.id) ?? t, 201);
  });

  app.get("/threads/:id", (c) => {
    const t = live(c.req.param("id"));
    if (!t) return c.json({ error: "not_found" }, 404);
    return c.json({
      thread: { ...t, busy: runtime.isBusy(t.id) },
      messages: repo.listMessages(t.id),
      approvals: repo.listApprovals({ threadId: t.id, limit: 200 }).reverse(),
    });
  });

  /** 첨부 하나 내려받기: 그 대화의 그 메시지 meta.attachments 에 적힌 것만. 사진은 화면에 바로, 나머지는 내려받기 */
  app.get("/threads/:id/messages/:mid/attachments/:n", (c) => {
    const thread = live(c.req.param("id"));
    const m = thread ? repo.getMessage(c.req.param("mid")) : null;
    const n = Number(c.req.param("n"));
    if (!thread || !uploadsDir || !m || m.threadId !== thread.id || !Number.isInteger(n) || n < 0) return c.json({ error: "not_found" }, 404);
    // 하나의 대화로 옮겨 온 말(v50 — meta.fromThread)의 첨부는 옛 대화 폴더에 그대로 있다
    const from = (m.meta as { fromThread?: { id?: unknown } } | null)?.fromThread?.id;
    const f = readAttachment(uploadsDir, typeof from === "string" ? from : thread.id, attachmentsOf(m.meta), n);
    if (!f) return c.json({ error: "not_found" }, 404);
    const inline = f.mime.startsWith("image/");
    return c.body(new Uint8Array(f.body), 200, {
      "content-type": f.mime,
      "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      "cache-control": "private, max-age=86400",
      "x-content-type-options": "nosniff",
    });
  });

  app.post("/threads/:id/messages", async (c) => {
    const thread = live(c.req.param("id"));
    if (!thread) return c.json({ error: "not_found" }, 404);
    const parsed = SendBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request" }, 400);
    if (runtime.isBusy(thread.id)) return c.json({ error: "thread_busy" }, 409);

    const { text, attachments, context } = parsed.data;
    // 첨부(사진·PDF·글 파일): 살펴서 파일로 두고, 메시지에는 목록만(내용은 DB·이벤트에 안 넣는다)
    let prepared: Prepared | null = null;
    if (attachments?.length) {
      if (!uploadsDir) return c.json({ error: "attachments_unsupported" }, 400);
      try {
        prepared = prepareAttachments(uploadsDir, thread.id, attachments);
      } catch (e) {
        if (e instanceof AttachError) return c.json({ error: "bad_attachment", message: e.message }, 400);
        throw e;
      }
      repo.audit("me", "chat.attachments", thread.id, { count: prepared.meta.items.length, items: prepared.meta.items.map((x) => ({ kind: x.kind, name: x.name, bytes: x.bytes })) });
    }
    const userMsg = repo.addMessage({ threadId: thread.id, role: "user", content: text, status: "complete", model: null, meta: prepared || context ? { ...(prepared ? { attachments: prepared.meta } : {}), ...(context ? { view: context } : {}) } : null });
    if (!thread.title) {
      const title = (text || prepared?.meta.items[0]?.name || tr("coreApi.attachTitle")).replace(/\s+/g, " ").slice(0, 40);
      repo.setThreadTitle(thread.id, title);
      bus.publish("chat.thread_updated", { threadId: thread.id, title });
    }
    // i18n-ignore — 모델에 넘기는 말(지시문 정책)
    const prompt = [text || "첨부한 파일을 봐 주세요.", prepared?.promptTail].filter(Boolean).join("\n\n");
    // 입력칸에서 「오토야」로 시작한 말(U29 — O-14): 이 턴의 쓰기는 되돌릴 수 있으면 바로 실행(결과 알림 + 되돌리기), 아니면 확인 카드
    const wake = text && commandLike(text)?.startsWithWake ? { utterance: text, via: "input" as const } : null;
    const turn = runtime.send(thread, prompt, {
      ...(prepared?.blocks.length ? { blocks: prepared.blocks } : {}),
      ...(context ? { view: context } : {}),
      ...(wake ? { wake } : {}),
    });

    return streamSSE(c, async (stream) => {
      await stream.writeSSE({ event: "user", data: JSON.stringify(userMsg) });
      await new Promise<void>((resolve) => {
        const queue: TurnEvent[] = [];
        let writing = false;
        const flush = async () => {
          if (writing) return;
          writing = true;
          while (queue.length) {
            const e = queue.shift()!;
            await stream.writeSSE({ event: e.type, data: JSON.stringify(e) }).catch(() => {});
            if (e.type === "done" || e.type === "error") {
              unsubscribe();
              resolve();
            }
          }
          writing = false;
        };
        const unsubscribe = turn.subscribe((e) => {
          queue.push(e);
          void flush();
        });
        // 클라이언트가 끊어도 턴은 서버에서 끝까지 진행되고 저장된다. 스트림만 정리.
        stream.onAbort(() => {
          unsubscribe();
          resolve();
        });
      });
    });
  });

  app.post("/threads/:id/interrupt", async (c) => {
    await runtime.interrupt(c.req.param("id"));
    return c.json({ ok: true });
  });

  return app;
}
