// 글라스 화면(0.2.0~, research/2026-10-27-안경-화면-다시/기준.md) — 순수 계산. main.ts 가 칸에 그리고, 시험은 screen.test.ts.
// 배치 설정 없이 하나로 고정(2026-10-27 사용자): 평소엔 까만 화면, 누를 때와 자막·알림 때만 띄운다.
//   ┌────────────────────────────────────────────┐
//   │火 10/28 14:05  [☁] 12/18/21°C  [☂] 내일 16~22시  [▭] 86%│  위쪽 줄(top, 0.3.12~) — 요일 날짜 시간 · 지금 날씨 아이콘 + 최저/지금/최고°C · 우산 + 비 소식 · 배터리 그림 + 숫자
//   │                                            │
//   │ 견적 320만 원 합의                              │  가운데(mid) — 지금 대화 요점(3줄까지), 연결 번호·마이크 멈춤 안내
//   │                                            │
//   │──────────────────────────────────────────── │
//   │[♥] 어디 가요? 지금요?                           │  자막(caps, 0.2.8~) — 한국어·외국어 모든 말, 아래 3줄
//   │[★] » 역이 어디예요? 저기 오른쪽이에요               │    (화자·연결이 바뀌면 줄바꿈, 넘치면 앞 줄을 버려 최신 글)
//   └────────────────────────────────────────────┘    외국어 말은 번역이 오면 그 자리에 「» 번역」(0.3.6~ ▷, 0.4.2~ »)
//   0.4.5~ 자막 칸 왼쪽 그림 칸(SPEAKER_BAND)에 줄마다 화자 그림(별·하트·고양이… 열 개, icon.ts SPEAKER_ICONS) — 글 칸은 그만큼 오른쪽(CAP_X)
// 0.3.7~ 자막이 없을 때 위쪽 줄이 켜져 있으면 자막 칸 맨 아래 줄에 지금 상황 한 줄(core g2/situation.ts — 「역삼동 카페 · 이야기 중」,
//   2026-10-29 사용자 「대시보드 제일 아랫줄에 지금 어느 위치에서 뭐 하고 있다」). 자막이 오면 자막이 그 자리를 쓴다.
// 0.2.0~0.2.7 의 번역(좌 원문/우 번역, 외국어만)은 0.2.8 에 없앴다(2026-10-28 사용자 「번역 모드 폐기하고 이전 자막 표시방법으로」).
// 0.3.6~ 번역은 자막 칸 안에서 원문 자리를 바꾼다(2026-10-29 사용자 「번역 모드(왼쪽 원어 오른쪽 한글)를 하지 말라는 얘기였다. 번역은 해야 해」).
//   표시는 밑줄 대신 「▷ 」 머리표 — 안경 글꼴에 밑줄 문자(U+0332)가 없다(폭 4px = 없는 글자, ▷ 는 20px).
// 그림 칸은 위쪽 줄에 셋(0.3.10~): 시간 뒤 날씨(WX_BAND, 0.3.12~ — 0.3.10~0.3.11 은 날짜 앞), 기온 뒤 우산(RAIN_BAND), 오른쪽 배터리(BATT_BAND). 날씨·우산은 칸 안에서 자리만 바뀐다.
// 0.3.2~0.3.9 는 가운데 띠 하나(날씨 ↔ 우산을 4초마다 번갈아)였다. 배터리 숫자는 따로 작은 글 칸(BOXES.batt, 0.3.9~).
import { getTextWidth } from "@evenrealities/pretext";
import { t } from "./i18n.ts";
import { captionBreak } from "./hud.ts";
import { batteryStep, ICON, speakerIcon, type BandItem, type BatteryKind, type IconKind, type SpeakerKind } from "./icon.ts";

type Measure = (s: string) => number;

export const SCREEN_W = 576;
export const SCREEN_H = 288;
/** 글라스 글 한 줄 높이(펌웨어 고정) */
export const LINE_H = 27;
export const PAD = 4;
/** 글자 폭 여유: 계산(pretext)과 글라스가 조금만 달라도 한 줄이 넘쳐 스크롤이 생긴다(2026-10-19) */
const SLACK = 16;

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** 자막 줄 수 */
export const CAPTION_LINES = 3;
/**
 * 가운데 칸 줄 수(0.5.2~ 5 → 4): 대화 요점 3줄 + 구분선 1줄(0.5.2 당시 힌트도 같은 칸 — 힌트는 2026-12-17 없앰). 11-09 사용자 「힌트 3줄과 밑 구분선 사이 공백이 너무 크다」 —
 * 대화 요점은 core 가 3개(recap MAX_POINTS), 안경에 뜬 힌트 최근 60개는 1줄 49·2줄 11(3줄 이상 0)이라 5줄 칸의 넷째 줄은 늘 비어 있었다.
 */
const MID_LINES = 4;
/**
 * 자막 칸 높이: 딱 3줄. 0.1.26 은 한 줄 여유(CAP_SLACK)를 더 줬지만(글라스가 계산과 다르게 줄을 바꿔 순간 4줄이 되면 스크롤이 생겨
 * 새 글이 숨었다 — 2026-10-19) 그러면 가운데가 4줄로 줄어 (당시) 힌트 내용이 2줄뿐이라 뺐다. 0.4.5~ 줄은 captionView 가 폭 여유 16px 를 두고 직접 나눈다.
 * 0.4.8~0.5.1 은 이 칸에 맨 아래 상태 줄까지 4줄이라 자막과 상태 줄 사이 틈이 없었다 → 0.5.2~ 상태 줄은 따로 글 칸(BOXES.status, 글 칸 SDK 한도 8).
 */
