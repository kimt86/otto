// 위쪽 줄 날씨 아이콘(0.3.2~, 2026-10-28 사용자 「날씨는 아이콘 그려」 — 0.3.3 에 우산을 따로, 마스크는 뺌) — 순수 계산. 픽셀 밝기 배열만 만들고, PNG 로 바꾸기는 icon-png.ts(캔버스).
// 안경 글꼴에는 날씨 이모지·기호가 없어서(☀☁☂❄ 폭 4px = 없는 글자, 2026-10-28 잼) 작은 그림 칸으로 그린다.
// 모양은 거리 함수(원·선분·다각형)를 4×4 로 나눠 찍어 16단계 회색으로 — 글라스가 회색 16단계라 테두리가 부드럽다.
// 선은 2px 이상(G2 아이콘 안내: 1px 선은 흐리다 — hub.evenrealities.com/docs/build/design-guidelines).

/** 아이콘 한 변(px) — 글 한 줄 27px 안 */
export const ICON = 24;

/** 해·해+구름·구름·안개·비(구름+빗줄기)·눈·번개 — 지금 날씨, 우산 — 비 소식(0.3.3~, 비·눈 모두 — 0.3.5~ 가운데에서 날씨와 번갈아). 0.3.2 의 마스크(미세먼지)는 뺐다 */
export const ICON_KINDS = ["sun", "partly", "cloud", "fog", "rain", "snow", "storm", "umbrella"] as const;
export type IconKind = (typeof ICON_KINDS)[number];
/** 배터리 칸 수(0.3.8~) — 남은 양을 이만큼 나눠 채운다(10% 마다 한 칸, 그림은 칸이 바뀔 때만 다시 보낸다) */
export const BATTERY_STEPS = 10;
/** 위쪽 줄 오른쪽 배터리 그림(0.3.8~) — 「battery-0」(빈 것) ~ 「battery-10」(가득) */
export type BatteryKind = `battery-${number}`;
/** 자막 화자 그림(0.4.5~) — 「speaker-0」 ~ 「speaker-9」(SPEAKER_ICONS 차례) */
export type SpeakerKind = `speaker-${number}`;
/** 띠에 그릴 수 있는 그림: 날씨·우산 + 배터리 + OTTO(가운데 칸 첫 줄 앞 — 0.3.13~) + 화자(자막 칸 왼쪽 — 0.4.5~) */
export type BandIcon = IconKind | BatteryKind | "momo" | SpeakerKind;
/** 배터리 % → 채울 칸 수(0~BATTERY_STEPS, 반올림 — 1~4% 는 0칸 = 빈 배터리) */
export const batteryStep = (level: number) => Math.max(0, Math.min(BATTERY_STEPS, Math.round((level / 100) * BATTERY_STEPS)));

type Sdf = (x: number, y: number) => number;
/** 칠하기 한 겹: 모양 안(sdf ≤ 0)을 on(밝게)/off(까맣게 지우기) */
interface Layer {
  inside: (x: number, y: number) => boolean;
  on: boolean;
}

const circle =
  (cx: number, cy: number, r: number): Sdf =>
  (x, y) =>
    Math.hypot(x - cx, y - cy) - r;
/** 선분 a→b 까지 거리 */
const seg =
  (ax: number, ay: number, bx: number, by: number): Sdf =>
  (x, y) => {
    const dx = bx - ax;
    const dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  };
const union =
  (...s: Sdf[]): Sdf =>
  (x, y) =>
    Math.min(...s.map((f) => f(x, y)));
/** 모서리가 둥근 네모(가운데 cx,cy, 반폭 hw·반높이 hh, 둥글기 r) */
const roundRect =
  (cx: number, cy: number, hw: number, hh: number, r: number): Sdf =>
  (x, y) => {
    const qx = Math.abs(x - cx) - hw + r;
    const qy = Math.abs(y - cy) - hh + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };

