// 시험용: 손으로 돌리는 타이머(liveRefresh·EventsConnection 의 setTimer/clearTimer 자리에 넣는다)
/** 손으로 돌리는 타이머 */
export function manualTimers() {
  let n = 0;
  const q = new Map<number, { fn: () => void; ms: number }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      q.set(++n, { fn, ms });
      return n;
    },
    clearTimer: (t: unknown) => void q.delete(t as number),
    pending: () => q.size,
    waits: () => [...q.values()].map((x) => x.ms),
    /** 걸린 타이머를 모두 부른다(부르는 사이 새로 걸린 것은 다음 차례) */
    flush() {
      const now = [...q.entries()];
      q.clear();
      for (const [, t] of now) t.fn();
    },
  };
}
