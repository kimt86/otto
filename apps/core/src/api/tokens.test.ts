// 토큰·구독 사용량 API(api/tokens.ts): 기간 이름, 이번 주기(cycle)는 구독 사용량 표본의 창 시작을 토큰 집계에 넘긴다.
import { describe, expect, it } from "vitest";
import type { TokenRange } from "@otto/shared";
import { tokenRoutes } from "./tokens.ts";

describe("GET /api/cc/tokens · /api/cc/sub-usage", () => {
  const calls: unknown[][] = [];
  const store = { summary: (...a: unknown[]) => (calls.push(a), { range: a[0] }) } as never;
  const sub = { summary: (r: TokenRange) => ({ range: r, sub: true }), cycleStart: () => "2026-11-11T14:00:00.845Z" } as never;

  it("cycle 은 창 시작 시각을 넘기고, 다른 기간은 넘기지 않는다. 옛 7d 도 받는다", async () => {
    const app = tokenRoutes(store, sub);
    for (const r of ["cycle", "today", "7d", "30d"]) expect((await app.request(`/cc/tokens?range=${r}`)).status).toBe(200);
    expect(calls).toEqual([
      ["cycle", "2026-11-11T14:00:00.845Z"],
      ["today", null],
      ["7d", null],
      ["30d", null],
    ]);
    expect(await (await app.request("/cc/sub-usage?range=cycle")).json()).toEqual({ range: "cycle", sub: true });
    expect((await app.request("/cc/tokens?range=week")).status).toBe(400);
    expect((await app.request("/cc/sub-usage?range=week")).status).toBe(400);
  });

  it("구독 사용량 저장소가 없으면 cycle 은 시작 없이(토큰 쪽이 최근 7일로)", async () => {
    calls.length = 0;
    await tokenRoutes(store).request("/cc/tokens?range=cycle");
    expect(calls).toEqual([["cycle", null]]);
  });
});