/** 모양 안을 채움 */
const fill = (s: Sdf, on = true): Layer => ({ inside: (x, y) => s(x, y) <= 0, on });
/** 모양 테두리를 굵기 w 로 */
const stroke = (s: Sdf, w = 2): Layer => ({ inside: (x, y) => Math.abs(s(x, y)) <= w / 2, on: true });
/** 선(선분 거리 함수)을 굵기 w 로 */
const line = (s: Sdf, w = 2): Layer => ({ inside: (x, y) => s(x, y) <= w / 2, on: true });
/** 다각형(짝홀 규칙)까지 부호 있는 거리 — 안이면 음수 */
function polygon(pts: [number, number][]): Sdf {
  return (x, y) => {
    let inn = false;
    let d = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i]!;
      const [xj, yj] = pts[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inn = !inn;
      d = Math.min(d, seg(xi, yi, xj, yj)(x, y));
    }
    return inn ? -d : d;
  };
}
/** 모양을 r 만큼 부풀림 */
const grow =
  (s: Sdf, r: number): Sdf =>
  (x, y) =>
    s(x, y) - r;
/** 조건으로 자른 겹(반원 등) */
const clip = (l: Layer, keep: (x: number, y: number) => boolean): Layer => ({ inside: (x, y) => keep(x, y) && l.inside(x, y), on: l.on });

/** 구름 몸통(왼쪽 위 ox,oy, 크기 k 배) — 폭 약 18·높이 약 11 */
function cloudShape(ox: number, oy: number, k = 1): Sdf {
  const p = (v: number) => v * k;
  return union(circle(ox + p(5), oy + p(7), p(4)), circle(ox + p(10), oy + p(5), p(5)), circle(ox + p(14.5), oy + p(7.5), p(3.5)), roundRect(ox + p(9.5), oy + p(9), p(8.5), p(2.5), p(2.5)));
}
/** 구름: 속을 까맣게 지우고(뒤의 해를 가린다) 테두리 */
const cloud = (ox: number, oy: number, k = 1): Layer[] => [fill(cloudShape(ox, oy, k), false), stroke(cloudShape(ox, oy, k))];

/** 해: 동그라미 + 빛살 8개 */
function sun(cx: number, cy: number, r: number, r1: number, r2: number): Layer[] {
  const out: Layer[] = [stroke(circle(cx, cy, r))];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    out.push(line(seg(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1, cx + Math.cos(a) * r2, cy + Math.sin(a) * r2)));
  }
  return out;
}

/** 번개 */
const BOLT = polygon([
  [13.6, 10.5],
  [7.2, 17.6],
  [11.6, 17.6],
  [9.6, 23],
  [17.4, 14.4],
  [12.9, 14.4],
  [15.8, 10.5],
]);

/**
 * 배터리(0.3.8~, 2026-10-30 사용자 「배터리 모양 그림 그려」): 가로 몸통 테두리 + 오른쪽 꼭지 + 안쪽을 왼쪽부터 step/BATTERY_STEPS 만큼 채움.
 * 몸통 x 1.5~20.5·y 6.5~17.5, 채움 x 4~18·y 9~15(테두리와 1px 띄움).
 */
function battery(step: number): Layer[] {
  const k = Math.max(0, Math.min(BATTERY_STEPS, step)) / BATTERY_STEPS;
  const out: Layer[] = [stroke(roundRect(11, 12, 9.5, 5.5, 1.5)), fill(roundRect(22.2, 12, 1.3, 2.6, 0.6))];
  if (k > 0) out.push(fill(roundRect(4 + 7 * k, 12, 7 * k, 3, 0.5)));
  return out;
}

/**
 * OTTO 아이콘(0.3.13~, 2026-11-03 사용자 「머리글을 OTTO를 대표하는 아이콘으로」): 앱 아이콘(apps/web/public/icons/icon.svg) 「시간의 꽃」 —
 * 여섯 꽃잎(가운데에서 60°마다 긴 타원) + 가운데 까만 고리 + 가운데 점. 앱 512px 그림을 꽃잎 끝이 가운데에서 11px 이 되게 줄였다.
 */
