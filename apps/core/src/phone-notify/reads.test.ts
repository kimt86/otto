// 알림 읽기 바탕 시험(O-65 P0) — 가짜 모델·지어낸 알림만.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import type { ReadModel, ReadModelInput } from "./read-model.ts";
import { NotifyReadService, roomLevel } from "./reads.ts";
import { PhoneNotifyStore } from "./store.ts";

let repo: Repo;
let phone: PhoneNotifyStore;
let bus: EventBus;
let now = Date.parse("2030-03-04T01:00:00Z");
const events: { type: string; data: unknown }[] = [];

beforeEach(() => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-notify-reads-"));
  repo = new Repo(openDb(path.join(dir, "t.db")));
  bus = new EventBus(repo);
  events.length = 0;
  bus.subscribe((e) => {
    if (e.type.startsWith("notify_read")) events.push({ type: e.type, data: e.data });
  });
  now = Date.parse("2030-03-04T01:00:00Z");
  phone = new PhoneNotifyStore(repo, null, () => now);
});
afterEach(() => repo.db.close());

const put = (o: { app?: string; title?: string; subtitle?: string; body: string; at?: string; result?: string | null }): number => {
  phone.ingest({ app: o.app ?? "카카오톡", title: o.title ?? "", subtitle: o.subtitle ?? "", body: o.body, at: o.at ?? new Date(now).toISOString() });
  const id = phone.recent(1)[0]!.id;
  if (o.result !== null) phone.setResult(id, o.result ?? "ignored:not-payment");
  return id;
};

class FakeModel implements ReadModel {
  calls: ReadModelInput[] = [];
  fail = false;
  async read(i: ReadModelInput): Promise<unknown> {
    this.calls.push(i);
    if (this.fail) throw new Error("가짜 실패");
    return { items: i.items.map((it) => ({ id: it.id, kind: /어때/.test(it.text) ? "meeting" : "chat", asks_me: true, due: "2030-03-05", time: "19:00", summary: `요약 ${it.id}` })) };
  }
}

const svcOf = (model: ReadModel | null = null, o: { waitLedger?: boolean } = {}) =>
  new NotifyReadService({ repo, phone, model, bus, now: () => now, ownerName: () => "김주인", waitLedger: o.waitLedger ?? true, batchMs: 60_000 });

