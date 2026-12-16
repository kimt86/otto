// iPhone 알림 → 가계부 모듈 시험(O-57 N6~N8): 실제 모듈 목록으로 core 를 만들고 machine /ingest/notify → 버스 → 가계부 줄,
// web POST /api/notify-ledger/:id/undo. 리스너는 열지 않는다(Hono request). 알림 원문은 지어낸 값.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCore, type Core } from "../core.ts";
import { MODULES } from "./index.ts";

let core: Core;
beforeEach(async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-notify-ledger-"));
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off" },
    modules: MODULES,
    log: () => {},
  });
});
afterEach(() => core.ctx.repo.db.close());

const BODY = "홍길동 님, 가나 Platinum 승인 \r\n9,000원 일시불, 12/16 12:05 \r\n가나다식당 \r\n누적123,456원";

describe("알림 가계부 모듈", () => {
  it("입구로 받은 결제 알림이 버스로 가계부 줄이 되고, 되돌리기 경로로 사라진다", async () => {
    const token = core.ctx.services.get("phone_notify.token")!.issue();
    const r = await core.machine.request("/ingest/notify", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ app: "가나카드", title: "", body: BODY, at: "2026-12-16T03:05:30Z" }),
    });
    expect(r.status).toBe(200);
    const phone = core.ctx.services.get("phone_notify")!;
    let id = 0;
    for (let i = 0; i < 50 && !id; i++) {
      await new Promise((ok) => setTimeout(ok, 10));
      const n = phone.recent(1)[0];
      if (n?.result) id = n.id;
    }
    expect(phone.get(id)!.result).toMatch(/^ledger:created:\d+$/);
    expect(core.ctx.repo.db.prepare("SELECT amount, memo FROM rec_ledger").all()).toEqual([{ amount: 9000, memo: "가나다식당" }]);
    const u = await core.web.request(`/api/notify-ledger/${id}/undo`, { method: "POST" });
    expect(u.status).toBe(200);
    expect(core.ctx.repo.db.prepare("SELECT COUNT(*) AS n FROM rec_ledger").get()).toEqual({ n: 0 });
    expect((await core.web.request(`/api/notify-ledger/${id}/undo`, { method: "POST" })).status).toBe(409);
    expect((await core.web.request(`/api/notify-ledger/99999/undo`, { method: "POST" })).status).toBe(404);
  });
});
