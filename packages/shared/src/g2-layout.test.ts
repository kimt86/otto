import { describe, expect, it } from "vitest";
import { getAt, LAYOUT_SECTIONS, moveItem, resizeItem, setAt, snapPos } from "./g2-edit.ts";
import {
  applyPreset,
  arrange,
  BAT_W,
  DEFAULT_LAYOUT,
  ITEM_IDS,
  itemSize,
  layoutBoxes,
  LINE_H,
  normalizeLayout,
  overlaps,
  PRESETS,
  SCREEN_H,
  SCREEN_W,
  statusTiles,
  toLegacy,
  type Box,
  type LegacyLayout,
} from "./g2-layout.ts";

const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (b: Box) => b.x >= 0 && b.y >= 0 && b.x + b.w <= SCREEN_W && b.y + b.h <= SCREEN_H;

/** 0.1.15 까지의 배치 계산(그대로 옮겨 둠) — 예전 배치가 같은 화면으로 옮겨지는지 비교 */
function legacyBoxes(l: LegacyLayout) {
  const SLACK = LINE_H;
  const w = Math.round((288 * l.scale) / 100);
  const h = Math.round((112 * l.scale) / 100);
  const top = l.info === "top";
  const imgs = l.clock || l.weather;
  const imgY = top ? 0 : SCREEN_H - h;
  let clockX = 0;
  let weatherX = SCREEN_W - w;
  const both = l.clock && l.weather;
  const gap = Math.min(8, SCREEN_W - 2 * w);
  if (l.align === "left") {
    clockX = 0;
    weatherX = both ? w + gap : 0;
  } else if (l.align === "right") {
    weatherX = SCREEN_W - w;
    clockX = both ? SCREEN_W - 2 * w - gap : SCREEN_W - w;
  }
  const statusH = LINE_H + 8;
  const statusY = top ? (imgs ? h + 2 : 0) : (imgs ? imgY - 2 : SCREEN_H) - statusH;
  const infoH = l.status ? (top ? statusY + statusH : SCREEN_H - statusY) : imgs ? h + 2 : 0;
  const need = l.lines * LINE_H + 8;
  const capH = Math.max(need, Math.min(need + SLACK, SCREEN_H - infoH - 2));
  return {
    clock: l.clock ? { x: clockX, y: imgY, w, h } : null,
    weather: l.weather ? { x: weatherX, y: imgY, w, h } : null,
    status: l.status ? { x: 4, y: statusY, w: SCREEN_W - 4 - 104, h: statusH } : null,
    battery: l.status ? { x: SCREEN_W - 104, y: statusY + Math.round((statusH - 28) / 2), w: 104, h: 28 } : null,
    captions: l.captions ? { x: 4, y: top ? SCREEN_H - capH : 0, w: SCREEN_W - 8, h: capH } : null,
    pad: 4,
  };
}

describe("G2 글라스 배치: 예전 배치 옮기기", () => {
  it("예전 배치는 모든 조합에서 같은 칸으로 옮겨진다(아래·상태 줄 없음일 때 자막 여유만 2px 차이)", () => {
    for (const info of ["top", "bottom"] as const)
      for (const align of ["spread", "left", "right"] as const)
        for (const scale of [50, 70, 100])
          for (const lines of [1, 2, 3, 4])
            for (const clock of [true, false])
              for (const weather of [true, false])
                for (const status of [true, false])
                  for (const captions of [true, false]) {
                    const old: LegacyLayout = { scale, clock, weather, status, captions, info, align, lines, hide: 10 };
                    const want = legacyBoxes(old);
                    const got = layoutBoxes(normalizeLayout(old));
                    expect({ ...got, captions: null }).toEqual({ ...want, captions: null });
                    if (want.captions) {
                      expect(got.captions).toMatchObject({ x: want.captions.x, y: want.captions.y, w: want.captions.w });
                      expect(Math.abs(got.captions!.h - want.captions.h)).toBeLessThanOrEqual(info === "bottom" && !status ? 2 : 0);
                    }
                  }
  });

  it("사용자의 지금 배치(2026-10-20)도 그대로, 사라짐은 기본 10초", () => {
    const old = { scale: 50, clock: true, weather: true, status: true, captions: true, info: "top", align: "spread", lines: 3 } as const;
    const l = normalizeLayout(old);
    expect(layoutBoxes(l)).toEqual(legacyBoxes({ ...old, hide: 10 }));
    expect(l.captions.hide).toBe(10);
    expect(l.clock).toMatchObject({ scale: 50, date: true, h24: true, align: "left" });
  });

  it("옛 플러그인에는 대략의 예전 배치로", () => {
    expect(toLegacy(DEFAULT_LAYOUT)).toEqual({ scale: 70, clock: true, weather: true, status: true, captions: true, info: "top", align: "spread", lines: 3, hide: 10 });
    const l = setAt(setAt(DEFAULT_LAYOUT, "captions.lines", 6), "captions.hide", 20);
    expect(toLegacy(l)).toMatchObject({ lines: 4, hide: 10 });
  });
});

