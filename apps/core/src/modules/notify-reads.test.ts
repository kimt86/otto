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
});
