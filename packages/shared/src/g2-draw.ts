/// <reference lib="dom" />
// G2 글라스 그림(브라우저 캔버스): 큰 시계, 날씨, 배터리. 플러그인(글라스로 보냄)과 모모 웹 미리보기가 같은 그림을 쓴다 — core 는 들이지 않는다.
// 글라스 글꼴은 크기를 못 바꿔서(문서) 큰 글씨는 그림(이미지 칸, 288×144 까지, 16단계 회색)으로 그린다.
// 폰 WebView 의 캔버스로 그려 PNG 로 보내면 SDK 가 회색 16단계로 바꾼다(evenhub-templates image). 흰색이 가장 밝은 초록.
// 크기는 배치(g2-layout)의 scale% — 100% 기준(폭 288)으로 그리고 같은 비율로 줄인다(가로세로 같은 배율, 높이는 작은 글 줄을 끄면 낮다).
import { BAT_H, EDGE, IMG_FULL_W, type Align } from "./g2-layout.ts";

export interface Weather {
  temp: number;
  feels?: number;
  hi?: number;
  lo?: number;
  rain?: number;
  text: string;
  icon: "sun" | "partly" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm";
  place: string;
}

export interface Size {
  w: number;
  h: number;
}
/**
 * 작은 글(날짜·날씨 설명·오전/오후)은 그림을 줄여도 화면에서 이 크기(px) 아래로 작아지지 않게 한다.
 * 예전엔 65% 아래면 작은 글을 아예 뺐는데(10px 아래는 못 읽음) 사용자(2026-10-20): "크기를 줄여도 정보는 다 보이게".
 * 기본 70% 의 작은 글이 화면에서 약 14.7px — 그보다 조금 작은 13px 까지.
 */
const MIN_SMALL_PX = 13;
const FONT = '-apple-system, "SF Pro Display", "Apple SD Gothic Neo", system-ui, sans-serif';
const BRIGHT = "#ffffff";
const DIM = "#8c8c8c";

/** size 크기 캔버스, 그리기 좌표는 100%(폭 288) 기준 */
function canvas(size: Size): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = size.w;
  c.height = size.h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size.w, size.h);
  const k = size.w / IMG_FULL_W;
  ctx.scale(k, k);
  return [c, ctx];
}

const DAYS = ["일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"];

/**
 * 정렬(2026-10-19 사용자: "어느 하나가 삐져나오지 않게"): 그림 안의 글은 칸 가장자리에서 EDGE 만큼 안쪽에 맞춘다 — 칸을 화면 끝에 붙이면 자막·상태 줄 글과 같은 선.
 * 두 칸의 줄 높이도 맞춘다: 큰 숫자 바닥선 BIG_Y, 작은 글 바닥선 SMALL_Y.
 */
const BIG_Y = 76;
const SMALL_Y = 104;
const SMALL_PX = 21;

/** 그림 배율(화면 px / 100% 좌표) */
const scaleOf = (size: Size) => size.w / IMG_FULL_W;
/** 작은 글 크기(100% 좌표) — 화면에서 MIN_SMALL_PX 아래로 안 작아지게 */
const smallPx = (size: Size) => Math.max(SMALL_PX, MIN_SMALL_PX / scaleOf(size));
/** 작은 글 바닥선: 원래 크기면 SMALL_Y(시계·날씨 줄 맞춤), 키웠으면 칸 바닥에 붙여 큰 글과 안 겹치게 */
const smallY = (size: Size, px: number) => (px <= SMALL_PX ? SMALL_Y : size.h / scaleOf(size) - px * 0.2);

/** 큰 글 바닥선: 작은 글을 키웠으면(그림을 줄였을 때) 그 위로 올려 겹치지 않게(한글 글자 높이 약 0.9em + 틈 4) */
const bigY = (size: Size, small: boolean) => {
  if (!small) return BIG_Y;
  const px = smallPx(size);
  return Math.min(BIG_Y, smallY(size, px) - px * 0.9 - 4);
};

/** 작은 글 한 줄: 들어가는 첫 후보를 그린다(다 넘치면 마지막 것을 칸에 맞춰 줄여서) */
function fitSmall(ctx: CanvasRenderingContext2D, cands: string[], x: number, y: number, room: number, px: number): void {
  ctx.font = `500 ${px}px ${FONT}`;
  const hit = cands.find((t) => ctx.measureText(t).width <= room);
  if (hit !== undefined) {
    ctx.fillText(hit, x, y);
    return;
  }
  const last = cands.at(-1)!;
  ctx.fillText(last, x, y, room);
}

