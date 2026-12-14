// 구독 사용량 한도 알림(2026-11-14 사용자 「현재 계정의 구독 사용량 제한이 걸리면 바로 OTTO 앱에서 알림」).
// 사용량을 읽을 때마다(accounts.ts onUsage — 평소 5분, 앱이 열려 있으면 약 1분) 지금 계정의 5시간·7일 사용률이 100% 에 닿았는지 보고,
// 닿았으면 폰·PC 로 푸시 한 번. 같은 주기(계정 + 창 + 풀리는 때)에는 다시 보내지 않는다.
// 세션이 한도 글로 멈춘 때(StopFailure, agent/model-failure.ts isLimitText)는 사용량을 바로 다시 읽어 같은 길로 알린다 —
// 숫자가 아직 100% 가 아니면(읽기가 늦음) 그 글로 한 번 알린다(계정마다 한 시간에 한 번).
// 7일이 찼고 바꿀 계정이 있으면 「바꿀까요」 카드도 따로 뜬다(11-03, main.ts offerAccountSwitch) — 이 알림은 카드와 별개로 늘 보낸다.
import { localDayNumber, wallClock } from "@otto/shared/tz";
import type { AccountView } from "./accounts.ts";
import { t } from "./i18n.ts";

export type LimitWindow = "session" | "weekly";
export interface LimitHit {
  window: LimitWindow;
  /** 「5시간」·「7일」 */
  label: string;
  percent: number;
  resetsAt: string | null;
  /** 한 주기에 한 번만 보내는 열쇠: 계정:창:풀리는 때(시간 단위로 반올림 — /usage 의 resets_at 은 1초 안에서 흔들린다) */
  key: string;
}

const LABEL: Record<LimitWindow, string> = {
  get session() {
    return t("coreNotify.window5h");
  },
  get weekly() {
    return t("coreNotify.window7d");
  },
};

/** 풀리는 때를 시간 단위로 반올림한 글(모르면 "") */
const roundedReset = (resetsAt: string | null | undefined): string => {
  const t = resetsAt ? Date.parse(resetsAt) : NaN;
  return Number.isFinite(t) ? new Date(Math.round(t / 3_600_000) * 3_600_000).toISOString() : "";
};

/** 그 계정에서 지금 한도(100% 이상)에 닿은 창들. 이미 풀리는 때가 지난 값(옛 숫자)은 뺀다 */
export function limitHits(v: Pick<AccountView, "id" | "usage">, now: number): LimitHit[] {
  const out: LimitHit[] = [];
  for (const window of ["session", "weekly"] as const) {
    const w = v.usage?.[window];
    if (!w || !(w.percent >= 100)) continue;
    const t = w.resetsAt ? Date.parse(w.resetsAt) : NaN;
    if (Number.isFinite(t) && t <= now) continue;
    out.push({ window, label: LABEL[window], percent: w.percent, resetsAt: w.resetsAt, key: `${v.id}:${window}:${roundedReset(w.resetsAt)}` });
  }
  return out;
}

/** 「15:00」(오늘) 또는 「11/16(월) 09:00」(다른 날) — 한국 시각 */
export function kstWhen(iso: string, now: number): string {
  const d = wallClock(Date.parse(iso));
  if (Number.isNaN(d.getTime())) return iso;
  const hm = `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  const sameDay = localDayNumber(Date.parse(iso)) === localDayNumber(now);
  return sameDay ? hm : t("coreNotify.whenOtherDay", { m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: weekdayShort(d.getUTCDay()), hm });
}

/** 요일 짧은 이름(0 = 일요일) — 「일」·「Sun」 */
export const weekdayShort = (dow: number): string => t("coreNotify.weekdaysShort").split(",")[dow] ?? "";

const short = (email: string) => email.split("@")[0] ?? email;

/** 다른 계정 한 줄: 「acct-b 는 5시간 12% · 7일 40%」(사용량을 모르면 뺀다) */
function otherLine(v: Pick<AccountView, "email" | "usage" | "swapReady">): string | null {
  const parts = [
    v.usage?.session ? `${LABEL.session} ${Math.round(v.usage.session.percent)}%` : "",
    v.usage?.weekly ? `${LABEL.weekly} ${Math.round(v.usage.weekly.percent)}%` : "",
  ].filter(Boolean);
  if (!parts.length) return null;
  return t("coreNotify.limitOther", { who: short(v.email), parts: parts.join(" · "), noSwap: v.swapReady ? "" : t("coreNotify.limitNoSwap") });
}

/** 푸시 글: 제목 + 본문(어느 계정·어느 한도·언제 풀림 + 다른 계정 남은 양) */
export function limitMessage(
  cur: Pick<AccountView, "email">,
  hits: Pick<LimitHit, "label" | "resetsAt">[],
  others: Pick<AccountView, "email" | "usage" | "swapReady">[],
  now: number,
): { title: string; body: string } {
  const what = hits.map((h) => t("coreNotify.limitWhat", { label: h.label, resets: h.resetsAt ? t("coreNotify.limitResets", { when: kstWhen(h.resetsAt, now) }) : "" })).join(" · ");
  const rest = others.map(otherLine).filter((x): x is string => !!x);
  return {
    title: t("coreNotify.limitTitle"),
    body: t("coreNotify.limitBody", { who: short(cur.email), what, rest: rest.length ? ` ${rest.join(", ")}.` : "" }),
  };
}

/** 보낸 열쇠를 kv 한 칸(JSON 배열, 최근 20개)에 적어 둔다 */
export const LIMIT_NOTIFIED_KEY = "account.limit.notified";
export class LimitNotices {
  private readonly get: () => string | null;
  private readonly set: (v: string) => void;
  constructor(get: () => string | null, set: (v: string) => void) {
    this.get = get;
    this.set = set;
  }
  private list(): string[] {
    try {
      const a = JSON.parse(this.get() ?? "[]") as unknown;
      return Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  }
  /** 아직 안 보낸 것만 */
  fresh<T extends { key: string }>(hits: T[]): T[] {
    const seen = new Set(this.list());
    return hits.filter((h) => !seen.has(h.key));
  }
  mark(keys: string[]): void {
    const next = [...this.list().filter((k) => !keys.includes(k)), ...keys].slice(-20);
    this.set(JSON.stringify(next));
  }
}
