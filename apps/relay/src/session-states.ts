// 세션 상태를 Claude Code 가 스스로 적는 파일에서 읽는다(O-119) — ~/.claude/sessions/<pid>.json 의 status.
// herdr 는 화면 글자를 보고 짐작하지만 이 파일은 Claude Code 본인이 상태가 바뀔 때마다 고쳐 쓴다.
// 2026-12-30 실측(2.1.358): 보냄 busy · 허락 창 waiting(permission prompt) · 질문 창 waiting(input needed) · Esc 뒤 idle · 백그라운드 셸만 남음 shell,
//   바뀐 때부터 파일 감시가 부를 때까지 12~57ms. /clear 는 같은 파일의 sessionId 가 바뀌고, 정상으로 끝나면 파일이 없어진다.
// 터미널이 무엇이든(herdr · 다른 터미널) 같다. 감시가 놓쳐도 2초마다 다시 읽고, 강제로 죽은 것은 pid 로 안다.
import { readdirSync, readFileSync, watch, type FSWatcher } from "node:fs";
import path from "node:path";
import { LiveSessionStatus, type LiveSession } from "@otto/shared";

const FILE = /^\d+\.json$/;
export const SCAN_MS = 2_000;
/** 바뀐 것이 없어도 이만큼마다 전부 다시 보낸다(core 가 hook 과 어긋난 것을 맞춘다) */
export const RESEND_MS = 5_000;
const MAX = 200;

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
};

/** 파일 하나 → 세션. 대상이 아니면 null(claude -p·SDK 같은 자동 실행, 옛 판이라 status 가 없는 것, 모르는 status) */
export function parseSessionFile(text: string): (LiveSession & { pid: number }) | null {
  const d = JSON.parse(text) as Record<string, unknown>;
  const status = LiveSessionStatus.safeParse(d.status);
  if (!status.success || typeof d.sessionId !== "string" || !d.sessionId || typeof d.pid !== "number") return null;
  if (typeof d.entrypoint === "string" && d.entrypoint.startsWith("sdk")) return null;
  const ms = typeof d.statusUpdatedAt === "number" ? d.statusUpdatedAt : d.updatedAt;
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  return {
    pid: d.pid,
    sessionId: d.sessionId,
    status: status.data,
    since: new Date(ms).toISOString(),
    ...(status.data === "waiting" && typeof d.waitingFor === "string" ? { waitingFor: d.waitingFor.slice(0, 100) } : {}),
  };
}

export class SessionStates {
  private readonly dir: string;
  private readonly onChange: (list: LiveSession[]) => void;
  private readonly alive: (pid: number) => boolean;
  private files = new Map<string, LiveSession & { pid: number }>();
  private last = "";
  private sentAt = 0;
  private watcher: FSWatcher | undefined;
  private timer: NodeJS.Timeout | undefined;
  private soon: NodeJS.Timeout | undefined;

  constructor(dir: string, onChange: (list: LiveSession[]) => void, alive: (pid: number) => boolean = pidAlive) {
    this.dir = dir;
    this.onChange = onChange;
    this.alive = alive;
  }

  start(): void {
    this.scan();
    this.timer = setInterval(() => {
      if (!this.watcher) this.watchDir();
      this.scan();
    }, SCAN_MS);
    this.watchDir();
  }

  stop(): void {
    clearInterval(this.timer);
    clearTimeout(this.soon);
    this.watcher?.close();
    this.watcher = undefined;
  }

  get(sessionId: string): LiveSession | undefined {
    for (const s of this.files.values()) if (s.sessionId === sessionId) return s;
    return undefined;
  }

  /** core 에 다시 붙었을 때: 지금 것을 전부 보낸다 */
  resend(): void {
    this.last = "";
    this.scan();
  }

  private watchDir(): void {
    try {
      this.watcher = watch(this.dir, (_e, name) => {
        if (!name || FILE.test(name)) this.scan();
      });
      this.watcher.on("error", () => {
        this.watcher?.close();
        this.watcher = undefined;
      });
    } catch {
      this.watcher = undefined; // 폴더가 아직 없음 — 2초마다 다시
    }
  }

  scan(now = Date.now()): void {
    let names: string[];
    try {
      names = readdirSync(this.dir).filter((f) => FILE.test(f));
    } catch {
      return; // 못 읽음은 「세션 없음」이 아니라 「모름」 — 보내지 않는다
    }
    const next = new Map<string, LiveSession & { pid: number }>();
    for (const f of names) {
      try {
        const s = parseSessionFile(readFileSync(path.join(this.dir, f), "utf8"));
        if (s && this.alive(s.pid)) next.set(f, s);
      } catch {
        // 고쳐 쓰는 사이에 읽음 — 전 값을 두고 곧 다시 읽는다(없어진 것으로 보면 세션이 끝난 것이 된다)
        const old = this.files.get(f);
        if (old && this.alive(old.pid)) next.set(f, old);
        clearTimeout(this.soon);
        this.soon = setTimeout(() => this.scan(), 50);
      }
    }
    this.files = next;
    const list = this.list();
    const key = JSON.stringify(list);
    if (key === this.last && now - this.sentAt < RESEND_MS) return;
    this.last = key;
    this.sentAt = now;
    this.onChange(list);
  }

  list(): LiveSession[] {
    // 같은 세션을 두 프로세스가 열었으면 더 새로 바뀐 것
    const by = new Map<string, LiveSession>();
    for (const { pid: _pid, ...s } of this.files.values()) if (!(by.get(s.sessionId)?.since! > s.since)) by.set(s.sessionId, s);
    return [...by.values()].sort((a, b) => a.sessionId.localeCompare(b.sessionId)).slice(0, MAX);
  }
}