function momo(): Layer[] {
  // 꽃잎을 채우면 24px 에선 서로 붙어 덩어리로 보여서, 꽃잎은 2px 테두리로(날씨 아이콘처럼) + 가운데 점
  const k = 11.5 / 180;
  const [rx, ry, cy] = [40 * k, 88 * k, 92 * k];
  const petal = (a: number): Layer => ({
    inside: (x, y) => {
      const dx = x - 12;
      const dy = y - 12;
      const c = Math.cos(-a);
      const sn = Math.sin(-a);
      const px = dx * c - dy * sn;
      const py = dx * sn + dy * c;
      // 타원까지 거리(근사): 정규화 반지름 − 1 에 짧은 반지름을 곱함
      const d = (Math.hypot(px / rx, (py + cy) / ry) - 1) * rx;
      return Math.abs(d) <= 0.8;
    },
    on: true,
  });
  return [...[0, 1, 2, 3, 4, 5].map((i) => petal((i * Math.PI) / 3)), fill(circle(12, 12, 2.2), false), fill(circle(12, 12, 1.4))];
}

const SHAPES: Record<IconKind, () => Layer[]> = {
  sun: () => sun(12, 12, 4.5, 7.5, 10.5),
  partly: () => [...sun(9.5, 9.5, 3.5, 5.6, 7.6), ...cloud(5.5, 10, 0.9)],
  cloud: () => cloud(2.5, 5.5, 1.1),
  fog: () => [line(seg(4, 7, 20, 7)), line(seg(3, 11.5, 17, 11.5)), line(seg(7, 16, 21, 16)), line(seg(4, 20.5, 16, 20.5))],
  // 비(지금 날씨 — 0.3.3~): 구름 + 비스듬한 빗줄기 셋. 0.3.2 까지 비는 우산이었다(우산은 이제 오른쪽 비 소식)
  rain: () => [
    ...cloud(2.5, 2, 1.05),
    line(seg(8, 17, 6.6, 21)),
    line(seg(12.7, 17, 11.3, 21)),
    line(seg(17.4, 17, 16, 21)),
  ],
  // 우산(오늘·내일 비·눈 소식 — 0.3.3~0.3.4 오른쪽, 0.3.5~ 가운데 비 차례): 반원 덮개 + 아래 물결 + 손잡이
  umbrella: () => [
    clip(fill(circle(12, 12, 9.5)), (_x, y) => y <= 12),
    // 아래 가장자리 물결: 작은 동그라미 셋을 지운다
    fill(circle(5.7, 12.4, 3.2), false),
    fill(circle(12, 12.4, 3.2), false),
    fill(circle(18.3, 12.4, 3.2), false),
    line(seg(12, 9, 12, 19.5)),
    clip(stroke(circle(14.25, 19.5, 2.25)), (_x, y) => y >= 19.5),
    line(seg(12, 1.5, 12, 3)),
  ],
  // 눈: 눈송이(가지 6개 + 끝 갈래)
  snow: () => {
    const out: Layer[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      out.push(line(seg(12, 12, 12 + c * 10, 12 + s * 10)));
      // 끝 갈래: 가지 6.5px 자리에서 양쪽으로 비스듬히
      const bx = 12 + c * 6.5;
      const by = 12 + s * 6.5;
      for (const t of [-1, 1]) {
        const b = a + (t * Math.PI) / 3.2;
        out.push(line(seg(bx, by, bx + Math.cos(b) * 3, by + Math.sin(b) * 3), 1.8));
      }
    }
    return out;
  },
  // 번개: 구름 + 아래 번개(둘레를 까맣게 띄워 구름 선과 떨어져 보이게)
  storm: () => [
    ...cloud(2.5, 2, 1.05),
    fill(grow(BOLT, 1.4), false),
    fill(BOLT),
  ],
};

/** 타원(가운데 cx,cy, 반지름 rx·ry, 기울기 a 라디안) — 거리는 근사(짧은 반지름 배) */
const ellipse =
  (cx: number, cy: number, rx: number, ry: number, a = 0): Sdf =>
  (x, y) => {
    const c = Math.cos(-a);
    const sn = Math.sin(-a);
    const dx = x - cx;
    const dy = y - cy;
    const px = dx * c - dy * sn;
    const py = dx * sn + dy * c;
    return (Math.hypot(px / rx, py / ry) - 1) * Math.min(rx, ry);
  };
/** 지우는 테두리(까만 선) */
const cut = (s: Sdf, w = 1.2): Layer => ({ ...stroke(s, w), on: false });
/** 좌우 대칭 점 */
const mirror = (pts: [number, number][]): [number, number][] => pts.map(([x, y]) => [24 - x, y]);