describe("G2 글라스 배치 v2", () => {
  it("기본: 처음보다 30% 작은 그림이 위 양 끝에, 상태 줄은 그 아래, 자막 세 줄(0.1.25~, 예전 두 줄) + 여유 한 줄은 맨 아래", () => {
    const b = layoutBoxes(DEFAULT_LAYOUT);
    expect(b.clock).toEqual({ x: 0, y: 0, w: 202, h: 78 });
    expect(b.weather).toEqual({ x: SCREEN_W - 202, y: 0, w: 202, h: 78 });
    expect(b.status).toEqual({ x: 4, y: 80, w: SCREEN_W - 4 - BAT_W, h: 35 });
    expect(b.battery).toEqual({ x: SCREEN_W - BAT_W, y: 84, w: BAT_W, h: 28 });
    expect(DEFAULT_LAYOUT.captions.lines).toBe(3);
    expect(b.captions).toEqual({ x: 4, y: SCREEN_H - (4 * LINE_H + 8), w: SCREEN_W - 8, h: 4 * LINE_H + 8 });
    // 자막 칸이 상태 줄 아래에서 시작한다(겹치지 않음)
    expect(b.captions!.y).toBeGreaterThanOrEqual(b.status!.y + b.status!.h);
    // 저장해 둔 배치는 그대로(예전 v1 배치의 줄 수도)
    expect(normalizeLayout({ lines: 2 }).captions.lines).toBe(2);
    expect(normalizeLayout(setAt(DEFAULT_LAYOUT, "captions.lines", 2)).captions.lines).toBe(2);
  });

  it("모르는 값은 기본값, 범위 밖은 끝으로, 화면 밖은 안으로", () => {
    expect(normalizeLayout({ v: 2 })).toEqual(DEFAULT_LAYOUT);
    const l = normalizeLayout({ v: 2, clock: { scale: 7, x: -50, y: 999 }, battery: { scale: 999 }, captions: { lines: 9, hide: 7, w: 10, lang: "x" } });
    expect(l.clock).toMatchObject({ scale: 40, x: 0, y: SCREEN_H - itemSize(l, "clock").h });
    expect(l.battery.scale).toBe(160);
    expect(l.captions).toMatchObject({ lines: 6, hide: DEFAULT_LAYOUT.captions.hide, w: 160, lang: "ko" });
  });

  it("작은 글 줄을 끄면 그림이 낮아지고, 숫자를 끄면 배터리가 좁아진다", () => {
    expect(itemSize(setAt(DEFAULT_LAYOUT, "clock.date", false), "clock").h).toBe(Math.round(84 * 0.7));
    expect(itemSize(setAt(DEFAULT_LAYOUT, "battery.percent", false), "battery").w).toBe(48);
    // 오른쪽에 붙은 배터리는 좁아져도 오른쪽 끝 그대로
    const b = layoutBoxes(setAt(DEFAULT_LAYOUT, "battery.percent", false)).battery!;
    expect(b.x + b.w).toBe(SCREEN_W);
  });

  it("미리 만든 배치와 정렬은 어떤 경우에도 화면 안, 겹침 없음. 취향(사라짐·12시간)은 그대로", () => {
    const mine = setAt(setAt(DEFAULT_LAYOUT, "captions.hide", 3), "clock.h24", false);
    for (const p of PRESETS) {
      const l = applyPreset(mine, p.id);
      expect(overlaps(l)).toEqual([]);
      for (const b of Object.values(layoutBoxes(l))) if (b && typeof b === "object") expect(inside(b)).toBe(true);
      expect(l.captions.hide).toBe(3);
      expect(l.clock.h24).toBe(false);
    }
    expect(applyPreset(mine, "info").captions.on).toBe(false);
    // 최소(날짜 끔) 다음에 정보만을 골라도 날짜·날씨 설명은 다시 보인다
    expect(applyPreset(applyPreset(mine, "minimal"), "info")).toMatchObject({ clock: { date: true }, weather: { detail: true } });
    expect(applyPreset(mine, "captions").captions.lines).toBe(5);
    for (const info of ["top", "bottom"] as const)
      for (const align of ["spread", "left", "right"] as const)
        for (const lines of [1, 6]) {
          const l = arrange(setAt(DEFAULT_LAYOUT, "captions.lines", lines), info, align);
          const boxes = Object.values(layoutBoxes(l)).filter((b): b is Box => !!b && typeof b === "object");
          for (const b of boxes) expect(inside(b)).toBe(true);
          if (lines === 1) for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) expect(overlap(boxes[i]!, boxes[j]!)).toBe(false);
        }
  });

  it("상태 줄 크기: 높이가 따라 바뀌고, 정렬하면 배터리와 한 줄 가운데. 그림으로 그릴 땐 288 폭 이하 칸으로 나눈다", () => {
    const l = arrange(setAt(DEFAULT_LAYOUT, "status.scale", 150), "top", "spread");
    const b = layoutBoxes(l);
    expect(b.status!.h).toBe(Math.round(35 * 1.5));
    expect(Math.abs(b.battery!.y + b.battery!.h / 2 - (b.status!.y + b.status!.h / 2))).toBeLessThanOrEqual(1);
    expect(overlaps(l)).toEqual([]);
    expect(statusTiles({ x: 4, y: 80, w: 468, h: 52 })).toEqual([
      { x: 4, y: 80, w: 234, h: 52 },
      { x: 238, y: 80, w: 234, h: 52 },
    ]);
    expect(statusTiles({ x: 4, y: 80, w: 200, h: 52 })).toHaveLength(1);
    expect(normalizeLayout({ v: 2, status: { scale: 999, conn: "off" } }).status).toMatchObject({ scale: 160, conn: "off", rtt: true });
    // 예전 저장값의 Claude Code 칸(cc)은 버린다(상태 줄에서 뺌), 나머지 고른 것은 그대로
    const old = normalizeLayout({ v: 2, status: { cc: true, next: false, approvals: true } }).status;
    expect(old).not.toHaveProperty("cc");
    expect(old).toMatchObject({ next: false, approvals: true });
  });

  it("그림 칸은 어떤 배치에서도 4개까지 — 그림으로 그리는 상태 줄은 남은 칸만큼만 넓어진다", () => {
    const count = (l: ReturnType<typeof normalizeLayout>) => {
      const b = layoutBoxes(l);
      const others = [b.clock, b.weather, b.battery].filter(Boolean).length;
      return others + (b.status && l.status.scale !== 100 ? statusTiles(b.status).length : 0);
    };
    for (const scale of [70, 100, 160])
      for (const clock of [true, false])
        for (const weather of [true, false])
          for (const battery of [true, false]) {
            const l = normalizeLayout({ ...DEFAULT_LAYOUT, clock: { ...DEFAULT_LAYOUT.clock, on: clock }, weather: { ...DEFAULT_LAYOUT.weather, on: weather }, battery: { ...DEFAULT_LAYOUT.battery, on: battery }, status: { ...DEFAULT_LAYOUT.status, scale, w: 576 } });
            expect(count(l)).toBeLessThanOrEqual(4);
          }
    // 사용자이 겪은 배치: 시계·날씨·배터리 + 상태 줄 70% 폭 468 → 한 칸(288)으로
    const l = setAt(DEFAULT_LAYOUT, "status.scale", 70);
    expect(l.status.w).toBe(288);
  });

  it("자막 칸 여유 줄은 아래 칸에 막히면 남는 만큼만", () => {
    const l = arrange(DEFAULT_LAYOUT, "bottom", "spread");
    const b = layoutBoxes(l);
    expect(b.captions!.y).toBe(0);
    expect(b.captions!.y + b.captions!.h).toBeLessThanOrEqual(b.status!.y - 2);
  });

  it("조용하면 화면 비우기(blank, 0.1.26~): 기본 켬, 없거나(옛 core·옛 저장값·예전 배치) 이상한 값이면 켬, 끈 값은 그대로", () => {
    expect(DEFAULT_LAYOUT.blank).toBe(true);
    const { blank: _b, ...old } = DEFAULT_LAYOUT;
    expect(normalizeLayout(old).blank).toBe(true);
    expect(normalizeLayout({ ...DEFAULT_LAYOUT, blank: "no" }).blank).toBe(true);
    expect(normalizeLayout({ scale: 70 }).blank).toBe(true);
    const off = normalizeLayout({ ...DEFAULT_LAYOUT, blank: false });
    expect(off.blank).toBe(false);
    // 배치 고치기·미리 만든 배치·정렬은 이 취향을 그대로 둔다
    for (const p of PRESETS) expect(applyPreset(off, p.id).blank).toBe(false);
    expect(arrange(off, "bottom", "left").blank).toBe(false);
    expect(setAt(off, "captions.lines", 2).blank).toBe(false);
    expect(moveItem(off, "clock", 100, 100).layout.blank).toBe(false);
    // 옛 플러그인(0.1.15 까지)에 보내는 예전 배치에는 없다
    expect("blank" in toLegacy(off)).toBe(false);
  });
});

