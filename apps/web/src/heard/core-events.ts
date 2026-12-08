// core 버스 이벤트(SSE /api/events) 가운데 들은 것 첫 화면·대화 상세·대화 시트가 받는 것(U44).
// App 의 전역 연결(EventsConnection)이 받으면 window "otto:core" {type, data} 로 알린다 — 화면은 열려 있을 때만 듣는다.
// 시험은 coreHandlers(fn) 를 EventsConnection 에 가짜 SourceLike 로 붙여 「가짜 SSE」에서 화면 상태까지 본다.
import type { EventHandlers } from "../events.ts";

export const CORE_EVENT = "otto:core";

/** 받는 이벤트 이름 — core command/service.ts·heard/meeting.ts·candidates/store.ts 가 낸다 */
export const HEARD_CORE_TYPES = ["command.run", "meeting.suggest", "meeting.accepted", "meeting.ended", "talk.project", "candidates.changed"] as const;
export type HeardCoreType = (typeof HEARD_CORE_TYPES)[number];
export interface CoreEvent {
  type: HeardCoreType;
  data: Record<string, unknown>;
  /** 처음 연결에서 ready 전에 온 지난 이벤트 */
  replay: boolean;
}

const defaultTarget = (): EventTarget | null => (typeof window === "undefined" ? null : window);

const parse = (raw: unknown): Record<string, unknown> => {
  try {
    const v = JSON.parse(String(raw)) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** SSE 이벤트 이름마다 fn 을 부르는 처리기 묶음(EventsConnection 에 펼쳐 넣는다) */
export function coreHandlers(fn: (e: CoreEvent) => void): EventHandlers {
  return Object.fromEntries(HEARD_CORE_TYPES.map((type) => [type, (ev: MessageEvent, info: { replay: boolean }) => fn({ type, data: parse(ev.data), replay: info.replay })]));
}

/** App → 화면 */
export function relayCore(e: CoreEvent, target: EventTarget | null = defaultTarget()): void {
  target?.dispatchEvent(new CustomEvent<CoreEvent>(CORE_EVENT, { detail: e }));
}

export function onCore(fn: (e: CoreEvent) => void, target: EventTarget | null = defaultTarget()): () => void {
  if (!target) return () => {};
  const on = (ev: Event) => fn((ev as CustomEvent<CoreEvent>).detail);
  target.addEventListener(CORE_EVENT, on);
  return () => target.removeEventListener(CORE_EVENT, on);
}