/** 그림 칸 기준(100%) 좌표로 가장자리 여백 — 칸이 줄면 여백도 같은 화면 픽셀이 되게 늘린다 */
const edgeIn = (size: Size) => (EDGE * IMG_FULL_W) / size.w;

export interface ClockOpts {
  align: Align;
  /** 아래 날짜 줄 */
  date: boolean;
  h24: boolean;
}

/** 시계: 큰 HH:MM(12시간이면 옆에 작게 오전/오후), 아래 날짜 */
export function renderClock(now: Date, size: Size, o: ClockOpts): HTMLCanvasElement {
  const [c, ctx] = canvas(size);
  const h = now.getHours();
  const hh = o.h24 ? String(h).padStart(2, "0") : String(h % 12 || 12);
  const mm = String(now.getMinutes()).padStart(2, "0");
  const m = edgeIn(size);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = o.align;
  const x = o.align === "left" ? m : IMG_FULL_W - m;
  ctx.fillStyle = BRIGHT;
  ctx.font = `600 80px ${FONT}`;
  const time = `${hh}:${mm}`;
  const by = bigY(size, o.date);
  ctx.fillText(time, x, by);
  if (!o.h24) {
    // 오전/오후: 큰 숫자 옆(붙이는 쪽 반대편), 위쪽에 작게
    const tw = ctx.measureText(time).width;
    ctx.font = `600 ${Math.max(24, MIN_SMALL_PX / scaleOf(size))}px ${FONT}`;
    ctx.fillStyle = DIM;
    ctx.textAlign = "left";
    const ap = h < 12 ? "오전" : "오후";
    const apX = o.align === "left" ? x + tw + 8 : x - tw - 8 - ctx.measureText(ap).width;
    ctx.fillText(ap, apX, by - 50);
    ctx.textAlign = o.align;
  }
  if (!o.date) return c;
  ctx.fillStyle = DIM;
  const px = smallPx(size);
  const mo = now.getMonth() + 1;
  const d = now.getDate();
  const day = DAYS[now.getDay()]!;
  // 칸이 좁으면 짧게: 10월 20일 화요일 → 10월 20일 (화) → 10/20 화
  fitSmall(ctx, [`${mo}월 ${d}일 ${day}`, `${mo}월 ${d}일 (${day[0]})`, `${mo}/${d} ${day[0]}`], x, smallY(size, px), IMG_FULL_W - 2 * m, px);
  return c;
}

export interface WeatherOpts {
  align: Align;
  /** 아래 작은 글 줄 */
  detail: boolean;
}

/** 날씨: [그림][큰 기온] 한 줄(시계 숫자와 같은 바닥선), 아래 작은 글 한 줄(날짜와 같은 높이) — 들어가는 만큼만 */
export function renderWeather(w: Weather | null, size: Size, o: WeatherOpts): HTMLCanvasElement {
  const [c, ctx] = canvas(size);
  const m = edgeIn(size);
  const right = o.align === "right";
  const edgeX = right ? IMG_FULL_W - m : m;
  ctx.textBaseline = "alphabetic";
  if (!w) {
    ctx.fillStyle = DIM;
    ctx.textAlign = o.align;
    const px = smallPx(size);
    ctx.font = `500 ${px}px ${FONT}`;
    ctx.fillText("날씨 불러오는 중", edgeX, o.detail ? smallY(size, px) : BIG_Y - 20, IMG_FULL_W - 2 * m);
    return c;
  }
  // 큰 기온과 그림: 가장자리에 붙여 [그림 10 기온]
  ctx.font = `600 58px ${FONT}`;
  const temp = `${w.temp}°`;
  const tw = ctx.measureText(temp).width;
  const ICON = 54;
  const groupW = ICON + 10 + tw;
  const gx = right ? edgeX - groupW : edgeX;
  // 그림 세로: 기온 글자(높이 약 42) 가운데에
  const by = bigY(size, o.detail);
  icon(ctx, w.icon, gx, by - 21 - ICON / 2, ICON);
  ctx.fillStyle = BRIGHT;
  ctx.textAlign = "left";
  ctx.fillText(temp, gx + ICON + 10, by);
  if (!o.detail) return c;
  // 작은 글: 날씨 · 최고/최저 · 비 · 곳 — 칸에 들어가는 만큼(앞에서부터). 줄였으면 글은 읽을 수 있는 크기로
  const px = smallPx(size);
  ctx.font = `500 ${px}px ${FONT}`;
  ctx.fillStyle = DIM;
  const parts = [
    w.text,
    w.hi !== undefined && w.lo !== undefined ? `${w.hi}°/${w.lo}°` : "",
    w.rain !== undefined && w.rain >= 20 ? `비 ${w.rain}%` : "",
    w.place,
  ].filter(Boolean);
  const room = IMG_FULL_W - 2 * m;
  let line = "";
  for (const p of parts) {
    const next = line ? `${line} · ${p}` : p;
    if (ctx.measureText(next).width > room) break;
    line = next;
  }
  ctx.textAlign = o.align;
  // 첫 토막도 안 들어가면 칸에 맞춰 줄여서라도
  ctx.fillText(line || parts[0] || "", edgeX, smallY(size, px), room);
  return c;
}