const CAP_H = CAPTION_LINES * LINE_H + 2 * PAD;
/** 맨 아래 상태 줄 칸(0.5.2~): 화면 맨 아래 한 줄 */
const STATUS_H = LINE_H + 2 * PAD;
const STATUS_Y = SCREEN_H - STATUS_H;
/** 자막 칸과 상태 줄 칸 사이(0.5.2~, 11-09 사용자 「자막 3줄 다음에 하단 상태표시줄 간에 여백이 너무 없어」) — 글끼리는 이것 + 위아래 여백 2·PAD = 20px */
export const STATUS_GAP = 12;
const CAP_Y = STATUS_Y - STATUS_GAP - CAP_H;
/**
 * 가운데 칸이 시작하는 높이: 자막 칸 바로 위에 4줄(0.5.2~ 36px — 위쪽 줄 글 끝 31px, 가운데 첫 글 40px).
 * 0.4.7 까지 54px, 0.4.8~0.5.1 은 29px(위쪽 줄 칸과 여백 6px 겹침).
 */
const MID_Y = CAP_Y - (MID_LINES * LINE_H + 2 * PAD);
/**
 * 자막 글 칸 왼쪽 화자 그림 자리(0.4.5~): 그림(SPEAKER_BAND, x PAD ~ PAD+24)과 글(CAP_X + PAD) 사이 6px.
 * 글 칸은 이만큼 오른쪽에서 시작한다(지금 상황 한 줄도 같이 들어감).
 */
export const CAP_X = ICON + 6;
/** 배터리 숫자 칸 폭 — 「100%」(52px)가 여유 있게 */
const BATT_TEXT_W = 76;
export const BOXES = {
  top: { x: 0, y: 0, w: SCREEN_W, h: LINE_H + 2 * PAD },
  // 배터리 숫자(0.3.9~): 위쪽 줄 오른쪽 끝에 따로 — 위쪽 줄 글은 띄어쓰기(5px)로 자리를 맞춰 끝이 0~5px 흔들리므로,
  // 그림 바로 뒤에 늘 같은 틈으로 붙이려고 왼쪽 맞춤 글 칸을 고정 자리에 둔다. 위쪽 줄 칸과 겹치지만 위쪽 줄 글은 그 앞에서 끝난다(BATT_ROOM)
  batt: { x: SCREEN_W - BATT_TEXT_W, y: 0, w: BATT_TEXT_W, h: LINE_H + 2 * PAD },
  // 자막 칸 위까지(겹치지 않게) — 5줄
  mid: { x: 0, y: MID_Y, w: SCREEN_W, h: CAP_Y - MID_Y },
  caps: { x: CAP_X, y: CAP_Y, w: SCREEN_W - CAP_X, h: CAP_H },
  // 맨 아래 상태 줄(0.5.2~): 지금 상황 · 오른쪽 곡 — 자막 글과 같은 x 에서 시작
  status: { x: CAP_X, y: STATUS_Y, w: SCREEN_W - CAP_X, h: STATUS_H },
} as const satisfies Record<string, Box>;
export type BoxName = keyof typeof BOXES;

/** 칸에 들어가는 글 줄 수 */
export const boxLines = (b: Box) => Math.max(1, Math.floor((b.h - 2 * PAD) / LINE_H));
/** 칸 글 폭(여유 뺀 것) */
export const boxWidth = (b: Box) => b.w - 2 * PAD - SLACK;

/** 누른 뒤 위쪽 줄이 보이는 시간 기본값 — core 가 screen 메시지(설정 초)로 바꾼다. 5초 → 10초(2026-10-27 사용자 「너무 빨리 꺼진다」) */
export const LIT_MS = 10_000;
/** core 가 보낸 초를 ms 로(3~60초 밖이면 기본) */
export const litMsOf = (sec: unknown) => (typeof sec === "number" && Number.isFinite(sec) && sec >= 3 && sec <= 60 ? Math.round(sec * 1000) : LIT_MS);
/** 자막은 마지막 자막(중간·확정) 뒤 이만큼 보인다 */
export const CAPTION_MS = 10_000;

/** 요일은 한자(2026-10-28 사용자 「요일은 한자로」 — 안경 글꼴에 있음, 한 글자 20px) */
const weekdayTop = (i: number) => t("g2Hud.weekdaysTop").split(" ")[i]!;
const two = (n: number) => String(n).padStart(2, "0");

