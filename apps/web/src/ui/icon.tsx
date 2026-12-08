// 아이콘 한 벌(설계서 §4.4): 24×24 선 아이콘, stroke 1.8, 둥근 끝·이음, fill 없음, currentColor, 화면 읽기에서 숨김.
// <Icon name="check" size={16} /> — 모르는 이름은 빈 SVG. 모모에만 있는 것(home·calendar·glasses·chevronLeft·chevronUp, S2c 날씨 cloud…·thermometer)을 더했다.
import type { ReactNode } from "react";

const dot = (cx: number, cy: number) => <circle cx={cx} cy={cy} r="1.6" fill="currentColor" stroke="none" />;
const FILE = "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5";
const EYE = "M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z";
const BELL = "M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0";
const SHIELD = "M12 3 5 6v5c0 4.4 3 8.3 7 10 4-1.7 7-5.6 7-10V6z";
const GEAR =
  "M19.18 10.22 21.47 10.42 21.47 13.58 19.18 13.78 18.34 15.82 19.81 17.58 17.58 19.81 15.82 18.34 13.78 19.18 13.58 21.47 10.42 21.47 10.22 19.18 8.18 18.34 6.42 19.81 4.19 17.58 5.66 15.82 4.82 13.78 2.53 13.58 2.53 10.42 4.82 10.22 5.66 8.18 4.19 6.42 6.42 4.19 8.18 5.66 10.22 4.82 10.42 2.53 13.58 2.53 13.78 4.82 15.82 5.66 17.58 4.19 19.81 6.42 18.34 8.18z";

const p = (d: string) => <path d={d} />;
/** 구름(날씨 아이콘) — 가운데 / 위로 올린 것(아래에 비·눈 자리) */
const CLOUD = "M7 19h10.5a4 4 0 0 0 .5-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 19z";
const CLOUD_UP = "M7 15.5h10.5a4 4 0 0 0 .5-8 6 6 0 0 0-11.6 1.5A3.3 3.3 0 0 0 7 15.5z";

