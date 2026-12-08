// G2 글라스 화면 배치 — 모모 웹(설정 → G2 글라스)·플러그인 폰 화면에서 고르고, core 가 저장해 플러그인으로 보낸다. 플러그인·웹 미리보기가 같은 계산을 쓴다.
// 화면 576×288. 글자 줄 높이는 27px 고정(펌웨어 LVGL, evenhub-templates text-heavy) — 글자 크기는 못 바꿔서 그림(시계·날씨·배터리)만 크기를 바꾼다.
// 칸 제한(SDK 0.0.16 README): 칸 12개까지(글 칸 8개), 그림 칸은 20~288 × 20~144.
// zod 없이 둔다(플러그인 번들에 들어간다).
//
// v2(2026-10-20 사용자: "각종 표시/숨김·크기·위치·자막 사라짐 시간 등 다양하게"): 칸마다 위치(x, y)·크기·세부 설정을 따로 둔다.
// 위치는 끌어 놓아 정하고(g2-edit.ts), 예전처럼 한 번에 정렬하는 arrange() 도 있다.
// 예전 배치(v1: scale·info·align·lines…)는 normalizeLayout 이 같은 화면의 v2 로 옮긴다(arrange 가 예전 계산 그대로).

export const SCREEN_W = 576;
export const SCREEN_H = 288;
export const LINE_H = 27;
/** 시계·날씨 그림의 원래 크기(100%) */
export const IMG_FULL_W = 288;
export const IMG_FULL_H = 112;
/** 아래 작은 글 줄(날짜·날씨 설명)을 끈 그림 높이(100%) — 큰 글 바닥선 76 + 여유 */
export const IMG_SHORT_H = 84;

/** 글 칸 안쪽 여백(글 폭 = w - 2*PAD) */
export const PAD = 4;
const GAP = 8;
/**
 * 화면 가장자리 여백 — 모든 글·그림이 같은 선에서 시작하고 끝나게(2026-10-19 사용자: "삐져나오지 않게 정렬").
 * 글 칸은 x = EDGE - PAD 에서 시작해 글이 EDGE 에서, 그림 안의 글도 칸 가장자리에서 EDGE(화면 픽셀) 안쪽에.
 */
export const EDGE = 8;
/**
 * 자막 칸 여유: 한 줄 더. 글은 정한 줄 수에 맞춰 보내지만(fitLines) 글라스가 실제로 줄을 바꾸는 곳이 계산과 달라
 * 순간적으로 한 줄이 늘면 스크롤이 생기고 새 글이 아래로 숨었다(2026-10-19 사용자: 10px 여유로도 "순간적으로 4줄"). 아래가 막혔으면 남는 만큼만.
 */
const CAP_SLACK = LINE_H;
/** 배터리 그림(100%) — 글라스 글꼴엔 배터리 기호가 없어 그림으로 그린다(g2-draw.ts renderBattery) */
// 104: "100%" 일 때 96 으로는 몸통 왼쪽 선이 칸 끝 1px 에 붙어 글라스에서 잘렸다(2026-10-20 사용자)
export const BAT_W = 104;
/** 숫자(%) 없이 배터리만 */
export const BAT_ICON_W = 48;
export const BAT_H = 28;
const STATUS_H = LINE_H + 2 * PAD;

/** 자막 사라짐(초) 고를 수 있는 값 — 0 이면 안 지움 */
export const HIDE_OPTIONS = [0, 3, 5, 10, 20, 30, 60] as const;
export const MAX_LINES = 6;
/** 그림 크기 % [가장 작게, 가장 크게, 단계] */
export const SCALE_RANGE = { clock: [40, 100, 5], weather: [40, 100, 5], battery: [80, 160, 10], status: [70, 160, 10] } as const;
/** 상태 줄을 그림으로 그릴 때 그림 한 칸 폭 한도(SDK 20~288) — 넓으면 이 폭 이하로 나눠 여러 칸 */
export const IMG_MAX_W = 288;
/**
 * 한 화면의 그림 칸은 4개까지(SDK d.ts CreateStartUpPageContainer: imageObject 최대 4).
 * 2026-10-20 상태 줄 70%(그림 두 칸) + 시계·날씨·배터리 = 5칸으로 글라스가 화면을 받지 않아 마이크도 안 켜졌다(시뮬레이터는 받아 줌).
 */
