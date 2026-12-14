// 세션 기록 토큰 사용량 보내기(2026-10-31 토큰 추적 — research/2026-10-31-토큰-추적/기준.md).
// ~/.claude/projects 의 jsonl 을 이어 읽어(@otto/shared/cc-tokens-scan) 응답 줄마다 기록 한 줄로 core 에 보낸다.
// core 가 welcome caps 에 cc.tokens 를 알린 때만 보낸다(옛 core 는 tokens 를 모름). 한 번에 한 묶음만 보내고,
// core 의 tokens.ack 를 다 받으면 그때 읽은 위치를 저장한다 — 끊기면 다음에 같은 곳부터(겹친 줄은 core 가 id 로 거른다).
// 처음엔 35일 치를 조금씩(한 번에 32MB) 되읽는다. 평소엔 1분마다 바뀐 파일만.
import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { AUTO_SUFFIX, CORE_CAP_TOKENS, TOKENS_BATCH_MAX, projectFromPath, type RelayToCore } from "@otto/shared";
import { TokenScanner } from "@otto/shared/cc-tokens-scan";

export const TOKENS_SINCE_MS = 35 * 86_400_000;
const IDLE_MS = 60_000;
const BUSY_MS = 2_000;
const ACK_WAIT_MS = 60_000;

/** cwd → 프로젝트 이름: git 저장소(worktree 는 원래 저장소), 안 되면 경로 규칙. 폴더마다 한 번만 묻는다 */
export function projectResolver(home: string, git: (cwd: string) => string | null = gitCommonDir): (cwd: string | null) => string {
  const cache = new Map<string, string>();
  const exists = (name: string) => existsSync(path.join(home, "Projects", name));
  return (cwd) => {
    if (!cwd) return "(알 수 없음)"; // i18n-ignore — 토큰 기록에 저장되는 값(shared cc-tokens.ts 와 같은 글)
    const hit = cache.get(cwd);
    if (hit) return hit;
    let name: string | null = null;
    const common = isDir(cwd) ? git(cwd) : null;
    if (common) {
      // …/<저장소>/.git → <저장소>, 하위 모듈 …/.git/modules/<이름> → <이름>
      const m = /\/\.git\/modules\/(.+)$/.exec(common);
      name = m ? m[1]!.split("/").at(-1)! : path.basename(path.dirname(common.replace(/\/+$/, "")));
    }
    if (!name || name === "/" || name === ".") name = projectFromPath(cwd, home, exists);
    name = name.slice(0, 100) || "(알 수 없음)"; // i18n-ignore — 토큰 기록에 저장되는 값
    cache.set(cwd, name);
    return name;
  };
}

function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function gitCommonDir(cwd: string): string | null {
  try {
    const out = execFileSync("git", ["-C", cwd, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] }).trim();
    return out && out.startsWith("/") ? out : null;
  } catch {
    return null;
  }
}

export interface TokenSenderOptions {
  root: string;
  statePath: string;
  home: string;
  /** core 가 cc.tokens 를 받는가(붙어 있고 caps 가 있음) */
  canSend: () => boolean;
  send: (m: RelayToCore) => boolean;
  log?: (m: string) => void;
  project?: (cwd: string | null) => string;
  now?: () => number;
}

export class TokenSender {
  private readonly o: TokenSenderOptions;
  private readonly scanner: TokenScanner;
  private timer: NodeJS.Timeout | undefined;
  private inflight: { id: string; waiting: Set<string>; commit: () => void; more: boolean; count: number; deadline: NodeJS.Timeout } | null = null;
  private n = 0;
  private stopped = false;

  constructor(o: TokenSenderOptions) {
    this.o = o;
    this.scanner = new TokenScanner({
      root: o.root,
      statePath: o.statePath,
      project: o.project ?? projectResolver(o.home),
      sinceMs: TOKENS_SINCE_MS,
      maxBytes: 32 * 1024 * 1024,
      maxRecords: TOKENS_BATCH_MAX * 5,
      // 사람이 대화한 세션과 자동 실행(acmeco 콘텐츠 만들기 claude -p 등)을 나눠 본다 — 「acmeco (자동)」
      autoSuffix: AUTO_SUFFIX,
      ...(o.now ? { now: o.now } : {}),
    });
  }

  start(): void {
    this.stopped = false;
    this.schedule(5_000);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.drop();
  }

  /** core 에 다시 붙음 — 곧 이어서 */
  onReady(): void {
    this.drop();
    this.schedule(3_000);
  }

  /** 끊김 — 보내던 묶음은 받았다는 답을 못 받았으니 위치를 안 옮긴다 */
  onDown(): void {
    this.drop();
  }

  onAck(batch: string): void {
    const f = this.inflight;
    if (!f || !f.waiting.delete(batch)) return;
    if (f.waiting.size) return;
    clearTimeout(f.deadline);
    f.commit();
    this.inflight = null;
    this.schedule(f.more ? BUSY_MS : IDLE_MS);
  }

  /** 한 번 읽어 보내기(시험에서 직접 부른다) */
  tick(): void {
    if (this.stopped || this.inflight) return;
    if (!this.o.canSend()) return this.schedule(IDLE_MS);
    let b;
    try {
      b = this.scanner.scan();
    } catch (e) {
      this.o.log?.(`토큰 기록 읽기 실패: ${e instanceof Error ? e.message : String(e)}`);
      return this.schedule(IDLE_MS);
    }
    if (!b.records.length) {
      b.commit();
      return this.schedule(b.more ? BUSY_MS : IDLE_MS);
    }
    const id = `t${(this.o.now ?? Date.now)()}-${++this.n}`;
    const waiting = new Set<string>();
    for (let i = 0; i < b.records.length; i += TOKENS_BATCH_MAX) {
      const batch = `${id}-${i / TOKENS_BATCH_MAX}`;
      if (!this.o.send({ t: "tokens", batch, records: b.records.slice(i, i + TOKENS_BATCH_MAX) })) return this.schedule(IDLE_MS);
      waiting.add(batch);
    }
    const deadline = setTimeout(() => {
      // 답이 없으면 버리고 다음에 같은 곳부터
      this.drop();
      this.schedule(IDLE_MS);
    }, ACK_WAIT_MS);
    deadline.unref?.();
    this.inflight = { id, waiting, commit: b.commit, more: b.more, count: b.records.length, deadline };
  }

  private drop(): void {
    if (this.inflight) clearTimeout(this.inflight.deadline);
    this.inflight = null;
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), ms);
    this.timer.unref?.();
  }
}

export { CORE_CAP_TOKENS };
