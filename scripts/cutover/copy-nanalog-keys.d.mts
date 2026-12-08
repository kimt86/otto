// copy-nanalog-keys.mjs 의 타입(시험이 TS 에서 부를 때). 본체는 .mjs — node 로 바로 돈다.
export interface KeyReader {
  get(name: string): Promise<string | undefined>;
}
export interface KeyStore extends KeyReader {
  set(name: string, value: string): Promise<void>;
}
export type CopyResult = "copied" | "kept" | "missing";
export const MOMO_NAMES: { client: string; grant: string };
export function copyNanalogKeys(from: KeyReader, to: KeyStore, opts?: { force?: boolean }): Promise<{ client: CopyResult; grant: CopyResult }>;
export const momoKeychainReader: KeyReader;