export const MAX_IMAGES = 4;
/** 상태 줄 말고 켠 그림 칸 수 */
const otherImages = (l: G2Layout) => [l.clock.on, l.weather.on, l.battery.on].filter(Boolean).length;
/** 그림으로 그리는 상태 줄이 쓸 수 있는 가장 넓은 폭(남은 그림 칸 수 × 288) */
export const statusImageMaxW = (l: G2Layout) => Math.max(1, MAX_IMAGES - otherImages(l)) * IMG_MAX_W;
/** 상태 줄 크기: 100% 는 글라스 글꼴(글 칸, 바로 바뀜), 다른 크기는 그림(바뀔 때 조금 늦음) */
export const statusAsImage = (l: G2Layout) => l.status.scale !== 100;
/** 상태 줄 그림을 나눌 칸들(가로) */
export function statusTiles(b: Box): Box[] {
  const n = Math.ceil(b.w / IMG_MAX_W);
  const w = Math.ceil(b.w / n);
  return Array.from({ length: n }, (_, i) => ({ x: b.x + i * w, y: b.y, w: Math.min(w, b.w - i * w), h: b.h }));
}
/** 글 칸 가장 좁게 */
export const MIN_W = { status: 120, captions: 160 } as const;

export type Align = "left" | "right";
export type ItemId = "clock" | "weather" | "battery" | "status" | "captions";
export type ImageId = "clock" | "weather" | "battery";
export const ITEM_IDS: readonly ItemId[] = ["clock", "weather", "battery", "status", "captions"];
export const ITEM_NAMES: Record<ItemId, string> = { clock: "시계", weather: "날씨", battery: "배터리", status: "상태 줄", captions: "자막" };

interface Placed {
  on: boolean;
  /** 칸 왼쪽 위(화면 픽셀) */
  x: number;
  y: number;
}
interface ImageItem extends Placed {
  /** 크기 % — SCALE_RANGE */
  scale: number;
  /** 그림 안의 글을 붙이는 쪽(끌어 놓으면 화면 반쪽에 따라 바뀐다) */
  align: Align;
}
export interface ClockItem extends ImageItem {
  /** 아래 날짜 줄 */
  date: boolean;
  h24: boolean;
}
export interface WeatherItem extends ImageItem {
  /** 아래 작은 글 줄(날씨 설명·최고/최저·비·곳) */
  detail: boolean;
}
export interface BatteryItem extends ImageItem {
  /** 숫자(72%) */
  percent: boolean;
}
export interface StatusItem extends Placed {
  w: number;
  /** 크기 % — SCALE_RANGE.status. 100 이면 글라스 글꼴, 아니면 그림 */
  scale: number;
  /** 연결 상태: 늘 / 문제 있을 때만(끊김·느림·소리 없음…) / 끔 */
  conn: "always" | "problem" | "off";
  /** 연결 상태 옆 왕복 시간(85ms) */
  rtt: boolean;
  next: boolean;
  approvals: boolean;
}
export interface CaptionsItem extends Placed {
  w: number;
  /** 줄 수 — 1~MAX_LINES */
  lines: number;
  /** 새 말이 이만큼(초) 없으면 글라스 자막을 지운다 — 0 이면 안 지움. HIDE_OPTIONS 중 하나 */
  hide: number;
  /** 영어 말: 번역만 / 원문만 / 둘 다 */
  lang: "ko" | "orig" | "both";
  /** 말하는 사람이 바뀌면 줄을 바꾼다 */
  speakerBreak: boolean;
}

export interface G2Layout {
  v: 2;
  /**
   * 조용하면 화면 비우기(2026-10-26 사용자, 플러그인 0.1.26~ — research/2026-10-26-안경-화면끄기/계획.md H-D1~H-D5):
   * 마지막 자막·힌트 뒤 captions.hide 초가 지나면 시계·날씨·배터리·상태 줄까지 비우고(연결 문제면 상태 줄만), 말·힌트가 오면 글만 띄운다.
   * 비운 화면에서 한 번 누르면 전체 화면. captions.hide 가 0 이면 비우지 않는다. 값이 없으면(옛 core·옛 저장값) 켬.
   */
  blank: boolean;
  clock: ClockItem;
  weather: WeatherItem;
  battery: BatteryItem;
  status: StatusItem;
  captions: CaptionsItem;
}

