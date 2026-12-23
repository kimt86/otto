// 「시간 따라」 빛(O-44) — 주인 자리(주인 시간대의 대표 도시, 기본 서울) 해의 높이를 따라 앱 전체 종이·먹 토큰이 낮 ↔ 밤으로 천천히 넘어간다. docs/design.md §2.1-1.
// 망 없이 날짜·시각만으로 해 고도를 계산한다(NOAA 태양 위치 계산식 — NOAA Global Monitoring Laboratory 「Solar Calculator」 스프레드시트와 같은 식).
// public/theme.js 가 첫 그리기 전에 같은 계산을 한다(인라인 script 는 CSP 에 걸려 파일로 둔다). 둘이 같은 값을 내는지 design/daylight.test.ts 가 본다.
//
// 그리는 법: <html data-theme="time"> 에 세 값을 단다.
//   --side   1(낮 쪽) | 0(밤 쪽). 글자 벌(먹 ↔ 흰)만 정한다. 넘어가는 순간 CSS 가 1.6s 로 옮긴다(@property 등록 — 모든 토큰이 한 값에서 나와 얼룩이 없다).
//   --dusk   0~1. 낮 한가운데·밤 한가운데 0, 넘어가는 자리 1. 바탕은 낮 쪽도 밤 쪽도 같은 「가운데 색」으로 가서 만난다 — 끊기는 데가 없다(O-89).
//   data-daylight="day|night" · data-daylight-tint="dusk|dawn"  — color-scheme·xterm ANSI 처럼 반드시 한쪽으로 정해야 하는 것은 이것을 본다.
// 가운데 색의 밝기는 검은 글자와 흰 글자의 대비가 같아지는 자리(상대 휘도 0.179, 둘 다 4.58)다. 거기서만 글자 벌을 바꾸므로 본문 글은 끝까지 4.5 를 지킨다.
import { DEFAULT_TIME_ZONE, localDay, ownerTimeZone, tzOffsetMs, zonedMs } from "@otto/shared/tz";

export const SEOUL = { lat: 37.5665, lon: 126.978 } as const;

