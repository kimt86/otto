import { describe, expect, it } from "vitest";
import type { Caption } from "./captions.ts";
import { AudioRing, RollingLine } from "./rolling.ts";

const RATE = 16_000;
/** 말처럼 큰 소리(ms) / 조용(ms) */
const loud = (ms: number) => Int16Array.from({ length: (RATE * ms) / 1000 }, (_, i) => Math.round(9000 * Math.sin(i / 3) * (0.6 + 0.4 * Math.sin(i / 900))));
const quiet = (ms: number) => new Int16Array((RATE * ms) / 1000);
const tick = () => new Promise((r) => setTimeout(r, 0));

/** 100ms 조각으로 흘린다(글라스처럼) */
async function feed(line: RollingLine, t: { at: number }, pcm: Int16Array) {
  for (let i = 0; i < pcm.length; i += 1600) {
    line.push(pcm.subarray(i, i + 1600), t.at);
    t.at += 100;
    await tick();
  }
}

describe("롤링 자막(Qwen3 로 문단을 계속 다시 받아쓰기)", () => {
  it("말하는 동안 문단 처음부터 지금까지를 다시 받아써 중간 자막을 고쳐 가고, 말이 멈추면 같은 번호로 확정한다", async () => {
    const out: Caption[] = [];
    const lens: number[] = [];
    const line = new RollingLine(
      async (pcm) => {
        lens.push(pcm.length / RATE);
        return { text: `글자 ${lens.length}` };
      },
      (c) => void out.push(c),
    );
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, quiet(1000));
    await feed(line, t, loud(6000));
    const partials = out.filter((c) => !c.final);
    expect(partials.length).toBeGreaterThanOrEqual(2);
    // 받아쓰는 구간이 점점 길어진다(문단 처음부터 지금까지)
    expect(lens[lens.length - 1]!).toBeGreaterThan(lens[0]!);
    expect(new Set(partials.map((c) => c.id))).toEqual(new Set([1]));
    await feed(line, t, quiet(4000)); // 3초 넘게 조용 → 확정
    const finals = out.filter((c) => c.final);
    expect(finals).toHaveLength(1);
    expect(finals[0]).toMatchObject({ id: 1, final: true });
    // 다음 말은 다음 번호
    await feed(line, t, loud(3000));
    await feed(line, t, quiet(4000));
    expect(out.filter((c) => c.final).map((c) => c.id)).toEqual([1, 2]);
  });

  it("조용하기만 하면 받아쓰지 않는다(지어낸 말 방지)", async () => {
    let calls = 0;
    const line = new RollingLine(
      async () => {
        calls++;
        return { text: "x" };
      },
      () => {},
    );
    await feed(line, { at: 1_800_000_000_000 }, quiet(8000));
    expect(calls).toBe(0);
  });

  it("쉬지 않고 25초 넘게 이어지면 거기서 확정하고 이어서 다음 문단", async () => {
    const out: Caption[] = [];
    const line = new RollingLine(
      async (pcm) => ({ text: `길이 ${Math.round(pcm.length / RATE)}` }),
      (c) => void out.push(c),
    );
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(30_000));
    const finals = out.filter((c) => c.final);
    expect(finals.length).toBeGreaterThanOrEqual(1);
    expect(finals[0]!.id).toBe(1);
    expect(out.some((c) => c.id === 2)).toBe(true);
  });

  it("연결이 끊기면(flush) 하던 문단을 확정, 엔진이 실패하면 빈 확정(중간 자막을 지운다)", async () => {
    const out: Caption[] = [];
    let fail = false;
    const line = new RollingLine(
      async () => {
        if (fail) throw new Error("down");
        return { text: "말하는 중" };
      },
      (c) => void out.push(c),
    );
    const t = { at: 1_800_000_000_000 };
    await feed(line, t, loud(3000));
    fail = true;
    line.flush();
    await tick();
    await tick();
    expect(out.at(-1)).toMatchObject({ id: 1, final: true, text: "" });
  });

  it("AudioRing: 시각으로 구간을 꺼낸다", () => {
    const r = new AudioRing();
    r.push(new Int16Array(16_000).fill(1), 1000);
    r.push(new Int16Array(16_000).fill(2), 2000);
    const x = r.extract(1500, 2500);
    expect(x.length).toBe(16_000);
    expect(x[0]).toBe(1);
    expect(x[15_999]).toBe(2);
  });
});

describe("AudioRing.extractFilled(Soniox 연결 — 빈 곳은 무음, 샘플 칸 = 시각)", () => {
  it("길이가 소수 ms 인 조각이 이어져도 나눠 꺼낸 합이 한 번에 꺼낸 것과 같고 채움 0, 끊긴 곳만 0 으로 센다", () => {
    const ring = new AudioRing();
    const base = 1_800_000_000_000.25;
    let at = base;
    const parts: Int16Array[] = [];
    for (let i = 0; i < 10; i++) {
      const p = Int16Array.from({ length: 1601 }, (_, j) => 1 + ((i * 1601 + j) % 30000));
      ring.push(p, at);
      parts.push(p);
      at += (1601 / RATE) * 1000;
    }
    const all = ring.extractFilled(base, base, at);
    expect(all.filled).toBe(0);
    expect(all.pcm.length).toBe(16_010);
    expect(all.pcm.every((v) => v !== 0)).toBe(true);
    // 0.13초씩 잘라 꺼내 이어 붙여도 같다
    const cuts: Int16Array[] = [];
    let from = base;
    for (let to = base + 130; from < at; to += 130) {
      const x = ring.extractFilled(base, from, Math.min(to, at));
      expect(x.filled).toBe(0);
      cuts.push(x.pcm);
      from = Math.min(to, at);
    }
    expect(cuts.reduce((n, c) => n + c.length, 0)).toBe(16_010);
    // 끊김 2.5초 뒤 0.1초 → 그 자리 40000 칸이 0
    ring.push(Int16Array.from({ length: 1600 }, () => 7), at + 2500);
    const g = ring.extractFilled(base, at, at + 2600);
    expect(g.filled).toBe(40_000);
    expect(g.pcm.length).toBe(41_600);
    expect(g.pcm.subarray(0, 40_000).every((v) => v === 0)).toBe(true);
    expect(g.pcm.subarray(40_000).every((v) => v === 7)).toBe(true);
  });
});
