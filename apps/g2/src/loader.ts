// 껍데기(0.4.0~, 11-04 사용자 「추천대로 진행」): 켤 때 어느 판으로 돌지 고르고 돌린다. 화면·SDK 는 모른다(shell.ts 가 이어 줌) — 시험은 가짜로.
// research/2026-11-04-g2-껍데기/기준.md K1~K6.
//   후보: 서버 판(remote.json 이 저장한 판·안에 든 판보다 새것일 때 받음) → 저장한 판(한 번 정상으로 켜진 서버 판) → 안에 든 판(설치 파일).
//   - 서버를 기다리는 시간: remote.json META_MS, app.js CODE_MS. 페어링 전(토큰 없음)이면 묻지 않는다.
//   - 받은 코드·저장한 코드는 sha256 이 맞을 때만 쓴다(못 재면 바이트 수).
//   - 돌리기 전에 「시도 중」(trying)을 적고, 판이 시작 신호(started)를 주면 지운다 — 서버 판이면 그때 저장한다(저장 칸은 하나).
//     다음 켬에 trying 이 남아 있으면 그 판은 시작 못 하고 끝난 것 → 「나쁨」. 실행 오류(import throw)가 시작 전이면 같은 켬에서 다음 후보로.
//     시작 신호가 START_MS 안에 없으면 「나쁨」으로 적는다(이번 켬은 그대로 두고, 다음 켬에 앞 판).
//   - 「나쁨」 sha 는 다시 받지 않는다(BAD_MAX 개까지 기억). 고치려면 새 판(새 sha)을 올린다.

export interface Build {
  version: string;
  sha: string;
  dirty: boolean;
  builtAt: string;
}

/** 서버 판 설명(dist-remote/remote.json) */
export interface RemoteMeta extends Build {
  sha256: string;
  bytes: number;
}

export type Src = "remote" | "cache" | "bundled";

export const KEYS = { code: "momo.code", meta: "momo.code.meta", bad: "momo.code.bad", trying: "momo.code.trying" } as const;
export const META_MS = 3000;
export const CODE_MS = 8000;
export const START_MS = 10_000;
export const BAD_MAX = 5;

export interface LoaderDeps {
  get(key: string): Promise<string>;
  set(key: string, value: string): Promise<unknown>;
  /** 시간 넘기면 throw */
  fetchText(url: string, headers: Record<string, string>, timeoutMs: number): Promise<{ status: number; text: string; how?: string }>;
  /** 16진 소문자. 못 재면 null */
  sha256(text: string): Promise<string | null>;
  /** 받은 코드를 모듈로 돌린다(모듈 끝까지 기다림) */
  runCode(code: string): Promise<void>;
  /** 설치 파일 안의 판 */
  runBundled(): Promise<void>;
  setTimer(fn: () => void, ms: number): void;
  now(): number;
}

export interface BootResult {
  src: Src;
  build: Build;
  /** 서버를 기다린 시간(ms) */
  waitMs: number;
  /** 거쳐 간 것 — "remote:<sha> bad" 같은 짧은 줄 */
  notes: string[];
}

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;
const str = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");

export function parseBuild(v: unknown): Build | null {
  const b = v as Partial<Build> | null;
  if (!b || typeof b !== "object" || typeof b.version !== "string" || typeof b.sha !== "string" || !b.sha || typeof b.builtAt !== "string") return null;
  return { version: str(b.version, 20), sha: str(b.sha, 20), dirty: !!b.dirty, builtAt: str(b.builtAt, 40) };
}

export function parseRemote(text: string): RemoteMeta | null {
  try {
    const o = JSON.parse(text) as Partial<RemoteMeta>;
    const b = parseBuild(o);
    if (!b || typeof o.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(o.sha256) || typeof o.bytes !== "number") return null;
    return { ...b, sha256: o.sha256, bytes: o.bytes };
  } catch {
    return null;
  }
}

type Cand = { src: "remote" | "cache"; meta: RemoteMeta; code: string };

export class ShellLoader {
  private readonly d: LoaderDeps;
  private readonly base: string;
  private readonly bundled: Build;
  private bad: string[] = [];
  private current: Cand | null = null;
  private startedFlag = false;
  /** 지금 도는 판(돌리기 직전에 정해짐) — 앱이 hello 에 싣는다 */
  src: Src = "bundled";
  build: Build;
  readonly notes: string[] = [];
  waitMs = 0;

  constructor(base: string, bundled: Build, deps: LoaderDeps) {
    this.base = base.replace(/\/+$/, "");
    this.bundled = bundled;
    this.build = bundled;
    this.d = deps;
  }

  private async get(k: string): Promise<string> {
    try {
      return (await this.d.get(k)) ?? "";
    } catch {
      return "";
    }
  }

  private async put(k: string, v: string): Promise<void> {
    try {
      await this.d.set(k, v);
    } catch {
      /* 저장 실패는 다음 켬에 다시 */
    }
  }

  private async markBad(sha: string): Promise<void> {
    if (!this.bad.includes(sha)) this.bad = [...this.bad, sha].slice(-BAD_MAX);
    this.notes.push(`bad ${sha}`);
    await this.put(KEYS.bad, JSON.stringify(this.bad));
    // 저장한 판이 나쁨이면 지운다
    const m = parseRemote(await this.get(KEYS.meta));
    if (m?.sha === sha) {
      await this.put(KEYS.meta, "");
      await this.put(KEYS.code, "");
    }
  }

