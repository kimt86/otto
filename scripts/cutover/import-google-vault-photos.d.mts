// import-google-vault-photos.mjs 의 타입(시험이 TS 에서 부를 때). 본체는 .mjs — node 로 바로 돈다.
import type { SecretGetter } from "../../apps/core/src/vault/service.ts";
import type { GoogleGetter } from "./google-records/source.ts";
import type { VaultPhotoReport, VpPart } from "./google-records/vault-photos.ts";

export interface Args {
  apply: boolean;
  db: string | null;
  dataDir: string | null;
  only: VpPart[];
}
export function parseArgs(argv: string[]): Args;
export function defaultDataDir(env?: Record<string, string | undefined>): string;
export function diskFree(dir: string): number;
export const realDeps: { api(): Promise<GoogleGetter>; secrets(): Promise<SecretGetter> };
export function main(
  argv: string[],
  deps?: {
    api?: () => Promise<GoogleGetter> | GoogleGetter;
    secrets?: () => Promise<SecretGetter> | SecretGetter;
    freeBytes?: (dir: string) => number;
    reserveBytes?: number;
    log?: (line: string) => void;
  },
): Promise<VaultPhotoReport>;
