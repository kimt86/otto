// 실시간 소식(/api/events) → 터미널 쪽 화면. cc.terms·cc.live 는 번호가 없는 지나가는 소식이라, 다시 붙으면 onReopen 이 한 번 부르게 한다.
import type { LiveState } from "../api.ts";
import type { EventHandlers } from "../events.ts";
import { refreshTerms } from "./use-terms.ts";

export const LIVE_EVENT = "otto:cc-live";
export const AGENTS_EVENT = "otto:cc-agents";
export const REOPEN_EVENT = "otto:reopen";
export interface LivePush {
  host: string;
  sessionId: string;
  live: LiveState;
}

const target = (): EventTarget | null => (typeof window === "undefined" ? null : window);

export function termHandlers(): EventHandlers {
  return {
    "cc.terms": () => refreshTerms(),
    "cc.agents_updated": () => void target()?.dispatchEvent(new Event(AGENTS_EVENT)),
    "cc.live": (ev, info) => {
      if (info.replay && ev.lastEventId) return;
      try {
        target()?.dispatchEvent(new CustomEvent<LivePush>(LIVE_EVENT, { detail: JSON.parse(String(ev.data)) as LivePush }));
      } catch {
        // 모르는 꼴
      }
    },
  };
}

export function reopened(): void {
  refreshTerms();
  target()?.dispatchEvent(new Event(REOPEN_EVENT));
}
