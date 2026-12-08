import { describe, expect, it } from "vitest";
import { bandKey, bandPixels, BATTERY_STEPS, batteryStep, ICON, ICON_KINDS, iconPixels, parseBandKey, SPEAKER_ICONS, speakerIcon, type BandIcon } from "./icon.ts";

describe("날씨·우산 아이콘 모양(0.3.2, 0.3.3 우산 따로·마스크 뺌)", () => {
  it("여덟 가지: 해·해+구름·구름·안개·비·눈·번개 + 우산 — 마스크는 없다", () => {
    expect([...ICON_KINDS]).toEqual(["sun", "partly", "cloud", "fog", "rain", "snow", "storm", "umbrella"]);
    expect(ICON_KINDS as readonly string[]).not.toContain("mask");
  });

  it("크기 ICON×ICON(24, 글 줄 27px 안), 밝기 0~15, 밝은 점이 있고 가장자리에서 1px 안쪽", () => {
    expect(ICON).toBeLessThanOrEqual(27);
    for (const k of ICON_KINDS) {
      const p = iconPixels(k);
      expect(p.length).toBe(ICON * ICON);
      expect(Math.max(...p)).toBe(15);
      expect(p.every((v) => v >= 0 && v <= 15)).toBe(true);
      // 밝은 점(8 이상)이 20개 이상 — 1px 선 몇 개가 아니다
      expect(p.filter((v) => v >= 8).length, k).toBeGreaterThan(20);
      // 맨 가장자리 줄·칸은 거의 까맘(잘린 모양 없음)
      for (let i = 0; i < ICON; i++) {
        for (const v of [p[i]!, p[(ICON - 1) * ICON + i]!, p[i * ICON]!, p[i * ICON + ICON - 1]!]) expect(v, k).toBeLessThan(8);
      }
    }
  });

  it("서로 다르다: 어느 두 가지도 밝은 점이 40개 넘게 다르다", () => {
    const lit = (k: (typeof ICON_KINDS)[number]) => iconPixels(k).map((v) => (v >= 8 ? 1 : 0));
    for (let i = 0; i < ICON_KINDS.length; i++)
      for (let j = i + 1; j < ICON_KINDS.length; j++) {
        const a = lit(ICON_KINDS[i]!);
        const b = lit(ICON_KINDS[j]!);
        let diff = 0;
        for (let n = 0; n < a.length; n++) diff += a[n] === b[n] ? 0 : 1;
        expect(diff, `${ICON_KINDS[i]} ↔ ${ICON_KINDS[j]}`).toBeGreaterThan(40);
      }
  });

  it("같은 아이콘은 늘 같은 값", () => {
    for (const k of ICON_KINDS) expect(iconPixels(k)).toEqual(iconPixels(k));
  });

  it("띠 그림: 아이콘을 x 에 세로 가운데로, 나머지는 까맘. 빈 목록이면 모두 까맘, 넘치는 부분은 자른다", () => {
    const w = 200;
    const h = 24;
    const p = bandPixels([{ kind: "sun", x: 50 }], w, h);
    expect(p.length).toBe(w * h);
    const icon = iconPixels("sun");
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) expect(p[y * w + x]).toBe(x >= 50 && x < 50 + ICON ? icon[y * ICON + (x - 50)] : 0);
    expect(bandPixels([], w, h).every((v) => v === 0)).toBe(true);
    const cut = bandPixels([{ kind: "umbrella", x: w - 10 }], w, h);
    expect(cut.length).toBe(w * h);
    // 띠가 아이콘보다 높으면 세로 가운데
    const tall = bandPixels([{ kind: "fog", x: 0 }], 30, 30);
    expect(tall.slice(0, 3 * 30).every((v) => v === 0)).toBe(true);
  });
});

describe("배터리 그림(0.3.8~)", () => {
  it("칸이 늘수록 밝은 점이 늘고(0칸 = 테두리만), 칸마다 모양이 다르다", () => {
    const lit = (step: number) => iconPixels(`battery-${step}`).reduce((a, v) => a + (v >= 8 ? 1 : 0), 0);
    for (let k = 1; k <= BATTERY_STEPS; k++) expect(lit(k), `${k}칸`).toBeGreaterThan(lit(k - 1));
    expect(lit(0)).toBeGreaterThan(40);
    expect(batteryStep(100)).toBe(BATTERY_STEPS);
    expect(batteryStep(4)).toBe(0);
    expect(batteryStep(55)).toBe(6);
  });
});

