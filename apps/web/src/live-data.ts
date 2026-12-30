// 열려 있는 화면이 core 자료 변경 이벤트를 받아 다시 읽기(G3-2).
// core 는 /api/events SSE 로 todos.changed·plan.changed·records.changed·records.line·command.run·candidates.changed 를 낸다.
// App 의 전역 연결(EventsConnection)이 받으면 window "otto:data" {type, data} 로 알린다(heard/core-events.ts 와 같은 방식).
// 처음 연결의 지난 이벤트(replay)는 알리지 않는다 — 화면은 처음 열 때 어차피 새로 읽는다.
// 화면은 liveRefresh(useLiveRefresh) 로 받는다: 연달아 오는 이벤트는 WAIT 안에서 한 번으로 묶고, 다시 읽는 중이거나
// 화면이 바쁘면(누르는 중인 단추·고치는 중인 편집 창) 그 뒤로 미룬다. 화면이 숨겨졌다 돌아오면(visibilitychange) 한 번 더 읽게 할 수 있다.
// DOM 이 없는 시험 환경이라 liveRefresh 는 순수 함수(가짜 EventTarget·타이머를 넣는다)이고 훅은 그것을 effect 에서 붙이기만 한다.
import { useEffect, useRef } from "react";
import type { EventHandlers } from "./events.ts";

export const DATA_EVENT = "otto:data";

/** 받는 이벤트 이름 — core todos/store.ts·plan/store.ts·records/store.ts·records/line.ts·command/service.ts·candidates/store.ts·modules/records-period.ts(요약을 다 씀, O-64)·modules/machines.ts(기기 목록·상태, O-120) 가 낸다 */
export const DATA_TYPES = ["todos.changed", "plan.changed", "records.changed", "records.line", "command.run", "candidates.changed", "records.summary", "machines.changed"] as const;
export type DataType = (typeof DATA_TYPES)[number];
export interface DataEvent {
  type: DataType;
  data: Record<string, unknown>;
}

/** 연달아 온 이벤트를 묶는 시간(ms) — 명령 하나가 todos.changed·command.run·candidates.changed 를 잇달아 낸다 */
export const REFRESH_WAIT = 400;

const defaultTarget = (): EventTarget | null => (typeof window === "undefined" ? null : window);

