// 설정 > 연결 「운동 자동 가져오기」 줄의 api 호출과 단추 일 함수(docs/health-ingest.md, O-16).
// 토큰 값은 만든 답에서 한 번만 — 이 모듈은 값을 저장소·로그에 남기지 않고 호출한 쪽 상태로만 돌려준다.
import { call } from "./api.ts";

export interface HealthIngestState {
  configured: boolean;
  path: string;
}

/** 단축어가 보낼 공개 주소(machine 리스너, core config 기본값과 같다) */
export const HEALTH_INGEST_ORIGIN = "https://otto-api.akadia.app";
export const healthIngestUrl = (path = "/ingest/health"): string => `${HEALTH_INGEST_ORIGIN}${path}`;

export const healthIngestApi = {
  status: () => call<HealthIngestState>("/api/health/ingest"),
  issue: () => call<{ token: string; path: string }>("/api/health/ingest/token", { method: "POST" }),
  revoke: () => call<{ ok: boolean }>("/api/health/ingest/token", { method: "DELETE" }),
};
export type HealthIngestApi = typeof healthIngestApi;

/** 줄 아래 한 줄 글 */
export function healthSummary(s: HealthIngestState | null): string {
  if (!s) return "불러오는 중…";
  return s.configured ? "토큰이 있어 단축어가 보낼 수 있습니다" : "아직 토큰 없음";
}

/** 만들기 단추: 이미 토큰이 있으면 먼저 확인(옛 토큰이 끊김). 확인이 필요하면 "confirm", 만들었으면 토큰 */
export async function makeHealthToken(
  api: Pick<HealthIngestApi, "issue">,
  opts: { configured: boolean; confirmed: boolean },
): Promise<{ kind: "confirm" } | { kind: "issued"; token: string; path: string }> {
  if (opts.configured && !opts.confirmed) return { kind: "confirm" };
  const r = await api.issue();
  return { kind: "issued", token: r.token, path: r.path };
}

/** 닫기 단추 */
export async function closeHealthIngest(api: Pick<HealthIngestApi, "revoke">): Promise<void> {
  await api.revoke();
}

export const HEALTH_STEPS: readonly string[] = [
  "Garmin 이면 Garmin Connect 앱에서 Apple 건강 동기화를 켭니다(Garmin 도 이 한 길로 받습니다).",
  "단축어 앱: 「건강 샘플 찾기(운동, 지난 1일)」 → 「반복」 안에서 id·type·start·end·durationS·distanceKm·energyKcal 사전을 만들어 목록에 더합니다.",
  "「URL 내용 가져오기」: POST, 머리 Authorization: Bearer <토큰>, 몸 JSON {source, workouts}.",
  "자동화: 매일 밤(예: 23:00) 또는 「운동 끝」에 실행합니다. 같은 운동을 다시 보내도 한 줄입니다.",
];