describe("OTTO 아이콘(0.3.13~)", () => {
  it("앱 아이콘 꽃 — 가운데 점이 있고 밝은 점이 고르게(테두리 꽃잎)", () => {
    const p = iconPixels("momo");
    expect(p[12 * ICON + 12]).toBeGreaterThan(8);
    expect(p.filter((v) => v >= 8).length).toBeGreaterThan(100);
    expect(bandPixels([{ kind: "momo", x: 0 }], ICON, ICON)).toEqual(p);
  });
});

describe("자막 화자 그림(0.4.5~)", () => {
  const kinds = SPEAKER_ICONS.map((_, i) => `speaker-${i}` as BandIcon);
  it("동물 얼굴 열 가지(0.4.9~ 토끼·고양이·곰·병아리·강아지·돼지·개구리·쥐·여우·판다), 꽉 찬 그림 — 밝은 점 120개 넘게, 가장자리는 까맘", () => {
    expect([...SPEAKER_ICONS]).toEqual(["rabbit", "cat", "bear", "chick", "dog", "pig", "frog", "mouse", "fox", "panda"]);
    for (const k of kinds) {
      const p = iconPixels(k);
      expect(Math.max(...p)).toBe(15);
      expect(p.filter((v) => v >= 8).length, k).toBeGreaterThan(120);
      for (let i = 0; i < ICON; i++) for (const v of [p[i]!, p[(ICON - 1) * ICON + i]!, p[i * ICON]!, p[i * ICON + ICON - 1]!]) expect(v, k).toBeLessThan(8);
    }
  });

  it("서로 다르다: 어느 두 그림도 밝은 점이 60개 넘게 다르다", () => {
    const lit = (k: BandIcon) => iconPixels(k).map((v) => (v >= 8 ? 1 : 0));
    for (let i = 0; i < kinds.length; i++)
      for (let j = i + 1; j < kinds.length; j++) {
        const a = lit(kinds[i]!);
        const b = lit(kinds[j]!);
        let diff = 0;
        for (let n = 0; n < a.length; n++) diff += a[n] === b[n] ? 0 : 1;
        expect(diff, `${SPEAKER_ICONS[i]} ↔ ${SPEAKER_ICONS[j]}`).toBeGreaterThan(60);
      }
  });

  it("화자 번호 → 그림: 1번부터 차례로, 11번은 다시 1번 그림, 모르면 null, 숫자 아니면 글자 합으로 하나", () => {
    expect(speakerIcon("1")).toBe("speaker-0");
    expect(speakerIcon("2")).toBe("speaker-1");
    expect(speakerIcon("10")).toBe("speaker-9");
    expect(speakerIcon("11")).toBe("speaker-0");
    expect(speakerIcon(undefined)).toBeNull();
    expect(speakerIcon("")).toBeNull();
    expect(speakerIcon("x")).toMatch(/^speaker-\d$/);
  });

  it("띠 하나에 그림 여럿(위치 x·y) — 열쇠로 오가고, 빈 열쇠는 그림 없음", () => {
    const items = [
      { kind: "speaker-0" as BandIcon, x: 0, y: 1 },
      { kind: "speaker-3" as BandIcon, x: 0, y: 55 },
    ];
    expect(bandKey(items)).toBe("speaker-0@0@1|speaker-3@0@55");
    expect(parseBandKey(bandKey(items))).toEqual(items);
    expect(parseBandKey("sun@3|umbrella@120")).toEqual([
      { kind: "sun", x: 3 },
      { kind: "umbrella", x: 120 },
    ]);
    expect(parseBandKey("")).toEqual([]);
    const p = bandPixels(items, ICON, 81);
    const a = iconPixels("speaker-0");
    const d = iconPixels("speaker-3");
    for (let y = 0; y < ICON; y++)
      for (let x = 0; x < ICON; x++) {
        expect(p[(y + 1) * ICON + x]).toBe(a[y * ICON + x]);
        expect(p[(y + 55) * ICON + x]).toBe(d[y * ICON + x]);
      }
    // 줄 사이(그림 밖)는 까맘
    expect(p.slice(26 * ICON, 54 * ICON).every((v) => v === 0)).toBe(true);
  });
});
