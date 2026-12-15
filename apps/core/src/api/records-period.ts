// 기록을 날짜로 보기 API(O-64) — web 리스너 /api/records/period 아래(Access 뒤). 읽기만(요약을 받아 두는 kv 쓰기만 있음).
//   GET  /records/period/:kind/:at           하루·주·달·해 구간 보기(kind = day|week|month|year, at = YYYY-MM-DD 또는 YYYY-MM·YYYY)
//                                            하루는 그날 모든 일(items), 주·달·해는 날(해는 달) 줄 + 요약(받아 둔 것 · 없으면 규칙 목록, refreshing 이면 뒤에서 쓰는 중)
//   POST /records/period/:kind/:at/refresh   요약을 지금 다시 써서 기다린다(「다시 정리」)
import { Hono } from "hono";
import { t } from "../i18n.ts";
import { PERIOD_KINDS, type PeriodKind, type PeriodService } from "../records/period.ts";

const isKind = (k: string): k is PeriodKind => (PERIOD_KINDS as readonly string[]).includes(k);

export function periodRoutes(svc: PeriodService): Hono {
  const app = new Hono();
  const view = async (kind: string, at: string, force: boolean) => {
    if (!isKind(kind)) return null;
    return svc.view(kind, at, { force });
  };
  app.get("/records/period/:kind/:at", async (c) => {
    const v = await view(c.req.param("kind"), c.req.param("at"), false);
    return v ? c.json(v) : c.json({ error: "invalid", message: t("coreWork.periodBadRange") }, 400);
  });
  app.post("/records/period/:kind/:at/refresh", async (c) => {
    const v = await view(c.req.param("kind"), c.req.param("at"), true);
    return v ? c.json(v) : c.json({ error: "invalid", message: t("coreWork.periodBadRange") }, 400);
  });
  return app;
}
