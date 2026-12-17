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

/** 알림 읽은 것의 종류(O-65 P0) */
export const READ_KINDS = ["pay", "request", "meeting", "chat", "notice", "ad", "security", "expiry", "other"] as const;
export type ReadKind = (typeof READ_KINDS)[number];

export interface NotifyRoomView {
  id: number;
  app: string;
  key: string;
  name: string;
  isGroup: boolean;
  muted: boolean;
  received: number;
  accepted: number;
  dropped: number;
  level: "muted" | "high" | "normal" | "low";
  /** 이름이 같은 들은 것의 사람(O-63) — 제안만 */
  voice: { id: number; name: string } | null;
  lastAt: string;
}

export interface NotifyReadsState {
  counts: Record<ReadKind | "pending" | "unread", number>;
  rooms: NotifyRoomView[];
  recent: { id: number; kind: ReadKind | null; by: "rule" | "model" | "pending" | null; candidateId: number | null; ledgerLine: number | null }[];
}

/** 곧 끝나는 것(O-65 F) */
export interface NotifyExpiry {
  id: number;
  title: string;
  source: string;
  endsOn: string | null;
  daysLeft: number | null;
  ledger: { memo: string; amount: number | null } | null;
  status: "open" | "done" | "dismissed";
}

/** 곧 끝나는 것 한 줄 끝: 「3일 뒤 · 2030-03-11 · 가계부 가짜앱 9,900원」 */
export function expiryWhen(x: NotifyExpiry): string {
  const when = x.daysLeft === null ? t("me.expiryUndated") : x.daysLeft === 0 ? t("me.expiryToday") : t("me.expiryInDays", { count: x.daysLeft });
  const money = x.ledger ? t("me.expiryLedger", { memo: x.ledger.memo, amount: (x.ledger.amount ?? 0).toLocaleString("en-US") }) : "";
  return [when, x.endsOn ?? "", money].filter(Boolean).join(" · ");
}

/** 처리 결과 한 줄: 「결제 3 · 부탁 1 · 대화 12」 (0 은 빼고 많은 차례가 아니라 종류 차례) */
export function countsLine(c: NotifyReadsState["counts"]): string {
  const parts = READ_KINDS.filter((k) => c[k] > 0).map((k) => `${t(`me.notifyKind_${k}` as "me.notifyKind_pay")} ${c[k]}`);
  if (c.pending > 0) parts.push(t("me.notifyPending", { count: c.pending }));
  if (c.unread > 0) parts.push(t("me.notifyUnread", { count: c.unread }));
  return parts.join(" · ");
}

/** 받은 알림 한 줄 뒤에 붙일 처리 결과(「가계부 줄 12」·「후보함」·「부탁」·「읽는 중」) */
export function resultLabel(r: NotifyReadsState["recent"][number] | undefined): string {
  if (!r) return "";
  if (r.ledgerLine !== null) return t("me.notifyLedgerLine", { id: r.ledgerLine });
  if (r.candidateId !== null) return t("me.notifyToCandidate");
  if (r.by === "pending") return t("me.notifyReading");
  return r.kind ? t(`me.notifyKind_${r.kind}` as "me.notifyKind_pay") : "";
}

/** 방 한 줄: 「가짜 단톡 · 카카오톡 · 단톡 · 받은 12」 */
export function roomLine(r: NotifyRoomView): string {
  return [r.name, r.app !== r.name ? r.app : "", r.isGroup ? t("me.notifyGroup") : "", t("me.notifyReceived", { count: r.received })].filter(Boolean).join(" · ");
}

/** 단축어가 보낼 공개 주소(machine 리스너 — 운동 입구와 같은 출처) */
export const phoneNotifyUrl = (path = "/ingest/notify"): string => `${HEALTH_INGEST_ORIGIN}${path}`;

export const phoneNotifyApi = {
  status: () => call<PhoneNotifyState>("/api/phone-notify"),
  issue: () => call<{ token: string; path: string }>("/api/phone-notify/token", { method: "POST" }),
  revoke: () => call<{ ok: boolean }>("/api/phone-notify/token", { method: "DELETE" }),
  /** 처리 결과·방 목록(O-65 N9) */
  reads: () => call<NotifyReadsState>("/api/phone-notify/reads"),
  /** 곧 끝나는 것(O-65 F) */
  expiries: () => call<{ items: NotifyExpiry[] }>("/api/phone-notify/expiries"),
  closeExpiry: (id: number, op: "done" | "dismiss") => call<{ items: NotifyExpiry[] }>(`/api/phone-notify/expiries/${id}/${op}`, { method: "POST" }),
  /** 방 끄기·켜기(O-65 N9) */
  mute: (id: number, muted: boolean) => call<NotifyRoomView>(`/api/phone-notify/rooms/${id}`, { method: "PATCH", body: JSON.stringify({ muted }) }),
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
