// 모든 기기의 터미널 목록 — 앱에 하나. 읽는 화면이 있을 때만 부르고, cc.terms 가 오거나 실시간 연결이 다시 붙으면 다시 부른다(App.tsx).
import { useEffect, useSyncExternalStore } from "react";
import { NotFoundError } from "../api.ts";
import { termsApi, type TermHost } from "./api.ts";

export interface Terms {
  hosts: TermHost[];
  /** 한 번이라도 읽었나 */
  loaded: boolean;
}

/** 한꺼번에 오는 소식을 묶는 시간 */
const WAIT = 150;
const EMPTY: Terms = { hosts: [], loaded: false };

export class TermsStore {
  private now: Terms = EMPTY;
  private readonly subs = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private again = false;
  private readonly read: () => Promise<{ hosts: TermHost[] }>;
  constructor(read: () => Promise<{ hosts: TermHost[] }> = termsApi.list) {
    this.read = read;
  }

  get = (): Terms => this.now;
  subscribe = (f: () => void): (() => void) => {
    this.subs.add(f);
    if (this.subs.size === 1) void this.load();
    return () => void this.subs.delete(f);
  };

  refresh = (): void => {
    if (!this.subs.size || this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.load();
    }, WAIT);
  };

  load = async (): Promise<void> => {
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    try {
      this.set({ hosts: (await this.read()).hosts, loaded: true });
    } catch (e) {
      // 터미널을 모르는 옛 core 는 빈 목록. 그 밖의 실패는 마지막에 읽은 것을 둔다
      if (e instanceof NotFoundError || !this.now.loaded) this.set({ hosts: this.now.hosts, loaded: true });
    } finally {
      this.busy = false;
      if (this.again) {
        this.again = false;
        void this.load();
      }
    }
  };

  private set(v: Terms): void {
    this.now = v;
    for (const f of this.subs) f();
  }
}

const terms = new TermsStore();
export const refreshTerms = terms.refresh;

export function useTerms(): Terms {
  return useSyncExternalStore(terms.subscribe, terms.get, () => EMPTY);
}

/** 창이 다시 보이면 한 번 — 숨은 사이의 소식은 다시 오지 않는다 */
export function useTermsWake(): void {
  useEffect(() => {
    const on = () => document.hidden || terms.refresh();
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
}