// ── 해를 볼 자리(O-51 ②-2a) ─────────────────────────────
// 주인 시간대에서 자리를 고른다(위치 권한 없이). 표에 있으면 그 시간대에서 가장 큰 도시, 없으면 시간대 오프셋으로 어림.
/** 시간대 → 대표 도시 [위도, 경도]. 서울은 SEOUL 그대로(운영 값이 바뀌지 않게) */
export const SUN_PLACES: Readonly<Record<string, readonly [lat: number, lon: number]>> = {
  "Asia/Seoul": [SEOUL.lat, SEOUL.lon],
  "Asia/Tokyo": [35.6762, 139.6503],
  "Asia/Shanghai": [31.2304, 121.4737],
  "Asia/Hong_Kong": [22.3193, 114.1694],
  "Asia/Taipei": [25.033, 121.5654],
  "Asia/Pyongyang": [39.0392, 125.7625],
  "Asia/Ulaanbaatar": [47.8864, 106.9057],
  "Asia/Manila": [14.5995, 120.9842],
  "Asia/Singapore": [1.3521, 103.8198],
  "Asia/Kuala_Lumpur": [3.139, 101.6869],
  "Asia/Jakarta": [-6.2088, 106.8456],
  "Asia/Bangkok": [13.7563, 100.5018],
  "Asia/Ho_Chi_Minh": [10.8231, 106.6297],
  "Asia/Yangon": [16.8409, 96.1735],
  "Asia/Dhaka": [23.8103, 90.4125],
  "Asia/Kathmandu": [27.7172, 85.324],
  "Asia/Kolkata": [19.076, 72.8777],
  "Asia/Calcutta": [19.076, 72.8777],
  "Asia/Karachi": [24.8607, 67.0011],
  "Asia/Tashkent": [41.2995, 69.2401],
  "Asia/Almaty": [43.222, 76.8512],
  "Asia/Dubai": [25.2048, 55.2708],
  "Asia/Tehran": [35.6892, 51.389],
  "Asia/Riyadh": [24.7136, 46.6753],
  "Asia/Jerusalem": [31.7683, 35.2137],
  "Asia/Istanbul": [41.0082, 28.9784],
  "Asia/Novosibirsk": [55.0084, 82.9357],
  "Asia/Yekaterinburg": [56.8389, 60.6057],
  "Asia/Vladivostok": [43.1155, 131.8855],
  "Europe/Istanbul": [41.0082, 28.9784],
  "Europe/Moscow": [55.7558, 37.6173],
  "Europe/Kyiv": [50.4501, 30.5234],
  "Europe/Kiev": [50.4501, 30.5234],
  "Europe/Athens": [37.9838, 23.7275],
  "Europe/Bucharest": [44.4268, 26.1025],
  "Europe/Helsinki": [60.1699, 24.9384],
  "Europe/Warsaw": [52.2297, 21.0122],
  "Europe/Prague": [50.0755, 14.4378],
  "Europe/Vienna": [48.2082, 16.3738],
  "Europe/Berlin": [52.52, 13.405],
  "Europe/Copenhagen": [55.6761, 12.5683],
  "Europe/Stockholm": [59.3293, 18.0686],
  "Europe/Oslo": [59.9139, 10.7522],
  "Europe/Amsterdam": [52.3676, 4.9041],
  "Europe/Brussels": [50.8503, 4.3517],
  "Europe/Zurich": [47.3769, 8.5417],
  "Europe/Rome": [41.9028, 12.4964],
  "Europe/Paris": [48.8566, 2.3522],
  "Europe/Madrid": [40.4168, -3.7038],
  "Europe/Lisbon": [38.7223, -9.1393],
  "Europe/Dublin": [53.3498, -6.2603],
  "Europe/London": [51.5074, -0.1278],
  "Atlantic/Reykjavik": [64.1466, -21.9426],
  "Africa/Casablanca": [33.5731, -7.5898],
  "Africa/Lagos": [6.5244, 3.3792],
  "Africa/Cairo": [30.0444, 31.2357],
  "Africa/Johannesburg": [-26.2041, 28.0473],
  "Africa/Nairobi": [-1.2921, 36.8219],
  "Africa/Addis_Ababa": [8.9806, 38.7578],
  "America/St_Johns": [47.5615, -52.7126],
  "America/Halifax": [44.6488, -63.5752],
  "America/Toronto": [43.6532, -79.3832],
  "America/New_York": [40.7128, -74.006],
  "America/Chicago": [41.8781, -87.6298],
  "America/Mexico_City": [19.4326, -99.1332],
  "America/Denver": [39.7392, -104.9903],
  "America/Phoenix": [33.4484, -112.074],
  "America/Los_Angeles": [34.0522, -118.2437],
  "America/Vancouver": [49.2827, -123.1207],
  "America/Anchorage": [61.2181, -149.9003],
  "America/Bogota": [4.711, -74.0721],
  "America/Lima": [-12.0464, -77.0428],
  "America/Caracas": [10.4806, -66.9036],
  "America/Santiago": [-33.4489, -70.6693],
  "America/Argentina/Buenos_Aires": [-34.6037, -58.3816],
  "America/Buenos_Aires": [-34.6037, -58.3816],
  "America/Sao_Paulo": [-23.5505, -46.6333],
  "Pacific/Honolulu": [21.3069, -157.8583],
  "Pacific/Auckland": [-36.8485, 174.7633],
  "Australia/Sydney": [-33.8688, 151.2093],
  "Australia/Melbourne": [-37.8136, 144.9631],
  "Australia/Brisbane": [-27.4698, 153.0251],
  "Australia/Adelaide": [-34.9285, 138.6007],
  "Australia/Perth": [-31.9505, 115.8605],
  UTC: [51.4779, 0],
  "Etc/UTC": [51.4779, 0],
};

/** 표에 없는 시간대의 어림 자리: 경도 = 표준시 오프셋(1월·7월 중 작은 쪽) × 15°, 위도 = 7월이 1월보다 늦으면(남반구 서머타임) -35°, 아니면 40° */
export function sunPlaceOf(tz: string): { lat: number; lon: number } {
  if (tz === DEFAULT_TIME_ZONE) return SEOUL;
  const p = SUN_PLACES[tz];
  if (p) return { lat: p[0], lon: p[1] };
  try {
    const jan = tzOffsetMs(Date.UTC(2026, 0, 15), tz);
    const jul = tzOffsetMs(Date.UTC(2026, 6, 15), tz);
    const lon = Math.max(-180, Math.min(180, (Math.min(jan, jul) / 3_600_000) * 15));
    return { lat: jul < jan ? -35 : 40, lon };
  } catch {
    return SEOUL;
  }
}