/**
 * 자막 화자 그림(0.4.5~ 별·하트 등 열 개 → 0.4.9~ 귀여운 동물 얼굴 열 개, 11-06 사용자 「동물 캐릭터 아이콘으로 다 바꿔줘 귀엽게」).
 * 작은 단색 글라스에서 헷갈리지 않게 귀·머리 모양(실루엣)부터 다르게: 토끼 긴 귀, 고양이 뾰족 귀, 곰 둥근 귀, 병아리 부리·머리깃,
 * 강아지 늘어진 귀, 돼지 큰 코, 개구리 눈 혹, 쥐 큰 둥근 귀, 여우 넓은 귀·뾰족 턱, 판다 눈 반점. 속은 까맣게 뚫어 눈·코.
 * Soniox 화자 1번부터 이 차례(연결마다 새로 매김 — NOTES). 자주 나오는 앞 번호일수록 서로 가장 다른 모양.
 */
export const SPEAKER_ICONS = ["rabbit", "cat", "bear", "chick", "dog", "pig", "frog", "mouse", "fox", "panda"] as const;
const SPEAKER_SHAPES: Record<(typeof SPEAKER_ICONS)[number], () => Layer[]> = {
  // 토끼: 긴 귀 둘(속은 뚫음) + 둥근 머리, 눈·코
  rabbit: () => [
    fill(union(ellipse(8.4, 7.4, 2.8, 6, -0.18), ellipse(15.6, 7.4, 2.8, 6, 0.18), ellipse(12, 16, 8, 6.4))),
    fill(ellipse(8.3, 7.6, 1, 3.8, -0.18), false),
    fill(ellipse(15.7, 7.6, 1, 3.8, 0.18), false),
    fill(circle(9, 15.4, 1.35), false),
    fill(circle(15, 15.4, 1.35), false),
    fill(
      polygon([
        [10.9, 18],
        [13.1, 18],
        [12, 19.4],
      ]),
      false,
    ),
  ],
  // 고양이: 둥근 머리 + 뾰족 귀 둘, 눈·코·수염
  cat: () => [
    fill(
      union(
        ellipse(12, 14.5, 9, 7.5),
        polygon([
          [3.4, 12],
          [4.2, 2.2],
          [11, 8],
        ]),
        polygon(
          mirror([
            [3.4, 12],
            [4.2, 2.2],
            [11, 8],
          ]),
        ),
      ),
    ),
    fill(ellipse(8.4, 14, 1.5, 2), false),
    fill(ellipse(15.6, 14, 1.5, 2), false),
    fill(
      polygon([
        [10.8, 17.4],
        [13.2, 17.4],
        [12, 18.8],
      ]),
      false,
    ),
    { ...line(seg(3.6, 17.6, 7.6, 18.2), 0.9), on: false },
    { ...line(seg(20.4, 17.6, 16.4, 18.2), 0.9), on: false },
  ],
  // 곰: 둥근 머리 + 둥근 귀(속은 뚫음), 눈, 주둥이 둘레·코
  bear: () => [
    fill(union(circle(12, 13.6, 8.6), circle(5.2, 6, 3.6), circle(18.8, 6, 3.6))),
    fill(circle(5.4, 6.2, 1.5), false),
    fill(circle(18.6, 6.2, 1.5), false),
    fill(circle(8.6, 12.2, 1.35), false),
    fill(circle(15.4, 12.2, 1.35), false),
    cut(ellipse(12, 17.2, 3.9, 3), 1.1),
    fill(ellipse(12, 16.3, 1.7, 1.1), false),
  ],
  // 병아리(옆모습): 둥근 몸 + 앞 부리 + 머리 깃, 눈
  chick: () => [
    fill(
      union(
        circle(11, 13.6, 8.3),
        polygon([
          [18, 10.4],
          [22.6, 12.6],
          [18, 14.8],
        ]),
      ),
    ),
    line(seg(11, 5.6, 9.4, 1.8), 1.7),
    line(seg(11.4, 5.6, 13.6, 2.2), 1.7),
    fill(circle(14.4, 10.8, 1.45), false),
  ],
  // 강아지: 늘어진 귀 둘(머리와 틈) + 머리, 눈·큰 코·혀
  dog: () => [
    fill(ellipse(4.6, 11.4, 2.9, 6.2, 0.32)),
    fill(ellipse(19.4, 11.4, 2.9, 6.2, -0.32)),
    fill(ellipse(12, 12.8, 8, 8.6), false),
    fill(ellipse(12, 12.8, 6.9, 7.6)),
    fill(circle(9.3, 11, 1.3), false),
    fill(circle(14.7, 11, 1.3), false),
    fill(ellipse(12, 15.4, 2.2, 1.5), false),
    cut(seg(12, 16.6, 12, 18.2), 0.9),
  ],
  // 돼지: 둥근 머리 + 접힌 세모 귀, 눈, 큰 코(둘레·콧구멍)
  pig: () => [
    fill(
      union(
        ellipse(12, 13.8, 9.6, 7.8),
        polygon([
          [2.6, 10.2],
          [2.8, 4.6],
          [8.8, 6.4],
        ]),
        polygon(
          mirror([
            [2.6, 10.2],
            [2.8, 4.6],
            [8.8, 6.4],
          ]),
        ),
      ),
    ),
    fill(circle(7.4, 11.4, 1.3), false),
    fill(circle(16.6, 11.4, 1.3), false),
    cut(ellipse(12, 16.4, 4.5, 3.2), 1.2),
    fill(ellipse(10.5, 16.4, 0.9, 1.3), false),
    fill(ellipse(13.5, 16.4, 0.9, 1.3), false),
  ],
  // 개구리: 넓적한 머리 + 위로 튀어나온 눈 혹 둘(눈은 까만 테에 밝은 눈동자), 웃는 입
  frog: () => [
    fill(union(ellipse(12, 15.4, 10.2, 6.4), circle(6.6, 7.6, 4.2), circle(17.4, 7.6, 4.2))),
    fill(circle(6.6, 7.6, 2.4), false),
    fill(circle(17.4, 7.6, 2.4), false),
    fill(circle(6.9, 7.9, 1.1)),
    fill(circle(17.1, 7.9, 1.1)),
    clip(cut(circle(12, 11.4, 6.6), 1.2), (_x, y) => y > 15.2),
  ],
  // 쥐: 아주 큰 둥근 귀 둘(속은 뚫음) + 작은 머리, 눈·코
  mouse: () => [
    fill(union(circle(6.2, 7.4, 4.8), circle(17.8, 7.4, 4.8), ellipse(12, 15.4, 7, 6.6))),
    fill(circle(5.8, 7, 1.9), false),
    fill(circle(18.2, 7, 1.9), false),
    fill(ellipse(12, 15.4, 7, 6.6)),
    fill(circle(9.6, 14.4, 1.2), false),
    fill(circle(14.4, 14.4, 1.2), false),
    fill(circle(12, 18.2, 1.2), false),
  ],
  // 여우: 넓은 뾰족 귀 + 뾰족 턱 얼굴, 귀 속·눈·코
  fox: () => {
    const ear: [number, number][] = [
      [2.4, 11],
      [2.8, 1.6],
      [10.4, 7],
    ];
    const face = polygon([
      [2, 8.6],
      [22, 8.6],
      [20.4, 13.4],
      [12, 21.6],
      [3.6, 13.4],
    ]);
    return [
      fill(union(face, polygon(ear), polygon(mirror(ear)))),
      fill(
        polygon([
          [4.4, 7.6],
          [4.6, 4.4],
          [7.6, 6.8],
        ]),
        false,
      ),
      fill(
        polygon(
          mirror([
            [4.4, 7.6],
            [4.6, 4.4],
            [7.6, 6.8],
          ]),
        ),
        false,
      ),
      fill(ellipse(8.4, 12, 1.1, 1.6, -0.5), false),
      fill(ellipse(15.6, 12, 1.1, 1.6, 0.5), false),
      fill(circle(12, 18, 1.25), false),
    ];
  },
  // 판다: 둥근 머리 + 꽉 찬 둥근 귀, 큰 까만 눈 반점(밝은 눈동자)·코
  panda: () => [
    fill(union(ellipse(12, 14, 9.2, 7.8), circle(4.8, 6.4, 3.3), circle(19.2, 6.4, 3.3))),
    fill(ellipse(8, 13.4, 2.7, 3.4, 0.55), false),
    fill(ellipse(16, 13.4, 2.7, 3.4, -0.55), false),
    fill(circle(8.4, 12.9, 1)),
    fill(circle(15.6, 12.9, 1)),
    fill(ellipse(12, 18.2, 1.7, 1.1), false),
  ],
};

