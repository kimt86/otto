// 「곧 끝나는 것」 시험(O-65 F) — 지어낸 안내·가계부 줄만.
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import type { NotifyInput } from "../notify/engine.ts";
import { NotifyExpiries } from "./expiries.ts";
import { NotifyReadService } from "./reads.ts";
import { PhoneNotifyStore } from "./store.ts";

const NOW = Date.parse("2030-03-04T01:00:00Z"); // 서울 3/4 10:00
let now = NOW;
let repo: Repo;
let phone: PhoneNotifyStore;
let reads: NotifyReadService;
let ex: NotifyExpiries;
let sent: NotifyInput[] = [];

beforeEach(() => {
  now = NOW;
  sent = [];
  repo = new Repo(openDb(":memory:"));
  phone = new PhoneNotifyStore(repo, null, () => now);
  reads = new NotifyReadService({ repo, phone, now: () => now, waitLedger: false });
  ex = new NotifyExpiries({ repo, reads, now: () => now, notify: async (i) => void sent.push(i) });
});

const put = (o: { app?: string; title?: string; body: string; at?: number }): number => {
  phone.ingest({ app: o.app ?? "네이버 메일", title: o.title ?? "", body: o.body, at: new Date(o.at ?? now).toISOString() });
  const id = phone.recent(1)[0]!.id;
  reads.handle(id);
  return id;
};

const ledger = (date: string, memo: string, amount: number) =>
  repo.db.prepare("INSERT INTO rec_ledger (date, amount, kind, memo, created_at, updated_at) VALUES (?, ?, 'expense', ?, 't', 't')").run(date, amount, memo);

describe("곧 끝나는 것", () => {
  it("만료 안내 → 한 줄(같은 안내는 한 줄), 날짜 차례, 목록에서 빼기", () => {
    const a = put({ app: "메시지", title: "+82 1500-0000", body: "[Web발신] [가짜증권] 계좌 만기 안내 만기일 2030.05.01" });
    const b = put({ body: "Fake Browser Reminder: Fake is sunsetting in 7 days" });
    const id = ex.add(a)!;
    expect(ex.add(a)).toBe(id);
    ex.add(b);
    expect(ex.add(put({ title: "김가짜", app: "카카오톡", body: "그 책 다 읽었어?" }))).toBeNull();
    expect(ex.list().map((x) => [x.endsOn, x.daysLeft])).toEqual([
      ["2030-03-11", 7],
      ["2030-05-01", 58],
    ]);
    expect(ex.close(id, "dismissed")).toMatchObject({ status: "dismissed" });
    expect(ex.close(id, "done")).toBeNull();
    expect(ex.list()).toHaveLength(1);
  });

  it("날짜 없는 안내는 뒤에 날짜를 알려 주면 채운다", () => {
    ex.add(put({ app: "카카오톡", title: "가짜보험", body: "[가짜보험] 보험계약이 곧 만료됩니다" }));
    expect(ex.list()[0]!.endsOn).toBeNull();
    ex.add(put({ app: "카카오톡", title: "가짜보험", body: "[가짜보험] 보험 만기일 2030.03.20 입니다", at: NOW + 60_000 }));
    expect(ex.list().map((x) => x.endsOn)).toEqual(["2030-03-20"]);
  });

  it("가계부의 정기 지출(두 달 이상)과 맞춘다", () => {
    ledger("2030-01-05", "Fake Browser", 9900);
    ledger("2030-02-05", "Fake Browser", 9900);
    ledger("2030-02-07", "가짜식당", 12000);
    const id = ex.add(put({ title: "", body: "Fake Browser Reminder: Fake is sunsetting in 7 days" }))!;
    // 요약 첫 낱말 「Fake」 가 가맹점 「Fake Browser」 와 맞음
    expect(ex.get(id)!.ledger).toEqual({ memo: "Fake Browser", amount: 9900 });
    expect(ex.recurring(["Fake Browser"])).toEqual({ memo: "Fake Browser", amount: 9900 });
    expect(ex.recurring(["가짜식당"])).toBeNull();
    // 앱 이름(네이버 메일)의 낱말로는 맞추지 않는다
    ledger("2030-01-09", "네이버페이 가짜몰", 5000);
    ledger("2030-02-09", "네이버페이 가짜몰", 5000);
    expect(ex.recurring(["", "네이버 가짜서비스 종료 안내"], "네이버 메일")).toBeNull();
  });

  it("사흘 전부터 한 번만 알린다(조용 시간은 알림 엔진이 모음)", async () => {
    ex.add(put({ body: "Fake Trial ends in 5 days" }));
    expect(await ex.tick()).toBe(0);
    now += 2 * 86_400_000;
    expect(await ex.tick()).toBe(1);
    expect(sent[0]).toMatchObject({ kind: "my_turn", title: expect.stringContaining("3일 뒤") as unknown as string });
    expect(await ex.tick()).toBe(0);
  });
});
