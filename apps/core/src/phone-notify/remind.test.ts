// iPhone 알림 다시 알림 시험(O-65 E) — 지어낸 알림만.
import { beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import type { NotifyInput } from "../notify/engine.ts";
import { NotifyReadService } from "./reads.ts";
import { NotifyReminder, REMIND_DAILY_CAP } from "./remind.ts";
import { PhoneNotifyStore } from "./store.ts";

const NOW = Date.parse("2030-03-04T01:00:00Z"); // 서울 3/4 10:00
let now = NOW;
let repo: Repo;
let phone: PhoneNotifyStore;
let reads: NotifyReadService;
let rem: NotifyReminder;
let sent: NotifyInput[] = [];
let glass: string[] = [];

beforeEach(() => {
  now = NOW;
  sent = [];
  glass = [];
  repo = new Repo(openDb(":memory:"));
  phone = new PhoneNotifyStore(repo, null, () => now);
  reads = new NotifyReadService({ repo, phone, now: () => now, waitLedger: false });
  rem = new NotifyReminder({ repo, reads, now: () => now, notify: async (i) => void sent.push(i), glasses: (t) => void glass.push(t) });
});

const put = (o: { app?: string; title?: string; subtitle?: string; body: string; at?: number }): number => {
  phone.ingest({ app: o.app ?? "카카오톡", title: o.title ?? "", subtitle: o.subtitle ?? "", body: o.body, at: new Date(o.at ?? now).toISOString() });
  // 받은 때 차례가 아니라 마지막에 넣은 것(지난 시각 알림도)
  const id = (repo.db.prepare("SELECT MAX(id) AS id FROM phone_notifications").get() as { id: number }).id;
  reads.handle(id);
  return id;
};
/** 그 알림의 방을 자주 챙김(high)으로 */
const important = (id: number) => repo.db.prepare("UPDATE notify_rooms SET accepted = 2 WHERE id = ?").run(reads.get(id)!.roomId);

describe("다시 알림", () => {
  it("자주 챙기는 방의 1:1 말은 푸시와 안경으로 한 번, 보통 방은 아님", async () => {
    const a = put({ title: "김가짜", body: "그 책 다 읽었어?" });
    expect(await rem.handle(a)).toBeNull(); // 처음 방은 보통
    important(a);
    const b = put({ title: "김가짜", body: "오늘 시간 돼?", at: now + 1000 });
    expect(await rem.handle(b)).toBe("important");
    expect(sent[0]).toMatchObject({ kind: "my_turn", title: "김가짜의 알림", body: "오늘 시간 돼?", ref: `notify-remind:${b}` });
    expect(glass).toEqual(["김가짜의 알림 — 오늘 시간 돼?"]);
    expect(await rem.handle(b)).toBeNull(); // 이미 알림
    // 같은 방 30분 안은 다시 안 함
    expect(await rem.handle(put({ title: "김가짜", body: "답 줘", at: now + 2000 }))).toBeNull();
  });

  it("오늘까지인 나에게 온 부탁은 방 중요도와 상관없이", async () => {
    const a = put({ title: "박가짜", body: "오늘까지 자료 확인 부탁드려요" });
    expect(await rem.handle(a)).toBe("due_today");
    expect(sent[0]!.title).toBe("오늘까지 · 박가짜의 부탁");
    const b = put({ title: "최가짜", body: "내일까지 자료 확인 부탁드려요" });
    expect(await rem.handle(b)).toBeNull();
  });

  it("꺼진 방·광고·따라잡기·오래된 알림은 아님", async () => {
    const a = put({ title: "홍길동", body: "오늘까지 회신 부탁드립니다" });
    reads.setMuted(reads.get(a)!.roomId!, true);
    expect(await rem.handle(a)).toBeNull();
    const b = put({ title: "정가짜", body: "오늘까지 회신 부탁드립니다" });
    expect(await rem.handle(b, { quiet: true })).toBeNull();
    const c = put({ title: "윤가짜", body: "오늘까지 회신 부탁드립니다", at: NOW - 3_600_000 });
    expect(await rem.handle(c)).toBeNull();
    const d = put({ app: "네이버 메일", body: "(광고) 가짜몰 오늘까지 특가" });
    expect(await rem.handle(d)).toBeNull();
    expect(sent).toEqual([]);
  });

  it("하루 5건까지(다음 날 다시)", async () => {
    const names = ["가가", "나나", "다다", "라라", "마마", "바바", "사사"];
    const got: (string | null)[] = [];
    for (const n of names) got.push(await rem.handle(put({ title: `${n}가짜`, body: "오늘까지 확인 부탁드려요" })));
    expect(got.filter(Boolean)).toHaveLength(REMIND_DAILY_CAP);
    expect(rem.sentToday()).toBe(REMIND_DAILY_CAP);
    now += 86_400_000;
    expect(rem.sentToday()).toBe(0);
    expect(await rem.handle(put({ title: "아아가짜", body: "오늘까지 확인 부탁드려요" }))).toBe("due_today");
  });
});