/** 화자 번호(Soniox 1부터, 숫자가 아니면 글자 합) → 화자 그림. 모르는 화자면 null */
export function speakerIcon(speaker: string | undefined): SpeakerKind | null {
  if (!speaker) return null;
  const n = Number.parseInt(speaker, 10);
  const i = Number.isFinite(n) && n > 0 ? n - 1 : [...speaker].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  return `speaker-${i % SPEAKER_ICONS.length}`;
}

function layersOf(kind: BandIcon): Layer[] {
  if (kind === "momo") return momo();
  if (kind.startsWith("battery-")) return battery(Number(kind.slice("battery-".length)) || 0);
  if (kind.startsWith("speaker-")) {
    const name = SPEAKER_ICONS[(Number(kind.slice("speaker-".length)) || 0) % SPEAKER_ICONS.length]!;
    return SPEAKER_SHAPES[name]();
  }
  return SHAPES[kind as IconKind]();
}

/**
 * 아이콘 밝기(ICON×ICON, 한 줄씩 왼쪽→오른쪽, 0 까맘 ~ 15 가장 밝음). 같은 kind 면 늘 같은 값.
 * 한 칸을 4×4 로 나눠 겹을 차례로 칠한(뒤 겹이 앞 겹을 덮음) 밝은 점 비율.
 */