describe("G2 배치 고치기", () => {
  it("끌어 놓으면 가장자리·다른 칸 끝에 붙고 화면 밖으로는 못 나간다", () => {
    const l = DEFAULT_LAYOUT;
    // 왼쪽 끝 근처 → 0 에 붙음, 4 근처는 상태 줄·자막 칸 왼쪽 끝(4)에
    expect(snapPos(l, "clock", 1, 40)).toMatchObject({ x: 0, guides: { x: 0 } });
    expect(snapPos(l, "clock", 6, 40)).toMatchObject({ x: 4, guides: { x: 4 } });
    // 밖으로 → 화면 안
    expect(snapPos(l, "clock", -100, -100)).toMatchObject({ x: 0, y: 0 });
    expect(snapPos(l, "clock", 9999, 9999)).toMatchObject({ x: SCREEN_W - 202, y: SCREEN_H - 78 });
    // 날씨 왼쪽 끝 바로 앞(틈 2px)으로 붙기
    const near = snapPos(l, "clock", SCREEN_W - 202 - 202 - 5, 100);
    expect(near.x).toBe(SCREEN_W - 202 - 202 - 2);
  });

  it("그림을 오른쪽 반에 놓으면 글을 오른쪽에 붙인다", () => {
    const { layout } = moveItem(DEFAULT_LAYOUT, "clock", 360, 100);
    expect(layout.clock.align).toBe("right");
    expect(moveItem(layout, "clock", 10, 100).layout.clock.align).toBe("left");
  });

  it("크기 손잡이: 그림은 크기 %(단계에 맞춤), 글 칸은 폭", () => {
    expect(resizeItem(DEFAULT_LAYOUT, "clock", 288).clock.scale).toBe(100);
    expect(resizeItem(DEFAULT_LAYOUT, "clock", 140).clock.scale).toBe(50);
    expect(resizeItem(DEFAULT_LAYOUT, "clock", 1).clock.scale).toBe(40);
    expect(resizeItem(DEFAULT_LAYOUT, "captions", 300).captions.w).toBe(296);
    expect(resizeItem(DEFAULT_LAYOUT, "captions", SCREEN_W - 2).captions.w).toBe(SCREEN_W - 8);
  });

  it("설정 칸 목록의 길은 모두 배치에 있는 값이고, 바꾸면 그 값이 된다", () => {
    for (const s of LAYOUT_SECTIONS) {
      expect(ITEM_IDS).toContain(s.id);
      for (const f of s.fields) {
        expect(getAt(DEFAULT_LAYOUT, f.path)).toBeDefined();
        const v = f.kind === "toggle" ? !getAt(DEFAULT_LAYOUT, f.path) : f.kind === "range" ? f.max : f.options.at(-1)![0];
        expect(getAt(setAt(DEFAULT_LAYOUT, f.path, v), f.path)).toBe(v);
      }
    }
  });
});
