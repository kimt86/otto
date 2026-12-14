// 계정 자동 전환(2026-11-18 사용자 「A 사용량이 있으면 무조건 A, A 거의 다 쓰면 C, A 가 초기화되는 시각 +1분에 다시 A. B 는 내가 수동으로만」).
// - 평소 primary(A). A 의 5시간·7일 중 하나라도 99% 이상이면 fallback(C) 로 — C 도 여유(두 칸 다 99% 미만)가 있을 때만.
// - 지금 계정이 A 가 아니고(자동으로 C 로 왔든 손으로 B·C 로 바꿨든) A 가 풀렸으면 A 로. 풀림 = 막힌 칸의 초기화 시각 + 1분.
// - C 도 다 차면 그대로 둔다(A 가 풀릴 때 돌아온다). B 로는 자동으로 가지 않는다.
// - 정책은 config/accounts.json 의 auto 칸(primary·fallback 계정 id). 없으면 자동 전환을 하지 않는다.
// 순수 함수만 — 바꾸기·알림·깨우기는 main.ts.
import { readFileSync } from "node:fs";
import type { AccountUsage, AccountView } from "./accounts.ts";
import { t as tr } from "./i18n.ts";

/** 이 % 이상이면 그 칸은 막힌 것으로 본다(100% 에 닿기 전에 옮겨 세션이 한도 글로 멈추지 않게) */
export const FULL_PERCENT = 99;
/** 초기화 시각 뒤 이만큼 지나서 돌아간다(사용자 「초기화 되는 시각 +1분」) */
export const BACK_AFTER_MS = 60_000;

export interface AutoPolicy {
  primary: string;
  fallback: string;
}

/** config/accounts.json 의 auto 칸. 두 id 가 계정 목록에 있고 서로 다를 때만, 아니면 null(자동 전환 안 함) */
export function loadAutoPolicy(file: string, ids: readonly string[]): AutoPolicy | null {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as { auto?: { primary?: unknown; fallback?: unknown } };
    const p = raw.auto?.primary;
    const f = raw.auto?.fallback;
    if (typeof p !== "string" || typeof f !== "string" || p === f || !ids.includes(p) || !ids.includes(f)) return null;
    return { primary: p, fallback: f };
  } catch {
    return null;
  }
}

/**
 * 그 계정이 막혀 있으면 풀리는 때(ms — 막힌 칸들 가운데 가장 늦은 「초기화 시각 + 1분」), 막히지 않았으면 null.
 * 99% 이상인데 초기화 시각을 모르면 Infinity(새 값을 읽을 때까지 막힌 것으로).
 */
export function blockedUntil(u: Pick<AccountUsage, "session" | "weekly">, now: number): number | null {
  let until: number | null = null;
  for (const w of [u.session, u.weekly]) {
    if (!w || w.percent < FULL_PERCENT) continue;
    const r = w.resetsAt ? Date.parse(w.resetsAt) : NaN;
    const free = Number.isFinite(r) ? r + BACK_AFTER_MS : Infinity;
    if (free <= now) continue;
    until = Math.max(until ?? 0, free);
  }
  return until;
}

export type AutoView = Pick<AccountView, "id" | "current" | "swapReady" | "usage">;
/** fallback: A 가 막혀 C 로 · back: A 가 풀려(또는 손으로 바꿨는데 A 에 여유가 있어) A 로. until: A 가 풀리는 때(fallback 일 때) */
export type AutoMove = { to: string; reason: "fallback" | "back"; until: number | null };

/** 지금 할 자동 전환(없으면 null). A 사용량을 모르면(읽기 실패·등록 안 됨) 아무것도 안 한다 */
export function autoMove(views: readonly AutoView[], p: AutoPolicy, now: number): AutoMove | null {
  const cur = views.find((v) => v.current);
  const a = views.find((v) => v.id === p.primary);
  if (!cur || !a?.usage) return null;
  const aUntil = blockedUntil(a.usage, now);
  if (cur.id !== a.id) return aUntil === null && a.swapReady ? { to: a.id, reason: "back", until: null } : null;
  if (aUntil === null) return null;
  const c = views.find((v) => v.id === p.fallback);
  if (!c?.swapReady || !c.usage || blockedUntil(c.usage, now) !== null) return null;
  return { to: c.id, reason: "fallback", until: aUntil };
}

/** A 가 아닌 계정을 쓰는 중이고 A 가 막혀 있으면 A 가 풀리는 때 — 그때 사용량을 다시 읽어 돌아간다(평소 읽기는 5분 간격이라). 없으면 null */
export function backWakeAt(views: readonly AutoView[], p: AutoPolicy, now: number): number | null {
  const cur = views.find((v) => v.current);
  const a = views.find((v) => v.id === p.primary);
  if (!cur || !a?.usage || cur.id === a.id) return null;
  const t = blockedUntil(a.usage, now);
  return t !== null && Number.isFinite(t) ? t : null;
}

/** 막힌 칸 글: 「5시간 99%」·「5시간 99% · 7일 100%」 */
export function fullWindows(u: Pick<AccountUsage, "session" | "weekly">): string {
  const rows: [string, AccountUsage["session"]][] = [
    [tr("coreNotify.window5h"), u.session],
    [tr("coreNotify.window7d"), u.weekly],
  ];
  return rows
    .flatMap(([l, w]) => (w && w.percent >= FULL_PERCENT ? [`${l} ${Math.round(w.percent)}%`] : []))
    .join(" · ");
}
