// 프로젝트 OTTO 한 줄(U42a) 시험: 캐시(두 번째 요청은 모델을 다시 부르지 않음)·재료가 바뀌면 1시간 뒤에만·동시 요청 한 번·모델 없음.
import { describe, expect, it, vi } from "vitest";
import { cleanOneLine, onelineKey, OneLineService, REFRESH_MIN_MS, type OneLineInput } from "./oneline.ts";

function setup(answer: string | null = "OTTO 비서 앱 — 요즘 시키기 라우터를 만드는 중") {
  const kv = new Map<string, string>();
  let now = Date.parse("2026-12-08T03:00:00Z");
  const ask = vi.fn(async () => answer);
  const svc = new OneLineService({ getKv: (k) => kv.get(k), setKv: (k, v) => void kv.set(k, v), ask, now: () => now });
  return { svc, ask, kv, tick: (ms: number) => (now += ms) };
}

const INPUT: OneLineInput = { name: "otto", repos: ["otto"], prompts: ["테스트 고쳐줘"], tasks: [] };

describe("OTTO 한 줄", () => {
  it("두 번째 요청은 모델을 다시 부르지 않는다(kv 캐시)", async () => {
    const { svc, ask, kv } = setup();
    expect(await svc.line("p1", INPUT)).toBe("OTTO 비서 앱 — 요즘 시키기 라우터를 만드는 중");
    expect(await svc.line("p1", INPUT)).toBe("OTTO 비서 앱 — 요즘 시키기 라우터를 만드는 중");
    expect(ask).toHaveBeenCalledTimes(1);
    expect(JSON.parse(kv.get(onelineKey("p1"))!)).toMatchObject({ line: expect.any(String), fp: expect.any(String) });
  });

  it("재료가 바뀌어도 1시간 안은 지난 줄, 지나면 다시 묻는다", async () => {
    const { svc, ask, tick } = setup();
    await svc.line("p1", INPUT);
    const changed = { ...INPUT, prompts: ["배포 스크립트 손봐줘"] };
    await svc.line("p1", changed);
    expect(ask).toHaveBeenCalledTimes(1);
    tick(REFRESH_MIN_MS + 1);
    await svc.line("p1", changed);
    expect(ask).toHaveBeenCalledTimes(2);
    await svc.line("p1", changed);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("같은 프로젝트 동시 요청은 한 번만 묻는다", async () => {
    const { svc, ask } = setup();
    const [a, b] = await Promise.all([svc.line("p1", INPUT), svc.line("p1", INPUT)]);
    expect(a).toBe(b);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("모델이 답을 못 하면 null(캐시하지 않음), 모델이 없으면 묻지 않음", async () => {
    const { svc, kv } = setup(null);
    expect(await svc.line("p1", INPUT)).toBeNull();
    expect(kv.size).toBe(0);
    const none = new OneLineService({ getKv: () => undefined, setKv: () => {}, ask: null });
    expect(await none.line("p1", INPUT)).toBeNull();
  });

  it("답 다듬기: 첫 줄·머리표·따옴표를 떼고 80자 안", () => {
    expect(cleanOneLine('- "가계부 정리 앱"\n둘째 줄')).toBe("가계부 정리 앱");
    expect(cleanOneLine("가".repeat(120))!.length).toBeLessThanOrEqual(80);
    expect(cleanOneLine("  \n ")).toBeNull();
  });
});
