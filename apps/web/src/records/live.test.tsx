// G3-2: 열린 기록 앱 화면(가계부)이 core 변경 이벤트에 다시 읽기. records.changed 는 그 앱일 때만, records.line 은 그 앱에 넣었을 때,
// 연달아 와도 한 번, 고치는 중인 입력 창이 열려 있으면 닫힐 때까지 미룬다. 가짜 API(test-fake-api.ts)·가짜 이벤트·손 타이머. 시험 자료는 모두 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { relayData, type DataEvent } from "../live-data.ts";
import { manualTimers } from "../test-timers.ts";
import { loadRows, recordsLive } from "./app-flow.ts";
import { LedgerBody } from "./ledger/ledger-app.tsx";
import type { Row } from "./model.ts";
import { homeAppsEvent } from "./space.tsx";
import { installFakeApi, REGISTRY } from "./test-fake-api.ts";

afterEach(() => vi.unstubAllGlobals());

const ledger = REGISTRY.find((a) => a.app === "ledger")!;
const settle = () => new Promise((r) => setTimeout(r, 0));
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

function screen(busy: () => boolean = () => false) {
  const api = installFakeApi();
  api.records.set("ledger", [{ id: 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: "2026-12-08", kind: "expense", amount: 12000, category: "식비", memo: "가짜 김치찌개" } as never]);
  const st = { rows: [] as Row[] };
  const target = new EventTarget();
  const t = manualTimers();
  const reads = () => api.calls.filter((c) => c.method === "GET" && c.path.startsWith("/api/records/ledger")).length;
  const r = recordsLive({ app: "ledger", reload: async () => void (st.rows = await loadRows(ledger)), busy, target, setTimer: t.setTimer, clearTimer: t.clearTimer });
  const send = (type: DataEvent["type"], data: Record<string, unknown> = {}) => relayData({ type, data }, target);
  const add = (id: number, amount: number, memo: string) =>
    api.records.get("ledger")!.push({ id, sourceLineId: 7, extId: null, createdAt: "", updatedAt: "", date: "2026-12-08", kind: "expense", amount, category: "식비", memo } as never);
  return { api, st, t, r, send, add, reads };
}

describe("열린 가계부가 core 변경 이벤트에 다시 읽기(G3-2)", () => {
  it("records.changed {app:ledger} 에 목록을 다시 읽어 새 줄이 보이고, 다른 앱 이벤트에는 읽지 않는다", async () => {
    const s = screen();
    s.add(2, 3300, "가짜 간식");
    s.send("records.changed", { app: "diary", id: 5, op: "created" });
    s.send("records.changed", { app: "custom:3", op: "created" });
    s.send("todos.changed", { id: 1 });
    expect(s.t.pending()).toBe(0);
    s.send("records.changed", { app: "ledger", id: 2, op: "created" });
    s.t.flush();
    await settle();
    expect(s.reads()).toBe(1);
    expect(text(renderToStaticMarkup(<LedgerBody rows={s.st.rows} month="2026-12" onOpen={() => {}} />))).toContain("가짜 간식");
  });

  it("한 줄 기록(records.line → 가계부)과 그 기록의 records.changed 가 연달아 와도 한 번", async () => {
    const s = screen();
    s.add(2, 3300, "가짜 간식");
    s.send("records.changed", { app: "ledger", id: 2, op: "created" });
    s.send("records.line", { id: 7, status: "applied", made: [{ app: "ledger", id: 2 }] });
    s.t.flush();
    await settle();
    expect(s.reads()).toBe(1);
    s.send("records.line", { id: 8, status: "applied", made: [{ app: "meal", id: 3 }] });
    expect(s.t.pending()).toBe(0);
    s.send("records.line", { id: 7, status: "undone", made: [] });
    s.t.flush();
    await settle();
    expect(s.reads()).toBe(2);
  });

  it("고치는 중인 입력 창이 열려 있으면(data-nl-editing) 닫힐 때까지 다시 읽지 않는다", async () => {
    let editing = true;
    const s = screen(() => editing);
    s.send("records.changed", { app: "ledger", id: 2, op: "created" });
    s.t.flush();
    await settle();
    expect(s.reads()).toBe(0);
    editing = false;
    s.t.flush();
    await settle();
    expect(s.reads()).toBe(1);
    s.r.stop();
    s.send("records.changed", { app: "ledger" });
    expect(s.t.pending()).toBe(0);
  });

  it("기록 첫 화면 앱 목록은 직접 만드는 앱이 생기거나 지워질 때만 다시 읽는다", () => {
    expect(homeAppsEvent({ type: "records.changed", data: { app: "custom:4", op: "app.created" } })).toBe(true);
    expect(homeAppsEvent({ type: "records.changed", data: { app: "custom:4", op: "app.deleted" } })).toBe(true);
    expect(homeAppsEvent({ type: "records.changed", data: { app: "ledger", op: "created" } })).toBe(false);
  });
});
