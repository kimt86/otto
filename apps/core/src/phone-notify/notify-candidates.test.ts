// iPhone 알림 → 후보함 시험(O-65 B·C) — 지어낸 알림만.
import { beforeEach, describe, expect, it } from "vitest";
import { CandidateStore } from "../candidates/store.ts";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { TodoStore } from "../todos/store.ts";
import { NotifyCandidates, type EventLike } from "./notify-candidates.ts";
import { NotifyReadService } from "./reads.ts";
import { PhoneNotifyStore } from "./store.ts";

const NOW = Date.parse("2030-03-04T01:00:00Z"); // 서울 10:00
let now = NOW;
let repo: Repo;
let phone: PhoneNotifyStore;
let reads: NotifyReadService;
let store: CandidateStore;
let nc: NotifyCandidates;
let events: EventLike[] = [];

beforeEach(() => {
  now = NOW;
  repo = new Repo(openDb(":memory:"));
  const bus = new EventBus(repo);
  const todos = new TodoStore({ repo, bus, now: () => now });
  store = new CandidateStore({ repo, todos, bus, now: () => now });
  phone = new PhoneNotifyStore(repo, null, () => now);
  reads = new NotifyReadService({ repo, phone, now: () => now, waitLedger: false });
  events = [];
  nc = new NotifyCandidates({ reads, candidates: () => store, now: () => now, events: async () => events });
});

const put = (o: { app?: string; title?: string; subtitle?: string; body: string; at?: number }): number => {
  phone.ingest({ app: o.app ?? "카카오톡", title: o.title ?? "", subtitle: o.subtitle ?? "", body: o.body, at: new Date(o.at ?? now).toISOString() });
  const id = phone.recent(1)[0]!.id;
  reads.handle(id);
  return id;
};

describe("알림 → 할 일 후보(B)", () => {
  it("나에게 온 부탁만, 기한 함께, 두 번 돌려도 하나", async () => {
    const a = put({ title: "김가짜", body: "내일까지 자료 확인 부탁드려요" });
    const b = put({ title: "홍길동", subtitle: "가짜 동호회", body: "@누구 결재 부탁 드립니다" });
    const id = (await nc.handle(a))!;
    expect(store.get(id)).toMatchObject({ kind: "todo", text: "내일까지 자료 확인 부탁드려요 (김가짜)", dueDate: "2030-03-05", status: "pending" });
    expect(await nc.handle(a)).toBeNull();
    expect(await nc.handle(b)).toBeNull();
    expect(store.list({ status: "pending" })).toHaveLength(1);
  });

  it("행동이 필요한 만료 안내도 할 일 후보, 그냥 끝난다는 안내는 아님", async () => {
    const a = put({ app: "메시지", title: "+82 1500-0000", body: "[Web발신] [가짜증권] 계좌 만기 및 연장 신청 안내 만기일 2030.05.01" });
    const b = put({ app: "네이버 메일", body: "Fake Browser Reminder: Fake is sunsetting in 7 days" });
    expect(store.get((await nc.handle(a))!)).toMatchObject({ kind: "todo", dueDate: "2030-05-01" });
    expect(await nc.handle(b)).toBeNull();
  });

  it("꺼진 방·지난 기한·따라잡기의 오래된 알림은 넣지 않는다", async () => {
    const a = put({ title: "김가짜", body: "자료 확인 부탁드려요" });
    reads.setMuted(reads.get(a)!.roomId!, true);
    expect(await nc.handle(a)).toBeNull();
    const old = put({ title: "박가짜", body: "자료 확인 부탁드려요", at: NOW - 3 * 86_400_000 });
    expect(await nc.handle(old, { quiet: true })).toBeNull();
    const past = put({ title: "최가짜", body: "어제까지 회신 부탁드립니다", at: NOW - 2 * 86_400_000 });
    expect(await nc.handle(past)).toBeNull();
  });
});

describe("알림 → 약속 후보(C)", () => {
  it("1:1 약속 말은 promise 후보(날짜·시각), 같은 날 약속 말이 또 오면 한 후보, 단톡방에서 남에게 한 말은 아님", async () => {
    const a = put({ title: "김가짜", body: "내일 저녁 7시 어때?" });
    const id = (await nc.handle(a))!;
    expect(store.get(id)).toMatchObject({ kind: "promise", text: "내일 저녁 7시 어때? (김가짜)", dueDate: "2030-03-05", dueTime: "19:00", tentative: true });
    const b = put({ title: "김가짜", body: "내일 저녁 7시 거기서 만나자", at: NOW + 60_000 });
    expect(await nc.handle(b)).toBe(id);
    const c = put({ title: "홍길동", subtitle: "가짜 동호회", body: "토요일 점심 같이 먹을 사람?" });
    expect(await nc.handle(c)).toBeNull();
    // 넣으면 날짜·시각 붙은 할 일(기존 promise 길)
    const { todo } = await store.accept(id);
    expect(todo).toMatchObject({ dueDate: "2030-03-05", dueTime: "19:00" });
  });

  it("그때 일정과 겹치면 글 끝에 표시", async () => {
    events = [{ start: "18:30", end: "20:00", title: "가짜 저녁 모임" }];
    const a = put({ title: "박가짜", body: "내일 저녁 7시 어때?" });
    expect(store.get((await nc.handle(a))!)!.text).toBe("내일 저녁 7시 어때? (박가짜) · 같은 때 일정: 가짜 저녁 모임");
    events = [{ start: "09:00", end: "10:00", title: "가짜 아침 회의" }];
    const b = put({ title: "최가짜", body: "내일 저녁 7시 어때?" });
    expect(store.get((await nc.handle(b))!)!.text).toBe("내일 저녁 7시 어때? (최가짜)");
  });
});
