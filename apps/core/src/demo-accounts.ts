// 미리 보기 가짜 계정 사용량(D2-9): 가짜 데이터 폴더에 demo-accounts.json 이 있으면 claude-swap 대신 그 파일로 계정 줄을 답한다.
// 파일은 scripts/preview/build.ts 가 가짜 데이터와 함께 만든다. 운영 데이터 폴더에는 이 파일이 없어 아무 일도 안 한다(실제 cswap 그대로).
// 시각은 「지금부터 몇 분 뒤」로 적어 두어, 가짜 데이터를 만든 뒤 며칠이 지나도 초기화 시각이 늘 앞날로 보인다.
import fs from "node:fs";
import path from "node:path";
import type { Account, SwapCli, SwapRow } from "./accounts.ts";

export const DEMO_ACCOUNTS_FILE = "demo-accounts.json";

interface DemoWindow {
  pct: number;
  /** 지금부터 몇 분 뒤 초기화 */
  resetsInMin: number;
}

export interface DemoAccountsFixture {
  /** 계정 id(config/accounts.json) 순서대로. fiveHour 가 없으면 5시간 제한 없는 계정 */
  accounts: { id: string; fiveHour?: DemoWindow; sevenDay: DemoWindow; spend?: { used: number; limit: number | null; currency: string } }[];
  /** 처음 지금 계정 id */
  active: string;
}

export function readDemoAccounts(dataDir: string): DemoAccountsFixture | null {
  const p = path.join(dataDir, DEMO_ACCOUNTS_FILE);
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8")) as DemoAccountsFixture;
}

/** 가짜 claude-swap: 목록은 파일 값, 바꾸기는 메모리 안에서만(새로 띄우면 처음으로) */
export function demoSwap(f: DemoAccountsFixture, accounts: Account[], now: () => number = Date.now): SwapCli {
  let active = f.active;
  const at = (min: number) => new Date(now() + min * 60_000).toISOString();
  const win = (w: DemoWindow | undefined) => (w ? { percent: Math.max(0, Math.min(100, w.pct)), resetsAt: at(w.resetsInMin) } : null);
  return {
    list: async () =>
      f.accounts.flatMap((d): SwapRow[] => {
        const a = accounts.find((x) => x.id === d.id);
        if (!a) return [];
        const fetched = new Date(now() - 40_000).toISOString();
        return [
          {
            email: a.email,
            active: a.id === active,
            status: "ok",
            usage: {
              session: win(d.fiveHour),
              ...(d.fiveHour ? {} : { noFiveHour: true }),
              weekly: win(d.sevenDay),
              credits: d.spend ? { enabled: true, usedMinor: Math.round(d.spend.used * 100), limitMinor: d.spend.limit === null ? null : Math.round(d.spend.limit * 100), currency: d.spend.currency, at: fetched } : null,
              at: fetched,
            },
          },
        ];
      }),
    switchTo: async (email) => {
      const a = accounts.find((x) => x.email.toLowerCase() === email.toLowerCase());
      if (!a) throw new Error("모르는 계정");
      active = a.id;
    },
    addCurrent: async () => {},
  };
}
