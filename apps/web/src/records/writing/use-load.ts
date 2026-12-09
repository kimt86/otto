// 대표 자리(Head)가 제 자료를 읽는 작은 훅(D2-5). 렌즈가 고치면(LENS_CHANGED) 다시 읽는다.
import { useCallback, useEffect, useRef, useState } from "react";
import { LENS_CHANGED } from "./lens-kit.ts";

export interface Loaded<T> {
  data: T | null;
  error: unknown;
  reload: () => void;
}

export function useLoad<T>(run: () => Promise<T>, deps: readonly unknown[]): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tick, setTick] = useState(0);
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    let alive = true;
    runRef.current().then(
      (d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      },
      (e: unknown) => alive && setError(e),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.addEventListener(LENS_CHANGED, reload);
    return () => window.removeEventListener(LENS_CHANGED, reload);
  }, [reload]);
  return { data, error, reload };
}
