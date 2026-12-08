// 받아 둔 값 먼저 주는 캐시 한 칸(모모 core/src/today.ts Slot 을 그대로 옮김 — 모모 NOTES 36행).
// 2026-11-21 모모 「PWA 로딩이 한 번씩 느리다」: 앱을 5분 넘게 쉬었다 열면 /api/today 가 Google 을 기다려 2초 넘은 것 67번(중간값 3.0초).
//   → ttl 이 지났어도 받아 둔 값(실패 아님)이 있으면 그 값을 바로 주고 뒤에서 새로 받는다.
//   받아 둔 값이 없거나 실패였으면 timeoutMs 까지만 기다리고, 늦으면 null + 까닭을 주고 뒤에서 마저 받아 둔다.
//   같이 들어온 요청은 한 번만 부른다. 실패는 retryMs 뒤 다시.

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export interface SlotOptions {
  ttlMs: number;
  retryMs: number;
  timeoutMs: number;
  now: () => number;
  /** 늦을 때 까닭 글 */
  slow: string;
}

export class Slot<T> {
  private value: T | null = null;
  private error: string | null = null;
  private at = -Infinity;
  private inflight: Promise<void> | null = null;
  private readonly o: SlotOptions;
  private readonly load: () => Promise<T>;

  constructor(o: SlotOptions, load: () => Promise<T>) {
    this.o = o;
    this.load = load;
  }

  async get(): Promise<{ value: T | null; error: string | null }> {
    const age = this.o.now() - this.at;
    if (age < (this.error ? this.o.retryMs : this.o.ttlMs)) return { value: this.value, error: this.error };
    const stale = this.value !== null && this.error === null ? this.value : null;
    this.inflight ??= Promise.resolve()
      .then(() => this.load())
      .then(
        (v) => {
          this.value = v;
          this.error = null;
        },
        (e: unknown) => {
          this.value = null;
          this.error = message(e);
        },
      )
      .finally(() => {
        this.at = this.o.now();
        this.inflight = null;
      });
    if (stale !== null) return { value: stale, error: null };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = await Promise.race([
      this.inflight.then(() => false),
      new Promise<true>((r) => {
        timer = setTimeout(() => r(true), this.o.timeoutMs);
      }),
    ]);
    clearTimeout(timer);
    if (late) return { value: this.value, error: this.value === null ? this.o.slow : null };
    return { value: this.value, error: this.error };
  }

  /** 다음 get 이 새로 받게(받아 둔 값은 그대로 — 그 사이엔 그 값을 먼저 준다) */
  expire(): void {
    this.at = -Infinity;
  }
}
