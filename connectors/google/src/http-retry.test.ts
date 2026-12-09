import { describe, expect, it } from "vitest";
import { GoogleApi, GoogleApiError, INTERACTIVE_RETRY_DELAYS_MS } from "./http.ts";

const auth = { accessToken: async () => "t", markOk: () => {} };
const reply = (status: number, body = "{}") => new Response(body, { status });

describe("GoogleApi 잠깐의 장애 다시 부르기", () => {
  it("503 뒤 200 이면 성공하고, 기다린 시간은 1초", async () => {
    const seq = [reply(503), reply(200, '{"ok":1}')];
    const waits: number[] = [];
    const api = new GoogleApi(auth, (async () => seq.shift()!) as typeof fetch, async (ms) => { waits.push(ms); });
    expect(await api.get("https://x.test/a")).toEqual({ ok: 1 });
    expect(waits).toEqual([1000]);
  });

  it("다섯 번 모두 503 이면 GoogleApiError 503", async () => {
    let calls = 0;
    const api = new GoogleApi(auth, (async () => { calls++; return reply(503); }) as typeof fetch, async () => {});
    await expect(api.get("https://x.test/a")).rejects.toMatchObject({ status: 503 });
    expect(calls).toBe(5);
  });

  it("404 는 다시 부르지 않는다", async () => {
    let calls = 0;
    const api = new GoogleApi(auth, (async () => { calls++; return reply(404); }) as typeof fetch, async () => {});
    await expect(api.get("https://x.test/a")).rejects.toBeInstanceOf(GoogleApiError);
    expect(calls).toBe(1);
  });

  it("사람 앞 길 순서(0.25·0.75초)를 주면 그만큼만 기다리고 세 번째에 포기", async () => {
    let calls = 0;
    const waits: number[] = [];
    const api = new GoogleApi(auth, (async () => { calls++; return reply(503); }) as typeof fetch, async (ms) => { waits.push(ms); }, INTERACTIVE_RETRY_DELAYS_MS);
    await expect(api.get("https://x.test/a")).rejects.toMatchObject({ status: 503 });
    expect(calls).toBe(3);
    expect(waits).toEqual([250, 750]);
  });
});
