// dry-run.mjs 의 타입(시험이 TS 에서 부를 때). 본체는 .mjs — node 로 바로 돈다.
import type { DryRunReport } from "./dry-run/run.ts";

export interface Args {
  momoDb: string | null;
  momoData: string | null;
  ports: [number, number, number] | null;
  keep: boolean;
  tmpRoot: string | null;
}
export function parseArgs(argv: string[]): Args;
export function main(argv: string[], deps?: { log?: (line: string) => void; startTimeoutMs?: number }): Promise<DryRunReport>;
