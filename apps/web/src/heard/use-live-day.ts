// LIVE 하루 읽기(O-92): 열 때 · 새로 들어왔다는 알림(HEARD_EVENT)·세션 상태가 바뀔 때(모아서 한 번) · 보이는 동안 1분마다(공유처럼 따로 알림이 없는 것).
import { useCallback, useEffect, useRef, useState } from "react";
import { liveApi, type LiveDay } from "./live-api.ts";

/** heard.tsx HEARD_EVENT 와 같은 이름(서로 부르는 고리를 만들지 않으려고 여기 적는다) */
const EVENT = "otto:heard";
export const LIVE_GATHER_MS = 2_000;
export const LIVE_POLL_MS = 60_000;

export function useLiveDay(date: string | null, tick: string, onError: (e: unknown) => void): { data: LiveDay | null; failed: boolean; reload: () => void } {
  const [data, setData] = useState<LiveDay | null>(null);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useCallback(
    (quiet = false) => {
      const n = ++turn.current;
      return liveApi
        .day(date)
        .then((d) => {
          if (n !== turn.current) return;
          setData(d);
          setFailed(false);
        })
        .catch((e: unknown) => {
          if (n !== turn.current) return;
          setFailed(true);
          // 뒤에서 다시 읽다 실패한 것은 알리지 않는다 — 보던 것이 그대로 있다
          if (!quiet) onError(e);
        });
    },
    [date, onError],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const first = useRef(true);
  useEffect(() => {
    const soon = () => {
      if (timer.current) return;
      timer.current = setTimeout(() => {
        timer.current = null;
        if (document.visibilityState === "visible") void load(true);
      }, LIVE_GATHER_MS);
    };
    if (!first.current) soon();
    first.current = false;
    const on = (e: Event) => {
      // 자막(pane)은 몇 초마다 온다 — 하루 목록은 바뀌지 않는다
      if ((e as CustomEvent<string>).detail !== "pane") soon();
    };
    const poll = setInterval(soon, LIVE_POLL_MS);
    window.addEventListener(EVENT, on);
    document.addEventListener("visibilitychange", soon);
    return () => {
      window.removeEventListener(EVENT, on);
      document.removeEventListener("visibilitychange", soon);
      clearInterval(poll);
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    };
  }, [load, tick]);
  return { data, failed, reload: () => void load() };
}
