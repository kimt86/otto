// 잇달아 죽는지 센다. 한 번 뜬 지킴이가 STEADY_MS 를 못 넘기고 죽기를 3번 잇달아 하면 더 띄우지 않는다
// (같은 세션을 끝없이 되살리다 죽는 고리를 끊는다). `keeper ensure --retry` 가 푼다.
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { runDir, writeAtomic } from "./paths.ts";

const STEADY_MS = 60_000;
export const MAX_CRASHES = 3;

interface State {
  gen: string;
  boot: string;
  /** 제대로 끝나거나 STEADY_MS 를 넘긴 적 없이 뜬 때들 */
  at: number[];
  halted: boolean;
}

const fileOf = (dir: string): string => path.join(runDir(dir), "starts.json");

export function readStarts(dir: string): State | null {
  try {
    return JSON.parse(readFileSync(fileOf(dir), "utf8")) as State;
  } catch {
    return null;
  }
}
export const clearStarts = (dir: string): void => rmSync(fileOf(dir), { force: true });

export class Starts {
  private readonly dir: string;
  private readonly gen: string;
  private readonly boot: string;
  private timer: NodeJS.Timeout | null = null;
  constructor(dir: string, gen: string, boot: string) {
    this.dir = dir;
    this.gen = gen;
    this.boot = boot;
  }

  /** 떠도 되면 true. 다른 판이거나 다시 켠 뒤면 처음부터 센다 */
  begin(): boolean {
    const s = readStarts(this.dir);
    const same = s && s.gen === this.gen && s.boot === this.boot;
    if (same && (s.halted || s.at.length >= MAX_CRASHES)) {
      writeAtomic(fileOf(this.dir), JSON.stringify({ ...s, halted: true }));
      return false;
    }
    writeAtomic(fileOf(this.dir), JSON.stringify({ gen: this.gen, boot: this.boot, at: [...(same ? s.at : []), Date.now()], halted: false } satisfies State));
    this.timer = setTimeout(() => this.end(), STEADY_MS);
    this.timer.unref();
    return true;
  }

  end(): void {
    if (this.timer) clearTimeout(this.timer);
    clearStarts(this.dir);
  }
}
