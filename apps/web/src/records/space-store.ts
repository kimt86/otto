// 기록 공간이 함께 쓰는 상태(U37a — 모모 nanalog/space-store.ts 를 옮김) — 왼쪽 목록(App 의 SideNav)과 공간 화면(space.tsx)이 같은 것을 본다.
// 모모: 나날로그 구글 연결 상태 → 드라이브 앱 배치·만든 앱 정의서. OTTO: 레지스트리(GET /api/records/apps)와 직접 만드는 앱(GET /api/custom-apps)만 읽는다 — 연결 단계가 없다.
// 레지스트리를 못 읽으면 기본 목록(FALLBACK_APPS)을 보이고 오류 띠, 직접 만드는 앱을 못 읽으면 레지스트리 앱만 보이고 listError.
// 화면은 useRecordsSpace() 로 읽는다. 시험은 setSpaceDeps 로 api 를 바꿔 끼운다.
import { useSyncExternalStore } from "react";
import { AuthError } from "../api.ts";
import { customApps, FALLBACK_APPS, registryApps, type RecApp } from "./apps.ts";
import { recordsApi, type CustomAppInfo, type RecordAppInfo } from "./records-api.ts";

export type SpacePhase = "loading" | "ready" | "error";

export interface SpaceState {
  phase: SpacePhase;
  /** 레지스트리를 못 읽은 까닭(phase error) */
  error: string | null;
  /** 레지스트리 앱 정의(읽은 것) */
  registry: RecordAppInfo[];
  /** 화면에 보일 앱(레지스트리 순서 + 보관함 + 직접 만드는 앱) */
  apps: RecApp[];
  /** 직접 만드는 앱을 못 읽은 까닭 */
  listError: string | null;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const INITIAL: SpaceState = { phase: "loading", error: null, registry: [], apps: FALLBACK_APPS, listError: null };

let state: SpaceState = INITIAL;
const subs = new Set<() => void>();
const set = (patch: Partial<SpaceState>) => {
  state = { ...state, ...patch };
  subs.forEach((f) => f());
};

interface Deps {
  apps: () => Promise<{ apps: RecordAppInfo[] }>;
  customApps: () => Promise<{ apps: CustomAppInfo[] }>;
}
const realDeps = (): Deps => ({ apps: () => recordsApi.apps(), customApps: () => recordsApi.customApps() });
let deps: Deps = realDeps();
/** 시험용 — api 를 바꿔 끼운다(null 이면 원래대로) */
export function setSpaceDeps(d: Partial<Deps> | null): void {
  deps = d ? { ...deps, ...d } : realDeps();
}

let loading: Promise<void> | null = null;
let loadedAt = 0;

/** 공간을 열 때 부른다 — 1분 안에 다시 부르면 건너뛴다(force 면 다시). AuthError(로그인 만료)는 onAuth 로 넘긴다 */
export function loadSpace(force = false, onAuth?: (e: unknown) => void): Promise<void> {
  if (loading) return loading;
  if (!force && Date.now() - loadedAt < 60_000 && state.phase !== "loading") return Promise.resolve();
  loading = (async () => {
    const [reg, cus] = await Promise.allSettled([deps.apps(), deps.customApps()]);
    for (const r of [reg, cus]) if (r.status === "rejected" && r.reason instanceof AuthError) onAuth?.(r.reason);
    if (reg.status === "rejected") {
      set({ phase: "error", error: errText(reg.reason), registry: [], apps: FALLBACK_APPS, listError: null });
      return;
    }
    const base = registryApps(reg.value.apps);
    const custom = cus.status === "fulfilled" ? customApps(cus.value.apps) : [];
    set({ phase: "ready", error: null, registry: reg.value.apps, apps: [...base, ...custom], listError: cus.status === "rejected" ? `직접 만든 앱 목록을 못 읽었어요 — ${errText(cus.reason)}` : null });
  })().finally(() => {
    loading = null;
    loadedAt = Date.now();
  });
  return loading;
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
export const spaceState = () => state;
/** 시험용 — 처음 상태로 */
export function resetSpace(): void {
  state = INITIAL;
  loadedAt = 0;
  loading = null;
}

export function useRecordsSpace(): SpaceState {
  return useSyncExternalStore(subscribe, spaceState, spaceState);
}