export const ICONS = {
  sessions: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      {p("m7.5 9.5 3 2.5-3 2.5M13 15h3.5")}
    </>
  ),
  approvals: p(`${SHIELD}m9 12 2 2 4-4`),
  shield: p(SHIELD),
  chat: p("M21 12a8.5 8.5 0 0 1-12.3 7.6L3.5 20.5l1-4.6A8.5 8.5 0 1 1 21 12z"),
  hosts: (
    <>
      <rect x="3" y="4" width="18" height="7" rx="2" />
      <rect x="3" y="13" width="18" height="7" rx="2" />
      {p("M7 7.5h.01M7 16.5h.01")}
    </>
  ),
  gear: (
    <>
      {p(GEAR)}
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  plus: p("M12 5v14M5 12h14"),
  up: p("M12 19V5M5.5 11.5 12 5l6.5 6.5"),
  stop: <rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor" />,
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11.5" rx="3" />
      {p("M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3")}
    </>
  ),
  x: p("M6 6l12 12M18 6 6 18"),
  logout: p("M9 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3M16 17l5-5-5-5M21 12H9"),
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      {p("M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4")}
    </>
  ),
  moon: p("M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z"),
  // 날씨(모모 홈 오늘 줄, 리디자인 S2c) — 구름 하나에 해·비·눈·안개·번개를 더한 모양
  cloud: p(CLOUD),
  cloudSun: (
    <>
      {p("M9.5 6.2A4 4 0 0 1 15.9 9M7 3.5v1.2M2.8 7.5H4M3.9 4.2l.9.9")}
      {p("M8.5 20h8a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.2A2.9 2.9 0 0 0 8.5 20z")}
    </>
  ),
  cloudRain: (
    <>
      {p(CLOUD_UP)}
      {p("M8 18.5 7 21M12 18.5 11 21M16 18.5 15 21")}
    </>
  ),
  cloudSnow: (
    <>
      {p(CLOUD_UP)}
      {dot(8, 19.5)}
      {dot(12, 21)}
      {dot(16, 19.5)}
    </>
  ),
  cloudFog: (
    <>
      {p(CLOUD_UP)}
      {p("M5 18.5h14M7 21h10")}
    </>
  ),
  cloudBolt: (
    <>
      {p(CLOUD_UP)}
      {p("m12.5 16.5-2 3h3l-2 3")}
    </>
  ),
  thermometer: p("M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0zM12 11v5"),
  monitor: (
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      {p("M8 20h8M12 16v4")}
    </>
  ),
  bell: p(BELL),
  bellOff: p(`${BELL}M3 3l18 18`),
  alert: p("M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0zM12 9.5v4M12 17h.01"),
  check: p("m5 12.5 4.5 4.5L19 7.5"),
  checkCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      {p("m8 12.5 2.7 2.7L16 10")}
    </>
  ),
  xCircle: (
    <>
      <circle cx="12" cy="12" r="9" />
      {p("m9 9 6 6M15 9l-6 6")}
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      {p("M12 11v5M12 7.5h.01")}
    </>
  ),
  question: (
    <>
      <circle cx="12" cy="12" r="9" />
      {p("M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.4M12 17h.01")}
    </>
  ),
  branch: (
    <>
      <circle cx="6" cy="6" r="2" />
      <circle cx="6" cy="18" r="2" />
      <circle cx="18" cy="8" r="2" />
      {p("M6 8v8M18 10v.5a5.5 5.5 0 0 1-5.5 5.5H8")}
    </>
  ),
  folder: p("M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      {p("M12 7v5l3 2")}
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      {p("m16 16 4.5 4.5")}
    </>
  ),
  settings: (
    <>
      {p("M4 7h9M17 7h3M4 17h3M11 17h9")}
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </>
  ),
  trash: p("M4 7h16M9 7V4.5h6V7M6 7l1 13h10l1-13M10 11v6M14 11v6"),
  refresh: p("M20 11a8 8 0 0 0-14.3-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.3L20 15.5M20 20v-4.5h-4.5"),
  back: p("M19 12H5M11 6l-6 6 6 6"),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      {p("M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2")}
    </>
  ),
  code: p("m8 7-5 5 5 5M16 7l5 5-5 5"),
  chevronRight: p("m9 6 6 6-6 6"),
  chevronLeft: p("m15 6-6 6 6 6"),
  chevronDown: p("m6 9 6 6 6-6"),
  chevronUp: p("m6 15 6-6 6 6"),
  file: p(FILE),
  filePlus: p(`${FILE}M12 11v6M9 14h6`),
  fileAppend: p(`${FILE}M9 13h6M9 17h4`),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      {p("M8 11V8a4 4 0 0 1 8 0v3")}
    </>
  ),
  eye: (
    <>
      {p(EYE)}
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: (
    <>
      {p(EYE)}
      <circle cx="12" cy="12" r="3" />
      {p("M3 3l18 18")}
    </>
  ),
  sparkle: p("M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15.5v4M17 17.5h4"),
  megaphone: p("M3 10v4a1 1 0 0 0 1 1h3l7 4.5v-15L7 9H4a1 1 0 0 0-1 1zM17.5 9a4 4 0 0 1 0 6"),
  terminal: p("m5 7 5 5-5 5M12 18h7"),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      {p("m11 12 9-9M17 6l3 3M14 9l2 2")}
    </>
  ),
  link: p("M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      {p("M4 21a8 8 0 0 1 16 0")}
    </>
  ),
  download: p("M12 4v11M7 10l5 5 5-5M5 20h14"),
  install: p("M12 3v10M8 9l4 4 4-4M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"),
  upload: p("M12 15V4M7 9l5-5 5 5M5 20h14"),
  pencil: p("M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4"),
  more: (
    <>
      {dot(5, 12)}
      {dot(12, 12)}
      {dot(19, 12)}
    </>
  ),
  power: p("M12 3v8M6.3 6.3a8 8 0 1 0 11.4 0"),
  bot: (
    <>
      <rect x="4" y="8" width="16" height="12" rx="3" />
      <circle cx="12" cy="4.5" r="1.3" />
      {p("M12 5.8V8M9 13v2M15 13v2M2 13v3M22 13v3")}
    </>
  ),
  undo: p("M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"),
  google: p("M18.4 6.6A8.5 8.5 0 1 0 20.5 12h-8"),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      {p("m3.5 6.5 8.5 6.5 8.5-6.5")}
    </>
  ),
  external: p("M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"),
  ban: (
    <>
      <circle cx="12" cy="12" r="9" />
      {p("M5.6 5.6l12.8 12.8")}
    </>
  ),
  paperclip: p("M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="9.5" r="1.8" />
      {p("m21 16-5-5-9 9")}
    </>
  ),
  /** 영상 재생(11-09 아티팩트 표지) */
  play: p("M8 5.5v13l10.5-6.5z"),
  home: p("M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z"),
  chart: (
    <>
      {p("M4 20h16")}
      <rect x="5.5" y="11" width="3" height="7" rx="1" />
      <rect x="10.5" y="6" width="3" height="12" rx="1" />
      <rect x="15.5" y="9" width="3" height="9" rx="1" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15" rx="2" />
      {p("M3.5 10h17M8 3v4M16 3v4")}
    </>
  ),
  glasses: (
    <>
      <circle cx="6.5" cy="14" r="3.5" />
      <circle cx="17.5" cy="14" r="3.5" />
      {p("M10 13.5c1.2-1 2.8-1 4 0M3 14V9.5L5 6.5M21 14V9.5l-2-3")}
    </>
  ),
  // 들은 대화 종류·무리(2026-10-24 시안 L 에서 그린 것 — 같은 24×24 · 선 1.8)
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      {p("M2.5 20a6.5 6.5 0 0 1 13 0M16 4.7a3.5 3.5 0 0 1 0 6.6M18 14.3a6.5 6.5 0 0 1 3.5 5.7")}
    </>
  ),
  pin: (
    <>
      {p("M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z")}
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  phone: p("M5 4h3.5l1.5 4-2 1.5a11 11 0 0 0 6.5 6.5l1.5-2 4 1.5V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"),
  briefcase: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      {p("M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 12.5h18")}
    </>
  ),
  book: p("M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14H7.5A2.5 2.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-4"),
  handshake: p("M3 11.5 7 7.5l3 1 2-1.5 2 1.5 3-1 4 4M7 13.5l3 3a1.4 1.4 0 0 0 2-2M10 16.5l1 1a1.4 1.4 0 0 0 2-2M13 15.5l.5.5a1.4 1.4 0 0 0 2-2l-3-3"),
  /** 전구 — 안경에 띄운 힌트 수(들은 대화 카드, 시안 L2) */
  bulb: p("M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V17h5v-1.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3zM9.5 20h5M10.5 22.5h3"),
  // 나날로그 공간 앱 아이콘(2026-11-09 — 나날로그 화면의 lucide 아이콘 자리를 이 한 벌 모양으로)
  /** 앱 목록(나날로그 공간) */
  grid: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>
  ),
  wallet: p("M4 7.5h14a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 7.5 15 4l1 3.5M16 14h1.5"),
  diary: p("M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14H7.5A2.5 2.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-4M12 13.5s-3-1.8-3-3.8a1.6 1.6 0 0 1 3-.8 1.6 1.6 0 0 1 3 .8c0 2-3 3.8-3 3.8z"),
  listTodo: p("M11 6h9M11 12h9M11 18h9M3.5 6l1.5 1.5L7.5 5M3.5 12l1.5 1.5 2.5-2.5M3.5 18l1.5 1.5 2.5-2.5"),
  /** Aside 공간(12-03) — Aside 앱 로고(어긋난 두 바깥 고리 · 기운 안쪽 고리 · X 별)를 선 아이콘으로 옮긴 것 */
  aside: (
    <>
      {p("M15.67 4.47A9.1 9.1 0 0 0 7.13 20.53M8.33 19.53A9.1 9.1 0 0 0 16.87 3.47")}
      <ellipse cx="12" cy="12" rx="7.2" ry="4" transform="rotate(-45 12 12)" />
      {p("M7.2 7.2 8.6 8.6M15.4 15.4 16.8 16.8")}
      <path d="M12 8.8Q12.6 11.4 15.2 12Q12.6 12.6 12 15.2Q11.4 12.6 8.8 12Q11.4 11.4 12 8.8Z" transform="rotate(45 12 12)" fill="currentColor" strokeWidth="0.6" />
    </>
  ),
  dumbbell: p("M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"),
  utensils: p("M6 3v8a2 2 0 0 0 2 2v8M10 3v8a2 2 0 0 1-2 2M8 3v6M17 21V3c-2 1.5-3 4-3 7v3h3"),
  plane: p("M3 13.5 21 4l-5.5 16-3.5-6.5zM12 13.5 21 4"),
  note: p("M5 4h14v10l-6 6H5zM13 20v-6h6"),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export function Icon({ name, size = 18, className }: { name: IconName | (string & {}); size?: number; className?: string }) {
  const body = (ICONS as Record<string, ReactNode>)[name] ?? null;
  return (
    <svg
      className={className ? `ui-icon ${className}` : "ui-icon"}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {body}
    </svg>
  );
}