/** 날씨 그림(굵은 선 — 초록 한 색 화면에서 잘 보이게) */
function icon(ctx: CanvasRenderingContext2D, kind: Weather["icon"], x: number, y: number, s: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = BRIGHT;
  ctx.fillStyle = BRIGHT;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const sun = (cx: number, cy: number, r: number, rays: boolean) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    if (!rays) return;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r + 6), cy + Math.sin(a) * (r + 6));
      ctx.lineTo(cx + Math.cos(a) * (r + 12), cy + Math.sin(a) * (r + 12));
      ctx.stroke();
    }
  };
  const cloud = (ox: number, oy: number, k: number) => {
    ctx.beginPath();
    ctx.moveTo(ox + 10 * k, oy + 30 * k);
    ctx.lineTo(ox + 50 * k, oy + 30 * k);
    ctx.arc(ox + 48 * k, oy + 20 * k, 10 * k, Math.PI / 2, -Math.PI / 2, true);
    ctx.arc(ox + 32 * k, oy + 12 * k, 14 * k, -0.1, Math.PI + 0.4, true);
    ctx.arc(ox + 12 * k, oy + 20 * k, 10 * k, -Math.PI / 2, Math.PI / 2, true);
    ctx.closePath();
    // 속을 검게 채워 뒤의 해를 가린다(구름 조금)
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.fillStyle = BRIGHT;
    ctx.stroke();
  };
  const drops = (oy: number, snow: boolean) => {
    for (const dx of [16, 30, 44]) {
      if (snow) {
        ctx.beginPath();
        ctx.arc(dx, oy + 6, 3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(dx + 3, oy);
        ctx.lineTo(dx - 3, oy + 12);
        ctx.stroke();
      }
    }
  };
  const k = s / 62;
  ctx.scale(k, k);
  switch (kind) {
    case "sun":
      sun(31, 31, 14, true);
      break;
    case "partly":
      sun(22, 20, 10, true);
      cloud(4, 18, 1);
      break;
    case "cloud":
      cloud(2, 10, 1);
      break;
    case "fog":
      for (const yy of [16, 30, 44]) {
        ctx.beginPath();
        ctx.moveTo(6, yy);
        ctx.lineTo(56, yy);
        ctx.stroke();
      }
      break;
    case "drizzle":
    case "rain":
      cloud(2, 0, 1);
      drops(40, false);
      break;
    case "snow":
      cloud(2, 0, 1);
      drops(40, true);
      break;
    case "storm":
      cloud(2, 0, 1);
      ctx.beginPath();
      ctx.moveTo(34, 36);
      ctx.lineTo(24, 50);
      ctx.lineTo(34, 50);
      ctx.lineTo(26, 62);
      ctx.stroke();
      break;
  }
  ctx.restore();
}


export interface BatteryOpts {
  align: Align;
  /** 숫자(72%) */
  percent: boolean;
}

/**
 * 글라스 배터리: [배터리 — 남은 만큼 채움, 충전 중이면 번개] [72%], 붙이는 쪽 가장자리에서 EDGE 안쪽. 크기는 칸 높이(100% = 28)로.
 * 글라스 글꼴엔 배터리·번개 기호가 없다(pretext 로 확인) → 그림으로. 폰 배터리는 SDK·iPhone WebView 모두 알려 주지 않아 뺐다.
 */
