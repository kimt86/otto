// 설정 > 연결 「운동 자동 가져오기」 줄의 api 호출과 단추 일 함수(docs/health-ingest.md, O-16).
// 토큰 값은 만든 답에서 한 번만 — 이 모듈은 값을 저장소·로그에 남기지 않고 호출한 쪽 상태로만 돌려준다.
import { call } from "./api.ts";
import { t } from "./i18n.ts";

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
  if (!s) return t("records.healthLoading");
  return s.configured ? t("records.healthReady") : t("records.healthNoToken");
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

/** 단계 글 — 읽을 때마다 지금 언어(배열 자리마다 getter, 설정 화면이 .map 으로 읽는다) */
export const HEALTH_STEPS: readonly string[] = (() => {
  const steps = [
    () => t("records.healthStep1"),
    () => t("records.healthStep2"),
    () => t("records.healthStep3", { body: "{source, workouts}" }),
    () => t("records.healthStep4"),
  ];
  const out: string[] = [];
  steps.forEach((get, i) => Object.defineProperty(out, i, { get, enumerable: true }));
  return out;
})();
