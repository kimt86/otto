// 제미나이 사용량(O-53): Antigravity CLI 의 읽기 명령 `agy usage --json`(모델을 부르지 않음, 실측 약 5초)으로 Google 구독의 5시간·주간 한도를 읽는다.
//   command.data.groups[] 가운데 「Gemini Models」의 buckets[] — {window:"5h"|"weekly", remaining_fraction 0~1, reset_time}. 아직 안 썼으면 reset_time 이 없다.
// API 키로 부른 제미나이(AI Studio)는 이 한도와 따로라 여기 없다.
import { execFile } from "node:child_process";
import os from "node:os";

export interface GeminiWindow {
  /** 쓴 몫(%) — Claude 사용량과 같은 뜻 */
  percent: number;
  resetsAt?: string;
}
export interface GeminiUsage {
  fiveHour: GeminiWindow | null;
  sevenDay: GeminiWindow | null;
  at: string;
}
export interface GeminiView {
  /** CLI 가 없거나 꺼져 있으면 false — 화면에서 감춘다 */
  available: boolean;
  fiveHour: GeminiWindow | null;
  /** 주간 한도만 있는 요금제 */
  noFiveHour: boolean;
  sevenDay: GeminiWindow | null;
  at: string | null;
  /** 이번에 못 읽음(값은 at 때 것) */
  failed: boolean;
  /** 지금 새로 읽는 중 — 화면이 조금 뒤 다시 묻는다 */
  refreshing: boolean;
}

export const GEMINI_KEY = "gemini.usage";
export const GEMINI_STALE_MS = 5 * 60_000;

/** agy usage JSON → 두 창(순수). 꼴이 다르면 null */
export function parseAgyUsage(j: unknown): Omit<GeminiUsage, "at"> | null {
  const groups = (j as { command?: { data?: { groups?: unknown } } } | null)?.command?.data?.groups;
  if (!Array.isArray(groups)) return null;
  const g = (groups as { name?: unknown; buckets?: unknown }[]).find((x) => /gemini/i.test(String(x?.name)));
  if (!g || !Array.isArray(g.buckets)) return null;
  const win = (w: string): GeminiWindow | null => {
    const b = (g.buckets as Record<string, unknown>[]).find((x) => x?.window === w);
    const left = b?.remaining_fraction;
    if (typeof left !== "number" || !Number.isFinite(left)) return null;
    const at = typeof b!.reset_time === "string" && Number.isFinite(Date.parse(b!.reset_time)) ? b!.reset_time : null;
    return { percent: Math.round(Math.max(0, Math.min(1, 1 - left)) * 1000) / 10, ...(at ? { resetsAt: at } : {}) };
  };
  const r = { fiveHour: win("5h"), sevenDay: win("weekly") };
  return r.fiveHour || r.sevenDay ? r : null;
}

export interface GeminiDeps {
  /** null 이면 CLI 가 없거나 꺼져 있음 */
  run: (() => Promise<unknown>) | null;
  load: () => string | undefined;
  save: (v: string) => void;
  now: () => number;
  log: (m: string) => void;
}

export class GeminiUsageService {
  private readonly d: GeminiDeps;
  private last: GeminiUsage | null = null;
  private failed = false;
  private tried = 0;
  private running: Promise<void> | null = null;

  constructor(d: GeminiDeps) {
    this.d = d;
    try {
      const j = JSON.parse(d.load() ?? "null") as GeminiUsage | null;
      if (j && typeof j.at === "string") this.last = j;
    } catch {
      // 깨진 값은 버리고 새로 읽는다
    }
  }

  /** 지금 아는 값을 바로 내고, 오래됐으면 뒤에서 다시 읽는다(5초쯤 걸려 화면을 세우지 않는다) */
  view(): GeminiView {
    void this.refreshIfStale();
    const u = this.last;
    return {
      available: this.d.run !== null,
      fiveHour: u?.fiveHour ?? null,
      noFiveHour: !!u && !u.fiveHour && !!u.sevenDay,
      sevenDay: u?.sevenDay ?? null,
      at: u?.at ?? null,
      failed: this.failed,
      refreshing: this.running !== null,
    };
  }

  refreshIfStale(): Promise<void> {
    const run = this.d.run;
    if (!run) return Promise.resolve();
    if (this.running) return this.running;
    if (this.tried && this.d.now() - this.tried < GEMINI_STALE_MS) return Promise.resolve();
    this.running = this.refresh(run).finally(() => {
      this.running = null;
      this.tried = this.d.now();
    });
    return this.running;
  }

  private async refresh(run: () => Promise<unknown>): Promise<void> {
    const u = await run().then(parseAgyUsage, () => null);
    if (u) {
      this.last = { ...u, at: new Date(this.d.now()).toISOString() };
      this.d.save(JSON.stringify(this.last));
    } else if (!this.failed) this.d.log("제미나이: 사용량을 읽지 못했습니다(agy 로그인이나 새 판의 꼴을 확인)"); // i18n-ignore — 서버 기록
    this.failed = !u;
  }
}

/** 실제 CLI(셸 없이, 40초 상한). 입력을 닫아 로그인을 묻느라 멈추지 않게 */
export function agyUsage(bin: string): () => Promise<unknown> {
  return () =>
    new Promise((resolve, reject) => {
      const c = execFile(bin, ["usage", "--json"], { cwd: os.tmpdir(), timeout: 40_000, maxBuffer: 1024 * 1024 }, (e, stdout) => {
        if (e) return reject(e);
        try {
          resolve(JSON.parse(stdout));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
      c.stdin?.end();
    });
}
