// no-network.mjs 의 타입(dry-run/run.ts 가 TS 에서 부를 때). 본체는 .mjs — 자식 프로세스 preload 로도 node 가 바로 읽는다.
export interface NetEntry {
  kind: "fetch" | "tcp" | "ipc";
  target: string;
  at: string;
}
export function connectTarget(args: unknown[]): { host?: string; port?: number; path?: string };
export function isAllowed(host: string, port: number, allowPorts: Set<number>): boolean;
export function installNoNetwork(o: { allowPorts: Iterable<number>; record: (e: NetEntry) => void }): () => void;
