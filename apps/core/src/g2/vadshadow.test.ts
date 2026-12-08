import { describe, expect, it } from "vitest";
import { VadShadow, type ShadowEvent } from "./vadshadow.ts";

const T0 = 1_800_000_000_000;

describe("Silero 판단만 기록", () => {
  it("Silero 로 여닫았다면 보냈을 시간: 말 구간마다 앞 0.5초~뒤 4초, 겹치면 이어 붙인다", () => {
    const ev: ShadowEvent[] = [];
    const s = new VadShadow((e) => ev.push(e), 500, 4000);
    s.region({ from: T0, to: T0 + 1000 }); // 게이트 T0-500 ~ T0+5000 = 5.5초
    s.region({ from: T0 + 3000, to: T0 + 4000 }); // ~T0+8000 → 3초 더
    s.region({ from: T0 + 20_000, to: T0 + 21_000 }); // 따로 5.5초
    expect(ev.map((e) => (e.kind === "region" ? e.gateMs : -1))).toEqual([5500, 3000, 5500]);
  });

  it("Soniox 가 알아들은 말이 Silero 게이트 밖이면 놓친 말로(이어진 낱말은 하나로), 안이면 아니다", () => {
    const ev: ShadowEvent[] = [];
    const s = new VadShadow((e) => ev.push(e), 500, 4000);
    s.region({ from: T0, to: T0 + 1000 });
    // 연결 시작 = T0 - 500. 낱말: 게이트 안(T0+200), 게이트 밖(T0+6000~6800, 두 낱말)
    s.finalTokens(T0 - 500, [
      { text: "안녕", start_ms: 700, end_ms: 1000, is_final: true },
      { text: "저기", start_ms: 6500, end_ms: 6900, is_final: true },
      { text: "요", start_ms: 6900, end_ms: 7300, is_final: true },
    ]);
    s.tick(T0 + 5000, null); // 아직 판단이 덜 됨 — 아무것도
    expect(ev.filter((e) => e.kind === "silero_miss")).toHaveLength(0);
    s.tick(T0 + 10_000, null);
    const miss = ev.filter((e) => e.kind === "silero_miss");
    expect(miss).toEqual([{ kind: "silero_miss", at: T0 + 6000, ms: 800, text: "저기요" }]);
  });

  it("Silero 가 지금 말하는 중이면 그 구간 안의 낱말은 놓친 것이 아니다", () => {
    const ev: ShadowEvent[] = [];
    const s = new VadShadow((e) => ev.push(e), 500, 4000);
    s.finalTokens(T0, [{ text: "네", start_ms: 1000, end_ms: 1300, is_final: true }]);
    s.tick(T0 + 10_000, T0 + 800);
    expect(ev).toHaveLength(0);
  });

  it("Silero 는 말인데 소리 크기로는 안 보낸 곳", () => {
    const ev: ShadowEvent[] = [];
    const s = new VadShadow((e) => ev.push(e), 500, 4000);
    s.sentRange(T0, T0 + 2000);
    s.region({ from: T0 + 1000, to: T0 + 3000 }); // 1초 안 보냄
    s.region({ from: T0 + 500, to: T0 + 1500 }); // 다 보냄
    s.tick(T0 + 10_000, null);
    expect(ev.filter((e) => e.kind === "energy_miss")).toEqual([{ kind: "energy_miss", at: T0 + 1000, ms: 1000 }]);
  });
});
