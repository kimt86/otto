// import-google-leftovers.mjs 의 타입(시험이 TS 에서 부를 때)
import type { Block } from "./nanalog-read/doc/blocks.ts";
import type { GoogleGetter } from "./google-records/source.ts";
export function linkedIds(bodies: string[]): string[];
export function swapLinks(body: string, names: Record<string, { file: string }>): string;
export function sheetToApp(values: unknown[][], icon: string): { spec: { cols: { key: string; header: string; kind: string }[]; date?: string }; rows: { ext: string; data: Record<string, unknown> }[] };
export function weightNoteWithTables(note: string, blocks: Block[]): string | null;
export function main(
  argv: string[],
  deps?: { api?: () => GoogleGetter; log?: (s: string) => void },
): Promise<{ files: number; got: number; failed: string[]; bodies: number; links: number; apps: { name: string; sheet: number; otto: number; created: number; diff: number }[] }>;
