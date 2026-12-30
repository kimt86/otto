// 잇달아 죽는지 센다. 한 번 뜬 지킴이가 STEADY_MS 를 못 넘기고 죽기를 3번 잇달아 하면 더 띄우지 않는다
// (같은 세션을 끝없이 되살리다 죽는 고리를 끊는다). `keeper ensure --retry` 가 풀고, 10분이 지나면 저절로 풀린다.
import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { runDir, writeAtomic } from "./paths.ts";

const STEADY_MS = 60_000;
export const MAX_CRASHES = 3;
const HALT_MS = 10 * 60_000;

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
/** 멈춘 지 오래됐나. 시계가 뒤로 갔을 수 있어 앞뒤로 잰다 */
export const haltOver = (s: Pick<State, "at">, now = Date.now()): boolean => Math.abs(now - (s.at.at(-1) ?? 0)) > HALT_MS;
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
    const go = !same || haltOver(s);
    if (!go && (s.halted || s.at.length >= MAX_CRASHES)) {
      this.write({ ...s, halted: true });
      return false;
    }
    this.write({ gen: this.gen, boot: this.boot, at: [...(go ? [] : s.at), Date.now()], halted: false });
    this.timer = setTimeout(() => this.end(), STEADY_MS);
    this.timer.unref();
    return true;
  }

  private write(s: State): void {
    try {
      writeAtomic(fileOf(this.dir), JSON.stringify(s));
    } catch {
      // 디스크가 가득해도 뜬다. 세지 못할 뿐이다
    }
  }

  end(): void {
    if (this.timer) clearTimeout(this.timer);
    clearStarts(this.dir);
  }
}
