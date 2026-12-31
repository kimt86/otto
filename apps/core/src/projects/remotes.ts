// 저장소 폴더(기기, 경로) → git 원격 주소. 기기가 달라도 같은 저장소를 한 프로젝트로 묶는 데 쓴다(service.ts joinRemote·adoptRemote).
// - relay 가 세션 소식에 실어 준 값을 kv(projects.remotes)에 남긴다 — 세션이 지워지거나 그 기기가 꺼져 있어도 견줄 수 있게.
// - 이 맥의 폴더는 모르면 core 가 .git/config 를 읽는다(읽기만) — 요즘 세션을 안 띄운 프로젝트도 다른 기기에서 처음 열 때 이어지게.
//   다른 기기의 경로는 절대 여기서 읽지 않는다(경로가 같아도 다른 폴더다).
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { remoteFromGitConfig } from "@otto/shared/git-remote";

export const REMOTES_KEY = "projects.remotes";
const MAX = 1000;
const LOCAL_TTL_MS = 10 * 60_000;

export interface RemotesDeps {
  getKv: (k: string) => string | null | undefined;
  setKv: (k: string, v: string) => void;
  now: () => number;
  /** 이 폴더가 이 맥의 것인가(모르면 false — 읽지 않는다) */
  isLocal?: ((host: string) => boolean) | undefined;
  readLocal?: ((dir: string) => string | null) | undefined;
}

/**
 * 이 맥 저장소 폴더의 원격 주소(.git/config 만). 프로젝트 줄은 본 저장소의 맨 위 폴더라 .git 이 폴더인 것만 본다.
 * macOS 가 허락을 묻는 자리(문서·데스크탑·다운로드·라이브러리·외장 디스크)는 읽지 않는다 — 화면에 창이 뜨지 않게.
 */
export function readLocalRemote(dir: string): string | null {
  if (!readable(dir)) return null;
  try {
    return remoteFromGitConfig(readFileSync(path.join(dir, ".git", "config"), "utf8"));
  } catch {
    return null;
  }
}

const readable = (dir: string) => path.isAbsolute(dir) && !/^\/Users\/[^/]+\/(Documents|Desktop|Downloads|Library)(\/|$)/.test(dir) && !dir.startsWith("/Volumes/");

/** 이 맥의 폴더가 저장소의 맨 위인가(.git 이 있는지만). 읽지 않는 자리면 undefined */
export const localIsRepo = (dir: string): boolean | undefined => (readable(dir) ? existsSync(path.join(dir, ".git")) : undefined);

type Entry = { remote: string | null; at: number };
const keyOf = (host: string, dir: string) => `${host}\n${dir}`;

export class RepoRemotes {
  private readonly d: RemotesDeps;
  private known: Map<string, Entry> | null = null;
  private readonly local = new Map<string, Entry>();

  constructor(d: RemotesDeps) {
    this.d = d;
  }

  private map(): Map<string, Entry> {
    if (this.known) return this.known;
    const out = new Map<string, Entry>();
    try {
      const o = JSON.parse(this.d.getKv(REMOTES_KEY) || "{}") as Record<string, [string | null, number]>;
      for (const [k, [remote, at]] of Object.entries(o)) out.set(k, { remote, at });
    } catch {
      // 못 읽으면 빈 것 — relay 가 다시 알려 준다
    }
    return (this.known = out);
  }

  /** relay 가 알려 준 값. 더 새 소식의 값이 이미 있으면(끝난 세션에 남은 옛 주소) 바꾸지 않는다 */
  learn(host: string, dir: string, remote: string | null, at: number): void {
    const m = this.map();
    const k = keyOf(host, dir);
    const had = m.get(k);
    if (had && (had.remote === remote || had.at >= at)) return;
    m.delete(k);
    m.set(k, { remote, at });
    while (m.size > MAX) m.delete(m.keys().next().value!);
    this.d.setKv(REMOTES_KEY, JSON.stringify(Object.fromEntries([...m].map(([x, e]) => [x, [e.remote, e.at]]))));
  }

  /** 원격 주소. 없으면 null, 모르면 undefined */
  get(host: string, dir: string): string | null | undefined {
    const k = keyOf(host, dir);
    const had = this.map().get(k);
    if (had) return had.remote;
    const now = this.d.now();
    const memo = this.local.get(k);
    if (memo && now - memo.at < LOCAL_TTL_MS) return memo.remote;
    if (!this.d.isLocal?.(host)) return undefined;
    const remote = (this.d.readLocal ?? readLocalRemote)(dir);
    this.local.set(k, { remote, at: now });
    return remote;
  }
}
