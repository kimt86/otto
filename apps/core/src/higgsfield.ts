// 힉스필드 크레딧(O-52): 공식 CLI `higgsfield`(로그인은 사용자가 터미널에서 한 것)로 잔액과 충전 기록을 읽는다. 읽기만 — 만들기 명령은 부르지 않는다.
//   account status --json       → {credits, subscription_plan_type, email}
//   account transactions --json → {items:[{action: spend|refund|grant|deduct, credits, created_at, display_name}], cursor}(새것부터, 한 쪽 100줄)
// 초기화 시각은 CLI 가 주지 않는다 → 마지막 구독 충전(grant 「Subscription Credits」)에서 셈한다. 공식 도움말(2026-12-14 확인):
//   월 구독은 매달 같은 날, 연 구독은 30일마다 초기화되고 남은 구독 크레딧은 사라진다. 어느 쪽인지는 지난 충전 사이 날수로 가리고,
//   못 가리면 둘 중 이른 쪽(놓치고 사라지는 것보다 낫다). 그래서 화면에는 늘 「예상」이라고 쓴다.
// 이메일·작업 이름은 저장하지도 내보내지도 않는다.
import { execFile } from "node:child_process";

export type HiggsRun = (args: string[]) => Promise<unknown>;

/** 저장해 두는 것(kv) — 재시작 뒤에도 충전 기록을 처음부터 다시 읽지 않는다 */
export interface HiggsState {
  credits: number;
  plan: string | null;
  /** 잔액을 읽은 때(ISO) */
  at: string;
  /** 구독 충전, 새것부터(최대 4개) */
  grants: { at: string; credits: number }[];
  /** 거래 기록을 여기(가장 새 줄의 때)까지 읽었다 */
  scannedTo: string | null;
}

export interface HiggsView {
  available: boolean;
  credits: number | null;
  plan: string | null;
  /** 이번 주기에 채워진 크레딧과 그때 */
  granted: number | null;
  grantedAt: string | null;
  /** 다음 초기화(예상) */
  resetAt: string | null;
  at: string | null;
  /** login 다시 로그인해야 함 · failed 이번에 못 읽음(값은 at 때 것) */
  trouble: "login" | "failed" | null;
}

export const HIGGS_KEY = "higgsfield.state";
/** 이보다 오래된 값이면 물을 때 다시 읽는다 */
export const HIGGS_STALE_MS = 5 * 60_000;
const PAGE = 100;
const MAX_PAGES = 30;
const KEEP = 4;
const DAY = 86_400_000;

const ms = (iso: string) => Date.parse(iso);

/** 한 달 뒤 같은 날 같은 때(UTC). 그 날이 없는 달은 말일 */
export function addMonth(iso: string): number {
  const d = new Date(iso);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0)).getUTCDate();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
}

/** 다음 초기화 예상(순수). grants 는 새것부터 */
export function nextReset(grants: HiggsState["grants"]): string | null {
  const last = grants[0];
  if (!last) return null;
  const month = addMonth(last.at);
  const thirty = ms(last.at) + 30 * DAY;
  for (let i = 0; i + 1 < grants.length; i++) {
    const prev = grants[i + 1]!.at;
    const days = Math.round((ms(grants[i]!.at) - ms(prev)) / DAY);
    const monthDays = Math.round((addMonth(prev) - ms(prev)) / DAY);
    // 30일짜리 달은 두 셈이 같아 가릴 수 없다. 요금제를 바꾼 때처럼 엉뚱한 간격도 건너뛴다
    if (monthDays === 30) continue;
    if (days === monthDays) return new Date(month).toISOString();
    if (days === 30) return new Date(thirty).toISOString();
  }
  return new Date(Math.min(month, thirty)).toISOString();
}

type Tx = { action: string; at: string; credits: number; name: string };
function readPage(j: unknown): { items: Tx[]; cursor: string | null } {
  const o = j as { items?: unknown; cursor?: unknown } | null;
  if (!o || !Array.isArray(o.items)) throw new Error("거래 기록 꼴이 다름"); // i18n-ignore — CLI 꼴 검사(서버 기록)
  const items = (o.items as Record<string, unknown>[])
    .filter((x) => typeof x?.created_at === "string" && Number.isFinite(ms(x.created_at)) && typeof x.credits === "number")
    .map((x) => ({ action: String(x.action), at: new Date(String(x.created_at)).toISOString(), credits: x.credits as number, name: String(x.display_name ?? "") }));
  return { items, cursor: o.cursor ? String(o.cursor) : null };
}

/** 로그인이 풀린 오류 글인가 */
export const isLoginTrouble = (text: string) => /auth login|not (logged|signed) in|unauthori[sz]ed|\b401\b|session expired/i.test(text);

