import { describe, expect, it } from "vitest";
import { daySummary, runText, songText, stayText, visibleRuns } from "./sounds.ts";

const run = (from: string, minutes: number, main: string) => ({ from, to: new Date(Date.parse(from) + minutes * 60_000).toISOString(), main, minutes });

describe("소리 흐름 글", () => {
  it("토막 한 줄은 한국 시각, 하루 합계는 잡음을 빼고 많은 순", () => {
    const runs = [run("2026-10-27T05:02:00.000Z", 18, "music"), run("2026-10-27T05:20:00.000Z", 40, "noise"), run("2026-10-27T06:00:00.000Z", 62, "talk"), run("2026-10-27T08:00:00.000Z", 1, "music")];
    expect(runText(runs[0]!)).toBe("14:02~14:20, 음악, 18분");
    expect(runText(runs[2]!)).toBe("15:00~16:02, 말소리, 1시간 2분");
    expect(daySummary(runs)).toBe("말소리 1시간 2분, 음악 19분");
    expect(visibleRuns(runs, { hideNoise: true, minMinutes: 2 }).map((r) => r.main)).toEqual(["music", "talk"]);
    expect(visibleRuns(runs, { hideNoise: false, minMinutes: 1 })).toHaveLength(4);
    expect(stayText({ from: "2026-10-27T00:10:00.000Z", to: "2026-10-27T02:05:00.000Z", lat: 37.5007123, lon: 127.0365 })).toBe("09:10~11:05, 1시간 55분, 37.50071, 127.03650");
    const name = { region: "역삼1동", regionFull: null, place: "스타벅스 역삼점", category: "카페", distance: 20, others: [] };
    expect(stayText({ from: "2026-10-27T00:10:00.000Z", to: "2026-10-27T00:40:00.000Z", lat: 1, lon: 1, name })).toBe("09:10~09:40, 30분, 스타벅스 역삼점(카페), 역삼1동");
    expect(stayText({ from: "2026-10-27T00:10:00.000Z", to: "2026-10-27T00:40:00.000Z", lat: 1, lon: 1, name: { ...name, place: null, category: null } })).toBe("09:10~09:40, 30분, 역삼1동");
  });

  it("songText: 한국 시각 + 가수 — 제목", () => {
    expect(songText({ at: "2026-10-29T05:05:30.000Z", artist: "아이유", title: "밤편지" })).toBe("14:05 아이유 — 밤편지");
  });
});