const parse = (raw: unknown): Record<string, unknown> => {
  try {
    const v = JSON.parse(String(raw)) as unknown;
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** SSE 이벤트 이름마다 fn 을 부르는 처리기 묶음(replay 는 건너뜀) */
export function dataHandlers(fn: (e: DataEvent) => void): EventHandlers {
  return Object.fromEntries(
    DATA_TYPES.map((type) => [
      type,
      (ev: MessageEvent, info: { replay: boolean }) => {
        if (info.replay) return;
        fn({ type, data: parse(ev.data) });
      },
    ]),
  );
}

/** 처리기 묶음 둘을 합친다 — 같은 이름이면 앞 것 다음 뒤 것을 부른다 */
export function joinHandlers(a: EventHandlers, b: EventHandlers): EventHandlers {
  const out: EventHandlers = { ...a };
  for (const [k, f] of Object.entries(b)) {
    const g = a[k];
    out[k] = g
      ? (ev, info) => {
          g(ev, info);
          f(ev, info);
        }
      : f;
  }
  return out;
}

/** App → 화면 */
export function relayData(e: DataEvent, target: EventTarget | null = defaultTarget()): void {
  target?.dispatchEvent(new CustomEvent<DataEvent>(DATA_EVENT, { detail: e }));
}

export function onData(fn: (e: DataEvent) => void, target: EventTarget | null = defaultTarget()): () => void {
  if (!target) return () => {};
  const on = (ev: Event) => fn((ev as CustomEvent<DataEvent>).detail);
  target.addEventListener(DATA_EVENT, on);
  return () => target.removeEventListener(DATA_EVENT, on);
}

// ── 화면 쪽: 묶어서 다시 읽기 ─────────────────────────────

export interface LiveOptions {
  /** 받을 이벤트 */
  types: readonly DataType[];
  /** 더 좁히기(예: 가계부는 records.changed 의 app 이 ledger 일 때만) */
  match?: (e: DataEvent) => boolean;
  /** 다시 읽기 — Promise 를 돌려주면 끝날 때까지 다음 읽기를 미룬다 */
  run: () => unknown;
  /** 바쁘면(누르는 중·고치는 중) 읽지 않고 WAIT 뒤 다시 본다 */
  busy?: () => boolean;
  wait?: number;
  target?: EventTarget | null;
  /** 숨겨졌다 돌아오면 한 번 읽기(오늘·계획). visible 은 지금 보이나 */
  visibility?: { target: EventTarget; visible: () => boolean } | null;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

export interface LiveRefresh {
  /** 이벤트 없이 묶음 읽기 하나를 건다 */
  kick(): void;
  stop(): void;
}

export function liveRefresh(o: LiveOptions): LiveRefresh {
  const wait = o.wait ?? REFRESH_WAIT;
  const set = o.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clear = o.clearTimer ?? ((t: unknown) => clearTimeout(t as Parameters<typeof clearTimeout>[0]));
  let timer: unknown;
  let running = false;
  /** 읽는 중에 새 이벤트가 왔다 — 끝나면 한 번 더 */
  let again = false;
  let stopped = false;

  const schedule = () => {
    if (stopped || timer !== undefined) return;
    timer = set(fire, wait);
  };
  function fire() {
    timer = undefined;
    if (stopped) return;
    if (running) {
      again = true;
      return;
    }
    if (o.busy?.()) return schedule();
    running = true;
    let p: unknown;
    try {
      p = o.run();
    } catch {
      p = undefined;
    }
    Promise.resolve(p)
      .catch(() => {})
      .finally(() => {
        running = false;
        if (again) {
          again = false;
          schedule();
        }
      });
  }
  const kick = () => {
    if (running) again = true;
    else schedule();
  };

  const offData = onData((e) => {
    if (!o.types.includes(e.type)) return;
    if (o.match && !o.match(e)) return;
    kick();
  }, o.target === undefined ? defaultTarget() : o.target);

  const vis = o.visibility === undefined ? defaultVisibility() : o.visibility;
  let hidden = false;
  const onVis = () => {
    if (!vis) return;
    if (!vis.visible()) {
      hidden = true;
      return;
    }
    if (!hidden) return;
    hidden = false;
    kick();
  };
  vis?.target.addEventListener("visibilitychange", onVis);

  return {
    kick,
    stop() {
      stopped = true;
      offData();
      vis?.target.removeEventListener("visibilitychange", onVis);
      if (timer !== undefined) clear(timer);
      timer = undefined;
    },
  };
}

const defaultVisibility = (): LiveOptions["visibility"] => (typeof document === "undefined" ? null : { target: document, visible: () => document.visibilityState === "visible" });

/**
 * 훅: 화면이 열려 있는 동안 liveRefresh 를 붙인다. run·match·busy 는 ref 로(그릴 때마다 새 함수여도 다시 붙이지 않는다 — NOTES 함정 TabScreen).
 * types 가 바뀌거나 key(예: 보는 앱)가 바뀔 때만 다시 붙인다.
 */
export function useLiveRefresh(types: readonly DataType[], run: () => unknown, o: { match?: (e: DataEvent) => boolean; busy?: () => boolean; onVisible?: boolean; key?: string } = {}): void {
  const runRef = useRef(run);
  runRef.current = run;
  const matchRef = useRef(o.match);
  matchRef.current = o.match;
  const busyRef = useRef(o.busy);
  busyRef.current = o.busy;
  const typesKey = types.join(",");
  const onVisible = !!o.onVisible;
  useEffect(() => {
    const r = liveRefresh({
      types: typesKey.split(",") as DataType[],
      match: (e) => matchRef.current?.(e) ?? true,
      busy: () => busyRef.current?.() ?? false,
      run: () => runRef.current(),
      ...(onVisible ? {} : { visibility: null }),
    });
    return () => r.stop();
  }, [typesKey, onVisible, o.key]);
}

// ── 화면마다 받는 것(open-items G3-2) ─────────────────────────────

/** 오늘 탭: 할 일·목표 진척·기록 빈 곳·후보 수·「오토야」 결과 */
export const TODAY_LIVE: readonly DataType[] = ["todos.changed", "plan.changed", "records.changed", "candidates.changed", "command.run"];
/** 계획 탭: 목표·진척(기록·할 일이 진척을 바꾼다) */
export const PLAN_LIVE: readonly DataType[] = ["plan.changed", "records.changed", "todos.changed"];
/** 기록 앱 화면 */
export const RECORDS_LIVE: readonly DataType[] = ["records.changed", "records.line"];

/** 기록 앱 화면이 이 이벤트로 다시 읽을까 — records.changed 는 그 앱일 때만, records.line 은 그 앱에 넣었거나 되돌렸을 때 */
export function recordsEventFor(app: string, e: DataEvent): boolean {
  if (e.type === "records.changed") return e.data.app === app;
  if (e.type === "records.line") {
    if (e.data.status === "undone") return true;
    const made = Array.isArray(e.data.made) ? (e.data.made as { app?: unknown }[]) : [];
    return made.some((m) => m && m.app === app);
  }
  return false;
}
