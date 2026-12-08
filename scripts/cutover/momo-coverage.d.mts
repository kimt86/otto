// momo-coverage.mjs 의 타입(시험이 TS 에서 부를 때). 본체는 .mjs — node 로 바로 돈다.
export interface NotMovedPattern {
  pattern: string;
  reason: string;
  re: RegExp;
}
export interface CoverageReport {
  total: number;
  moved: { momo: string; otto: string; how: "path" | "name" }[];
  notMoved: { momo: string; pattern: string }[];
  missing: string[];
  unusedPatterns: string[];
}
export const SOURCE_DIRS: string[];
export const SOURCE_EXT: RegExp;
export const SKIP_DIRS: Set<string>;
export const RENAMES: [string, string][];
export function candidates(file: string): string[];
export function listSources(root: string): string[];
export function globToRegExp(glob: string): RegExp;
export function readNotMoved(markdown: string): NotMovedPattern[];
export function coverage(o: { momoFiles: string[]; ottoFiles: string[]; notMoved: NotMovedPattern[] }): CoverageReport;
export function parseArgs(argv: string[]): { momo: string; otto: string; verbose: boolean; json: boolean };
export function main(argv: string[], deps?: { log?: (line: string) => void }): CoverageReport;
