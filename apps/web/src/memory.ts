// OTTO의 머리 #/memory (docs/ui-redesign.md §3.3) 기억 칸의 묶기(순수 함수). 화면은 memory-view.tsx.
import type { Fact } from "./api.ts";
import { t } from "./i18n.ts";

/** 종류 이름(getter — 읽을 때마다 지금 언어) */
export const KIND: Record<string, string> = {
  get person() { return t("otto.kindPerson"); },
  get preference() { return t("otto.kindPreference"); },
  get plan() { return t("otto.kindPlan"); },
  get event() { return t("otto.kindEvent"); },
  get project() { return t("otto.kindProject"); },
  get place() { return t("otto.kindPlace"); },
  get thing() { return t("otto.kindThing"); },
  get other() { return t("otto.kindOther"); },
};
/** 묶음 순서 */
const KIND_ORDER = Object.keys(KIND);

/** 누가 기억했나: OTTO 대화 중 / 쉴 때 정리 / 사용자 */
export function whoLabel(f: Pick<Fact, "createdBy">): string {
  if (f.createdBy === "consolidation") return t("otto.whoConsolidation");
  if (f.createdBy === "me") return t("otto.whoMe");
  return t("otto.whoChat");
}

/** 새로 기억한 것: 최근 days 일 안에 생긴 열린 사실, 새것부터 */
export function recentFacts(facts: Fact[], now: number, days = 7): Fact[] {
  const from = now - days * 86_400_000;
  return facts
    .filter((f) => !f.validTo && Date.parse(f.createdAt) >= from)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : b.id - a.id));
}

// ── 사실 고치기·더는 아님·잊기·더하기(리디자인 S2c: 결과는 토스트 한마디) ──

export type FactOp = { op: "edit"; text: string; subject: string } | { op: "close" } | { op: "forget" };

/** 사실 하나에 하는 일 — 부르는 API(시험에서 바꿔 끼운다) */
export interface FactApi {
  memoryEdit: (id: number, patch: { subject?: string; text?: string }) => Promise<unknown>;
  memoryClose: (id: number) => Promise<unknown>;
  memoryForget: (id: number) => Promise<unknown>;
}

const short = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** 끝난 뒤 토스트 제목 */
export const FACT_DONE: Record<FactOp["op"] | "add", string> = {
  get edit() { return t("otto.factEdited"); },
  get close() { return t("otto.factClosed"); },
  get forget() { return t("otto.factForgot"); },
  get add() { return t("otto.factAdded"); },
};

/**
 * 사실에 일을 하고 결과 한마디를 돌려준다(성공: 토스트 제목·본문, 실패: 오류). 고친 글은 앞뒤 공백을 떼고,
 * 빈 글로 고치려 하면 부르지 않고 실패로.
 */
export async function runFactOp(
  a: FactApi,
  f: Pick<Fact, "id" | "text">,
  o: FactOp,
): Promise<{ ok: true; title: string; body: string } | { ok: false; error: unknown }> {
  try {
    if (o.op === "edit") {
      const text = o.text.trim();
      if (!text) return { ok: false, error: new Error(t("otto.factEmpty")) };
      await a.memoryEdit(f.id, { text, subject: o.subject.trim() });
      return { ok: true, title: FACT_DONE.edit, body: short(text) };
    }
    await (o.op === "close" ? a.memoryClose(f.id) : a.memoryForget(f.id));
    return { ok: true, title: FACT_DONE[o.op], body: short(f.text) };
  } catch (error) {
    return { ok: false, error };
  }
}

/** 종류별 묶음(정한 순서, 모르는 종류는 뒤에), 묶음 안은 대상 → 새것 순 */
export function groupByKind(facts: Fact[]): { kind: string; label: string; facts: Fact[] }[] {
  const m = new Map<string, Fact[]>();
  for (const f of facts) m.set(f.kind, [...(m.get(f.kind) ?? []), f]);
  const rank = (k: string) => (KIND_ORDER.includes(k) ? KIND_ORDER.indexOf(k) : KIND_ORDER.length);
  return [...m.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([kind, list]) => ({
      kind,
      label: KIND[kind] ?? kind,
      facts: list.sort((a, b) => a.subject.localeCompare(b.subject, "ko") || (a.createdAt < b.createdAt ? 1 : -1)),
    }));
}
