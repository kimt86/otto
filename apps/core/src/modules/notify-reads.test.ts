// iPhone 알림 읽기 모듈 시험(O-65): 실제 모듈 목록으로 core 를 만들고 machine /ingest/notify → 가계부 결과 → 읽은 것.
// 리스너는 열지 않는다(Hono request). 알림 원문은 지어낸 값.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";

let core: Core;
let token = "";
beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-notify-reads-mod-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
  token = core.ctx.services.get("phone_notify.token")!.issue();
});
afterEach(() => core.ctx.repo.db.close());

export async function send(c: Core, tok: string, items: Record<string, string>[]): Promise<void> {
  const r = await c.machine.request("/ingest/notify", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${tok}` },
    body: JSON.stringify({ items }),
  });
  expect(r.status).toBe(200);
}

export async function until(f: () => boolean, tries = 100): Promise<void> {
  for (let i = 0; i < tries && !f(); i++) await new Promise((ok) => setTimeout(ok, 10));
}

describe("알림 읽기 모듈", () => {
  it("입구로 받은 알림이 가계부 결과 뒤에 읽힌다(결제는 pay, 대화는 chat)", async () => {
    await send(core, token, [
      { app: "가짜카드", title: "", body: "홍길동 님, 가나 Platinum 승인 \r\n9,000원 일시불, 12/16 12:05 \r\n가나다식당 \r\n누적123,456원", at: "2030-03-04T03:05:30Z" },
      { app: "카카오톡", title: "김가짜", body: "그 책 다 읽었어?", at: "2030-03-04T03:06:00Z" },
    ]);
    const reads = core.ctx.services.get("notify_reads")!;
    await until(() => reads.counts().unread === 0);
    expect(reads.counts()).toMatchObject({ pay: 1, chat: 1, unread: 0 });
  });

  it("B: 나에게 온 부탁은 할 일 후보 한 줄(같은 사람이 1시간 안에 또 보내면 같은 후보), 넣으면 방이 배운다", async () => {
    const now = new Date().toISOString();
    const later = new Date(Date.now() + 10 * 60_000).toISOString();
    await send(core, token, [
      { app: "Gmail", title: "가나 • 채팅", body: "보고서 금일까지 회신 부탁드립니다", at: now },
      { app: "Gmail", title: "가나 • 채팅", body: "급한 건이라 확인 부탁드려요", at: later },
      { app: "Gmail", title: "다라 • 공간 • 가짜팀", body: "@가짜팀장 결재 부탁 드립니다", at: now },
    ]);
    const reads = core.ctx.services.get("notify_reads")!;
    await until(() => reads.counts().unread === 0);
    const cands = core.ctx.services.get("candidates")!.list({ status: "pending" });
    expect(cands.map((c) => ({ kind: c.kind, text: c.text, ref: c.talkRef?.startsWith("notify:") }))).toEqual([{ kind: "todo", text: "보고서 금일까지 회신 부탁드립니다 (가나)", ref: true }]);
    expect(cands[0]!.dueDate).toBe(new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" }));
    const linked = core.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM notify_reads WHERE candidate_id = ?").get(cands[0]!.id) as { n: number };
    expect(linked.n).toBe(2);
    await core.ctx.services.get("candidates")!.accept(cands[0]!.id);
    await until(() => reads.rooms().some((r) => r.level === "high"));
    expect(reads.rooms().find((r) => r.name === "가나")!.level).toBe("high");
  });
});
