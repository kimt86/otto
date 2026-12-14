// 지우기 대기열(U37a) — 모모 apps/web/src/nanalog/lib/ui/undoDelete.ts(나날로그 447127a 복사본)를 옮겼다. 나날로그 lib 은 앱에 옮기지 않으므로(§2.1)
// 화면이 쓰는 이 순수 셈만 기록 공간에 둔다. 셈은 그대로, 바꾼 것은 주석의 「시트」 → 기록(OTTO DB)뿐.
// 지우기 대기열(순수 — 화면도 서버도 모른다). 지운 기록은 바로 지우지 않고 몇 초 숨겨 두었다가(되돌리기 기간) 그때 DB 에서 지운다(DELETE /api/records/:app/:id).
// 되돌리면 숨김만 풀린다 — DB 는 건드린 적이 없으니 그대로다. 다른 것을 또 지우거나 화면을 떠나면 기다리던 것을 바로 지운다.
// 지우기는 하나씩 차례로, 끝나면 성공·실패 모두 목록을 다시 읽고서 숨김을 푼다(목록 = DB).
import { language } from "../i18n.ts";

export interface Batch<T> {
  id: number;
  items: T[];
  keys: string[];
  /** 되돌리기가 끝나는 때(ms). */
  until: number;
}

export interface Timer {
  set: (f: () => void, ms: number) => unknown;
  clear: (h: unknown) => void;
  now: () => number;
}

export interface QueueOptions<T> {
  delayMs: number;
  keyOf: (t: T) => string;
  /** 진짜로 지운다. 실패면 던진다. 글자를 돌려주면 알릴 말(일부만 됐을 때 등). */
  commit: (items: T[]) => Promise<string | void>;
  /** 지운 뒤(성공·실패 모두) 목록을 다시 읽는다. */
  reload: () => Promise<void>;
  onChange: () => void;
  onError: (e: unknown) => void;
  onNote?: (s: string) => void;
  timer?: Timer;
}

const realTimer: Timer = {
  set: (f, ms) => setTimeout(f, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  now: () => Date.now(),
};

export class DeleteQueue<T> {
  /** 되돌릴 수 있는 묶음(알림에 보이는 것) — 늘 하나뿐이다. */
  pending: Batch<T> | null = null;
  private hidden = new Set<string>();
  private handle: unknown = null;
  private seq = 0;
  private chain: Promise<void> = Promise.resolve();
  private running = 0;
  private o: QueueOptions<T>;
  private t: Timer;

  constructor(o: QueueOptions<T>) {
    this.o = o;
    this.t = o.timer ?? realTimer;
  }

  /** 옵션을 바꾼다(화면이 다시 그려질 때마다 새 함수가 온다). */
  set(o: QueueOptions<T>) {
    this.o = o;
  }

  isHidden = (key: string) => this.hidden.has(key);
  get busy() {
    return this.running > 0;
  }

  /** 숨기고 되돌리기 시간을 잰다. 이미 숨긴(지우는 중인) 것은 다시 넣지 않는다 — 같은 줄을 두 번 지우지 않게. 넣은 수를 돌려준다. */
  remove(items: T[]): number {
    const seen = new Set<string>();
    const fresh = items.filter((it) => {
      const k = this.o.keyOf(it);
      if (!k || this.hidden.has(k) || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (!fresh.length) return 0;
    this.flush();
    const b: Batch<T> = { id: ++this.seq, items: fresh, keys: [...seen], until: this.t.now() + this.o.delayMs };
    b.keys.forEach((k) => this.hidden.add(k));
    this.pending = b;
    this.handle = this.t.set(() => this.flush(), this.o.delayMs);
    this.o.onChange();
    return fresh.length;
  }

  /** 되돌리기 — 기다리던 묶음의 숨김만 푼다(DB 엔 아무것도 쓰지 않았다). */
  undo(): boolean {
    const b = this.pending;
    if (!b) return false;
    this.t.clear(this.handle);
    this.pending = null;
    b.keys.forEach((k) => this.hidden.delete(k));
    this.o.onChange();
    return true;
  }

  /** 기다리지 않고 지금 지운다(다음 지우기·화면 떠남·앱 내려감). 끝나면 풀리는 약속. */
  flush(): Promise<void> {
    const b = this.pending;
    if (!b) return this.chain;
    this.t.clear(this.handle);
    this.pending = null;
    this.running++;
    this.o.onChange();
    this.chain = this.chain.then(() => this.commit(b));
    return this.chain;
  }

  private async commit(b: Batch<T>) {
    try {
      const note = await this.o.commit(b.items);
      if (note) this.o.onNote?.(note);
    } catch (e) {
      this.o.onError(e);
    }
    try {
      await this.o.reload();
    } catch (e) {
      this.o.onError(e);
    }
    b.keys.forEach((k) => this.hidden.delete(k));
    this.running--;
    this.o.onChange();
  }
}

/** 받침이 있으면 a(을), 없으면 b(를). 숫자·영문은 읽는 소리로 보지 않고 b. 영어판에는 조사가 없어 빈 글 */
// i18n-ignore — 한국어 조사 셈(영어는 빈 글)
export const josa = (word: string, a = '을', b = '를') => {
  if (language() === "en") return "";
  const c = word.trim().slice(-1).charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 ? a : b;
};

/** "메모 3개를 지웠어요"(한국어 단위·조사 셈 — 쓰는 곳은 시험뿐) */
// i18n-ignore — 한국어 단위·조사
export const deletedText = (noun: string, n: number, unit = '개') => `${noun} ${n}${unit}${josa(unit)} 지웠어요`; // i18n-ignore
