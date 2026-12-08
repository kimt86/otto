// 첨부 동영상 첫 장면 기억(poster.ts) — 모모 nanalog/poster.test.ts 를 옮김. 캐시 이름만 OTTO 것(POSTER_CACHE)으로.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cachedPoster, POSTER_CACHE, resetPosters, savePoster } from "./poster.ts";

let stores: Map<string, Map<string, Response>>;
beforeEach(() => {
  stores = new Map();
  resetPosters();
  vi.stubGlobal("caches", {
    open: async (name: string) => {
      const m = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, m);
      return { match: async (k: string) => m.get(k)?.clone(), put: async (k: string, r: Response) => void m.set(k, r) };
    },
  });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:poster" }));
});
afterEach(() => vi.unstubAllGlobals());

describe("첫 장면 기억", () => {
  it("처음엔 load(동영상으로 받음), 담은 뒤엔 그림 — 기록 첫 장면 캐시(POSTER_CACHE)에", async () => {
    expect(POSTER_CACHE).toMatch(/^otto-/);
    expect(await cachedPoster("v1")).toEqual({ kind: "load" });
    await savePoster("v1", new Blob(["jpeg"], { type: "image/jpeg" }));
    expect([...stores.get(POSTER_CACHE)!.keys()]).toEqual(["/__poster/v1"]);
    expect(await cachedPoster("v1")).toEqual({ kind: "image", url: "blob:poster" });
  });

  it("못 푸는 형식은 「없음」으로 기억해 다시 받지 않는다", async () => {
    await savePoster("v2", null);
    expect(await cachedPoster("v2")).toEqual({ kind: "none" });
  });

  it("캐시를 못 쓰는 곳이면 늘 load", async () => {
    vi.stubGlobal("caches", undefined);
    await savePoster("v3", null);
    expect(await cachedPoster("v3")).toEqual({ kind: "load" });
  });
});