export function iconPixels(kind: BandIcon): Uint8Array {
  const layers = layersOf(kind);
  const out = new Uint8Array(ICON * ICON);
  const N = 4;
  for (let py = 0; py < ICON; py++)
    for (let px = 0; px < ICON; px++) {
      let lit = 0;
      for (let sy = 0; sy < N; sy++)
        for (let sx = 0; sx < N; sx++) {
          const x = px + (sx + 0.5) / N;
          const y = py + (sy + 0.5) / N;
          let on = false;
          for (const l of layers) if (l.inside(x, y)) on = l.on;
          if (on) lit++;
        }
      out[py * ICON + px] = Math.round((lit / (N * N)) * 15);
    }
  return out;
}

/** 띠 안 그림 하나: 왼쪽 x, 위 y(없으면 세로 가운데) */
export interface BandItem {
  kind: BandIcon;
  x: number;
  y?: number | undefined;
}

/**
 * 띠 그림 밝기(w×h): 까만 바탕에 그림들을 제자리에. 빈 목록이면 모두 까맘(아이콘 지우기). 띠를 넘는 부분은 자른다.
 * 0.4.5~ 그림 여럿 — 그림 칸 4개 한도라 위쪽 줄 날씨·우산을 한 칸에, 자막 화자 그림 셋을 한 칸에.
 */
export function bandPixels(items: readonly BandItem[], w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (const it of items) {
    const p = iconPixels(it.kind);
    const top = it.y ?? Math.floor((h - ICON) / 2);
    for (let iy = 0; iy < ICON; iy++)
      for (let ix = 0; ix < ICON; ix++) {
        const bx = it.x + ix;
        const by = top + iy;
        if (bx >= 0 && bx < w && by >= 0 && by < h) out[by * w + bx] = Math.max(out[by * w + bx]!, p[iy * ICON + ix]!);
      }
  }
  return out;
}

/** 띠 그림 열쇠(같으면 다시 안 보낸다): 「kind@x」 또는 「kind@x@y」를 「|」로 — 빈 글은 그림 없음 */
export function bandKey(items: readonly BandItem[]): string {
  return items.map((i) => (i.y === undefined ? `${i.kind}@${i.x}` : `${i.kind}@${i.x}@${i.y}`)).join("|");
}
export function parseBandKey(key: string): BandItem[] {
  if (!key) return [];
  return key.split("|").map((part) => {
    const [kind, x, y] = part.split("@") as [BandIcon, string, string | undefined];
    return { kind, x: Number(x) || 0, ...(y !== undefined ? { y: Number(y) || 0 } : {}) };
  });
}
