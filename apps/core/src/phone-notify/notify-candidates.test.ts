// iPhone 알림 → 후보함 시험(O-65 B·C) — 지어낸 알림만.
import { beforeEach, describe, expect, it } from "vitest";
import { CandidateStore } from "../candidates/store.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { TodoStore } from "../todos/store.ts";
import { NotifyCandidates } from "./notify-candidates.ts";
import { NotifyReadService } from "./reads.ts";
import { PhoneNotifyStore } from "./store.ts";

const NOW = Date.parse("2030-03-04T01:00:00Z"); // 서울 10:00
let now = NOW;
let repo: Repo;
let phone: PhoneNotifyStore;
let reads: NotifyReadService;
let store: CandidateStore;
let nc: NotifyCandidates;

beforeEach(() => {
  now = NOW;
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const todos = new TodoStore({ repo, bus, now: () => now });
  store = new CandidateStore({ repo, todos, bus, now: () => now });
  phone = new PhoneNotifyStore(repo, null, () => now);
  reads = new NotifyReadService({ repo, phone, now: () => now, waitLedger: false });
  nc = new NotifyCandidates({ reads, candidates: () => store, now: () => now });
});

const put = (o: { app?: string; title?: string; subtitle?: string; body: string; at?: number }): number => {
  phone.ingest({ app: o.app ?? "카카오톡", title: o.title ?? "", subtitle: o.subtitle ?? "", body: o.body, at: new Date(o.at ?? now).toISOString() });
  const id = phone.recent(1)[0]!.id;
  reads.handle(id);
  return id;
};

describe("알림 → 할 일 후보(B)", () => {
  it("나에게 온 부탁만, 기한 함께, 두 번 돌려도 하나", () => {
    const a = put({ title: "김가짜", body: "내일까지 자료 확인 부탁드려요" });
    const b = put({ title: "홍길동", subtitle: "가짜 동호회", body: "@누구 결재 부탁 드립니다" });
    const id = nc.handle(a)!;
    expect(store.get(id)).toMatchObject({ kind: "todo", text: "내일까지 자료 확인 부탁드려요 (김가짜)", dueDate: "2030-03-05", status: "pending" });
    expect(nc.handle(a)).toBeNull();
    expect(nc.handle(b)).toBeNull();
    expect(store.list({ status: "pending" })).toHaveLength(1);
  });

  it("행동이 필요한 만료 안내도 할 일 후보, 그냥 끝난다는 안내는 아님", () => {
    const a = put({ app: "메시지", title: "+82 1500-0000", body: "[Web발신] [가짜증권] 계좌 만기 및 연장 신청 안내 만기일 2030.05.01" });
    const b = put({ app: "네이버 메일", body: "Fake Browser Reminder: Fake is sunsetting in 7 days" });
    expect(store.get(nc.handle(a)!)).toMatchObject({ kind: "todo", dueDate: "2030-05-01" });
    expect(nc.handle(b)).toBeNull();
  });

  it("꺼진 방·지난 기한·따라잡기의 오래된 알림은 넣지 않는다", () => {
    const a = put({ title: "김가짜", body: "자료 확인 부탁드려요" });
    reads.setMuted(reads.get(a)!.roomId!, true);
    expect(nc.handle(a)).toBeNull();
    const old = put({ title: "박가짜", body: "자료 확인 부탁드려요", at: NOW - 3 * 86_400_000 });
    expect(nc.handle(old, { quiet: true })).toBeNull();
    const past = put({ title: "최가짜", body: "어제까지 회신 부탁드립니다", at: NOW - 2 * 86_400_000 });
    expect(nc.handle(past)).toBeNull();
  });
});
