// 「시간 따라」 빛(O-44) — 서울 해의 높이를 따라 앱 전체 종이·먹 토큰이 낮 ↔ 밤으로 천천히 넘어간다. docs/design.md §2.1-1.
// 망 없이 날짜·시각만으로 해 고도를 계산한다(NOAA 태양 위치 계산식 — NOAA Global Monitoring Laboratory 「Solar Calculator」 스프레드시트와 같은 식).
// public/theme.js 가 첫 그리기 전에 같은 계산을 한다(인라인 script 는 CSP 에 걸려 파일로 둔다). 둘이 같은 값을 내는지 design/daylight.test.ts 가 본다.
//
// 그리는 법: <html data-theme="time"> 에 세 값을 단다.
//   --side   1(낮 쪽) | 0(밤 쪽). 넘어가는 그 분에만 CSS 가 1.2s 로 옮긴다(@property 등록 — 모든 토큰이 한 값에서 나와 얼룩이 없다).
//   --dusk   0~1. 낮 한가운데·밤 한가운데 0, 넘어가는 자리 1. 종이는 저녁(dusk)·새벽(dawn) 빛 쪽으로, 글자는 대비를 지키는 쪽으로 간다.
//   data-daylight="day|night" · data-daylight-tint="dusk|dawn"  — color-scheme·xterm ANSI 처럼 반드시 한쪽으로 정해야 하는 것은 이것을 본다.
// 글자 대비 AA(4.5)는 모든 단계에서 지킨다: 가운데(종이·먹이 같은 밝기)를 지나지 않고, 넘어가는 자리에서 글자 벌이 한 번에 바뀐다.

export const SEOUL = { lat: 37.5665, lon: 126.978 } as const;
/** 해 고도(도) 이 구간에서 낮 ↔ 밤이 넘어간다. 위 끝 = 낮이 기울기 시작, 아래 끝 = 밤이 다 내려앉음.
 *  서울에서 넘어가기 앞 44~55분 · 뒤 43~54분(2026-12-11·03-20·06-21 해돋이·해넘이를 분 단위로 계산한 출력).
 *  넘어가는 자리(daylight 0.5)는 고도 -1° — 해넘이 0~1분 뒤, 해돋이 0~1분 앞 */
export const ELEV_DAY = 8;
export const ELEV_NIGHT = -10;
const DEG = Math.PI / 180;

