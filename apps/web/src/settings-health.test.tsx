// 설정 → 연결 「운동 자동 가져오기」 줄(F1-7): 처음 그리기·만들기/닫기 단추 일·토큰이 저장소에 안 남음
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { closeHealthIngest, healthIngestApi, healthIngestUrl, healthSummary, makeHealthToken } from "./health-ingest-api.ts";
import { HealthIngestCard } from "./settings-health.tsx";

describe("운동 자동 가져오기 줄", () => {
  it("처음 그리기: 불러오는 중, 주소·Garmin 안내, 토큰 값 없음", () => {
    const html = renderToStaticMarkup(<HealthIngestCard refreshKey={0} onError={() => {}} />);
    expect(html).toContain("운동 자동 가져오기");
    expect(html).toContain("불러오는 중");
    expect(html).toContain("/ingest/health");
    expect(html).toContain("Garmin Connect");
  });

  it("줄 글: 토큰 없음 / 있음", () => {
    expect(healthSummary({ configured: false, path: "/ingest/health" })).toBe("아직 토큰 없음");
    expect(healthSummary({ configured: true, path: "/ingest/health" })).toContain("토큰이 있어");
    expect(healthIngestUrl()).toMatch(/^https:\/\/.+\/ingest\/health$/);
  });

  it("만들기: 토큰 없으면 POST 한 번, 토큰을 돌려줌", async () => {
    const issue = vi.fn().mockResolvedValue({ token: "T0KEN", path: "/ingest/health" });
    const r = await makeHealthToken({ issue }, { configured: false, confirmed: false });
    expect(r).toEqual({ kind: "issued", token: "T0KEN", path: "/ingest/health" });
    expect(issue).toHaveBeenCalledTimes(1);
  });

  it("다시 만들기는 확인 뒤에만", async () => {
    const issue = vi.fn().mockResolvedValue({ token: "NEW", path: "/ingest/health" });
    expect(await makeHealthToken({ issue }, { configured: true, confirmed: false })).toEqual({ kind: "confirm" });
    expect(issue).not.toHaveBeenCalled();
    expect((await makeHealthToken({ issue }, { configured: true, confirmed: true })).kind).toBe("issued");
    expect(issue).toHaveBeenCalledTimes(1);
  });

  it("닫기: DELETE 한 번", async () => {
    const revoke = vi.fn().mockResolvedValue({ ok: true });
    await closeHealthIngest({ revoke });
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it("api 모듈은 맞는 경로·방법을 부르고 토큰을 localStorage·로그에 안 남긴다", async () => {
    const calls: [string, string][] = [];
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { setItem: (k: string, v: string) => store.set(k, v), getItem: () => null });
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init?: RequestInit) => {
        calls.push([init?.method ?? "GET", path]);
        return new Response(JSON.stringify({ token: "SECRET-T", path: "/ingest/health", configured: true, ok: true }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    await healthIngestApi.status();
    await healthIngestApi.issue();
    await healthIngestApi.revoke();
    expect(calls).toEqual([
      ["GET", "/api/health/ingest"],
      ["POST", "/api/health/ingest/token"],
      ["DELETE", "/api/health/ingest/token"],
    ]);
    expect(store.size).toBe(0);
    expect(JSON.stringify([...log.mock.calls, ...err.mock.calls])).not.toContain("SECRET-T");
    vi.unstubAllGlobals();
    log.mockRestore();
    err.mockRestore();
  });
});
