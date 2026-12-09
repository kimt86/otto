// 미리 보기 가짜 계정 사용량(demo-accounts.ts): 파일이 있을 때만, 시각은 「지금부터 몇 분 뒤」, 바꾸기는 메모리 안에서만.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS_FILE, demoSwap, readDemoAccounts, type DemoAccountsFixture } from "./demo-accounts.ts";

const accounts = [
  { id: "acct-a", email: "a@example.com", keychain: "k-a" },
  { id: "acct-b", email: "b@example.com", keychain: "k-b" },
];
const fx: DemoAccountsFixture = {
  active: "acct-a",
  accounts: [
    { id: "acct-a", fiveHour: { pct: 46, resetsInMin: 60 }, sevenDay: { pct: 71, resetsInMin: 600 }, spend: { used: 12.4, limit: 50, currency: "USD" } },
    { id: "acct-b", sevenDay: { pct: 23, resetsInMin: 1000 } },
  ],
};

describe("미리 보기 가짜 계정 사용량", () => {
  it("파일이 없으면 null(운영 데이터 폴더는 실제 cswap 그대로)", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "otto-demo-acc-"));
    expect(readDemoAccounts(dir)).toBeNull();
    fs.writeFileSync(path.join(dir, DEMO_ACCOUNTS_FILE), JSON.stringify(fx));
    expect(readDemoAccounts(dir)?.active).toBe("acct-a");
  });

  it("목록: 5시간·7일 값과 앞날의 초기화 시각, 5시간 없는 계정, 크레딧(센트)", async () => {
    const T = Date.parse("2026-12-09T03:00:00Z");
    const rows = await demoSwap(fx, accounts, () => T).list();
    expect(rows.map((r) => [r.email, r.active, r.status])).toEqual([
      ["a@example.com", true, "ok"],
      ["b@example.com", false, "ok"],
    ]);
    expect(rows[0]!.usage!.session).toEqual({ percent: 46, resetsAt: "2026-12-09T04:00:00.000Z" });
    expect(rows[0]!.usage!.credits).toMatchObject({ usedMinor: 1240, limitMinor: 5000, currency: "USD" });
    expect(rows[1]!.usage!.session).toBeNull();
    expect(rows[1]!.usage!.noFiveHour).toBe(true);
  });

  it("바꾸기는 메모리 안에서만, 모르는 계정은 거절", async () => {
    const s = demoSwap(fx, accounts);
    await s.switchTo("b@example.com");
    expect((await s.list()).find((r) => r.active)!.email).toBe("b@example.com");
    await expect(s.switchTo("x@example.com")).rejects.toThrow();
  });
});
