// G2 배치 고치기 — 모모 웹 설정과 플러그인 폰 화면이 같이 쓴다(화면 그리기만 따로).
//   - 끌어 놓기: 화면 가장자리·가운데·다른 칸의 가장자리에 붙고(SNAP 안), 화면 밖으로는 못 나간다. 그림은 놓은 쪽 반에 따라 글을 붙이는 쪽이 바뀐다.
//   - 크기 손잡이: 그림은 크기 %, 글 칸(상태 줄·자막)은 폭.
//   - 설정 칸 목록(LAYOUT_SECTIONS): 두 화면이 같은 항목·이름·값으로 그린다.
import {
  EDGE,
  IMG_FULL_W,
  ITEM_IDS,
  itemSize,
  layoutKey,
  normalizeLayout,
  PAD,
  SCALE_RANGE,
  SCREEN_H,
  SCREEN_W,
  BAT_ICON_W,
  BAT_W,
  type G2Layout,
  type ItemId,
} from "./g2-layout.ts";

/** 이만큼(화면 픽셀) 안이면 붙는다 */
const SNAP = 6;
/** 칸 사이를 붙일 때 띄우는 틈 */
const NEXT_GAP = 2;

/** 붙은 선(미리보기에 점선으로) */
export interface Guides {
  x: number | null;
  y: number | null;
}

/** 칸 id 를 (x, y) 근처로 옮길 때 붙을 곳 */
export function snapPos(l: G2Layout, id: ItemId, x: number, y: number): { x: number; y: number; guides: Guides } {
  const { w, h } = itemSize(l, id);
  const text = id === "status" || id === "captions";
  // 가로: 화면 끝(글 칸은 글이 EDGE 에서 시작하게), 가운데
  const xs: [number, number][] = [
    [0, 0],
    [SCREEN_W - w, SCREEN_W],
    [(SCREEN_W - w) / 2, SCREEN_W / 2],
  ];
  if (text) xs.push([EDGE - PAD, EDGE - PAD], [SCREEN_W - (EDGE - PAD) - w, SCREEN_W - (EDGE - PAD)]);
  const ys: [number, number][] = [
    [0, 0],
    [SCREEN_H - h, SCREEN_H],
  ];
  for (const o of ITEM_IDS) {
    if (o === id || !l[o].on) continue;
    const b = { x: l[o].x, y: l[o].y, ...itemSize(l, o) };
    xs.push([b.x, b.x], [b.x + b.w - w, b.x + b.w], [b.x + b.w + NEXT_GAP, b.x + b.w], [b.x - w - NEXT_GAP, b.x]);
    ys.push([b.y, b.y], [b.y + b.h - h, b.y + b.h], [b.y + b.h + NEXT_GAP, b.y + b.h], [b.y - h - NEXT_GAP, b.y]);
  }
  const near = (v: number, cands: [number, number][]) => {
    let best: [number, number] | null = null;
    for (const c of cands) if (Math.abs(c[0] - v) <= SNAP && (!best || Math.abs(c[0] - v) < Math.abs(best[0] - v))) best = c;
    return best;
  };
  const sx = near(x, xs);
  const sy = near(y, ys);
  const nx = Math.round(Math.min(SCREEN_W - w, Math.max(0, sx ? sx[0] : x)));
  const ny = Math.round(Math.min(SCREEN_H - h, Math.max(0, sy ? sy[0] : y)));
  return { x: nx, y: ny, guides: { x: sx ? sx[1] : null, y: sy ? sy[1] : null } };
}

/** 칸 옮기기(붙이기 포함). 그림은 놓은 쪽 반으로 글을 붙인다. */
export function moveItem(l: G2Layout, id: ItemId, x: number, y: number): { layout: G2Layout; guides: Guides } {
  const p = snapPos(l, id, x, y);
  const next = normalizeLayout(l);
  next[id].x = p.x;
  next[id].y = p.y;
  if (id === "clock" || id === "weather" || id === "battery") next[id].align = p.x + itemSize(next, id).w / 2 < SCREEN_W / 2 ? "left" : "right";
  return { layout: normalizeLayout(next), guides: p.guides };
}

/** 크기 손잡이(칸 오른쪽 아래)를 가로 right 까지 끌었을 때. 그림은 폭으로 크기 %를, 글 칸은 폭을 정한다(높이는 줄 수로). */
export function resizeItem(l: G2Layout, id: ItemId, right: number): G2Layout {
  const next = normalizeLayout(l);
  if (id === "status" || id === "captions") {
    // 화면 오른쪽 끝(글 기준선)에 붙기
    let r = right;
    if (Math.abs(r - (SCREEN_W - (EDGE - PAD))) <= SNAP) r = SCREEN_W - (EDGE - PAD);
    else if (Math.abs(r - SCREEN_W) <= SNAP) r = SCREEN_W;
    next[id].w = r - next[id].x;
    return normalizeLayout(next);
  }
  const [lo, hi, step] = SCALE_RANGE[id];
  const full = id === "battery" ? (next.battery.percent ? BAT_W : BAT_ICON_W) : IMG_FULL_W;
  next[id].scale = Math.min(hi, Math.max(lo, Math.round((((right - next[id].x) / full) * 100) / step) * step));
  return normalizeLayout(next);
}

