// 설정 > 연결 「iPhone 알림」 줄의 api(O-57 N5). 토큰 값은 만든 답에서 한 번만 — 저장소·로그에 남기지 않는다.
import { call } from "./api.ts";
import { HEALTH_INGEST_ORIGIN } from "./health-ingest-api.ts";
import { t } from "./i18n.ts";

export interface PhoneNotification {
  id: number;
  app: string;
  title: string;
  subtitle: string;
  body: string;
  receivedAt: string;
  result: string | null;
}
export interface PhoneNotifyState {
  configured: boolean;
  path: string;
  recent: PhoneNotification[];
}

/** 단축어가 보낼 공개 주소(machine 리스너 — 운동 입구와 같은 출처) */
export const phoneNotifyUrl = (path = "/ingest/notify"): string => `${HEALTH_INGEST_ORIGIN}${path}`;

export const phoneNotifyApi = {
  status: () => call<PhoneNotifyState>("/api/phone-notify"),
  issue: () => call<{ token: string; path: string }>("/api/phone-notify/token", { method: "POST" }),
  revoke: () => call<{ ok: boolean }>("/api/phone-notify/token", { method: "DELETE" }),
};

/** 받은 알림 한 줄: 「12/15 11:32 · 토스 · 결제 완료 — 가짜상점에서 …」 */
export function notificationLine(n: PhoneNotification, tz?: string): string {
  const d = new Date(n.receivedAt);
  const when = d.toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, ...(tz ? { timeZone: tz } : {}) });
  const text = [n.title, n.subtitle, n.body].filter(Boolean).join(" — ");
  return `${when} · ${n.app} · ${text.length > 80 ? `${text.slice(0, 80)}…` : text}`;
}

/** 단계 글 — 읽을 때마다 지금 언어 */
export const PHONE_NOTIFY_STEPS: readonly string[] = (() => {
  const steps = [1, 2, 3, 4, 5].map((n) => () => t(`me.phoneNotifyStep${n}` as "me.phoneNotifyStep1"));
  const out: string[] = [];
  steps.forEach((get, i) => Object.defineProperty(out, i, { get, enumerable: true }));
  return out;
})();

/** 공유 단축어(O-60) 단계 글 — 읽을 때마다 지금 언어 */
export const SHARE_STEPS: readonly string[] = (() => {
  const steps = [1, 2, 3, 4, 5].map((n) => () => t(`me.shareStep${n}` as "me.shareStep1"));
  const out: string[] = [];
  steps.forEach((get, i) => Object.defineProperty(out, i, { get, enumerable: true }));
  return out;
})();