/** 예전 배치(0.1.15 까지) — 옮기기와, 옛 플러그인에 보낼 때만 */
export interface LegacyLayout {
  scale: number;
  clock: boolean;
  weather: boolean;
  status: boolean;
  captions: boolean;
  info: "top" | "bottom";
  align: "spread" | "left" | "right";
  lines: number;
  hide: number;
}
/**
 * 기본값(예전 배치에 없는 칸도 이것으로). 자막 줄 수 2 → 3(2026-10-24, 플러그인 0.1.25 — 사용자 결정): 할 일 힌트를 끈 뒤 정보 힌트 상자(3줄)가 떠도
 * 자막이 한 줄 보이게(상자는 여유 줄을 빌려 쓴다 — apps/g2/src/hint.ts). 저장해 둔 배치(kv g2.layout·플러그인 저장소)는 그대로다.
 */
const LEGACY_DEFAULT: LegacyLayout = { scale: 70, clock: true, weather: true, status: true, captions: true, info: "top", align: "spread", lines: 3, hide: 10 };
const LEGACY_HIDE = [0, 5, 10, 30];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutBoxes {
  clock: Box | null;
  weather: Box | null;
  battery: Box | null;
  status: Box | null;
  captions: Box | null;
  /** 글 칸 안쪽 여백(글 폭 = w - 2*pad) */
  pad: number;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const capNeed = (lines: number) => lines * LINE_H + 2 * PAD;

/** 칸 크기(자막은 줄 수만큼 — 여유 줄 빼고) */
export function itemSize(l: G2Layout, id: ItemId): { w: number; h: number } {
  switch (id) {
    case "clock":
    case "weather": {
      const it = l[id];
      const small = id === "clock" ? l.clock.date : l.weather.detail;
      return { w: Math.round((IMG_FULL_W * it.scale) / 100), h: Math.round(((small ? IMG_FULL_H : IMG_SHORT_H) * it.scale) / 100) };
    }
    case "battery":
      return { w: Math.round(((l.battery.percent ? BAT_W : BAT_ICON_W) * l.battery.scale) / 100), h: Math.round((BAT_H * l.battery.scale) / 100) };
    case "status":
      return { w: l.status.w, h: Math.round((STATUS_H * l.status.scale) / 100) };
    case "captions":
      return { w: l.captions.w, h: capNeed(l.captions.lines) };
  }
}

/** 배치 → 칸 위치(켠 것만). 자막 칸은 아래가 비어 있으면 한 줄 여유를 더 둔다. */
export function layoutBoxes(l: G2Layout): LayoutBoxes {
  const out: LayoutBoxes = { clock: null, weather: null, battery: null, status: null, captions: null, pad: PAD };
  for (const id of ITEM_IDS) if (l[id].on && id !== "captions") out[id] = { x: l[id].x, y: l[id].y, ...itemSize(l, id) };
  if (l.captions.on) {
    const c = l.captions;
    const need = capNeed(c.lines);
    // 아래로 처음 막히는 곳: 자막 칸보다 아래에서 시작하고 가로로 겹치는 칸
    let limit = SCREEN_H;
    for (const id of ITEM_IDS) {
      const b = out[id as Exclude<ItemId, "captions">];
      if (!b || id === "captions") continue;
      if (b.y >= c.y && b.x < c.x + c.w && b.x + b.w > c.x) limit = Math.min(limit, b.y - 2);
    }
    out.captions = { x: c.x, y: c.y, w: c.w, h: Math.max(need, Math.min(need + CAP_SLACK, limit - c.y)) };
  }
  return out;
}

/** 겹치는 칸 짝(자막은 여유 줄 빼고 잰다) — 미리보기에서 빨갛게 */
export function overlaps(l: G2Layout): [ItemId, ItemId][] {
  const on = ITEM_IDS.filter((id) => l[id].on).map((id) => ({ id, x: l[id].x, y: l[id].y, ...itemSize(l, id) }));
  const out: [ItemId, ItemId][] = [];
  for (let i = 0; i < on.length; i++)
    for (let j = i + 1; j < on.length; j++) {
      const a = on[i]!;
      const b = on[j]!;
      if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.push([a.id, b.id]);
    }
  return out;
}

/**
 * 한 번에 정렬(예전 배치 계산 그대로): 시계·날씨를 위/아래에 양 끝으로·왼쪽에 모아·오른쪽에 모아,
 * 그 옆에 상태 줄(오른쪽 끝 배터리), 반대쪽 끝에 자막. 켜고 끈 것·크기·세부 설정은 그대로 두고 위치만 바꾼다.
 */
export function arrange(l: G2Layout, info: "top" | "bottom", align: "spread" | "left" | "right"): G2Layout {
  const c = itemSize(l, "clock");
  const w = itemSize(l, "weather");
  const bat = itemSize(l, "battery");
  const top = info === "top";
  const both = l.clock.on && l.weather.on;
  const imgs = l.clock.on || l.weather.on;
  const imgH = Math.max(l.clock.on ? c.h : 0, l.weather.on ? w.h : 0);
  // 시계는 늘 왼쪽, 날씨는 오른쪽 — 모아 두면 시계·날씨 순서로 붙인다. 100% 면 둘이 화면 폭을 다 써서 틈이 없다
  const gap = Math.min(GAP, SCREEN_W - c.w - w.w);
  let clockX = 0;
  let weatherX = SCREEN_W - w.w;
  if (align === "left") weatherX = both ? c.w + gap : 0;
  else if (align === "right") clockX = both ? SCREEN_W - w.w - gap - c.w : SCREEN_W - c.w;
  const row = l.status.on || l.battery.on;
  // 상태 줄 줄 높이: 상태 줄과 배터리 중 큰 쪽
  const rowH = Math.max(l.status.on ? itemSize(l, "status").h : 0, l.battery.on ? bat.h : 0, row ? 0 : STATUS_H);
  const statusY = top ? (imgs ? imgH + 2 : 0) : (imgs ? SCREEN_H - imgH - 2 : SCREEN_H) - rowH;
  const sh = itemSize(l, "status").h;
  // 자막 칸이 쓸 수 있는 높이: 시계·날씨·상태 줄이 차지하고 남은 곳
  const infoH = row ? (top ? statusY + rowH : SCREEN_H - statusY) : imgs ? imgH + 2 : 0;
  const need = capNeed(l.captions.lines);
  const capH = Math.max(need, Math.min(need + CAP_SLACK, SCREEN_H - infoH - 2));
  return fit({
    ...l,
    clock: { ...l.clock, x: clockX, y: top ? 0 : SCREEN_H - c.h, align: align === "right" ? "right" : "left" },
    weather: { ...l.weather, x: weatherX, y: top ? 0 : SCREEN_H - w.h, align: align === "left" ? "left" : "right" },
    battery: { ...l.battery, x: SCREEN_W - bat.w, y: statusY + Math.round((rowH - bat.h) / 2), align: "right" },
    status: { ...l.status, x: EDGE - PAD, y: statusY + Math.round((rowH - sh) / 2), w: SCREEN_W - (EDGE - PAD) - (l.battery.on ? bat.w : EDGE - PAD) },
    captions: { ...l.captions, x: EDGE - PAD, y: top ? SCREEN_H - capH : 0, w: SCREEN_W - 2 * (EDGE - PAD) },
  });
}

/** 예전 배치 → 같은 화면의 v2 */
function fromLegacy(o: Record<string, unknown>): G2Layout {
  const d = LEGACY_DEFAULT;
  const bool = (k: "clock" | "weather" | "status" | "captions") => (typeof o[k] === "boolean" ? (o[k] as boolean) : d[k]);
  const num = (k: "scale" | "lines", lo: number, hi: number, step = 1) =>
    typeof o[k] === "number" && Number.isFinite(o[k]) ? clamp(Math.round((o[k] as number) / step) * step, lo, hi) : d[k];
  const scale = num("scale", 50, 100, 5);
  const status = bool("status");
  const base: G2Layout = {
    v: 2,
    blank: true,
    clock: { on: bool("clock"), x: 0, y: 0, scale, align: "left", date: true, h24: true },
    weather: { on: bool("weather"), x: 0, y: 0, scale, align: "right", detail: true },
    // 예전엔 배터리가 상태 줄에 붙어 함께 켜지고 꺼졌다
    battery: { on: status, x: 0, y: 0, scale: 100, align: "right", percent: true },
    status: { on: status, x: 0, y: 0, w: SCREEN_W, scale: 100, conn: "always", rtt: true, next: true, approvals: true },
    captions: {
      on: bool("captions"),
      x: 0,
      y: 0,
      w: SCREEN_W,
      lines: num("lines", 1, 4),
      hide: LEGACY_HIDE.includes(o.hide as number) ? (o.hide as number) : d.hide,
      lang: "ko",
      speakerBreak: true,
    },
  };
  return arrange(base, o.info === "bottom" ? "bottom" : "top", o.align === "left" || o.align === "right" ? o.align : "spread");
}

/** 기본: 처음 HUD(100%)보다 30% 작은 시계·날씨가 위 양 끝, 그 아래 상태 줄·배터리, 맨 아래 자막 세 줄(0.1.25~, 예전 두 줄) */
export const DEFAULT_LAYOUT: G2Layout = fromLegacy({});

/** 바깥에서 온 값(저장값·요청·플러그인 저장소) → 올바른 배치. 모르는 칸은 기본값, 화면 밖은 안으로. 예전 배치는 옮긴다. */
export function normalizeLayout(v: unknown): G2Layout {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (o.v !== 2) return fromLegacy(o);
  const d = DEFAULT_LAYOUT;
  const part = (k: ItemId) => (o[k] && typeof o[k] === "object" ? (o[k] as Record<string, unknown>) : {});
  const bool = (p: Record<string, unknown>, k: string, def: boolean) => (typeof p[k] === "boolean" ? (p[k] as boolean) : def);
  const num = (p: Record<string, unknown>, k: string, def: number) => (typeof p[k] === "number" && Number.isFinite(p[k]) ? (p[k] as number) : def);
  const pick = <T extends string>(p: Record<string, unknown>, k: string, opts: readonly T[], def: T): T => (opts.includes(p[k] as T) ? (p[k] as T) : def);
  const scale = (id: ImageId | "status", p: Record<string, unknown>) => {
    const [lo, hi, step] = SCALE_RANGE[id];
    return clamp(Math.round(num(p, "scale", d[id].scale) / step) * step, lo, hi);
  };
  const c = part("clock");
  const w = part("weather");
  const b = part("battery");
  const s = part("status");
  const k = part("captions");
  const l: G2Layout = {
    v: 2,
    blank: typeof o.blank === "boolean" ? o.blank : d.blank,
    clock: { on: bool(c, "on", d.clock.on), x: num(c, "x", d.clock.x), y: num(c, "y", d.clock.y), scale: scale("clock", c), align: pick(c, "align", ["left", "right"], d.clock.align), date: bool(c, "date", d.clock.date), h24: bool(c, "h24", d.clock.h24) },
    weather: { on: bool(w, "on", d.weather.on), x: num(w, "x", d.weather.x), y: num(w, "y", d.weather.y), scale: scale("weather", w), align: pick(w, "align", ["left", "right"], d.weather.align), detail: bool(w, "detail", d.weather.detail) },
    battery: { on: bool(b, "on", d.battery.on), x: num(b, "x", d.battery.x), y: num(b, "y", d.battery.y), scale: scale("battery", b), align: pick(b, "align", ["left", "right"], d.battery.align), percent: bool(b, "percent", d.battery.percent) },
    status: {
      on: bool(s, "on", d.status.on),
      x: num(s, "x", d.status.x),
      y: num(s, "y", d.status.y),
      w: num(s, "w", d.status.w),
      scale: scale("status", s),
      conn: pick(s, "conn", ["always", "problem", "off"], d.status.conn),
      rtt: bool(s, "rtt", d.status.rtt),
      next: bool(s, "next", d.status.next),
      approvals: bool(s, "approvals", d.status.approvals),
    },
    captions: {
      on: bool(k, "on", d.captions.on),
      x: num(k, "x", d.captions.x),
      y: num(k, "y", d.captions.y),
      w: num(k, "w", d.captions.w),
      lines: clamp(Math.round(num(k, "lines", d.captions.lines)), 1, MAX_LINES),
      hide: (HIDE_OPTIONS as readonly number[]).includes(k.hide as number) ? (k.hide as number) : d.captions.hide,
      lang: pick(k, "lang", ["ko", "orig", "both"], d.captions.lang),
      speakerBreak: bool(k, "speakerBreak", d.captions.speakerBreak),
    },
  };
  return fit(l);
}

/** 글 칸 폭을 맞추고 모든 칸을 화면 안으로(값이 이미 올바른 배치에만 — 기본값은 채우지 않는다) */
function fit(l: G2Layout): G2Layout {
  l.status.w = clamp(Math.round(l.status.w), MIN_W.status, statusAsImage(l) ? Math.min(SCREEN_W, statusImageMaxW(l)) : SCREEN_W);
  l.captions.w = clamp(Math.round(l.captions.w), MIN_W.captions, SCREEN_W);
  for (const id of ITEM_IDS) {
    const { w: iw, h: ih } = itemSize(l, id);
    l[id].x = clamp(Math.round(l[id].x), 0, SCREEN_W - iw);
    l[id].y = clamp(Math.round(l[id].y), 0, SCREEN_H - ih);
  }
  return l;
}

export const layoutKey = (l: G2Layout) => JSON.stringify(normalizeLayout(l));

/** 옛 플러그인(0.1.15 까지)에 보낼 대략의 예전 배치 */
export function toLegacy(l: G2Layout): LegacyLayout {
  const near = (n: number, opts: number[]) => opts.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));
  return {
    scale: clamp(Math.round(l.clock.scale / 5) * 5, 50, 100),
    clock: l.clock.on,
    weather: l.weather.on,
    status: l.status.on,
    captions: l.captions.on,
    info: l.captions.on && l.captions.y < SCREEN_H / 2 ? "bottom" : "top",
    align: l.clock.align === "right" ? "right" : l.weather.align === "left" ? "left" : "spread",
    lines: Math.min(4, l.captions.lines),
    hide: near(l.captions.hide, LEGACY_HIDE),
  };
}