  /** 코드가 설명과 맞나 */
  private async matches(code: string, m: RemoteMeta): Promise<boolean> {
    if (!code) return false;
    let sum: string | null = null;
    try {
      sum = await this.d.sha256(code);
    } catch {
      sum = null;
    }
    return sum === null ? utf8Bytes(code) === m.bytes : sum === m.sha256;
  }

  private async loadCached(): Promise<Cand | null> {
    const m = parseRemote(await this.get(KEYS.meta));
    if (!m || this.bad.includes(m.sha)) return null;
    const code = await this.get(KEYS.code);
    if (!(await this.matches(code, m))) {
      this.notes.push(`cache ${m.sha} mismatch`);
      return null;
    }
    return { src: "cache", meta: m, code };
  }

  private async fetchRemote(floor: string, cachedSha: string | undefined): Promise<Cand | null> {
    const device = await this.get("momo.deviceId");
    const token = await this.get("momo.token");
    if (!device || !token) {
      this.notes.push("remote skip unpaired");
      return null;
    }
    const h = { authorization: `Bearer ${token}`, "x-momo-device": device };
    const t0 = this.d.now();
    try {
      const r = await this.d.fetchText(`${this.base}/g2/app/remote.json?t=${t0}`, h, META_MS);
      if (r.how) this.notes.push(`meta via ${r.how}`.slice(0, 80));
      if (r.status !== 200) {
        this.notes.push(`remote meta ${r.status}`);
        return null;
      }
      const m = parseRemote(r.text);
      if (!m) {
        this.notes.push("remote meta bad json");
        return null;
      }
      if (this.bad.includes(m.sha)) {
        this.notes.push(`remote ${m.sha} is bad`);
        return null;
      }
      if (m.sha === cachedSha || !(m.builtAt > floor)) {
        this.notes.push(`remote ${m.sha} not newer`);
        return null;
      }
      const c = await this.d.fetchText(`${this.base}/g2/app/app.js?sha=${encodeURIComponent(m.sha)}`, h, CODE_MS);
      if (c.status !== 200) {
        this.notes.push(`remote code ${c.status}`);
        return null;
      }
      if (!(await this.matches(c.text, m))) {
        this.notes.push(`remote ${m.sha} mismatch`);
        return null;
      }
      return { src: "remote", meta: m, code: c.text };
    } catch (e) {
      this.notes.push(`remote err ${(e instanceof Error ? e.message : String(e)).slice(0, 72)}`);
      return null;
    } finally {
      this.waitMs = this.d.now() - t0;
    }
  }

  /** 앱(main.ts)이 화면을 만들고 나서 부른다 */
  started(): void {
    if (this.startedFlag) return;
    this.startedFlag = true;
    const c = this.current;
    void (async () => {
      await this.put(KEYS.trying, "");
      if (c?.src === "remote") {
        // 코드 먼저, 설명은 나중(설명이 있는데 코드가 옛것이면 sha256 이 안 맞아 버려진다)
        await this.put(KEYS.code, c.code);
        await this.put(KEYS.meta, JSON.stringify(c.meta));
      }
    })();
  }

  get isStarted(): boolean {
    return this.startedFlag;
  }

  async run(): Promise<BootResult> {
    try {
      const b = JSON.parse((await this.get(KEYS.bad)) || "[]") as unknown;
      this.bad = Array.isArray(b) ? b.filter((x): x is string => typeof x === "string").slice(-BAD_MAX) : [];
    } catch {
      this.bad = [];
    }
    const trying = await this.get(KEYS.trying);
    if (trying) {
      this.notes.push(`left trying ${trying}`);
      await this.put(KEYS.trying, "");
      await this.markBad(trying);
    }
    const cached = await this.loadCached();
    const floor = cached && cached.meta.builtAt > this.bundled.builtAt ? cached.meta.builtAt : this.bundled.builtAt;
    const fresh = await this.fetchRemote(floor, cached?.meta.sha);
    const list: Cand[] = [];
    if (fresh) list.push(fresh);
    if (cached && cached.meta.builtAt > this.bundled.builtAt && cached.meta.sha !== this.bundled.sha) list.push(cached);
    for (const c of list) {
      this.current = c;
      this.src = c.src;
      this.build = { version: c.meta.version, sha: c.meta.sha, dirty: c.meta.dirty, builtAt: c.meta.builtAt };
      this.startedFlag = false;
      await this.put(KEYS.trying, c.meta.sha);
      const sha = c.meta.sha;
      this.d.setTimer(() => {
        if (!this.startedFlag && this.current === c) void this.markBad(sha);
      }, START_MS);
      try {
        await this.d.runCode(c.code);
        return this.result();
      } catch (e) {
        this.notes.push(`${c.src} ${sha} threw ${(e instanceof Error ? e.message : String(e)).slice(0, 60)}`);
        if (this.startedFlag) return this.result(); // 시작한 뒤의 오류는 앱 몫 — 판을 바꾸지 않는다
        await this.put(KEYS.trying, "");
        await this.markBad(sha);
      }
    }
    this.current = null;
    this.src = "bundled";
    this.build = this.bundled;
    this.startedFlag = false;
    await this.d.runBundled();
    return this.result();
  }

  private result(): BootResult {
    return { src: this.src, build: this.build, waitMs: this.waitMs, notes: [...this.notes] };
  }
}
