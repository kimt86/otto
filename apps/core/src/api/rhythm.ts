// 리듬·알림 API(U30, web 리스너 /api 아래):
//   GET /today/strip       — 오늘 띠: 브리핑·정리 예정 시각과 초안(시각 전에도 초안 제공자가 준 것), 미뤄 둔 권유, 오늘 알림
//   GET /settings/rhythm   — 브리핑·정리 시각(평일·주말)·주 중반 점검·조용 시간·하루 권유 상한 + 다음 예정 시각
//   PUT /settings/rhythm   — 고친 칸만(부분), kv 에 쓴다 → 다음 예정이 바로 따라 바뀐다
//   GET /notifications     — 그날 알림(?day=YYYY-MM-DD, 없으면 오늘)
//   GET /notifications/inbox  — 알림함(O-32): 지나간 알림 새 것 먼저 ?before=<커서>&limit= → { items, next, seenAt, unseen }
//   GET /notifications/unseen — 알림함에서 아직 안 본 수 { unseen }
//   POST /notifications/seen  — 알림함을 열었다(본 것으로) → { seenAt, unseen: 0 }
import { Hono } from "hono";
import { z } from "zod";
import type { Repo } from "../db/repo.ts";
import type { NotificationEngine } from "../notify/engine.ts";
import { firedKey, isQuiet, kstDay, nextRhythm, readRhythm, rhythmAt, SUGGEST_CAP_MAX, writeRhythm, type RhythmSettings } from "../notify/policy.ts";
import type { RhythmScheduler } from "../notify/scheduler.ts";

const Hhmm = z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, "HH:MM");
const Pair = z.object({ briefing: Hhmm.optional(), wrap: Hhmm.optional() }).strict();
const RhythmBody = z
  .object({
    weekday: Pair.optional(),
    weekend: Pair.optional(),
    midweek: Hhmm.optional(),
    quiet: z.object({ from: Hhmm.optional(), to: Hhmm.optional() }).strict().optional(),
    suggestCap: z.number().int().min(0).max(SUGGEST_CAP_MAX).optional(),
  })
  .strict();

export interface RhythmState {
  settings: RhythmSettings;
  next: { briefing: string; wrap: string; midweek: string };
}

export function rhythmState(repo: Repo, now: number): RhythmState {
  const settings = readRhythm(repo);
  const iso = (ms: number) => new Date(ms).toISOString();
  return { settings, next: { briefing: iso(nextRhythm("briefing", now, settings)), wrap: iso(nextRhythm("wrap", now, settings)), midweek: iso(nextRhythm("midweek", now, settings)) } };
}

/** 바뀐 칸 이름(감사 로그 — 값 대신 칸만) */
const changedFields = (p: z.infer<typeof RhythmBody>) =>
  Object.entries(p).flatMap(([k, v]) => (v && typeof v === "object" ? Object.keys(v).map((x) => `${k}.${x}`) : [k]));

export function rhythmRoutes(d: { repo: Repo; engine: NotificationEngine; scheduler: RhythmScheduler }): Hono {
  const { repo, engine, scheduler } = d;
  const app = new Hono();

  app.get("/today/strip", async (c) => {
    const now = engine.now();
    const day = kstDay(now);
    const s = readRhythm(repo);
    const provider = scheduler.draftProvider();
    const safe = async (k: "briefing" | "wrap") => {
      try {
        return await provider.draft(k, day);
      } catch {
        return null;
      }
    };
    const [briefing, wrap] = await Promise.all([safe("briefing"), safe("wrap")]);
    const briefingAt = rhythmAt("briefing", day, s)!;
    const wrapAt = rhythmAt("wrap", day, s)!;
    const iso = (ms: number) => new Date(ms).toISOString();
    return c.json({
      date: day,
      now: iso(now),
      // 띠가 무엇을 앞에 보이나: 정리 시각 전이면 브리핑, 뒤면 정리
      phase: now < wrapAt ? "briefing" : "wrap",
      quiet: isQuiet(now, s),
      briefing: { at: iso(briefingAt), sent: repo.getKv(firedKey("briefing")) === day, draft: briefing },
      wrap: { at: iso(wrapAt), sent: repo.getKv(firedKey("wrap")) === day, draft: wrap, deferred: engine.deferredFor(day).map((n) => ({ id: n.id, kind: n.kind, title: n.title, body: n.body })) },
      notifications: engine.listDay(day, 20),
    });
  });

  app.get("/settings/rhythm", (c) => c.json(rhythmState(repo, engine.now())));

  app.put("/settings/rhythm", async (c) => {
    const parsed = RhythmBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "bad_request", message: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ") }, 400);
    writeRhythm(repo, parsed.data);
    repo.audit("me", "settings.rhythm", "rhythm", { fields: changedFields(parsed.data) });
    return c.json(rhythmState(repo, engine.now()));
  });

  app.get("/notifications/inbox", (c) => {
    const limit = Number(c.req.query("limit")) || 40;
    const r = engine.inbox({ before: c.req.query("before") ?? null, limit });
    // seenAt: 「안 봄」을 가르는 시각(한 번도 안 열었으면 하루 전 — 수와 같은 기준)
    return c.json({ ...r, seenAt: engine.inboxSeenFloor(), unseen: engine.inboxUnseen() });
  });

  app.get("/notifications/unseen", (c) => c.json({ unseen: engine.inboxUnseen() }));

  app.post("/notifications/seen", (c) => c.json({ seenAt: engine.markInboxSeen(), unseen: engine.inboxUnseen() }));

  app.get("/notifications", (c) => {
    const q = c.req.query("day");
    const day = q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : kstDay(engine.now());
    return c.json({ day, notifications: engine.listDay(day, Number(c.req.query("limit")) || 50) });
  });

  return app;
}
