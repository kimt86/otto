import { describe, expect, it } from "vitest";
import { LocBuffer, MAX, toPoint } from "./location.ts";

describe("폰 위치 점", () => {
  it("SDK 위치 → 점: 좌표가 없거나 (0,0)이면 null, 시각이 초 단위면 ms 로, 없으면 지금", () => {
    expect(toPoint({ latitude: 37.5, longitude: 127, accuracy: 12, speed: 1.2, timestamp: 1_800_000_000_000 }, 5)).toEqual({ lat: 37.5, lon: 127, acc: 12, speed: 1.2, at: 1_800_000_000_000 });
    expect(toPoint({ latitude: 37.5, longitude: 127, timestamp: 1_800_000_000 }, 5)).toEqual({ lat: 37.5, lon: 127, at: 1_800_000_000_000 });
    expect(toPoint({ latitude: 37.5, longitude: 127 }, 42)).toEqual({ lat: 37.5, lon: 127, at: 42 });
    expect(toPoint({ latitude: 0, longitude: 0 }, 1)).toBeNull();
    expect(toPoint({ latitude: "37" as unknown, longitude: 127 }, 1)).toBeNull();
    expect(toPoint(null, 1)).toBeNull();
  });

  it("모아 두기: 같은 점 두 번은 하나, 상한을 넘으면 오래된 것부터 버림, 꺼내면 비고 보낸 수가 는다", () => {
    const b = new LocBuffer();
    b.push({ lat: 1, lon: 1, at: 1 });
    b.push({ lat: 1, lon: 1, at: 1 });
    expect(b.size).toBe(1);
    for (let i = 2; i < MAX + 10; i++) b.push({ lat: 1, lon: 1, at: i });
    expect(b.size).toBe(MAX);
    const out = b.take();
    expect(out[0]!.at).toBe(10);
    expect(b.size).toBe(0);
    expect(b.sent).toBe(MAX);
  });
});
