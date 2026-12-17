// iPhone 알림 읽은 것 API(O-65 D·N9) — web(Access 뒤):
//   GET   /phone-notify/reads              { counts(종류별 수), rooms(방 목록 — 최근 받은 차례), recent: [{id, kind, by, candidateId, ledgerLine}] (최근 20) }
//   PATCH /phone-notify/rooms/:id          { muted: boolean } → 방 하나(끄면 후보·요약·다시 알림·모델에서 빠짐)
//   POST  /phone-notify/reads/:id/close    답하지 않은 물음 「확인」(D) → { ok, questions }
import { Hono } from "hono";
import type { NotifyReadService } from "./reads.ts";
import type { PhoneNotifyStore } from "./store.ts";

/** 가계부 결과의 줄 번호(ledger:<op>:<줄>) */
export const ledgerLineOf = (result: string | null): number | null => {
  const m = /^ledger:[a-z-]+:(\d+)/.exec(result ?? "");
  return m ? Number(m[1]) : null;
};

export function notifyReadRoutes(svc: NotifyReadService, phone: PhoneNotifyStore): Hono {
  const app = new Hono();
  app.get("/phone-notify/reads", (c) => {
    const recent = phone.recent(20).map((n) => {
      const r = svc.get(n.id);
      return { id: n.id, kind: r?.kind ?? null, by: r?.by ?? null, candidateId: r?.candidateId ?? null, ledgerLine: ledgerLineOf(n.result) };
    });
    return c.json({ counts: svc.counts(), rooms: svc.rooms(), recent });
  });
  app.patch("/phone-notify/rooms/:id", async (c) => {
    const id = Number(c.req.param("id"));
    const b = (await c.req.json().catch(() => null)) as { muted?: unknown } | null;
    if (!b || typeof b.muted !== "boolean") return c.json({ error: "invalid" }, 400);
    if (!Number.isInteger(id) || id <= 0) return c.json({ error: "not_found" }, 404);
    const room = svc.setMuted(id, b.muted, "me");
    return room ? c.json(room) : c.json({ error: "not_found" }, 404);
  });
  // 「확인」 — 답하지 않은 물음 닫기(D). 이미 닫혔으면 409, 없으면 404
  app.post("/phone-notify/reads/:id/close", (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isInteger(id) || id <= 0 || !svc.get(id)) return c.json({ error: "not_found" }, 404);
    if (!svc.close(id, "me")) return c.json({ error: "conflict" }, 409);
    return c.json({ ok: true, questions: svc.openQuestions() });
  });
  return app;
}
