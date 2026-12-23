// 사용량 글자 만들기(순수 함수). 초기화까지 남은 시간, 토큰 수, 경고 단계, 앱 맨 아래 사용량 줄.
import { localDayNumber, wallClock } from "@otto/shared/tz";
import type { UsageStatus } from "./api.ts";
import { t } from "./i18n.ts";

/** 초기화까지 남은 시간: "2일 7시간", "2시간 50분", "12분", "1분 안". 지났으면 null. */
export function untilText(resetsAt: string, now: number): string | null {
  const left = Math.floor((Date.parse(resetsAt) - now) / 1000);
  if (!Number.isFinite(left) || left <= 0) return null;
  const d = Math.floor(left / 86400);
  const h = Math.floor((left % 86400) / 3600);
  const m = Math.floor((left % 3600) / 60);
  if (d > 0) return h > 0 ? t("workshop.usageUntilDH", { d, h }) : t("workshop.usageUntilD", { d });
  if (h > 0) return m > 0 ? t("workshop.usageUntilHM", { h, m }) : t("workshop.usageUntilH", { h });
  if (m > 0) return t("workshop.usageUntilM", { m });
  return t("workshop.usageUntilSoon");
}

/** 466171 → "466k", 1000000 → "1M", 200000 → "200k" */
export function tokensText(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(n);
}

/** 경고 단계: 상태줄과 같은 기준(50·80) */
export function level(percent: number): "ok" | "warn" | "high" {
  return percent >= 80 ? "high" : percent >= 50 ? "warn" : "ok";
}

/** 사용량 줄 단계: 80% 부터 경고, 100%(Anthropic 한도 — 실제로 막힘)면 stop, 값을 모르면 unknown. 팀장 멈춤 한도는 10-28 없앴다 */
export type BarStage = "ok" | "warn" | "stop" | "unknown";
const RANK: Record<BarStage, number> = { unknown: 0, ok: 1, warn: 2, stop: 3 };

export function barStage(percent: number): Exclude<BarStage, "unknown"> {
  return percent >= 100 ? "stop" : percent >= 80 ? "warn" : "ok";
}

/** 주인 시간대 시각 "14:05", 오늘이 아니면 "10/19 14:05" */
export function clockText(iso: string, now: number): string {
  const kst = (ms: number) => wallClock(ms).toISOString();
  const w = kst(Date.parse(iso));
  const hm = w.slice(11, 16);
  if (w.slice(0, 10) === kst(now).slice(0, 10)) return hm;
  return `${Number(w.slice(5, 7))}/${Number(w.slice(8, 10))} ${hm}`;
}

/** 요일 짧은 이름(일요일 = 0) */
const weekday = (i: number) => t("workshop.usageWeekdays").split(",")[i] ?? "";

/**
 * 초기화 시각(한국 시각, 사람이 읽는 꼴): 「오늘 오후 4:20」 · 「내일 오전 9:00」 · 「11/19(목) 오전 9:00」.
 * 2026-11-17 사용자 「사용량 언제 초기화되는지 이쁘게 잘 표시해줘」 — 남은 시간(untilText)과 함께 보인다.
 */
export function resetClock(iso: string, now: number): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const k = wallClock(ms);
  const day = (t: number) => localDayNumber(t);
  const diff = day(ms) - day(now);
  const h = k.getUTCHours();
  const m = k.getUTCMinutes();
  const hm = { h: h % 12 === 0 ? 12 : h % 12, mm: String(m).padStart(2, "0") };
  const clock = h < 12 ? t("workshop.usageAm", hm) : t("workshop.usagePm", hm);
  const date = diff === 0 ? t("workshop.usageToday") : diff === 1 ? t("workshop.usageTomorrow") : t("workshop.usageMonthDay", { m: k.getUTCMonth() + 1, d: k.getUTCDate(), dow: weekday(k.getUTCDay()) });
  return `${date} ${clock}`;
}

/**
 * 아이콘 줄(폭 64px)에 넣는 짧은 초기화 시각(한국 시각, 24시간): 오늘 「12:01」 · 내일 「내일 9:00」 · 그 뒤 「목 13:48」(7일 넘게 남으면 「11/26 9:00」).
 * 2026-11-18 사용자 「초기화까지 남은 시간 말고 초기화되는 시각을 표시해줘」.
 */