// ── 설정 칸 목록 ─────────────────────────────

type Value = string | number | boolean;
export type Field =
  | { kind: "toggle"; path: string; label: string }
  | { kind: "range"; path: string; label: string; min: number; max: number; step: number }
  | { kind: "seg"; path: string; label: string; options: readonly (readonly [Value, string])[] };

export interface Section {
  id: ItemId;
  title: string;
  fields: readonly Field[];
  /** 지금 배치에서 알려 줄 것(예: 너무 작아 날짜가 안 보임) */
  note?: (l: G2Layout) => string | null;
}

const range = (path: string, id: keyof typeof SCALE_RANGE): Field => ({ kind: "range", path, label: "크기", min: SCALE_RANGE[id][0], max: SCALE_RANGE[id][1], step: SCALE_RANGE[id][2] });

export const LAYOUT_SECTIONS: readonly Section[] = [
  {
    id: "clock",
    title: "시계",
    fields: [
      range("clock.scale", "clock"),
      { kind: "toggle", path: "clock.date", label: "날짜" },
      { kind: "seg", path: "clock.h24", label: "시간 표시", options: [[true, "24시간"], [false, "12시간"]] },
    ],
  },
  {
    id: "weather",
    title: "날씨",
    fields: [range("weather.scale", "weather"), { kind: "toggle", path: "weather.detail", label: "날씨 설명·최고/최저" }],
  },
  {
    id: "battery",
    title: "배터리",
    fields: [range("battery.scale", "battery"), { kind: "toggle", path: "battery.percent", label: "숫자(%)" }],
  },
  {
    id: "status",
    title: "상태 줄",
    fields: [
      range("status.scale", "status"),
      { kind: "seg", path: "status.conn", label: "연결 상태", options: [["always", "늘"], ["problem", "문제 있을 때만"], ["off", "끔"]] },
      { kind: "toggle", path: "status.rtt", label: "왕복 시간(ms)" },
      { kind: "toggle", path: "status.next", label: "다음 일정" },
      { kind: "toggle", path: "status.approvals", label: "승인 대기" },
    ],
    note: (l) => (l.status.scale !== 100 ? "100%는 글라스 글꼴로 바로 바뀌고, 다른 크기는 그림으로 그려 내용이 바뀔 때 최대 5초 늦게 보입니다." : null),
  },
  {
    id: "captions",
    title: "자막",
    fields: [
      { kind: "seg", path: "captions.lines", label: "줄 수", options: [1, 2, 3, 4, 5, 6].map((n) => [n, String(n)] as const) },
      {
        kind: "seg",
        path: "captions.hide",
        label: "자막 사라짐(새 말이 없을 때)",
        options: [[0, "안 함"], [3, "3초"], [5, "5초"], [10, "10초"], [20, "20초"], [30, "30초"], [60, "1분"]],
      },
      { kind: "seg", path: "captions.lang", label: "영어 자막", options: [["ko", "번역만"], ["orig", "원문만"], ["both", "둘 다"]] },
      { kind: "toggle", path: "captions.speakerBreak", label: "말하는 사람이 바뀌면 줄바꿈" },
    ],
  },
];

/** "clock.scale" 같은 길의 값 */
export function getAt(l: G2Layout, path: string): Value {
  const [id, key] = path.split(".") as [ItemId, string];
  return (l[id] as unknown as Record<string, Value>)[key]!;
}

/** 길의 값을 바꾼 새 배치. 켜는 칸이 화면 밖이거나 크기가 바뀌면 화면 안으로 들인다. */
export function setAt(l: G2Layout, path: string, v: Value): G2Layout {
  const next = normalizeLayout(l);
  const [id, key] = path.split(".") as [ItemId, string];
  const it = next[id] as unknown as Record<string, Value>;
  // 오른쪽에 붙은 그림은 크기가 바뀌어도 오른쪽 끝을 그대로
  const img = id === "clock" || id === "weather" || id === "battery" ? next[id] : null;
  const right = img ? img.x + itemSize(next, id).w : 0;
  it[key] = v;
  if (img && img.align === "right") img.x = right - itemSize(next, id).w;
  return normalizeLayout(next);
}

export const sameLayout = (a: G2Layout, b: G2Layout) => layoutKey(a) === layoutKey(b);
