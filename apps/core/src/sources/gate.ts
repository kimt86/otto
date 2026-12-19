// 구독 계정 길 뒤 작업의 문(O-72) — 자료 맥락 줄(context.ts)과 주제 쪽 밤 일(pages/night.ts)이 같이 쓴다.
// i18n-ignore-file — 로그만
//   - 조용한 시각(기본 01~06시, 주인 시간대)에만 연다.
//   - 하나의 OTTO 대화가 답하는 중이면 닫는다.
//   - 한 번에 하나씩: call() 은 앞 부르기가 끝날 때까지 기다린다(두 일이 동시에 부르지 않게).
//   - 한도 글이 오면 풀리는 시각(limitResetAt)까지 닫는다 — 두 일 모두 쉰다.
import { localHm } from "@otto/shared/tz";
import { isLimitError, limitResetAt } from "../agent/ask.ts";

export interface QuietGateOptions {
  hours?: [number, number];
  busy?: () => boolean;
  now?: () => number;
  log?: (m: string) => void;
}

export class QuietGate {
  private readonly o: QuietGateOptions;
  pausedUntil = 0;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(o: QuietGateOptions = {}) {
    this.o = o;
  }

  private now(): number {
    return (this.o.now ?? Date.now)();
  }

  inHours(ms = this.now()): boolean {
    const [a, b] = this.o.hours ?? [1, 6];
    const h = Number(localHm(ms).slice(0, 2));
    return a <= b ? h >= a && h < b : h >= a || h < b;
  }

  /** 지금 불러도 되나(시각 · 한도 쉼 · 대화 답하는 중) */
  open(o: { anyHour?: boolean } = {}): boolean {
    const t = this.now();
    return t >= this.pausedUntil && (o.anyHour || this.inHours(t)) && !this.o.busy?.();
  }

  busy(): boolean {
    return !!this.o.busy?.();
  }

  /** 한 번 부르기(차례로). 한도면 쉼을 걸고 다시 던진다 */
  call<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.chain.then(fn, fn);
    this.chain = run.catch(() => {});
    return run.catch((e: unknown) => {
      if (isLimitError(e)) {
        this.pausedUntil = limitResetAt(e.text, this.now());
        this.o.log?.(`[gate] 구독 한도 — ${new Date(this.pausedUntil).toISOString()} 까지 쉼`);
      }
      throw e;
    });
  }
}