/** 지금 주인 시간대의 해 자리 */
export const sunPlace = (): { lat: number; lon: number } => sunPlaceOf(ownerTimeZone());

/** public/theme.js 가 첫 그리기 전에 읽는 자리(「위도,경도」). 모듈을 못 읽는 theme.js 대신 웹이 써 둔다 */
export const SUN_KEY = "otto.sun";
/** 주인 시간대가 정해질 때마다(켤 때 main.tsx · 칠할 때마다 paintDaylight) 자리를 써 둔다 — 값이 같으면 쓰지 않는다 */
export function rememberSunPlace(storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage): void {
  rememberSunFor(ownerTimeZone(), storage);
}

/** 그 시간대의 해 자리를 써 둔다(owner-tz.ts applyOwnerTimeZone 이 부른다). 돌고 있는 「시간 따라」 는 칠할 때마다 ownerTimeZone() 을 읽으므로 따로 고칠 것이 없다 */
export function rememberSunFor(tz: string, storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage): void {
  if (!storage) return;
  const p = sunPlaceOf(tz);
  const v = `${p.lat},${p.lon}`;
  try {
    if (storage.getItem(SUN_KEY) !== v) storage.setItem(SUN_KEY, v);
  } catch {
    // 저장소를 못 쓰면 첫 그리기만 서울 자리(곧 paintDaylight 가 바로잡는다)
  }
}
/** 해 고도(도) 이 구간에서 낮 ↔ 밤이 넘어간다. 위 끝 = 낮이 기울기 시작, 아래 끝 = 밤이 다 내려앉음(O-89 에서 +8/-10 → +12/-14 로 넓혀 더 천천히).
 *  넘어가는 자리(daylight 0.5)는 고도 -1° — 해넘이 0~1분 뒤, 해돋이 0~1분 앞 */
export const ELEV_DAY = 12;
export const ELEV_NIGHT = -14;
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
export function sunAt(ms: number, lat: number = sunPlace().lat, lon: number = sunPlace().lon): { elevation: number; hourAngle: number } {
  const { decl, eqt } = solar(ms);
  const utcMin = (((ms / 60000) % 1440) + 1440) % 1440;
  const tst = (((utcMin + eqt + 4 * lon) % 1440) + 1440) % 1440;
  const ha = tst / 4 - 180;
  const cosZ = Math.sin(lat * DEG) * Math.sin(decl) + Math.cos(lat * DEG) * Math.cos(decl) * Math.cos(ha * DEG);
  return { elevation: 90 - Math.acos(Math.max(-1, Math.min(1, cosZ))) / DEG, hourAngle: ha };
}

