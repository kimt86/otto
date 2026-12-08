// GET /today?strip= 시험 — 쿼리 값을 서비스에 넘기는지(F2-5). 시험 자료는 모두 가짜.
import { describe, expect, it } from "vitest";
import type { TodayService } from "../today/service.ts";
import { todayRoutes } from "./today.ts";

describe("GET /today", () => {
  it("strip=evening|morning 만 넘기고 그 밖은 무시", async () => {
    const got: unknown[] = [];
    const app = todayRoutes({ get: async (o: unknown) => (got.push(o), { ok: true }) } as unknown as TodayService);
    await app.request("/today");
    await app.request("/today?strip=evening");
    await app.request("/today?strip=morning");
    await app.request("/today?strip=zzz");
    expect(got).toEqual([{}, { strip: "evening" }, { strip: "morning" }, {}]);
  });
});
