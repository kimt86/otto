// 맨 위 문 고르기(O-51 ②-1): /api/auth/state → 앱·로그인·마법사 중 어느 것을 띄울지(root.tsx). 순수 함수.
import type { AuthState } from "./setup-api.ts";

export type Door = { kind: "wait" } | { kind: "app" } | { kind: "login"; state: AuthState } | { kind: "setup"; state: AuthState; first: boolean };

/** 상태 → 어느 문. 자체 로그인이 아니면 늘 앱(#/setup 은 따로) */
export function doorFor(state: AuthState | null, setupHash: boolean): Door {
  if (!state) return { kind: "app" };
  if (state.mode === "builtin") {
    if (!state.owner) return { kind: "setup", state, first: true };
    if (!state.loggedIn) return { kind: "login", state };
    if (!state.setupDone) return { kind: "setup", state, first: true };
  }
  return setupHash ? { kind: "setup", state, first: false } : { kind: "app" };
}

