// 폰 위치를 OTTO로(0.2.4~, 2026-10-27 사용자 「GPS 정보가 수집되면 기록에 같이」 — core g2/places.ts).
// 위치는 Even 앱이 폰 위치 서비스에서 읽어 준다(app.json location 권한). 0.2.6~ 1분마다 한 번 묻기만 한다.
// 0.2.4~0.2.5 는 연속 받기(움직이면 몇 초마다) + 5분 묻기였는데, 움직이는 동안 위치가 6초마다 올 때 글라스 소리가 2~3초마다 2초씩 끊겼다
// (10-27 16:40~16:56 끊김 109번·위치 108번, 가만히 있던 16:30대는 위치 9번·끊김 0번 — 가설: 위치 알림이 폰에서 소리 전달을 막음).
// 끊긴 동안은 모아 뒀다가(최대 MAX 개) 다시 붙으면 한 번에 보낸다. 실패해도 마이크·화면에는 아무 영향이 없게 모두 막는다.

/** 모아 두는 점 수 상한(5분마다 + 움직일 때 — 하루쯤) */
export const MAX = 500;
/** 이만큼마다 한 번 위치를 묻는다(머문 곳은 5분 단위라 충분) */
export const POLL_MS = 60_000;

export interface LocPoint {
  lat: number;
  lon: number;
  acc?: number;
  speed?: number;
  /** 유닉스 ms */
  at: number;
}

/** SDK AppLocation → 보낼 점(좌표가 이상하면 null) */
export function toPoint(l: { latitude?: unknown; longitude?: unknown; accuracy?: unknown; speed?: unknown; timestamp?: unknown } | null | undefined, now: number): LocPoint | null {
  if (!l) return null;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const lat = n(l.latitude);
  const lon = n(l.longitude);
  if (lat === undefined || lon === undefined || (lat === 0 && lon === 0)) return null;
  const acc = n(l.accuracy);
  const speed = n(l.speed);
  const ts = n(l.timestamp);
  // timestamp 가 초 단위로 올 수도 있다(문서에 단위 없음)
  const at = ts === undefined ? now : ts < 1e12 ? ts * 1000 : ts;
  return { lat, lon, at: Math.round(at), ...(acc !== undefined ? { acc } : {}), ...(speed !== undefined ? { speed } : {}) };
}

/** 위치가 잘 오는지 보려고 폰 → OTTO 상태(stat.loc)로 보낸다 — OTTO 웹 G2 → 기기에 그대로 보인다(2026-10-27 사용자 「디버깅하게」) */
export interface LocStatus {
  /** 연속 받기 켜기 결과: 아직 안 해 봄·켜짐·false 답·오류 */
  start: "none" | "ok" | "refused" | "error";
  /** 폰에서 받은 위치 수(연속 받기 + 5분 묻기) */
  fixes: number;
  /** 5분 묻기에서 위치가 null 로 온 수(권한 거부·고정 없음) */
  empty: number;
  lastFixAt: number | null;
  /** 마지막 오류 글(짧게) */
  err: string | null;
}
export const newLocStatus = (): LocStatus => ({ start: "none", fixes: 0, empty: 0, lastFixAt: null, err: null });
export const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);

export class LocBuffer {
  private points: LocPoint[] = [];
  /** 보낸 점 수(폰 화면에 보인다) */
  sent = 0;
  last: LocPoint | null = null;

  push(p: LocPoint): void {
    // 같은 점이 연속 받기와 5분 묻기로 두 번 오면 하나만
    if (this.last && this.last.at === p.at && this.last.lat === p.lat && this.last.lon === p.lon) return;
    this.last = p;
    this.points.push(p);
    if (this.points.length > MAX) this.points.splice(0, this.points.length - MAX);
  }

  get size(): number {
    return this.points.length;
  }

  /** 보낼 것을 모두 꺼낸다 */
  take(): LocPoint[] {
    const out = this.points;
    this.points = [];
    this.sent += out.length;
    return out;
  }
}
