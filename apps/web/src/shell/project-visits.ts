// 프로젝트 들른 때(이 기기·이 브라우저) — 홈 왼쪽 프로젝트 목록 순서(2026-12-11 사용자 「최근에 방문한 프로젝트 순」).
// 프로젝트 방(#/workshop/projects/<id>)이나 그 프로젝트의 세션 화면에 들어오면 지금 시각을 적는다. localStorage 하나(서버 없음).
// 순서: 들른 적 있는 것(최근 들른 순) → 들른 적 없는 것(최근 움직인 순, 서버 lastActiveAt). 조용한 것도 같은 줄에 두되 흐리게만.
import { useEffect, useState } from "react";

const KEY = "otto.projectVisits";
const EVENT = "otto:project-visit";
/** 오래된 것은 버린다(목록이 쌓이지 않게) */
const KEEP = 60;

export type Visits = Record<string, number>;

export function readVisits(store: Pick<Storage, "getItem"> | null = globalThis.localStorage ?? null): Visits {
  try {
    const v = JSON.parse(store?.getItem(KEY) ?? "{}") as unknown;
    if (!v || typeof v !== "object") return {};
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, t]) => typeof t === "number" && Number.isFinite(t))) as Visits;
  } catch {
    return {};
  }
}

export function markVisited(id: string, now = Date.now(), store: Pick<Storage, "getItem" | "setItem"> | null = globalThis.localStorage ?? null): void {
  if (!id || !store) return;
  const v = { ...readVisits(store), [id]: now };
  const kept = Object.fromEntries(Object.entries(v).sort((a, b) => b[1] - a[1]).slice(0, KEEP));
  try {
    store.setItem(KEY, JSON.stringify(kept));
    globalThis.dispatchEvent?.(new Event(EVENT));
  } catch {
    // 저장 칸이 막혀도 목록은 움직인 순으로 그대로
  }
}

/** 들른 때 지도(다른 탭에서 바뀌어도 따라감) */
export function useProjectVisits(): Visits {
  const [v, setV] = useState<Visits>(() => readVisits());
  useEffect(() => {
    const on = () => setV(readVisits());
    globalThis.addEventListener?.(EVENT, on);
    globalThis.addEventListener?.("storage", on);
    return () => {
      globalThis.removeEventListener?.(EVENT, on);
      globalThis.removeEventListener?.("storage", on);
    };
  }, []);
  return v;
}

/** 최근 들른 순 → 들른 적 없는 것은 최근 움직인 순(activeAt, ms) → 처음 순서 */
export function orderByVisit<T extends { id: string }>(ps: T[], visits: Visits, activeAt: Record<string, number> = {}): T[] {
  return ps
    .map((p, i) => ({ p, i }))
    .sort((a, b) => {
      const va = visits[a.p.id] ?? 0;
      const vb = visits[b.p.id] ?? 0;
      if (va || vb) return vb - va;
      const aa = activeAt[a.p.id] ?? 0;
      const ab = activeAt[b.p.id] ?? 0;
      return ab - aa || a.i - b.i;
    })
    .map((x) => x.p);
}