/** 미리 만든 배치 — 켜고 끔·크기·위치만 바꾸고, 사라짐 시간·영어 자막·12/24시간·조용하면 비우기 같은 취향은 지금 것을 그대로 둔다 */
export const PRESETS: readonly { id: string; name: string }[] = [
  { id: "default", name: "기본" },
  { id: "captions", name: "자막 크게" },
  { id: "info", name: "정보만" },
  { id: "minimal", name: "최소" },
];

export function applyPreset(cur: G2Layout, id: string): G2Layout {
  const on = (x: Partial<Record<ItemId, boolean>>) => {
    const l = normalizeLayout(cur);
    for (const k of ITEM_IDS) l[k].on = x[k] ?? false;
    return l;
  };
  switch (id) {
    case "captions": {
      const l = on({ status: true, battery: true, captions: true });
      l.captions.lines = 5;
      return arrange(l, "top", "spread");
    }
    case "info": {
      const l = on({ clock: true, weather: true, status: true, battery: true });
      l.clock.scale = 100;
      l.weather.scale = 100;
      l.clock.date = true;
      l.weather.detail = true;
      return arrange(l, "top", "spread");
    }
    case "minimal": {
      const l = on({ clock: true, captions: true });
      l.clock.scale = 50;
      l.clock.date = false;
      l.captions.lines = 1;
      return arrange(l, "top", "left");
    }
    default: {
      const d = DEFAULT_LAYOUT;
      const l = normalizeLayout(cur);
      return normalizeLayout({
        ...d,
        blank: l.blank,
        clock: { ...d.clock, h24: l.clock.h24 },
        status: { ...d.status, conn: l.status.conn, rtt: l.status.rtt },
        captions: { ...d.captions, hide: l.captions.hide, lang: l.captions.lang, speakerBreak: l.captions.speakerBreak },
      });
    }
  }
}
