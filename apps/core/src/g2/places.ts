// 소리 상황 2단계 앞부분(2026-10-27 사용자 「GPS 정보가 수집되면 기록에 같이」, research/2026-10-27-소리-상황/조사.md 3·4장): 플러그인이 보낸
// 폰 위치를 받아 두고(listen_locations), 한 곳에 오래 머문 자리(체류점)를 묶는다. 장소 이름(Kakao)은 키를 받은 뒤 체류점에만 붙인다.
//   - 받기: {t:"locs", points:[{lat, lon, acc?, speed?, at}]} — 연결이 끊긴 동안 모아 둔 것도 한 번에 온다. 이상한 점은 버린다.
//   - 보관: KEEP_MS(30일, 자막 기한 D-18 과 같게 — 메인 판단, 사용자 추천안) 지난 점은 한 시간마다 지운다. 위치는 밖으로 보내지 않는다.
//   - 체류점: 시각 순으로 무리의 가운데에서 STAY_RADIUS_M 안에 있는 점을 이어 묶고, 처음~끝이 STAY_MIN_MS 이상이면 머문 곳.
//     정확도가 ACC_MAX_M 보다 나쁜 점은 묶기에서 뺀다. 점 사이가 BREAK_MS 넘게 비면(앱이 꺼졌을 수 있음) 끊는다.

export const KEEP_MS = 30 * 24 * 3600_000;
export const STAY_RADIUS_M = 100;
export const STAY_MIN_MS = 5 * 60_000;
export const ACC_MAX_M = 200;
const BREAK_MS = 3 * 3600_000;
/** 받는 점 하나의 시각이 지금에서 이만큼 넘게 벗어나면 버린다(폰 시계·모아 둔 것) */
const AT_SKEW_MS = 2 * 24 * 3600_000;

export interface LocPoint {
  at: string;
  lat: number;
  lon: number;
  acc: number | null;
  speed: number | null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** 플러그인이 보낸 점 하나 → 저장할 모양(이상하면 null). at 은 ms 숫자나 ISO 글 */
export function parseLoc(v: unknown, now: number): LocPoint | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const lat = num(o.lat);
  const lon = num(o.lon);
  if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
  const at = typeof o.at === "number" ? o.at : typeof o.at === "string" ? Date.parse(o.at) : NaN;
  if (!Number.isFinite(at) || Math.abs(at - now) > AT_SKEW_MS) return null;
  const acc = num(o.acc);
  const speed = num(o.speed);
  return { at: new Date(at).toISOString(), lat, lon, acc: acc !== null && acc >= 0 ? acc : null, speed: speed !== null && speed >= 0 ? speed : null };
}

/** 두 점 사이 거리(m, 하버사인) */
export function distM(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

export interface Stay {
  from: string;
  to: string;
  /** 무리 가운데 */
  lat: number;
  lon: number;
  points: number;
}

/** 시각 순 점들 → 머문 곳들 */
export function stays(points: Pick<LocPoint, "at" | "lat" | "lon" | "acc">[]): Stay[] {
  const out: Stay[] = [];
  let group: { at: number; lat: number; lon: number }[] = [];
  const center = () => ({ lat: group.reduce((s, p) => s + p.lat, 0) / group.length, lon: group.reduce((s, p) => s + p.lon, 0) / group.length });
  const close = () => {
    if (group.length && group.at(-1)!.at - group[0]!.at >= STAY_MIN_MS) {
      const c = center();
      out.push({ from: new Date(group[0]!.at).toISOString(), to: new Date(group.at(-1)!.at).toISOString(), lat: round6(c.lat), lon: round6(c.lon), points: group.length });
    }
    group = [];
  };
  for (const p of points) {
    if (p.acc !== null && p.acc > ACC_MAX_M) continue;
    const q = { at: Date.parse(p.at), lat: p.lat, lon: p.lon };
    if (group.length && (q.at - group.at(-1)!.at > BREAK_MS || distM(center(), q) > STAY_RADIUS_M)) close();
    group.push(q);
  }
  close();
  return out;
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** 이름 캐시 칸(약 50m — 위도 0.0005도 ≈ 55m) */
const CELL = 0.0005;
export const placeKey = (lat: number, lon: number) => `${(Math.round(lat / CELL) * CELL).toFixed(4)},${(Math.round(lon / CELL) * CELL).toFixed(4)}`;