export function renderBattery(level: number | undefined, charging: boolean, size: Size, o: BatteryOpts): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = size.w;
  c.height = size.h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size.w, size.h);
  if (level === undefined) return c;
  const k = size.h / BAT_H;
  ctx.scale(k, k);
  const W = size.w / k;
  const cy = BAT_H / 2;
  ctx.font = `600 18px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = BRIGHT;
  const label = `${Math.round(level)}%`;
  const tw = o.percent ? ctx.measureText(label).width : 0;
  // 배터리 몸통 26×14 + 꼭지(3), 숫자와 8 띄움
  const bw = 26;
  const bh = 14;
  const groupW = bw + 3 + (o.percent ? 8 + tw : 0);
  const left = o.align === "right" ? W - EDGE - groupW : EDGE;
  if (o.percent) {
    ctx.textAlign = "left";
    ctx.fillText(label, left + bw + 3 + 8, cy + 1);
  }
  const bx = left;
  const by = Math.round(cy - bh / 2);
  ctx.strokeStyle = BRIGHT;
  ctx.lineWidth = 2;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 3);
  ctx.stroke();
  ctx.fillRect(bx + bw + 1, cy - 3, 2, 6);
  const fillW = Math.max(0, Math.min(1, level / 100)) * (bw - 5);
  // 20% 아래면 흐리게(곧 꺼짐)
  ctx.fillStyle = level < 20 ? DIM : BRIGHT;
  if (fillW > 0) ctx.fillRect(bx + 2.5, by + 2.5, fillW, bh - 5);
  if (charging) {
    // 번개: 검은 테두리로 채움 위에서도 보이게
    const mx = bx + bw / 2;
    ctx.beginPath();
    ctx.moveTo(mx + 2, by - 1);
    ctx.lineTo(mx - 4, cy + 1);
    ctx.lineTo(mx, cy + 1);
    ctx.lineTo(mx - 2, by + bh + 1);
    ctx.lineTo(mx + 4, cy - 1);
    ctx.lineTo(mx, cy - 1);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#000";
    ctx.stroke();
    ctx.fillStyle = BRIGHT;
    ctx.fill();
  }
  return c;
}

/**
 * 상태 줄을 그림으로(크기를 100% 말고 고른 때). 글라스 글 칸(줄 27px, 글자 약 19px, 안쪽 여백 4)과 같은 비율로 키우고 줄인다.
 * 칸보다 길면 끝을 …으로. 글라스 글 칸의 흐린 글(textColor 2)에 맞춰 날짜와 같은 흐린 색.
 */
export function renderStatus(text: string, size: Size, scale: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = size.w;
  c.height = size.h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, size.w, size.h);
  const k = scale / 100;
  const pad = 4 * k;
  const room = size.w - 2 * pad;
  ctx.font = `400 ${19 * k}px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = DIM;
  let t = text;
  if (ctx.measureText(t).width > room) {
    while (t.length > 1 && ctx.measureText(`${t}…`).width > room) t = t.slice(0, -1);
    t = `${t.trimEnd()}…`;
  }
  ctx.fillText(t, pad, size.h / 2 + k);
  return c;
}

let statusCtx: CanvasRenderingContext2D | null = null;
/** 상태 줄 그림(renderStatus)에 글이 들어갈 폭과 그 글꼴로 재는 것 — 넘칠 때 일정 제목만 줄이려고(apps/g2 statusLine) */
export function statusMeasure(w: number, scale: number): { width: number; measure: (t: string) => number } {
  const k = scale / 100;
  statusCtx ??= document.createElement("canvas").getContext("2d")!;
  const font = `400 ${19 * k}px ${FONT}`;
  const ctx = statusCtx;
  return {
    width: w - 2 * 4 * k,
    measure: (t) => {
      ctx.font = font;
      return ctx.measureText(t).width;
    },
  };
}

/** 그림 한 장에서 칸 하나만큼 잘라 낸다(상태 줄을 288 폭 이하 칸들로 나눌 때) */
export function cropCanvas(src: HTMLCanvasElement, x: number, w: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = src.height;
  c.getContext("2d")!.drawImage(src, x, 0, w, src.height, 0, 0, w, src.height);
  return c;
}
