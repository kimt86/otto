// 오늘 탭 한 장(U35a, web 리스너 /api 아래 — Access 뒤). 칸마다 따로 실패해도 200 — 빠진 칸은 errors 에 까닭.
//   GET /today   {now, date, weekday, strip, ladder, board, events, errors}(today/service.ts TodayView)
//        ?strip=evening|morning 으로 띠 종류를 바꿔 본다(정리 시각 전 저녁 미리 보기, F2-5)
// 띠의 제안 누르기는 /api/briefings/:id/suggestions/:key/accept(U31), 후보 일괄은 /api/candidates/bulk(U31).
import { Hono } from "hono";
import type { TodayService } from "../today/service.ts";

export function todayRoutes(today: TodayService): Hono {
  const app = new Hono();
  // ?strip=evening|morning: 띠 바꾸기 단추(F2-5). 그 밖의 값은 무시하고 정리 시각 기준
  app.get("/today", async (c) => {
    const q = c.req.query("strip");
    return c.json(await today.get(q === "morning" || q === "evening" ? { strip: q } : {}));
  });
  return app;
}
