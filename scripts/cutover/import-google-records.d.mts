// import-google-records.mjs 의 타입(시험이 TS 에서 부를 때). 본체는 .mjs — node 로 바로 돈다.
import type { GoogleGetter } from "./google-records/source.ts";
import type { ImportApp, ImportReport } from "./google-records/run.ts";

export interface Args {
  apply: boolean;
  db: string | null;
  only: ImportApp[];
}
export function parseArgs(argv: string[]): Args;
export function defaultDbPath(env?: Record<string, string | undefined>): string;
export const realDeps: { api(): Promise<GoogleGetter> };
export function main(argv: string[], deps?: { api?: () => Promise<GoogleGetter> | GoogleGetter; log?: (line: string) => void }): Promise<ImportReport>;
/** 나날로그 전용 Keychain 이름(OTTO 본 연결 otto-google-oauth-* 와 다름) */
export const NANALOG_SECRET_NAMES: { client: string; grant: string };
export const NANALOG_SCOPES: string[];