function solar(ms: number) {
  const jd = ms / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const l0 = (((280.46646 + t * (36000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c = Math.sin(m * DEG) * (1.914602 - t * (0.004817 + 0.000014 * t)) + Math.sin(2 * m * DEG) * (0.019993 - 0.000101 * t) + Math.sin(3 * m * DEG) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(omega * DEG);
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * DEG);
  const decl = Math.asin(Math.sin(eps * DEG) * Math.sin(lambda * DEG));
  const y = Math.tan((eps / 2) * DEG) ** 2;
  const eqt =
    (4 / DEG) *
    (y * Math.sin(2 * l0 * DEG) - 2 * e * Math.sin(m * DEG) + 4 * e * y * Math.sin(m * DEG) * Math.cos(2 * l0 * DEG) - 0.5 * y * y * Math.sin(4 * l0 * DEG) - 1.25 * e * e * Math.sin(2 * m * DEG));
  return { decl, eqt };
}

/** 해 고도(도, 대기 굴절 빼고) · 시간각(도, 오전 음수 · 오후 양수) */
export function sunAt(ms: number, lat: number = SEOUL.lat, lon: number = SEOUL.lon): { elevation: number; hourAngle: number } {
  const { decl, eqt } = solar(ms);
  const utcMin = (((ms / 60000) % 1440) + 1440) % 1440;
  const tst = (((utcMin + eqt + 4 * lon) % 1440) + 1440) % 1440;
  const ha = tst / 4 - 180;
  const cosZ = Math.sin(lat * DEG) * Math.sin(decl) + Math.cos(lat * DEG) * Math.cos(decl) * Math.cos(ha * DEG);
  return { elevation: 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) / DEG, hourAngle: ha };
}

/** 해돋이·해넘이(ms, 고도 -0.833° = 굴절·해 반지름 포함). ymd 는 KST 날짜. 두 번 고쳐 푼다 */
export function sunTimes(ymd: string, lat: number = SEOUL.lat, lon: number = SEOUL.lon): { rise: number; set: number } {
  const noonUtc = Date.parse(`${ymd}T12:00:00+09:00`);
  const solve = (sign: 1 | -1) => {
    let at = noonUtc;
    for (let i = 0; i < 3; i++) {
      const { decl, eqt } = solar(at);
      const cosH = (Math.cos(90.833 * DEG) - Math.sin(lat * DEG) * Math.sin(decl)) / (Math.cos(lat * DEG) * Math.cos(decl));
      const h = Math.acos(Math.max(-1, Math.min(1, cosH))) / DEG;
      const minUtc = 720 - 4 * (lon - sign * h) - eqt; // 그날 UTC 0시부터 분
      const day0 = Date.parse(`${new Date(noonUtc).toISOString().slice(0, 10)}T00:00:00Z`);
      at = day0 + minUtc * 60000;
    }
    return at;
  };
  return { rise: solve(-1), set: solve(1) };
}

const smooth = (a: number, b: number, x: number) => {
  const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** 낮빛 0(밤)~1(낮) — 해 고도의 부드러운 계단(smoothstep) */
export const daylightOf = (elevation: number): number => smooth(ELEV_NIGHT, ELEV_DAY, elevation);

export type LightState = {
  /** 0~1 */
  daylight: number;
  /** 1 낮 쪽 · 0 밤 쪽 */
  side: 0 | 1;
  /** 0~1: 넘어가는 자리에 얼마나 가까운가 */
  dusk: number;
  /** 해가 지는 쪽(오후)이면 저녁빛, 뜨는 쪽(오전)이면 새벽빛 */
  tint: "dusk" | "dawn";
};

export function lightAt(ms: number): LightState {
  const { elevation, hourAngle } = sunAt(ms);
  const daylight = daylightOf(elevation);
  const side = daylight >= 0.5 ? 1 : 0;
  const raw = side ? 2 * (1 - daylight) : 2 * daylight;
  return { daylight, side, dusk: round3(raw), tint: hourAngle > 0 ? "dusk" : "dawn" };
}
const round3 = (x: number) => Math.round(x * 1000) / 1000;

// ── 토큰 표 ─────────────────────────────────────────────
/** 시간 따라 섞는 토큰의 낮·밤 두 벌 — design/tokens.css 의 밝은·어두운 값과 같다(시험이 본다) */
export const PALETTE: Record<string, readonly [light: string, dark: string]> = {
  "--paper": ["#F5F2EA", "#151411"],
  "--paper-raised": ["#FCFAF5", "#25221D"],
  "--paper-sunk": ["#ECE8DD", "#0E0D0B"],
  "--paper-note": ["#E8DFCC", "#332D23"],
  "--rule": ["#DDD7C9", "#34302A"],
  "--seal-wash": ["#F1DFD6", "#3A221A"],
  "--ink": ["#1B1915", "#ECE7DB"],
  "--ink-2": ["#575249", "#A9A294"],
  "--ink-3": ["#6E685D", "#958F82"],
  "--rule-strong": ["#1B1915", "#ECE7DB"],
  "--seal": ["#B4391E", "#EC7653"],
  "--on-seal": ["#FFFFFF", "#151411"],
  "--pine": ["#2F5D4A", "#86BBA0"],
  "--grain-money": ["#8A6414", "#D9B45A"],
  "--grain-body": ["#1F6E73", "#6CC5C9"],
  "--grain-food": ["#A14A24", "#E59A6F"],
  "--grain-words": ["#6A4C7D", "#C3A3D9"],
  "--grain-read": ["#44568F", "#9DB0EA"],
  "--grain-place": ["#3A6549", "#8FBF9F"],
  "--grain-seen": ["#8C3B5E", "#E594B6"],
};

/** 넘어가는 자리(dusk 1)의 빛. 저녁빛은 호박색 종이 → 붉은 갈색 먹지, 새벽빛은 푸른 잿빛 종이 → 남색 먹지 */
export const TINT = {
  dusk: { light: "#E7C08E", dark: "#3E2722" },
  dawn: { light: "#C0CDE4", dark: "#1A2233" },
} as const;
/** 넘어가는 자리에서 얼마나 가나. 면은 종이가 빛 쪽으로 가는 만큼 같이 옮겨(면 사이 차이는 그대로), 글자는 먹 쪽으로 — 종이가 낮아지는 만큼 대비를 지킨다.
 *  값은 daylight.test.ts 의 대비 시험(모든 단계 4.5 이상)이 통과하는 안에서 골랐다 */
export const REACH = { surface: 0.6, wash: 0.3, soft: { light: 0.35, dark: 0.15 }, accent: { light: 0.15, dark: 0.05 } } as const;
const SOFT = ["--ink-2", "--ink-3"];
const ACCENT = ["--seal", "--pine", "--grain-money", "--grain-body", "--grain-food", "--grain-words", "--grain-read", "--grain-place", "--grain-seen"];
const SURFACE = ["--paper", "--paper-raised", "--paper-sunk", "--paper-note", "--rule", "--seal-wash"];
export type Twilight = "dusk-light" | "dusk-dark" | "dawn-light" | "dawn-dark";

// ── 색 계산(oklab 섞기 — CSS color-mix(in oklab, …) 와 같은 식) ─────────────
type Lab = [number, number, number];
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLin = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
export function toOklab(hex: string): Lab {
  const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255)) as Lab;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, A, B];
}
export function fromOklab([L, A, B]: Lab): string {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((v) => Math.round(Math.max(0, Math.min(1, fromLin(v))) * 255).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}
/** color-mix(in oklab, a (1-p), b p) — 곧은 줄로 섞는다(oklch 는 따뜻한 종이와 푸른 새벽빛 사이에서 색상각이 초록을 돌아 간다) */
export function mixOklab(a: string, b: string, p: number): string {
  const x = toOklab(a);
  const y = toOklab(b);
  return fromOklab([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * p) as Lab);
}

/** 넘어가는 자리의 토큰 값(네 벌). tokens.css 의 --tw-* 값과 같다(시험이 본다) */
export const TWILIGHT: Record<Twilight, Record<string, string>> = (() => {
  const out = {} as Record<Twilight, Record<string, string>>;
  for (const tint of ["dusk", "dawn"] as const)
    for (const tone of ["light", "dark"] as const) {
      const i = tone === "light" ? 0 : 1;
      const paper = toOklab(PALETTE["--paper"]![i]);
      const to = toOklab(TINT[tint][tone]);
      const row: Record<string, string> = {};
      for (const [k, pair] of Object.entries(PALETTE)) {
        const base = pair[i];
        const ink = PALETTE["--ink"]![i];
        if (SURFACE.includes(k)) {
          const p = k === "--seal-wash" ? REACH.wash : REACH.surface;
          const x = toOklab(base);
          row[k] = fromOklab([0, 1, 2].map((j) => x[j]! + (to[j]! - paper[j]!) * p) as Lab);
        } else if (SOFT.includes(k)) row[k] = mixOklab(base, ink, REACH.soft[tone]);
        else if (ACCENT.includes(k)) row[k] = mixOklab(base, ink, REACH.accent[tone]);
        else row[k] = base;
      }
      out[`${tint}-${tone}`] = row;
    }
  return out;
})();

/** 그 빛에서의 토큰 값(hex) — CSS 의 color-mix(in oklab, 낮/밤 값, 넘어가는 자리 값 dusk%) 와 같은 식. 주소창 색·xterm·시험이 쓴다 */
export function tokenAt(name: string, s: Pick<LightState, "side" | "dusk" | "tint">): string {
  const pair = PALETTE[name];
  if (!pair) return "";
  const tone = s.side ? "light" : "dark";
  return mixOklab(pair[s.side ? 0 : 1], TWILIGHT[`${s.tint}-${tone}`][name]!, s.dusk);
}

// ── 시각 정하기(미리 보기·시험): ?light=18:40 · ?light=2026-06-21T19:40 · localStorage['otto.lightAt'] ──
export const LIGHT_AT_KEY = "otto.lightAt";
/** 「HH:MM」(오늘 KST) 또는 「YYYY-MM-DDTHH:MM」(KST) → 그 시각(ms, 멈춘 시계). 못 읽으면 null */
export function parseLightAt(v: string | null | undefined, nowMs: number): number | null {
  if (!v) return null;
  const hm = /^(\d{1,2}):(\d{2})$/.exec(v);
  const full = /^(\d{4}-\d{2}-\d{2})T(\d{1,2}):(\d{2})$/.exec(v);
  const today = new Date(nowMs + 9 * 3600000).toISOString().slice(0, 10);
  const [ymd, h, m] = hm ? [today, hm[1]!, hm[2]!] : full ? [full[1]!, full[2]!, full[3]!] : [null, "", ""];
  if (!ymd) return null;
  const at = Date.parse(`${ymd}T${h.padStart(2, "0")}:${m}:00+09:00`);
  return Number.isNaN(at) ? null : at;
}

/** 미리 보기 시각: 주소의 ?light= 가 먼저, 없으면 localStorage['otto.lightAt']. 둘 다 없으면 null(진짜 시계) */
export function readLightAt(win: Pick<Window, "location" | "localStorage"> | null = typeof window === "undefined" ? null : window, nowMs = Date.now()): number | null {
  if (!win) return null;
  let v: string | null = null;
  try {
    v = new URLSearchParams(win.location.search).get("light");
  } catch {
    v = null;
  }
  if (!v) {
    try {
      v = win.localStorage.getItem(LIGHT_AT_KEY);
    } catch {
      v = null;
    }
  }
  return parseLightAt(v, nowMs);
}

// ── 화면에 걸기 ─────────────────────────────────────────────
/** 빛이 바뀌면(분마다, 값이 달라졌을 때만) window 에 쏜다 — xterm 처럼 CSS 변수를 못 읽는 것이 듣는다 */
export const DAYLIGHT_EVENT = "otto:daylight";
const ATTRS = ["data-daylight", "data-daylight-tint"] as const;

/** <html data-theme="time"> 이면 그 시각의 빛을 단다(React 를 거치지 않고 변수만). 아니면 떼고 null */
export function paintDaylight(doc: Document = document, at: number = readLightAt() ?? Date.now()): LightState | null {
  const root = doc.documentElement;
  if (root.getAttribute("data-theme") !== "time") {
    for (const a of ATTRS) root.removeAttribute(a);
    root.style.removeProperty("--side");
    root.style.removeProperty("--dusk");
    return null;
  }
  const s = lightAt(at);
  const before = `${root.style.getPropertyValue("--side")}|${root.style.getPropertyValue("--dusk")}|${root.getAttribute("data-daylight-tint")}`;
  root.style.setProperty("--side", String(s.side));
  root.style.setProperty("--dusk", String(s.dusk));
  root.setAttribute("data-daylight", s.side ? "day" : "night");
  root.setAttribute("data-daylight-tint", s.tint);
  const paper = tokenAt("--paper", s);
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = paper;
  if (before !== `${s.side}|${s.dusk}|${s.tint}`) doc.defaultView?.dispatchEvent(new Event(DAYLIGHT_EVENT));
  return s;
}

/** 분이 바뀔 때마다·앱으로 돌아올 때 다시 칠한다. 끄개를 돌려준다 */
export function startDaylight(win: Window = window): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = () => {
    paintDaylight(win.document);
    const now = Date.now();
    timer = setTimeout(tick, 60000 - (now % 60000) + 50);
  };
  const onVisible = () => {
    if (win.document.visibilityState === "visible") paintDaylight(win.document);
  };
  tick();
  win.document.addEventListener("visibilitychange", onVisible);
  return () => {
    clearTimeout(timer);
    win.document.removeEventListener("visibilitychange", onVisible);
  };
}