/** 해돋이·해넘이(ms, 고도 -0.833° = 굴절·해 반지름 포함). ymd 는 주인 시간대 날짜. 두 번 고쳐 푼다 */
export function sunTimes(ymd: string, lat: number = sunPlace().lat, lon: number = sunPlace().lon): { rise: number; set: number } {
  const noonUtc = zonedMs(ymd, "12:00");
  const solve = (sign: 1 | -1) => {
    let at = noonUtc;
    for (let i = 0; i < 3; i++) {
      const { decl, eqt } = solar(at);
      const cosH = (Math.cos(90.833 * DEG) - Math.sin(lat * DEG) * Math.sin(decl)) / (Math.cos(lat * DEG) * Math.cos(decl));
      const h = Math.acos(Math.max(-1, Math.min(1, cosH))) / DEG;
      const minUtc = 720 - 4 * (lon - sign * h) - eqt; // 그날 UTC 0시부터 분
      const day0 = Date.parse(`${ymd}T00:00:00Z`); // 그 날 남중은 늘 UTC 그 날 안(경도 -180~180)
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
  return { daylight, side, dusk: round4(raw), tint: hourAngle > 0 ? "dusk" : "dawn" };
}
const round4 = (x: number) => Math.round(x * 10000) / 10000;

// ── 토큰 표 ─────────────────────────────────────────────
/** 시간 따라 섞는 토큰의 낮·밤 두 벌 — design/tokens.css 의 밝은·어두운 값과 같다(시험이 본다) */
export const PALETTE: Record<string, readonly [light: string, dark: string]> = {
  "--paper": ["#E6E7E2", "#212428"],
  "--paper-raised": ["#EEEFEA", "#2A2D32"],
  "--paper-sunk": ["#DADBD5", "#191B1F"],
  "--paper-note": ["#E3D0BF", "#3D342E"],
  "--rule": ["#CBCCC5", "#383C42"],
  "--seal-wash": ["#F0DAD0", "#45291F"],
  "--ink": ["#25272A", "#EDEDE9"],
  "--ink-2": ["#45484C", "#BDC0C4"],
  "--ink-3": ["#54575B", "#A6A9AE"],
  "--rule-strong": ["#25272A", "#EDEDE9"],
  "--seal": ["#A93412", "#FF8560"],
  "--on-seal": ["#FFFFFF", "#24100A"],
  "--pine": ["#23563F", "#8ECFAB"],
  "--grain-money": ["#76540C", "#E0BC63"],
  "--grain-body": ["#17636A", "#76CCD0"],
  "--grain-food": ["#93401B", "#EDA379"],
  "--grain-words": ["#65477A", "#CBAEE0"],
  "--grain-read": ["#3E5391", "#A6B8F2"],
  "--grain-place": ["#2F5B40", "#97C9A7"],
  "--grain-seen": ["#853556", "#EA9DBC"],
};

/** 넘어가는 자리(dusk 1)의 빛 — oklab 색상각(도)과 채도. 저녁빛은 노을 진 흙빛, 새벽빛은 푸른 잿빛. 낮 쪽과 밤 쪽이 같은 색에서 만난다 */
export const TINT = { dusk: { hue: 58, chroma: 0.034 }, dawn: { hue: 262, chroma: 0.036 } } as const;
/** 가운데 색의 상대 휘도. 종이 0.179 에서 검은 글자와 흰 글자의 대비가 같다(4.58). 솟은·패인 면은 그 둘레에서 조금만 벌린다 */
export const MID = {
  "--paper": { lum: 0.179 },
  "--paper-raised": { lum: 0.193 },
  "--paper-sunk": { lum: 0.166 },
  "--paper-note": { lum: 0.179, hue: 58, chroma: 0.075 },
  "--seal-wash": { lum: 0.179, hue: 36, chroma: 0.085 },
} as Record<string, { lum: number; hue?: number; chroma?: number }>;
/** 글자 쪽 가운데 값의 휘도: 낮 쪽은 어두운 색, 밤 쪽은 밝은 색(대비 3 넘게 — 뜻 색은 작은 글에 쓰되 늘 낱말과 함께 선다) */
const ACCENT_LUM = { light: 0.018, dark: 0.7 } as const;
const RULE_LUM = { light: 0.125, dark: 0.25 } as const;
const INK = ["--ink", "--ink-2", "--ink-3", "--rule-strong"];
const ACCENT = ["--seal", "--pine", "--grain-money", "--grain-body", "--grain-food", "--grain-words", "--grain-read", "--grain-place", "--grain-seen"];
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

/** 상대 휘도(WCAG) */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255)) as Lab;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** 색상각·채도는 두고 휘도만 맞춘 색(반씩 좁혀 찾는다) */
function atLuminance(a: number, b: number, lum: number): string {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const L = (lo + hi) / 2;
    if (luminance(fromOklab([L, a, b])) < lum) lo = L;
    else hi = L;
  }
  return fromOklab([hi, a, b]);
}

