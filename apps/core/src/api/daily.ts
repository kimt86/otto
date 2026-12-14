// 매일 질문 API(O-29, web 리스너 /api 아래 — Access 뒤). 사용자가 앱에서 직접 하는 일이라 승인 없이.
//   GET    /daily/today                  오늘 카드 {view} — 자리 시각이 지났으면 그 자리 질문을 만든다
//   POST   /daily/asks/:id/answer        {text?, choice?} → {ask, followup, crisis, view}
//   PUT    /daily/asks/:id/answer        {text?, choice?} 답 고치기 → {ask, view}
//   POST   /daily/asks/:id/skip          → {ask, view}
//   POST   /daily/crisis/:day/undo       「그런 뜻이 아니었어요」 — 위기 안내를 거두고 그날 질문을 다시 연다 → {view}
//   GET    /daily/settings · PUT {morning?, evening?, mode?}
//   GET    /daily/drafts                 확정 전 초안 목록
//   GET    /daily/diary/:day             {draft} (문장마다 출처)
//   PUT    /daily/diary/:day             {sentences?, mood?} 고친 초안 저장
//   POST   /daily/diary/:day/confirm     {sentences?, mood?} → 기록 일기(rec_diary)로 {draft, diaryId}
//   POST   /daily/diary/:day/build       초안 다시 만들기 {force?}
//   DELETE /daily/diary/:day             버리기
//   POST   /daily/insights/:id/accept    {text?} 「맞아요」 → 기억 · POST /daily/insights/:id/reject 「아니에요」 · POST /daily/insights/:id/pass 「넘김」
import { Hono, type Context } from "hono";
import { DailyError, draftPublic, type DailyService } from "../daily/service.ts";
import { t } from "../i18n.ts";