/** 지금 화면이 어두운 쪽인가 — 손으로 고른 테마 · 시간 따라 · 기기 따라 순서로 */
export function isDarkNow(doc: Document = document): boolean {
  const t = doc.documentElement.getAttribute("data-theme");
  if (t === "dark") return true;
  if (t === "light") return false;
  if (t === "time") return doc.documentElement.getAttribute("data-daylight") === "night";
  const win = doc.defaultView;
  return !!win && typeof win.matchMedia === "function" && win.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** 토큰의 지금 값(hex) — 시간 따라면 계산, 아니면 CSS 변수(hex 그대로) */
export function tokenNow(name: string, fallback: string, doc: Document = document): string {
  const root = doc.documentElement;
  if (root.getAttribute("data-theme") === "time" && PALETTE[name]) {
    const side = root.style.getPropertyValue("--side") === "0" ? 0 : 1;
    const dusk = Number(root.style.getPropertyValue("--dusk")) || 0;
    const tint = root.getAttribute("data-daylight-tint") === "dawn" ? "dawn" : "dusk";
    return tokenAt(name, { side, dusk, tint });
  }
  const win = doc.defaultView;
  return (win && typeof win.getComputedStyle === "function" ? win.getComputedStyle(root).getPropertyValue(name).trim() : "") || fallback;
}