/** 넘어가는 자리의 토큰 값(네 벌). tokens.css 의 --tw-* 값과 같다(시험이 본다). 바탕은 낮 쪽·밤 쪽이 같은 값이다 */
export const TWILIGHT: Record<Twilight, Record<string, string>> = (() => {
  const out = {} as Record<Twilight, Record<string, string>>;
  for (const tint of ["dusk", "dawn"] as const)
    for (const tone of ["light", "dark"] as const) {
      const at = (lum: number, hue: number = TINT[tint].hue, chroma: number = TINT[tint].chroma) => atLuminance(chroma * Math.cos(hue * DEG), chroma * Math.sin(hue * DEG), lum);
      const ink = tone === "light" ? "#000000" : "#FFFFFF";
      const row: Record<string, string> = {};
      for (const [k, pair] of Object.entries(PALETTE)) {
        const base = pair[tone === "light" ? 0 : 1];
        const mid = MID[k];
        if (mid) row[k] = at(mid.lum, mid.hue, mid.chroma);
        else if (k === "--rule") row[k] = at(RULE_LUM[tone]);
        else if (ACCENT.includes(k)) {
          const [, a, b] = toOklab(base);
          row[k] = atLuminance(a * 0.7, b * 0.7, ACCENT_LUM[tone]);
        } else if (INK.includes(k)) row[k] = ink;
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
/** 「HH:MM」(오늘, 주인 시간대) 또는 「YYYY-MM-DDTHH:MM」(주인 시간대) → 그 시각(ms, 멈춘 시계). 못 읽으면 null */
export function parseLightAt(v: string | null | undefined, nowMs: number): number | null {
  if (!v) return null;
  const hm = /^(\d{1,2}):(\d{2})$/.exec(v);
  const full = /^(\d{4}-\d{2}-\d{2})T(\d{1,2}):(\d{2})$/.exec(v);
  const today = localDay(nowMs);
  const [ymd, h, m] = hm ? [today, hm[1]!, hm[2]!] : full ? [full[1]!, full[2]!, full[3]!] : [null, "", ""];
  if (!ymd) return null;
  const at = /^\d{1,2}$/.test(h) && Number(h) < 24 && Number(m) < 60 ? zonedMs(ymd, `${h.padStart(2, "0")}:${m}`) : NaN;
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
/** 빛이 바뀌면(종이 색이나 글자 벌이 달라졌을 때만) window 에 쏜다 — xterm 처럼 CSS 변수를 못 읽는 것이 듣는다 */
export const DAYLIGHT_EVENT = "otto:daylight";
const ATTRS = ["data-daylight", "data-daylight-tint"] as const;
/** 문서마다 마지막으로 알린 빛 */
const lastSign = new WeakMap<Document, string>();
/** 다시 칠하는 간격. 한 시간 넘게 걸리는 길이라 한 걸음이 화면 색 한 단계보다 작다 — 눈에는 이어진 그라데이션이다 */
export const DAYLIGHT_TICK_MS = 5000;

/** <html data-theme="time"> 이면 그 시각의 빛을 단다(React 를 거치지 않고 변수만). 아니면 떼고 null */
export function paintDaylight(doc: Document = document, at: number = readLightAt() ?? Date.now()): LightState | null {
  const root = doc.documentElement;
  // 주인 시간대가 바뀌었으면(root.tsx 가 /api/auth/state 로 받음) 다음 첫 그리기(theme.js)도 그 자리로
  rememberSunPlace(doc.defaultView?.localStorage ?? null);
  if (root.getAttribute("data-theme") !== "time") {
    for (const a of ATTRS) root.removeAttribute(a);
    root.style.removeProperty("--side");
    root.style.removeProperty("--dusk");
    lastSign.delete(doc);
    return null;
  }
  const s = lightAt(at);
  // 달라진 것만 쓴다 — 한낮·한밤에는 몇 초마다 불려도 화면을 다시 그리지 않는다
  const put = (k: string, v: string) => {
    if (root.style.getPropertyValue(k) !== v) root.style.setProperty(k, v);
  };
  const mark = (k: string, v: string) => {
    if (root.getAttribute(k) !== v) root.setAttribute(k, v);
  };
  put("--side", String(s.side));
  put("--dusk", String(s.dusk));
  mark("data-daylight", s.side ? "day" : "night");
  mark("data-daylight-tint", s.tint);
  const paper = tokenAt("--paper", s);
  const sign = `${s.side}|${paper}`;
  for (const m of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) if (m.content !== paper) m.content = paper;
  if (lastSign.get(doc) !== sign) {
    lastSign.set(doc, sign);
    doc.defaultView?.dispatchEvent(new Event(DAYLIGHT_EVENT));
  }
  return s;
}

/** DAYLIGHT_TICK_MS 마다·앱으로 돌아올 때 다시 칠한다. 끄개를 돌려준다 */
export function startDaylight(win: Window = window): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = () => {
    // 숨은 화면은 쉬고, 돌아올 때 onVisible 이 바로 칠한다
    if (win.document.visibilityState !== "hidden") paintDaylight(win.document);
    timer = setTimeout(tick, DAYLIGHT_TICK_MS);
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