export interface HiggsDeps {
  /** null 이면 CLI 가 없거나 꺼져 있음 — 화면에서 감춘다 */
  run: HiggsRun | null;
  load: () => string | undefined;
  save: (v: string) => void;
  now: () => number;
  log: (m: string) => void;
}

export class HiggsfieldService {
  private state: HiggsState | null;
  private trouble: HiggsView["trouble"] = null;
  private tried = 0;
  private running: Promise<void> | null = null;

  private readonly d: HiggsDeps;

  constructor(d: HiggsDeps) {
    this.d = d;
    this.state = parseState(d.load());
  }

  view(): HiggsView {
    const s = this.state;
    const g = s?.grants[0] ?? null;
    return {
      available: this.d.run !== null,
      credits: s?.credits ?? null,
      plan: s?.plan ?? null,
      granted: g?.credits ?? null,
      grantedAt: g?.at ?? null,
      resetAt: s ? nextReset(s.grants) : null,
      at: s?.at ?? null,
      trouble: this.trouble,
    };
  }

  /** 오래됐으면 다시 읽는다(함께 부르면 한 번만). 실패해도 던지지 않는다 — 옛 값과 trouble 로 보인다 */
  refreshIfStale(): Promise<void> {
    if (!this.d.run) return Promise.resolve();
    if (this.running) return this.running;
    if (this.tried && this.d.now() - this.tried < HIGGS_STALE_MS) return Promise.resolve();
    this.running = this.refresh(this.d.run).finally(() => {
      this.running = null;
      this.tried = this.d.now();
    });
    return this.running;
  }

  private async refresh(run: HiggsRun): Promise<void> {
    const before = this.trouble;
    try {
      const j = (await run(["account", "status", "--json"])) as { credits?: unknown; subscription_plan_type?: unknown } | null;
      if (typeof j?.credits !== "number") throw new Error("잔액 꼴이 다름"); // i18n-ignore — CLI 꼴 검사(서버 기록)
      const plan = typeof j.subscription_plan_type === "string" ? j.subscription_plan_type : null;
      this.state = { grants: [], scannedTo: null, ...this.state, credits: j.credits, plan, at: new Date(this.d.now()).toISOString() };
      await this.scan(run, this.state);
      this.trouble = null;
    } catch (e) {
      const text = e instanceof Error ? e.message : String(e);
      this.trouble = isLoginTrouble(text) ? "login" : "failed";
      // CLI 글에는 이메일이 섞일 수 있어 종류만 남긴다
      if (this.trouble !== before) this.d.log(`힉스필드: 크레딧을 읽지 못했습니다(${this.trouble === "login" ? "로그인 필요" : "실패"})`);
    }
    if (this.state) this.d.save(JSON.stringify(this.state));
  }

  /** 지난번 읽은 데까지만 거슬러 올라가며 구독 충전을 모은다. 처음이면 충전 KEEP 개를 찾을 때까지 */
  private async scan(run: HiggsRun, s: HiggsState): Promise<void> {
    const found: HiggsState["grants"] = [];
    let newest: string | null = null;
    let cursor: string | null = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const p: ReturnType<typeof readPage> = readPage(await run(["account", "transactions", "--size", String(PAGE), ...(cursor ? ["--cursor", cursor] : []), "--json"]));
      newest ??= p.items[0]?.at ?? null;
      const fresh = s.scannedTo ? p.items.filter((x) => x.at > s.scannedTo!) : p.items;
      for (const x of fresh) if (x.action === "grant" && x.credits > 0 && x.name === "Subscription Credits") found.push({ at: x.at, credits: x.credits });
      cursor = p.cursor;
      if (!cursor || !p.items.length || fresh.length < p.items.length || found.length >= KEEP) break;
    }
    s.grants = [...found, ...s.grants].slice(0, KEEP);
    s.scannedTo = newest ?? s.scannedTo;
  }
}

function parseState(v: string | undefined): HiggsState | null {
  if (!v) return null;
  try {
    const j = JSON.parse(v) as HiggsState;
    return typeof j.credits === "number" && typeof j.at === "string" && Array.isArray(j.grants) ? j : null;
  } catch {
    return null;
  }
}

/** 실제 CLI 부르기(셸 없이, 20초 상한) */
export function higgsCli(bin: string): HiggsRun {
  return (args) =>
    new Promise((resolve, reject) => {
      execFile(bin, [...args, "--no-color"], { timeout: 20_000, maxBuffer: 4 * 1024 * 1024 }, (e, stdout, stderr) => {
        if (e) return reject(new Error(String(stderr || e.message).slice(0, 500)));
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(new Error("JSON 이 아님")); // i18n-ignore — CLI 꼴 검사(서버 기록)
        }
      });
    });
}