const STATUS = { not_found: 404, invalid: 400, conflict: 409, unavailable: 503 } as const;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function dailyRoutes(svc: DailyService): Hono {
  const app = new Hono();
  const run = async (c: Context, f: () => Response | Promise<Response>) => {
    try {
      return await f();
    } catch (e) {
      if (e instanceof DailyError) return c.json({ error: e.code, message: e.message }, STATUS[e.code]);
      throw e;
    }
  };
  const body = async (c: Context): Promise<Record<string, unknown>> => {
    const b = await c.req.json().catch(() => null);
    return typeof b === "object" && b !== null && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
  };
  const idOf = (c: Context) => {
    const n = Number(c.req.param("id"));
    if (!Number.isInteger(n) || n <= 0) throw new DailyError("invalid", t("coreApi.badId"));
    return n;
  };
  const dayOf = (c: Context) => {
    const d = c.req.param("day") ?? "";
    if (!DAY_RE.test(d)) throw new DailyError("invalid", t("coreApi.fieldIsNeun", { field: "day", values: "YYYY-MM-DD" }));
    return d;
  };
  const sentencesOf = (b: Record<string, unknown>) => {
    if (b.sentences === undefined) return undefined;
    if (!Array.isArray(b.sentences)) throw new DailyError("invalid", t("coreApi.sentencesList"));
    return b.sentences.map((s) => {
      const o = (typeof s === "object" && s ? s : {}) as Record<string, unknown>;
      if (typeof o.text !== "string") throw new DailyError("invalid", t("coreApi.sentenceNoText"));
      return { text: o.text, ...(typeof o.src === "string" ? { src: o.src } : {}), refs: Array.isArray(o.refs) ? o.refs.filter((x): x is string => typeof x === "string") : [], quote: o.quote === true };
    });
  };
  const moodOf = (b: Record<string, unknown>) => (b.mood === undefined ? undefined : typeof b.mood === "string" && b.mood ? b.mood.slice(0, 8) : null);
  const patch = (b: Record<string, unknown>) => {
    const sentences = sentencesOf(b);
    const mood = moodOf(b);
    return { ...(sentences ? { sentences } : {}), ...(mood !== undefined ? { mood } : {}) };
  };

  app.get("/daily/today", (c) => run(c, async () => c.json({ view: await svc.view() })));

  app.post("/daily/asks/:id/answer", (c) =>
    run(c, async () => {
      const b = await body(c);
      const r = await svc.answer(idOf(c), {
        ...(typeof b.text === "string" ? { text: b.text } : {}),
        ...(typeof b.choice === "number" ? { choice: b.choice } : {}),
      });
      return c.json({ ...r, view: await svc.view() });
    }),
  );

  app.put("/daily/asks/:id/answer", (c) =>
    run(c, async () => {
      const b = await body(c);
      const ask = await svc.editAnswer(idOf(c), {
        ...(typeof b.text === "string" ? { text: b.text } : {}),
        ...(typeof b.choice === "number" ? { choice: b.choice } : {}),
      });
      return c.json({ ask, view: await svc.view() });
    }),
  );
  app.post("/daily/crisis/:day/undo", (c) =>
    run(c, async () => {
      svc.undoCrisis(dayOf(c));
      return c.json({ view: await svc.view() });
    }),
  );

  app.post("/daily/asks/:id/skip", (c) => run(c, async () => c.json({ ask: svc.skip(idOf(c)), view: await svc.view() })));

  app.get("/daily/settings", (c) => run(c, () => c.json({ settings: svc.settings() })));
  app.put("/daily/settings", (c) =>
    run(c, async () => {
      const b = await body(c);
      const mode = b.mode === "on" || b.mode === "three" || b.mode === "paused" ? b.mode : undefined;
      if (b.mode !== undefined && !mode) throw new DailyError("invalid", t("coreApi.fieldIsNeun", { field: "mode", values: "on·three·paused" }));
      return c.json({
        settings: svc.setSettings({
          ...(typeof b.morning === "string" ? { morning: b.morning } : {}),
          ...(typeof b.evening === "string" ? { evening: b.evening } : {}),
          ...(mode ? { mode } : {}),
        }),
      });
    }),
  );

  app.get("/daily/drafts", (c) => run(c, () => c.json({ drafts: svc.drafts() })));

  app.get("/daily/diary/:day", (c) =>
    run(c, () => {
      const d = svc.draftRow(dayOf(c));
      return d ? c.json({ draft: draftPublic(d) }) : c.json({ error: "not_found", message: t("coreApi.draftNotFound") }, 404);
    }),
  );
  app.put("/daily/diary/:day", (c) => run(c, async () => c.json({ draft: draftPublic(svc.saveDraft(dayOf(c), patch(await body(c)))) })));
  app.post("/daily/diary/:day/confirm", (c) =>
    run(c, async () => {
      const r = svc.confirm(dayOf(c), patch(await body(c)));
      return c.json({ draft: draftPublic(r.draft), diaryId: r.diaryId });
    }),
  );
  app.post("/daily/diary/:day/build", (c) =>
    run(c, async () => {
      const b = await body(c);
      const d = await svc.build(dayOf(c), { force: b.force === true });
      return d ? c.json({ draft: draftPublic(d) }) : c.json({ error: "not_found", message: t("coreApi.draftNoAnswers") }, 404);
    }),
  );
  app.delete("/daily/diary/:day", (c) => run(c, () => c.json({ draft: draftPublic(svc.discard(dayOf(c))) })));

  app.post("/daily/insights/:id/accept", (c) =>
    run(c, async () => {
      const b = await body(c);
      return c.json({ insight: svc.acceptInsight(idOf(c), typeof b.text === "string" ? b.text : undefined) });
    }),
  );
  app.post("/daily/insights/:id/reject", (c) => run(c, () => c.json({ insight: svc.rejectInsight(idOf(c)) })));
  app.post("/daily/insights/:id/pass", (c) => run(c, () => c.json({ insight: svc.passInsight(idOf(c)) })));

  return app;
}