export function resetShort(iso: string, now: number): string | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const k = wallClock(ms);
  const day = (t: number) => localDayNumber(t);
  const diff = day(ms) - day(now);
  const hm = `${k.getUTCHours()}:${String(k.getUTCMinutes()).padStart(2, "0")}`;
  if (diff <= 0) return hm;
  if (diff === 1) return t("workshop.usageShortTomorrow", { hm });
  if (diff < 7) return `${weekday(k.getUTCDay())} ${hm}`;
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()} ${hm}`;
}

export interface BarWindow {
  /** 「5시간」·「7일」(지금 언어 — usageWindowLabel) */
  label: string;
  /** "42%" 또는 "확인 안 됨" */
  text: string;
  stage: BarStage;
  /** 막대 폭(%) — 모르면 null */
  percent: number | null;
  /** "2시간 10분 뒤 초기화"(넓은 화면에만) */
  reset: string | null;
  /** 초기화까지 남은 시간 「2시간 10분」(모르면 null) */
  until: string | null;
  /** 초기화 시각 「오늘 오후 4:20」(모르면 null) */
  resetAt: string | null;
  /** 짧은 초기화 시각 「16:20」·「목 13:48」(아이콘 줄 — 모르면 null) */
  resetShort: string | null;
  /** 자세히(마우스를 올리면) */
  title: string;
}

export interface BarModel {
  windows: BarWindow[];
  /** 줄 전체 색 — 가장 높은 단계 */
  stage: BarStage;
  /** 오른쪽 끝 시각 글: "14:05 기준", "마지막 갱신 14:05", "갱신 기록 없음" */
  time: string;
  /** 화면 읽기용 한 문장 */
  label: string;
}

/**
 * 앱 맨 아래 사용량 줄. 5시간은 늘 보이고(5시간 제한이 없는 계정 — noFiveHour — 이면 안 보이고 7일을 늘), 7일은 값이 있을 때만.
 * 못 읽었으면(요청 실패·값 없음·초기화 뒤 새 값 없음) "확인 안 됨" + 마지막으로 값이 들어온 시각.
 * failed: 마지막 요청이 실패함(그 전 값은 믿지 않는다). s 가 null 이고 실패도 아니면 아직 불러오는 중.
 */
export function usageBar(s: UsageStatus | null, o: { now: number; failed: boolean }): BarModel {
  const loading = !s && !o.failed;
  const win = (label: BarWindow["label"], w: UsageStatus["fiveHour"]): BarWindow => {
    if (loading) return { label, text: "…", stage: "unknown", percent: null, reset: null, until: null, resetAt: null, resetShort: null, title: t("workshop.usageLoadingTitle", { label }) };
    const until = w?.resetsAt ? untilText(w.resetsAt, o.now) : null;
    const past = !!w?.resetsAt && until === null;
    if (o.failed || !w || past) {
      const why = o.failed ? t("workshop.usageWhyFailed") : past ? t("workshop.usageWhyPast", { clock: clockText(w!.resetsAt!, o.now) }) : t("workshop.usageWhyNone");
      return { label, text: t("workshop.usageUnknown"), stage: "unknown", percent: null, reset: null, until: null, resetAt: null, resetShort: null, title: t("workshop.usageUnknownTitle", { label, why }) };
    }
    const pct = Math.round(w.percent);
    const reset = until ? t("workshop.usageResetIn", { until }) : null;
    const resetAt = until && w.resetsAt ? resetClock(w.resetsAt, o.now) : null;
    const resetShortText = until && w.resetsAt ? resetShort(w.resetsAt, o.now) : null;
    return {
      label,
      text: `${pct}%`,
      stage: barStage(w.percent),
      percent: Math.min(100, Math.max(0, w.percent)),
      reset,
      until,
      resetAt,
      resetShort: resetShortText,
      title: [`${label} ${pct}%`, reset].filter(Boolean).join(", "),
    };
  };
  const w5 = t("workshop.usageWin5h");
  const w7 = t("workshop.usageWin7d");
  const windows = s?.noFiveHour ? [win(w7, s.sevenDay)] : [win(w5, s?.fiveHour ?? null)];
  if (!s?.noFiveHour && s?.sevenDay) windows.push(win(w7, s.sevenDay));
  // 아는 칸 중 가장 높은 단계(모두 모르면 unknown)
  const stage = windows.reduce<BarStage>((a, w) => (RANK[w.stage] > RANK[a] ? w.stage : a), "unknown");
  const allKnown = windows.every((w) => w.stage !== "unknown");
  const at = s?.at ? clockText(s.at, o.now) : null;
  const time = loading ? "" : allKnown && at ? t("workshop.usageAsOf", { at }) : at ? t("workshop.usageLastUpdated", { at }) : t("workshop.usageNoUpdates");
  const label = [t("workshop.usageClaude"), ...windows.map((w) => `${w.label} ${w.text}`), time].filter(Boolean).join(", ");
  return { windows, stage, time, label };
}

/** 금액(가장 작은 단위) → 「$23.81」(USD), 그 밖은 「23.81 EUR」 */
export function moneyText(minor: number, currency: string | null): string {
  const v = (minor / 100).toFixed(2);
  return !currency || currency === "USD" ? `$${v}` : `${v} ${currency}`;
}

export interface CreditsChip {
  /** 「크레딧 $23.81」 */
  text: string;
  /** 「한도 없음」·「/ $40.00」 */
  limit: string;
  /** 7일 상한이 다 차서 크레딧으로 도는 중(가설 — 7일 100% 이고 크레딧이 켜져 있을 때) */
  active: boolean;
  title: string;
}

/**
 * 사용량 줄의 크레딧 칸(2026-11-01 사용자 「사용량에 크레딧도」): 이번 달 크레딧 지출과 월 한도. 남은 잔액은 받을 길이 없어 안 보인다.
 * 값이 없으면(옛 core·못 읽음·꺼짐) null — 칸을 그리지 않는다.
 */
export function creditsChip(s: UsageStatus | null): CreditsChip | null {
  const c = s?.credits;
  if (!c || !c.enabled || c.usedMinor === null) return null;
  const text = t("workshop.usageCredits", { money: moneyText(c.usedMinor, c.currency) });
  const limit = c.limitMinor === null ? t("workshop.usageNoLimit") : `/ ${moneyText(c.limitMinor, c.currency)}`;
  const active = (s?.sevenDay?.percent ?? 0) >= 100;
  const title = [
    t("workshop.usageCreditsSpent", { money: moneyText(c.usedMinor, c.currency) }),
    c.limitMinor === null ? t("workshop.usageNoMonthly") : t("workshop.usageMonthly", { money: moneyText(c.limitMinor, c.currency) }),
    active ? t("workshop.usageCreditsActive") : "",
    t("workshop.usageBalanceWhere"),
  ]
    .filter(Boolean)
    .join(", ");
  return { text, limit, active, title };
}

export interface RingModel {
  /** 고리가 채워지는 비율(7일 사용률, 0~100) — 모르면 null(빈 고리) */
  percent: number | null;
  /** 고리 색: 7일 단계(모르면 unknown) */
  stage: BarStage;
  /** 마우스를 올리면: 「사용량 5시간 46% · 7일 71%」(+ 초기화까지 · 기준 시각) */
  title: string;
  /** 아이콘 줄에 글로 보이는 칸(2026-11-13 사용자 「바로바로 파악이 안 돼」): 「5시간」·「46%」·단계 — 울트라면 7일만 */
  /** percent: 막대 길이(0~100, 모르면 null — 빈 막대) · resetAt·short: 초기화 시각(카드용 「오늘 오후 4:20」 · 아이콘 줄용 「16:20」, 11-18) */
  windows: { label: string; text: string; stage: BarStage; percent: number | null; resetAt: string | null; short: string | null }[];
  /** 값의 기준 시각 글(usageBar time — 「14:05 기준」) */
  time: string;
}

/**
 * 넓은 화면 왼쪽 아이콘 줄 아래 사용량 고리(2026-11-12 리디자인 A — 예전 앱 맨 아래 사용량 줄을 줄인 것). 고리는 7일 사용률,
 * 글(title·aria-label)은 사용량 줄이 보이던 5시간·7일 글 그대로(usageBar). 누르면 #/cc/usage.
 */
export function usageRing(s: UsageStatus | null, o: { now: number; failed: boolean }): RingModel {
  const m = usageBar(s, o);
  const seven = m.windows.find((w) => w.label === t("workshop.usageWin7d")) ?? null;
  // 11-18: 남은 시간 대신 초기화 시각(「5시간 오늘 오후 2:13 초기화」)
  const resets = m.windows.filter((w) => w.resetAt).map((w) => t("workshop.usageWinResetsAt", { label: w.label, when: w.resetAt! }));
  const title = [t("workshop.usageRingTitle", { list: m.windows.map((w) => `${w.label} ${w.text}`).join(", ") }), ...resets, m.time].filter(Boolean).join(" — ");
  return {
    percent: seven?.percent ?? null,
    stage: seven?.stage ?? "unknown",
    title,
    time: m.time,
    windows: m.windows.map((w) => ({ label: w.label, text: w.text === t("workshop.usageUnknown") ? "?" : w.text, stage: w.stage, percent: w.percent, resetAt: w.resetAt, short: w.resetShort })),
  };
}

export interface GlanceModel {
  /** 막대 길이 — 두 칸 중 높은 쪽(0~100). 모르면 null(막대 없음) */
  percent: number | null;
  /** 색 단계 — 높은 쪽 기준(80% 부터 warn → 인주) */
  stage: BarStage;
  /** 목차 단 한 줄: 「5시간 42% · 7일 61%」(못 읽었으면 「확인 안 됨」) */
  text: string;
  /** 초기화 시각, 칸 차례대로: 「초기화 17:20 · 목 9:00」(모르면 "") — 2026-12-11 사용자 「사용량 초기화까지 얼마나 남았는지도 표시해줘」 → 「그냥 초기화 시각을 적어줘」 */
  reset: string;
  /** 폰 데스크 위 한마디(높을 때만): 높은 칸 「5시간 84% · 17:20 초기화」 */
  short: string;
  /** 마우스를 올리면·화면 읽기: 칸마다 초기화 시각, 다른 계정 요약, 기준 시각 */
  title: string;
  /** 목차 단의 홈: 칸(5시간·7일)마다 하나(O-88) */
  windows: { label: string; text: string; percent: number | null; stage: BarStage; reset?: string | null }[];
}

/**
 * 늘 보이는 사용량(O-40) — 넓은 화면 목차 단 한 줄 · 폰 데스크 윗변 괘선. 값은 지금 계정(UsageStatus 맨 위 칸)만,
 * 다른 계정은 title 에만. 막대와 색은 두 칸(5시간·7일) 중 높은 쪽 — 먼저 막히는 쪽이 보이게.
 */
export function usageGlance(s: UsageStatus | null, o: { now: number; failed: boolean }): GlanceModel {
  const m = usageBar(s, o);
  const known = m.windows.filter((w) => w.percent !== null);
  const top = known.reduce<BarWindow | null>((a, w) => (!a || (w.percent ?? 0) > (a.percent ?? 0) ? w : a), null);
  const loading = !s && !o.failed;
  const text = loading ? "…" : known.length ? m.windows.map((w) => `${w.label} ${w.text}`).join(" · ") : t("workshop.usageUnknown");
  const parts = m.windows.map((w) => (w.percent === null || !w.resetShort ? `${w.label} ${w.text}` : t("workshop.usageWinWithReset", { label: w.label, text: w.text, short: w.resetShort })));
  const pct = (w: { percent: number; resetsAt?: string } | null) => (w ? `${Math.round(w.percent)}%` : "?");
  const w5 = t("workshop.usageWin5h");
  const w7 = t("workshop.usageWin7d");
  const others = (s?.accounts ?? []).filter((a) => !a.current).map((a) => `${a.email.split("@")[0]} ${a.noFiveHour ? "" : `${w5} ${pct(a.fiveHour)} · `}${w7} ${pct(a.sevenDay)}`);
  const cur = (s?.accounts?.length ?? 0) > 1 ? s!.accounts!.find((a) => a.current) : undefined;
  const title = [t("workshop.usageGlanceTitle", { who: cur ? `(${cur.email.split("@")[0]})` : "", parts: parts.join(" · ") }), ...(others.length ? [t("workshop.usageOtherAccounts", { list: others.join(" / ") })] : []), m.time].filter(Boolean).join(" — ");
  const clocks = known.map((w) => w.resetShort).filter((c): c is string => !!c);
  const reset = clocks.length ? t("workshop.usageResetsList", { clocks: clocks.join(" · ") }) : "";
  const short = top ? (top.resetShort ? t("workshop.usageShort", { label: top.label, text: top.text, short: top.resetShort }) : `${top.label} ${top.text}`) : text;
  return { percent: top?.percent ?? null, stage: top?.stage ?? "unknown", text, reset, short, title, windows: known.map(({ label, text, percent, stage, resetShort: at }) => ({ label, text, percent, stage, reset: at })) };
}
