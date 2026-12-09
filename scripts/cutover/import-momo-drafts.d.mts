// import-momo-drafts.mjs 의 타입(시험이 TS 에서 부를 때). 본체는 .mjs — node 로 바로 돈다.
import type { DraftsReport } from "./momo-drafts/run.ts";

export interface Args {
  apply: boolean;
  db: string | null;
}
export function parseArgs(argv: string[]): Args;
export function main(argv: string[], deps?: { log?: (line: string) => void }): Promise<DraftsReport>;
