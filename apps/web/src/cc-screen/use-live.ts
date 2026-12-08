// 세션 화면 진행 상태 읽기 주기(1차 A+C, 원문 3.4절): 작업 중 1.5초, 아니면 5초, 409·404 면 20초 뒤, 그 밖의 실패는 5→10→20→30초.
// 화면을 떠나면(이 훅이 내려가면) 멈추고, 브라우저 탭이 숨으면(visibilitychange) 멈췄다가 보이면 바로 다시 묻는다.
// 끝난 세션·herdr 밖·relay 끊김(sendBlock)이면 아예 부르지 않는다. 세션 상태가 바뀌면(stateAt) 기다리지 않고 바로 묻는다.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, AuthError, ConflictError, NotFoundError, type LiveState } from "../api.ts";
import { DONE_LINE_MS, nextDelay, shouldShowDone, STOP_HIDE_MS, type LiveStatus } from "./live.ts";

export interface LiveData {
  status: LiveStatus;
  /** 지금 보일 완료 줄(작업이 끝난 뒤 6초) */
  done: NonNullable<LiveState["done"]> | null;
  /** 사용자가 중지를 누른 시각(ms) — 띠·완료 줄을 숨긴다 */
  stoppedAt: number | null;
  /** 중지를 보냈다(Esc) */
  markStopped: () => void;
  /** 지금 다시 묻기(보낸 직후 등) */
  refresh: () => void;
}

export function useLive(
  host: string,
  sessionId: string,
  o: { enabled: boolean; offReason: string; working: boolean; stateAt: string | undefined },
  onError: (e: unknown) => void,
): LiveData {
  const [status, setStatus] = useState<LiveStatus>(o.enabled ? { kind: "loading" } : { kind: "off", reason: o.offReason });
  const [done, setDone] = useState<NonNullable<LiveState["done"]> | null>(null);
  const [stoppedAt, setStoppedAt] = useState<number | null>(null);
  const [kick, setKick] = useState(0);
  // onError 가 그릴 때마다 새 함수여도 주기가 다시 시작되지 않게 ref 로
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const workingRef = useRef(o.working);
  workingRef.current = o.working;
  const stoppedRef = useRef<number | null>(null);
  stoppedRef.current = stoppedAt;
  const prevBusy = useRef(false);
  // 중지 뒤 화면이 쉬는 것을 봤나
  const stopSawIdle = useRef(false);
  const fails = useRef(0);
  const doneTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // 다른 세션으로 옮기면 처음부터
  useEffect(() => {
    prevBusy.current = false;
    stopSawIdle.current = false;
    fails.current = 0;
    setDone(null);
    setStoppedAt(null);
    setStatus({ kind: "loading" });
  }, [host, sessionId]);

  useEffect(() => {
    if (!o.enabled) {
      setStatus({ kind: "off", reason: o.offReason });
      return;
    }
    let alive = true;
    let inflight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const schedule = (ms: number) => {
      clearTimeout(timer);
      if (alive && !document.hidden) timer = setTimeout(() => void tick(), ms);
    };
    const tick = async () => {
      if (!alive || inflight || document.hidden) return;
      inflight = true;
      let next: LiveStatus;
      try {
        const live = await api.ccLive(host, sessionId);
        fails.current = 0;
        next = { kind: "ok", live, at: Date.now() };
        if (alive) {
          const stopped = stoppedRef.current !== null && Date.now() - stoppedRef.current < STOP_HIDE_MS;
          if (shouldShowDone(prevBusy.current, live, stopped)) {
            setDone(live.done);
            clearTimeout(doneTimer.current);
            doneTimer.current = setTimeout(() => setDone(null), DONE_LINE_MS);
          }
          if (live.busy) setDone(null);
          // 중지 뒤 화면이 쉬는 것을 본 다음 다시 작업 중이 되면 중지 표시를 거둔다(다음 작업은 다시 띠가 보이게).
          // 쉬는 것을 보자마자 거두면, 세션 상태가 아직 「작업 중」인 동안 대신 보이는 띠(noline)가 중지 직후 다시 뜬다.
          if (stoppedRef.current !== null) {
            if (!live.busy) stopSawIdle.current = true;
            else if (stopSawIdle.current) {
              stopSawIdle.current = false;
              setStoppedAt(null);
            }
          }
          prevBusy.current = live.busy;
        }
      } catch (e) {
        if (e instanceof AuthError) {
          inflight = false;
          if (alive) onErrorRef.current(e);
          return;
        }
        const reason = e instanceof Error ? e.message : String(e);
        if (e instanceof ConflictError) next = { kind: "unavailable", why: "old", reason, fails: 0 };
        else if (e instanceof NotFoundError) next = { kind: "unavailable", why: "missing", reason, fails: 0 };
        else next = { kind: "unavailable", why: "error", reason, fails: ++fails.current };
        // 못 읽는 동안에는 띠 전환(완료 줄)을 따지지 않는다
        prevBusy.current = false;
      }
      inflight = false;
      if (!alive) return;
      setStatus(next);
      schedule(nextDelay(next, workingRef.current));
    };
    const onVisible = () => {
      if (document.hidden) clearTimeout(timer);
      else void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [host, sessionId, o.enabled, o.offReason, o.stateAt, kick]);

  useEffect(() => () => clearTimeout(doneTimer.current), []);

  const markStopped = useCallback(() => {
    stopSawIdle.current = false;
    setStoppedAt(Date.now());
    setDone(null);
  }, []);
  const refresh = useCallback(() => setKick((n) => n + 1), []);
  return { status, done, stoppedAt, markStopped, refresh };
}