describe("알림 읽기", () => {
  it("가계부 결과를 기다리고, 한 번만 읽고, 결제는 가계부 결과를 그대로 쓴다", () => {
    const svc = svcOf();
    const id = put({ title: "김가짜", body: "그 책 다 읽었어?", result: null });
    expect(svc.handle(id)).toBeNull();
    phone.setResult(id, "ignored:not-payment");
    expect(svc.handle(id)).toMatchObject({ kind: "chat", asksMe: true, by: "rule", sender: "김가짜" });
    expect(svc.handle(id)).toBeNull();
    const pay = put({ app: "가짜카드", body: "가짜카드 승인 9,000원 가나다식당", result: "candidate:3" });
    expect(svc.handle(pay)).toMatchObject({ kind: "pay", by: "rule" });
    expect(events.filter((e) => e.type === "notify_read.done")).toHaveLength(2);
  });

  it("따라잡기는 두 번 돌려도 같고, 종류별 수를 센다", async () => {
    const svc = svcOf();
    put({ title: "김가짜", body: "내일 저녁 7시 어때?" });
    put({ app: "메시지", title: "가짜폰", body: "[Web발신] (광고) 가짜 특가 무료거부 080" });
    put({ app: "Gmail", title: "로그인을 시도하는 사람이 본인인지 확인", body: "fake@example.com" });
    put({ title: "홍길동", subtitle: "가짜 동호회", body: "ㅋㅋㅋ" });
    put({ title: "아직", body: "결과 없음", result: null });
    const a = await svc.backfill();
    expect(a).toEqual({ processed: 4, kinds: { meeting: 1, ad: 1, security: 1, chat: 1 } });
    expect(await svc.backfill()).toEqual({ processed: 0, kinds: {} });
    expect(svc.counts()).toMatchObject({ meeting: 1, ad: 1, security: 1, chat: 1, pending: 0, unread: 1 });
    expect(svc.rooms().map((r) => r.name).sort()).toEqual(["가짜 동호회", "가짜폰", "김가짜", "로그인을 시도하는 사람이 본인인지 확인"].sort());
  });

  it("모델: 같은 방은 한 묶음, 광고·보안·맞장구는 안 보냄, 꺼진 방은 안 보냄", async () => {
    const model = new FakeModel();
    const svc = svcOf(model);
    const a = put({ title: "김가짜", body: "내일 저녁 7시 어때?" });
    const b = put({ title: "김가짜", body: "그 책 다 읽었어?", at: new Date(now + 60_000).toISOString() });
    put({ app: "메시지", title: "가짜폰", body: "[Web발신] (광고) 가짜 무료거부 080" });
    put({ app: "Gmail", title: "로그인을 시도하는 사람이 본인인지 확인", body: "fake@example.com" });
    put({ title: "홍길동", subtitle: "가짜 동호회", body: "이모티콘을 보냈습니다." });
    for (const n of phone.recent(10)) svc.handle(n.id);
    expect(svc.get(a)!.by).toBe("pending");
    expect(model.calls).toHaveLength(0);
    await svc.flush();
    expect(model.calls).toHaveLength(1);
    expect(model.calls[0]!.items.map((i) => i.id).sort()).toEqual([a, b].sort());
    expect(svc.get(a)).toMatchObject({ kind: "meeting", by: "model", dueDate: "2030-03-05", dueTime: "19:00", summary: `요약 ${a}` });
    expect(svc.get(b)).toMatchObject({ kind: "chat", by: "model" });
    // 꺼진 방
    const room = svc.get(a)!.roomId!;
    svc.setMuted(room, true);
    const c = put({ title: "김가짜", body: "모레 점심 어때?", at: new Date(now + 120_000).toISOString() });
    expect(svc.handle(c)).toMatchObject({ kind: "meeting", by: "rule" });
    await svc.flush();
    expect(model.calls).toHaveLength(1);
  });

  it("모델이 실패하면 규칙 읽기 그대로(by rule), 다시 켜면 기다리던 것을 다시 묶는다", async () => {
    const model = new FakeModel();
    model.fail = true;
    const svc = svcOf(model);
    const a = put({ title: "김가짜", body: "내일 저녁 7시 어때?" });
    svc.handle(a);
    await svc.flush();
    expect(svc.get(a)).toMatchObject({ kind: "meeting", by: "rule", dueDate: "2030-03-05" });
    // 꺼지기 전 pending 이던 것
    const b = put({ title: "김가짜", body: "그 책 다 읽었어?" });
    svc.handle(b);
    svc.stop();
    model.fail = false;
    const again = svcOf(model);
    await again.backfill();
    expect(again.get(b)).toMatchObject({ by: "model" });
  });

  it("후보를 넣고 버리면 방이 배운다 · 이름이 같은 목소리는 제안만 · 원문이 지워지면 읽은 것도 지워진다", () => {
    repo.db.prepare("INSERT INTO voices (name, source, vec, created_at, last_at) VALUES ('김가짜', 'heard', x'00', 't', 't')").run();
    const svc = svcOf();
    const a = put({ title: "김가짜", body: "그 책 다 읽었어?" });
    const r = svc.handle(a)!;
    expect(svc.room(r.roomId!)!.voice).toMatchObject({ name: "김가짜" });
    expect(svc.room(r.roomId!)!.level).toBe("normal");
    svc.linkCandidate(a, 41);
    svc.learn(41, "accepted");
    expect(svc.room(r.roomId!)!.level).toBe("high");
    expect(roomLevel({ muted: false, accepted: 0, dropped: 3, received: 10 })).toBe("low");
    expect(roomLevel({ muted: true, accepted: 5, dropped: 0, received: 10 })).toBe("muted");
    expect(svc.close(a)).toBe(true);
    expect(svc.close(a)).toBe(false);
    now += 31 * 86_400_000;
    phone.prune();
    expect(svc.get(a)).toBeNull();
    expect(svc.rooms()).toHaveLength(1);
  });

  it("놓친 것(D): 방별(중요도 높은 방 먼저, 1:1 먼저), 앞 셋 방은 셋까지 펼침, 꺼진 방·결제·광고 빼고, 물음은 「확인」으로 닫힌다", () => {
    const svc = svcOf();
    const at = (m: number) => new Date(now + m * 60_000).toISOString();
    for (let i = 0; i < 4; i++) put({ title: `가${i}`, subtitle: "가짜 단톡", body: `이야기 ${i}번 길게 이어지는 말입니다`, at: at(i) });
    const q = put({ title: "김가짜", body: "그 책 다 읽었어?", at: at(5) });
    put({ title: "박가짜", body: "오늘 날씨 좋다 산책 갈 만하네", at: at(6) });
    const off = put({ title: "꺼짐", subtitle: "꺼진 단톡", body: "아무 말이나 길게 해 봅니다", at: at(7) });
    put({ app: "가짜카드", body: "승인 9,000원", result: "ledger:created:1", at: at(8) });
    put({ app: "메시지", title: "가짜폰", body: "[Web발신] (광고) 특가 무료거부 080", at: at(9) });
    for (const n of phone.recent(20)) svc.handle(n.id);
    svc.setMuted(svc.get(off)!.roomId!, true);
    const m = svc.missed(new Date(now - 1).toISOString(), at(60))!;
    expect(m.total).toBe(6);
    expect(m.rooms.map((r) => [r.name, r.count, r.lines.length])).toEqual([
      ["김가짜", 1, 1],
      ["박가짜", 1, 1],
      ["가짜 단톡", 4, 3],
    ]);
    expect(m.rooms[2]!.lines[0]).toMatch(/^가\d: 이야기/);
    expect(m.questions).toEqual([{ id: q, room: "김가짜", sender: "", text: "그 책 다 읽었어?", at: at(5) }]);
    // 넣은 후보가 있는 방은 중요도 high → 맨 앞
    svc.linkCandidate(phone.recent(20).find((n) => n.subtitle === "가짜 단톡")!.id, 7);
    svc.learn(7, "accepted");
    expect(svc.missed(new Date(now - 1).toISOString(), at(60))!.rooms[0]!.name).toBe("가짜 단톡");
    svc.close(q);
    expect(svc.openQuestions(at(60))).toEqual([]);
    // 조용한 때
    expect(svc.missed(at(100), at(200))).toBeNull();
  });
});