/** 폰 시계 → 「10/27 月 14:05」 */
export function dateText(d: Date): string {
  // 0.3.12~ 요일이 앞(2026-10-30 사용자 「[요일] 날짜 시간」) — 0.3.11 까지 「10/30 金 15:34」
  return `${weekdayTop(d.getDay())} ${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** core g2/hud.ts RainSpell — 7일 안 강수확률 50% 이상 첫 연속 시간대 */
export interface RainSpell {
  start: string;
  end: string;
  max: number;
  /** 눈이 섞임(0.3.1~ core) — 0.3.3~ 눈도 우산 아이콘(글도 같다) */
  snow?: boolean;
}

/** core g2/hud.ts Weather 중 위쪽 줄에 쓰는 것 */
export interface NowWeather {
  temp: number;
  icon: string;
  hi?: number;
  lo?: number;
}
/** core 날씨 그림 이름 → 아이콘(0.3.2~ — 0.3.1 은 한자 한 글자 晴曇霧雨雪雷 였다). 이슬비도 비(우산), 모르는 이름은 구름 */
const WEATHER_ICON: Record<string, IconKind> = { sun: "sun", partly: "partly", cloud: "cloud", fog: "fog", drizzle: "rain", rain: "rain", snow: "snow", storm: "storm" };

/** 폰 날짜 기준 하루 차이(0 오늘, 1 내일) */
const dayDiff = (a: Date, now: Date) =>
  Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
/** 오늘·내일, 그 뒤는 요일만(7일 안이라 겹치지 않는다) */
const dayLabel = (d: Date, now: Date) => {
  const n = dayDiff(d, now);
  return n === 0 ? t("g2Hud.today") : n === 1 ? t("g2Hud.tomorrow") : weekdayTop(d.getDay());
};

/**
 * 비 소식 한 토막(짧게 — 2026-10-27 사용자 「한 줄이 꽉 차 구분이 안 된다」): 「내일 16~22시」, 지금 오는 중이면 「지금~18시」,
 * 날을 넘기면 시작만 「土 16시부터」. 비·눈은 글 앞 우산 그림이 알린다(0.3.5~ 위쪽 줄 가운데에서 날씨와 번갈아, 0.3.3~0.3.4 는 오른쪽 — 0.3.2 는 가운데 비·눈 그림, 0.3.1 까지 글 앞 雨·雪).
 * 강수확률은 빼고(50% 넘는 것만 온다). 끝은 「그 시각 앞까지」라 22시 끝 = 21시 칸까지. 끝났거나 모양이 이상하면 빈 글.
 */
export function rainText(r: RainSpell | null | undefined, now: Date): string {
  if (!r) return "";
  const s = new Date(r.start);
  const e = new Date(r.end);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e.getTime() <= now.getTime()) return "";
  // 끝이 자정이면 그 앞날 24시로
  const endDay = e.getHours() === 0 && e.getMinutes() === 0 ? new Date(e.getTime() - 1) : e;
  const endH = e.getHours() === 0 ? 24 : e.getHours();
  if (s.getTime() <= now.getTime()) return dayDiff(endDay, now) === 0 ? t("g2Hud.rainNowUntilHour", { h: endH }) : t("g2Hud.rainNowUntilDay", { day: dayLabel(endDay, now) });
  if (dayDiff(endDay, s) === 0) return t("g2Hud.rainSpan", { day: dayLabel(s, now), s: s.getHours(), e: endH });
  return t("g2Hud.rainFrom", { day: dayLabel(s, now), s: s.getHours() });
}

/** core HUD 중 위쪽 줄에 쓰는 것. 0.3.2 까지 쓰던 미세먼지(dust)는 받아도 안 쓴다(2026-10-28 사용자 「미세먼지 경보는 빼」, core 도 7406395 부터 안 보냄) */
type HudLike = { rain?: RainSpell | null; weather?: NowWeather | null } | null | undefined;

/**
 * 위쪽 줄 날씨(0.3.12~, 2026-10-30 사용자 「[현재날씨아이콘] 13/19/20°C」 — 0.3.10~0.3.11 은 「℃ 12/18/21」):
 * 아이콘은 시간 뒤(지금 날씨 — 비 오는 중이면 core 그림이 rain), 기온은 아이콘 뒤 「12/18/21°C」(최저/지금/최고, 구분선 /).
 * 지금 기온이 없으면 「12/21°C」(최저/최고), 최저·최고가 없으면 「18°C」. icon 은 지금 기온이 있을 때만. 받은 게 없으면 빈 글·null.
 */
export function weatherNow(h: HudLike): { icon: IconKind | null; text: string } {
  const w = h?.weather;
  if (!w) return { icon: null, text: "" };
  const cur = Number.isFinite(w.temp) ? Math.round(w.temp) : null;
  const range = typeof w.lo === "number" && typeof w.hi === "number" ? [Math.round(w.lo), Math.round(w.hi)] : null;
  const nums = range ? (cur !== null ? [range[0], cur, range[1]] : range) : cur !== null ? [cur] : [];
  return { icon: cur !== null ? (WEATHER_ICON[w.icon] ?? "cloud") : null, text: nums.length ? `${nums.join("/")}°C` : "" };
}

/**
 * 비 소식(0.3.3~, 2026-10-28 사용자 「우산 써야 될 것 같으면 우산 아이콘이랑 언제부터 비 내리는지」): 오늘·내일 비·눈이면 rainText 글
 * (「내일 16~22시」·「지금~18시」·「내일 16시부터」 — 시작 시각이 맨 앞). 눈도 같다(아이콘은 우산). 모레 이후 비·지난 비·없음은 null.
 * 0.3.10~ 위쪽 줄 기온 뒤에 함께(0.3.5~0.3.9 는 가운데에서 날씨와 4초마다 번갈았다).
 */
export function rainSoon(h: HudLike, now: Date): string | null {
  const r = h?.rain;
  if (!r) return null;
  const s = Date.parse(r.start);
  if (Number.isNaN(s) || dayDiff(new Date(Math.max(s, now.getTime())), now) > 1) return null;
  return rainText(r, now) || null;
}

/**
 * 그림 칸(0.3.10~): 위쪽 줄 글 칸 밑(zOrder 낮게)에 깔린다 — 글엔 바탕이 없어 까만 칸이 글을 가리지 않는다.
 *   - WX_BAND: 시간 뒤 지금 날씨 아이콘(0.3.12~ — 날짜 폭에 따라 칸 안에서 자리만)
 *   - RAIN_BAND: 기온 뒤 우산. 자리가 날짜·기온 폭에 따라 움직여서 칸은 넓게 두고 칸 안에서 그리는 자리만 바꾼다(칸을 옮기려면 화면 다시 짜기 — 깜빡임)
 *   - BATT_BAND: 오른쪽 배터리(아래)
 * SDK 그림 칸: 한 화면 4개까지, 폭 20~288·높이 20~144(even_hub_sdk d.ts). 높이: 글 한 줄(위 여백 4 ~ 31) 가운데에 24px.
 */
/**
 * OTTO 아이콘 칸(0.3.13~): 가운데 칸 첫 줄 맨 앞(글 칸 여백 PAD 안쪽, 줄 가운데) — 대화 요점 앞 아이콘은 늘 하나
 * (2026-11-03 사용자 「꽃은 항상 1개만 — 너무 난잡하다」). 글은 iconSlot 만큼 들여 쓴다.
 */
export const MOMO_BAND = { x: PAD, y: MID_Y + PAD + Math.floor((LINE_H - ICON) / 2), w: ICON, h: ICON } as const satisfies Box;
/**
 * 위쪽 줄 날씨·우산 그림 칸 하나(0.4.5~): 그림 칸 4개 한도라 날씨(0.3.10~ id 4)·우산(id 7) 두 칸을 한 칸(폭 288 = SDK 상한)에 — 남은 칸은 자막 화자 그림.
 * 그 안에서 날씨는 WX_BAND, 우산은 RAIN_BAND 자리(topBar 가 자리 맞춤에 쓴다 — 0.4.4 까지 따로 칸이던 자리, 날씨 칸만 x 90→92).
 */
export const TOP_BAND = { x: 92, y: 5, w: 288, h: ICON } as const satisfies Box;
export const WX_BAND = { x: 92, y: 5, w: 88, h: ICON } as const satisfies Box;
export const RAIN_BAND = { x: 180, y: 5, w: 200, h: ICON } as const satisfies Box;
/** 위쪽 줄 그림들(topBar 결과) → TOP_BAND 안 그림 목록 */
export function topBandItems(bar: TopBar | null): BandItem[] {
  if (!bar) return [];
  const out: BandItem[] = [];
  if (bar.icon && bar.iconAt !== null) out.push({ kind: bar.icon, x: WX_BAND.x - TOP_BAND.x + bar.iconAt });
  if (bar.rainAt !== null) out.push({ kind: "umbrella", x: RAIN_BAND.x - TOP_BAND.x + bar.rainAt });
  return out;
}
/** 아이콘과 그 뒤 글 사이 틈 — 띄어쓰기 한 칸(요일과 시간 사이처럼) */
export const ICON_GAP = 5;
/** 아이콘 자리(띄어쓰기 — 아이콘 폭 + ICON_GAP 이상, 30px) */
export function iconSlot(measure: Measure = getTextWidth): string {
  return spaces(Infinity, measure, ICON + ICON_GAP);
}

/** 띄어쓰기로 폭 w 에 가장 가깝게(넘지 않게). atLeast 를 주면 그 폭을 넘을 때까지(아이콘 자리) */
function spaces(w: number, measure: Measure, atLeast = 0): string {
  let s = "";
  while (s.length < 200 && (atLeast ? measure(s) < atLeast : measure(`${s} `) <= w)) s += " ";
  return s;
}

/** 날짜 글(「10/28 火 14:05」)의 숫자를 가장 넓은 숫자로 바꾼 폭 — 분·시가 바뀌어도 같다(날이 바뀔 때만 달라짐) */
export function steadyWidth(left: string, measure: Measure = getTextWidth): number {
  const wide = [..."0123456789"].reduce((a, d) => (measure(d) > measure(a) ? d : a), "0");
  return Math.max(measure(left), measure(left.replace(/\d/g, wide)));
}

/** 배터리 그림과 숫자 사이 틈 — 요일과 시간 사이 띄어쓰기 한 칸만큼(2026-10-30 사용자 「아주 조금만, 요일 시간 사이처럼」) */
export const BATT_GAP = 5;
/**
 * 배터리 그림 칸(0.3.8~): 숫자 칸(BOXES.batt) 글 시작 바로 앞 BATT_GAP 에 고정 — 「[▭] 45%」(0.3.9~ 그림이 앞, 2026-10-30 사용자).
 * 그림 오른쪽 끝(꼭지)이 칸 안 23.5px 이라 보이는 틈은 BATT_GAP + 0.5px.
 */
export const BATT_BAND = { x: BOXES.batt.x + PAD - BATT_GAP - ICON, y: 5, w: ICON, h: ICON } as const satisfies Box;
/**
 * 위쪽 줄 글 폭에서 뺄 자리: 위쪽 줄 글이 배터리 그림 앞 8px 에서 끝나게 — 글라스가 계산보다 넓게 그려도(SLACK) 그림을 안 덮는다.
 * 배터리를 모를 때도 늘 뺀다(가운데 날씨 아이콘 자리가 그대로라 그림을 다시 안 보낸다).
 */
export const BATT_ROOM = boxWidth(BOXES.top) - (BATT_BAND.x - PAD - 8 - SLACK);

/** 위쪽 줄 오른쪽 글라스 배터리(0.3.8~, 2026-10-30 사용자 「연결 표시 없애고 배터리 표시 넣어줘」·「배터리 모양 그림 그려」) */
export interface Battery {
  /** 그림 뒤 숫자 「86%」(BOXES.batt) */
  text: string;
  /** 그림 — 남은 양을 10% 마다 한 칸(칸이 바뀔 때만 그림을 다시 보낸다) */
  icon: BatteryKind;
}

/**
 * 글라스가 붙어 있지 않거나 값이 0 이하면 null — Even SDK 0.0.16 은 앱이 안 준 배터리를 0 으로 채운다(NOTES 함정).
 * 안경 글꼴에 배터리 기호가 없어(🔋▮ 폭 4px = 없는 글자) 그림으로 그린다. 충전 중 표시는 없다(충전 중이면 안경을 안 쓰고 있다 — 사용자 10-30).
 */
export function batteryOf(level: number | undefined, connected: boolean): Battery | null {
  if (!connected || level === undefined || !Number.isFinite(level) || level <= 0) return null;
  const v = Math.min(100, Math.round(level));
  return { text: `${v}%`, icon: `battery-${batteryStep(v)}` };
}

/** 위쪽 줄 전체(topBar): 글 + 날씨 아이콘 자리 + 우산 자리 */
export interface TopBar {
  text: string;
  /** 시간 뒤 지금 날씨 아이콘 — 없거나 못 넣으면 null */
  icon: IconKind | null;
  /** 그 아이콘의 WX_BAND 안 x(icon 이 null 이면 null) */
  iconAt: number | null;
  /** 기온 뒤 우산의 RAIN_BAND 안 x — 비 소식이 없거나 못 넣으면 null */
  rainAt: number | null;
}

/**
 * 위쪽 줄(0.3.12~, 2026-10-30 사용자 「[요일] 날짜 시간 [현재날씨아이콘] 13/19/20°C [특별한날씨경보] … [배터리아이콘]잔량%」):
 * 「金 10/30 15:34  [⛅] 13/19/20°C  [☂] 내일 16~22시」 — 오른쪽 배터리는 따로 칸(BATT_BAND·BOXES.batt).
 * 날씨 아이콘·기온·우산 자리는 날짜를 steadyWidth 로 셈해 시계 분이 바뀌어도 그대로다(그림을 분마다 다시 안 보낸다).
 * 띄어쓰기는 5px 라 실제 글은 셈한 자리보다 0~5px 앞에 올 수 있다 — 아이콘 자리(iconSlot 30px)에 아이콘 24px 를 셈한 자리에 그려도 앞뒤 글과 겹치지 않는다.
 * 넘치면(width) 비 소식 → 날씨 차례로 뺀다. 아이콘이 칸(WX_BAND·RAIN_BAND)을 벗어나면 날씨 아이콘은 빼고 글만, 우산은 비 소식째 뺀다
 * (우산 없는 「내일 16~22시」는 비인지 모른다). 0.3.10~0.3.11 은 「[날씨] 10/30 金 15:34  ℃ 12/18/21  [☂] …」.
 */
export function topBar(date: string, wx: { icon: IconKind | null; text: string }, rain: string | null, width = boxWidth(BOXES.top), measure: Measure = getTextWidth): TopBar {
  const gap = measure("  ");
  /** s 뒤를 띄어쓰기로 x 까지(넘지 않게) */
  const padTo = (s: string, x: number) => `${s}${spaces(x - measure(s), measure)}`;
  const slotW = measure(iconSlot(measure));
  const wxAt = steadyWidth(date, measure) + gap;
  const ix = wx.icon ? Math.ceil(PAD + wxAt - 1e-6) - WX_BAND.x : null;
  const icon = ix !== null && ix >= 0 && ix + ICON <= WX_BAND.w ? wx.icon : null;
  const wxText = `${icon ? iconSlot(measure) : ""}${wx.text}`;
  const withWx = wxText.trim() ? `${padTo(date, wxAt)}${wxText}` : date;
  const base = measure(withWx) <= width ? withWx : date;
  const shown = base === withWx && !!wxText.trim();
  const iconAt = shown && icon ? ix : null;
  if (rain) {
    const at = (shown ? wxAt + (icon ? slotW : 0) + measure(wx.text) : steadyWidth(date, measure)) + gap;
    const x = Math.ceil(PAD + at - 1e-6) - RAIN_BAND.x;
    const text = `${padTo(base, at)}${iconSlot(measure)}${rain}`;
    if (x >= 0 && x + ICON <= RAIN_BAND.w && measure(text) <= width) return { text, icon: iconAt !== null ? icon : null, iconAt, rainAt: x };
  }
  return { text: base, icon: iconAt !== null ? icon : null, iconAt, rainAt: null };
}


// ── 자막(0.2.8~, 0.1.26 의 자막 줄 만들기) ──

/** 받은 자막(link.ts Caption 중 쓰는 것) */
export interface HeardLine {
  text: string;
  speaker?: string | undefined;
  stream?: number | undefined;
  /** 이 말의 한국어 번역(0.3.6~ — KoBook.attach 가 외국어 말에만 붙인다) */
  ko?: string | undefined;
}

/**
 * 자막 칸에서 번역문 앞에 붙이는 머리표. 0.3.6~ 「▷ 」 → 0.4.2~ 「» 」(11-05 사용자 「번역 자막은 이탤릭, 안 되면 이쁜 말머리」 —
 * 안경 글꼴은 하나뿐이라 기울임꼴이 없다(pretext 글꼴 표: evenroster·crylgrek·cn·emoji). 「»」는 evenroster 글자, 17px)
 */
export const TR_MARK = "» ";

/**
 * 자막 화자 그림 칸(0.4.5~ — 11-05 사용자 「아이콘 표시가 너무 구려. 직접 10개 정도 그려서」, 0.4.2~0.4.4 는 글자 기호 ●■▲★◆○□△☆◇):
 * 자막 글 칸 왼쪽에 세로로 줄마다 한 칸(줄 높이 27px 가운데 24px). 화자가 바뀐 줄과 맨 위 줄(앞 말이 잘려 이어지는 줄이어도 누구 말인지)에 그 화자 그림.
 * 글은 자막 칸에서 줄을 직접 나눠(captionView) 그림 줄과 글 줄이 늘 맞는다.
 */
export const SPEAKER_BAND = { x: PAD, y: CAP_Y + PAD, w: ICON, h: CAPTION_LINES * LINE_H } as const satisfies Box;
/** 화자 그림 줄(captionView.speakers) → SPEAKER_BAND 안 그림 목록 */
export function speakerBandItems(speakers: readonly (SpeakerKind | null)[]): BandItem[] {
  const top = Math.floor((LINE_H - ICON) / 2);
  return speakers.flatMap((k, i) => (k ? [{ kind: k, x: 0, y: i * LINE_H + top }] : []));
}

/** 자막 칸 한 화면: 줄을 직접 나눈 글(줄바꿈으로)과 줄마다 화자 그림(없으면 null) */
export interface CaptionView {
  text: string;
  speakers: (SpeakerKind | null)[];
}

/**
 * 띄어쓰기에서 줄을 나눈다(폭 width 안). 한 어절이 한 줄보다 길면 글자로 자른다.
 * 글라스는 칸 폭에서 스스로 줄을 바꾸므로 폭 여유(SLACK)를 뺀 width 로 나누면 글라스가 더 나누지 않는다.
 */
export function wrapWords(text: string, width: number, measure: Measure = getTextWidth): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const tryLine = cur ? `${cur} ${word}` : word;
    if (measure(tryLine) <= width) {
      cur = tryLine;
      continue;
    }
    if (cur) out.push(cur);
    cur = "";
    let w = word;
    // 한 줄보다 긴 어절은 글자로 자른다
    while (measure(w) > width) {
      let n = 1;
      while (n < w.length && measure(w.slice(0, n + 1)) <= width) n++;
      out.push(w.slice(0, n));
      w = w.slice(n);
    }
    cur = w;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * 자막 칸 글(0.4.5~ 줄을 직접 나눔): 확정 자막(마지막 6개) + 지금 말하는 중간 자막을 화자·연결이 바뀌면 다른 줄로(hud.ts captionBreak),
 * 같은 화자 말은 띄어 이어 붙여 칸 폭에서 줄을 나누고 끝에서 lines 줄(넘치면 앞 줄을 버려 최신 글). 마지막 자막 뒤 CAPTION_MS 가 지났거나 글이 없으면 빈 것.
 * 번역(ko)이 붙은 말은 원문 대신 「» 번역」(0.3.6~ ▷, 0.4.2~ ») — 같은 줄 바로 앞 말도 번역이면 머리표는 한 번만. ko 가 없으면 원문 그대로.
 * 화자 번호가 있으면 그 말이 시작한 줄과 맨 위 줄에 화자 그림(SPEAKER_BAND). 0.4.4 까지는 글라스가 줄을 나눴고(앞을 「…」로 자름) 줄 앞에 글자 기호였다.
 */
export function captionView(
  finals: readonly HeardLine[],
  partial: HeardLine | null,
  lastAt: number,
  now: number,
  width = boxWidth(BOXES.caps),
  lines = CAPTION_LINES,
  measure: Measure = getTextWidth,
): CaptionView {
  const empty: CaptionView = { text: "", speakers: [] };
  if (!lastAt || now - lastAt >= CAPTION_MS) return empty;
  const items = [...finals.slice(-6), ...(partial?.text ? [partial] : [])].filter((c) => c.text.trim());
  const turns: { speaker: SpeakerKind | null; text: string }[] = [];
  let prev: HeardLine | null = null;
  for (const c of items) {
    const ko = c.ko?.trim();
    const turn = !prev || captionBreak(prev, c);
    const sameRun = !!prev?.ko?.trim() && !turn;
    prev = c;
    const body = ko ? (sameRun ? ko : `${TR_MARK}${ko}`) : c.text.trim();
    if (turn) turns.push({ speaker: speakerIcon(c.speaker), text: body });
    else turns[turns.length - 1]!.text += ` ${body}`;
  }
  const all: { text: string; speaker: SpeakerKind | null; first: boolean }[] = [];
  for (const t of turns) wrapWords(t.text, width, measure).forEach((text, i) => all.push({ text, speaker: t.speaker, first: i === 0 }));
  const shown = all.slice(-lines);
  if (!shown.length) return empty;
  return { text: shown.map((l) => l.text).join("\n"), speakers: shown.map((l, i) => (l.first || i === 0 ? l.speaker : null)) };
}

// ── 지금 나오는 곡(0.4.6~, 11-05 사용자 「노래 인식되면 하단 표시줄에 표시하자 하단 우측에」) ──

/** 곡 머리표 — 「♪」는 안경 글꼴에 있다(20px, ♫ 는 없음) */
export const SONG_MARK = "♪ ";
/** 곡 표시 최대 폭 — 넘으면 끝을 「…」로 */
export const SONG_MAX_W = 260;
/** 곡 앞(지금 상황과) 띄우는 폭 */
export const SONG_GAP = 16;

/** 「♪ 가수 - 제목」(SONG_MAX_W 안). 빈 곡이면 빈 글 */
export function songLabel(song: string, measure: Measure = getTextWidth, max = SONG_MAX_W): string {
  const t = song.trim();
  if (!t) return "";
  let s = `${SONG_MARK}${t}`;
  if (measure(s) <= max) return s;
  while (s.length > SONG_MARK.length + 1 && measure(`${s}…`) > max) s = s.slice(0, -1);
  return `${s.trimEnd()}…`;
}

/**
 * 자막 칸 글(자막 또는 지금 상황)의 맨 아래 줄 오른쪽에 곡(label)을 띄어쓰기로 붙인다. 글이 칸 줄 수보다 짧으면 빈 줄을 채워 맨 아래 줄에.
 * 그 줄의 글은 미리 label 폭 + SONG_GAP 만큼 좁혀 와야 한다(situationText width). label 이 없으면 그대로.
 */
export function withSong(text: string, label: string, lines = 1, width = boxWidth(BOXES.status), measure: Measure = getTextWidth): string {
  if (!label) return text;
  const ls = text ? text.split("\n") : [];
  while (ls.length < lines) ls.push("");
  const i = ls.length - 1;
  ls[i] = `${ls[i]}${spaces(width - measure(ls[i]!) - measure(label), measure)}${label}`;
  return ls.join("\n");
}

/** 자막 칸 글만(captionView 의 text) */
export function captionText(finals: readonly HeardLine[], partial: HeardLine | null, lastAt: number, now: number, width = boxWidth(BOXES.caps), lines = CAPTION_LINES): string {
  return captionView(finals, partial, lastAt, now, width, lines).text;
}

// ── 가운데 칸 · 자막 칸 나누기(0.3.11~, 2026-10-30 사용자 「힌트 공간/자막 공간 확실히 분리」) ──

/** 지금 대화 요점(core recap)을 받은 뒤 이만큼 지나면 안 보인다(0.3.14~ 15분 → 5분 — 11-04 사용자 「너무 오래전 대화도 계속 뜬다」, core 가 3분마다 새로 보낸다) */
export const RECAP_MS = 5 * 60_000;
/** 가운데 칸 맨 아래 구분선(「─」 20px — 안경 글꼴에 있다) — 칸 폭만큼 */
export function separatorLine(width = boxWidth(BOXES.mid), measure: Measure = getTextWidth): string {
  const one = measure("─") || 20;
  return "─".repeat(Math.max(1, Math.floor(width / one)));
}

/**
 * 가운데 칸 글(0.3.11~): 지금 대화 요점 블록을 위에서부터, 아래(자막·상태 줄)에 글이 있으면 블록 바로 아래 줄에 구분선.
 * 0.5.2~ 구분선은 블록 바로 밑(0.3.11~0.5.1 은 칸 맨 아래 줄이라 짧은 블록이면 사이가 비었다 — 11-09 사용자 「3줄과 밑 구분선 사이 공백이 너무 크다」).
 * 블록이 없으면 notice(연결 번호 등) 그대로. lines: 가운데 칸 줄 수(4) — 블록은 lines - 1 줄까지.
 */
export function midText(block: readonly string[] | null, notice: string, capsShown: boolean, lines = boxLines(BOXES.mid), width = boxWidth(BOXES.mid), measure: Measure = getTextWidth): string {
  if (!block?.length) return notice || " ";
  const top = block.slice(0, lines - 1);
  if (!capsShown) return top.join("\n");
  return [...top, separatorLine(width, measure)].join("\n");
}

/**
 * 다른 기기로 넘어갔을 때 가운데 칸 안내(2026-12-07 소리를 보내는 기기는 한 번에 하나 — core 4004).
 * 플러그인은 다시 붙지 않고, 앱을 다시 열면 안경이 최우선으로 가져온다.
 */
export function replacedNotice(by: "glasses" | "phone" | "external" | null): string {
  const to = by === "phone" ? t("g2Hud.toPhone") : by === "external" ? t("g2Hud.toExternal") : by === "glasses" ? t("g2Hud.toGlasses") : t("g2Hud.toOther");
  return t("g2Hud.replacedGlass", { to });
}

// ── 지금 상황 한 줄(0.3.7~) ──

/** 받은 뒤 이만큼 지나면 안 보인다(core 는 5분마다 다시 보낸다) */
export const SITUATION_MS = 20 * 60_000;

/**
 * 맨 아래 상태 줄의 지금 상황 한 줄(넘치면 뒤를 「…」로 자름). 위쪽 줄이 꺼졌거나·글이 없거나·오래됐으면 빈 글.
 * 0.4.8~ 자막이 나와도 보인다(0.5.2~ 따로 칸 — statusLineText).
 */
export function situationText(text: string | null, receivedAt: number, now: number, lit: boolean, width = boxWidth(BOXES.status), measure: Measure = getTextWidth): string {
  const t = text?.trim();
  if (!t || !lit || now - receivedAt >= SITUATION_MS) return "";
  let line = t;
  if (measure(line) > width) {
    while (line.length > 1 && measure(`${line}…`) > width) line = line.slice(0, -1);
    line = `${line.trimEnd()}…`;
  }
  return line;
}

/**
 * 맨 아래 상태 줄 칸 글(0.5.2~ 따로 칸 — 0.4.8~0.5.1 capsBoxText 는 자막 칸 넷째 줄): 지금 상황, 오른쪽에 곡. 둘 다 없으면 빈 글.
 * status 는 곡 자리(label 폭 + SONG_GAP)만큼 좁혀 와야 한다(situationText width).
 */
export function statusLineText(status: string, label: string, width = boxWidth(BOXES.status), measure: Measure = getTextWidth): string {
  return withSong(status, label, 1, width, measure);
}

// ── 번역(0.3.6~) ──

/** core translation 메시지 단계: partial(말하는 중) → quick(문장 끝 바로) → polished(다듬은 것, 마지막) */
export type KoStage = "partial" | "quick" | "polished";
const RANK: Record<KoStage, number> = { partial: 0, quick: 1, polished: 2 };
const HANGUL = /[가-힣ㄱ-ㆎ]/g;
const LETTER = /\p{L}/gu;

/**
 * 외국어 말인가(0.2.7 isForeign 그대로 되살림): 언어(Soniox lang — 확정 자막에 온다)가 있으면 ko 가 아닌 것.
 * 없으면(말하는 중 자막·다듬은 문단) 글자로 — 한글이 글자의 30% 아래이고 글자가 3개 이상. 한국어 속 영어 낱말(「MCP 가 뭔데」)은 한국어로 친다.
 */
export function isForeign(c: { text: string; lang?: string | undefined }): boolean {
  if (c.lang) return c.lang !== "ko";
  const letters = c.text.match(LETTER)?.length ?? 0;
  if (letters < 3) return false;
  return (c.text.match(HANGUL)?.length ?? 0) / letters < 0.3;
}

/**
 * 자막 번호별 번역 모음(0.3.6~): core 가 자막과 따로 보내는 translation({id, ko, stage})을 자막 번호로 붙여 둔다.
 * 말하는 중·확정 자막은 같은 번호라 확정돼도 번역이 그대로 이어지고, 자막보다 먼저 온 번역도 받아 둔다.
 * 단계는 거꾸로 가지 않는다(다듬은 것 뒤 바로 번역 무시), 이미 확정된 말에 늦게 온 말하는 중 번역은 버린다(0.2.7 그대로).
 * 보일 때는 외국어 말에만 붙인다(attach) — 한국어 말(한국어 속 영어 문장을 core 가 옮긴 것 포함)은 원문 그대로.
 */
export class KoBook {
  private readonly m = new Map<number, { ko: string; stage: KoStage }>();
  private readonly max: number;

  constructor(max = 300) {
    this.max = max;
  }

  /** 번역 하나. done: 그 말이 이미 확정됨. 바뀌었으면 참 */
  put(t: { id: number; ko: string; stage: KoStage }, done = false): boolean {
    const ko = t.ko.trim();
    if (!ko || !(t.stage in RANK)) return false;
    const had = this.m.get(t.id);
    if (had && RANK[had.stage] > RANK[t.stage]) return false;
    if (t.stage === "partial" && done) return false;
    if (had && had.ko === ko && had.stage === t.stage) return false;
    this.m.delete(t.id);
    this.m.set(t.id, { ko, stage: t.stage });
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value!);
    return true;
  }

  /** 다듬은 문단(revision)이 자막들(ids)을 한 문단(id)으로 바꿨다: 그 문단 번역이 아직 없으면 옛 번역들을 이어 붙여 둔다 */
  revise(ids: readonly number[], id: number): void {
    if (this.m.has(id)) return;
    const got = ids.map((i) => this.m.get(i)).filter((x): x is { ko: string; stage: KoStage } => !!x);
    if (!got.length) return;
    const stage = got.reduce<KoStage>((a, x) => (RANK[x.stage] < RANK[a] ? x.stage : a), "polished");
    this.put({ id, ko: got.map((x) => x.ko).join(" "), stage });
  }

  /** 그 번호의 번역(없으면 undefined) — 외국어인지는 따지지 않는다 */
  get(id: number): string | undefined {
    return this.m.get(id)?.ko;
  }

  /** 보일 자막: 외국어 말이고 번역이 있으면 ko 를 붙인 사본, 아니면 그대로(같은 객체) */
  attach<T extends { id: number; text: string; lang?: string | undefined }>(c: T): T & { ko?: string } {
    const t = this.m.get(c.id);
    return t && isForeign(c) ? { ...c, ko: t.ko } : c;
  }
}
