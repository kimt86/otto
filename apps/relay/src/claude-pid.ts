// 그 pid 가 아직 그 Claude Code 인가(O-120). ~/.claude/sessions/<pid>.json 은 강제로 죽으면 남고, pid 는 다른 프로그램이 다시 쓴다.
// 살아 있기만 보면 남의 프로그램을 Claude 로 알고 「세션이 살아 있다」고 하거나 그 칸에 글을 친다. 그래서 시작 시각까지 본다.
//   - 파일의 procStart 는 `TZ=UTC LC_ALL=C ps -o lstart=` 와 같은 글이다(2026-12-30 실측 2.1.358). 초까지 같으면 같은 프로세스다.
//   - procStart 가 없는 판은 startedAt(Claude 가 뜬 뒤 적는 시각)보다 늦게 시작한 프로세스면 남이다.
//   - ps 를 못 부르면 「모름」 — 살아 있는 것으로 둔다(끝나지 않은 세션을 끝났다고 하지 않는다).
import { execFileSync } from "node:child_process";

export interface PidIdentity {
  procStart?: string | undefined;
  startedAt?: number | undefined;
}

const SLACK_MS = 2_000;
/** 한 번 확인한 것은 이만큼 믿는다(그 사이에 죽고 같은 pid 를 남이 받는 일은 kill(0) 이 한 번은 잡는다) */
const TRUST_MS = 60_000;

const exists = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** 프로세스가 시작한 때(ms). 없으면 null, ps 를 못 부르면 undefined */
export function startOf(pid: number): number | null | undefined {
  try {
    const out = execFileSync("ps", ["-o", "lstart=", "-p", String(pid)], { encoding: "utf8", timeout: 2000, env: { PATH: "/usr/bin:/bin", TZ: "UTC", LC_ALL: "C" }, stdio: ["ignore", "pipe", "ignore"] });
    const ms = Date.parse(`${out.trim()} UTC`);
    return Number.isFinite(ms) ? ms : undefined;
  } catch (e) {
    return (e as { status?: number | null }).status === 1 ? null : undefined;
  }
}

export const sameProcess = (start: number | null | undefined, id: PidIdentity): boolean => {
  if (start === null) return false;
  if (start === undefined) return true;
  const want = id.procStart ? Date.parse(`${id.procStart} UTC`) : NaN;
  if (Number.isFinite(want)) return Math.abs(start - want) <= SLACK_MS;
  return id.startedAt === undefined || start <= id.startedAt + SLACK_MS;
};

export class PidCheck {
  private readonly seen = new Map<number, { key: string; ok: boolean; at: number }>();
  private readonly exists: (pid: number) => boolean;
  private readonly startOf: typeof startOf;
  private readonly now: () => number;

  constructor(o: { exists?: (pid: number) => boolean; startOf?: typeof startOf; now?: () => number } = {}) {
    this.exists = o.exists ?? exists;
    this.startOf = o.startOf ?? startOf;
    this.now = o.now ?? Date.now;
  }

  readonly alive = (pid: number, id: PidIdentity = {}): boolean => {
    if (!this.exists(pid)) {
      this.seen.delete(pid);
      return false;
    }
    const key = `${id.procStart ?? ""}/${id.startedAt ?? ""}`;
    const c = this.seen.get(pid);
    if (c && c.key === key && this.now() - c.at < TRUST_MS) return c.ok;
    const ok = sameProcess(this.startOf(pid), id);
    this.seen.set(pid, { key, ok, at: this.now() });
    return ok;
  };
}
