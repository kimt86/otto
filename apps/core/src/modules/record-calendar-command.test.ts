// 「오토야 오늘·내일 일정 뭐 있어」 읽기가 기록 캘린더 일정도 읽는다(H3-2). 시험 자료는 모두 가짜. 시계 2026-12-08(화) 10:00 KST.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { KEYCHAIN_NAMES } from "../config.ts";
import { CommandService } from "../command/service.ts";
import { buildCore, type Core } from "../core.ts";
import { createGoogleModule } from "./google.ts";
import { MODULES } from "./index.ts";

const OWNER = "owner@example.com";
const NOW = Date.parse("2026-12-08T10:00:00+09:00");
let core: Core | null = null;
afterEach(() => {
  core?.ctx.repo.db.close();
  core = null;
});

type Gev = { id: string; summary: string; start: { dateTime: string }; end?: { dateTime: string } };

/** google: "off" = 연결 없음, "fail" = 연결됐지만 500, 아니면 그 일정들(질문한 날짜가 맞는 것만) */
async function make(opts: { google: "off" | "fail" | Gev[]; records?: boolean }) {
  const dir = mkdtempSync(path.join(tmpdir(), "otto-reccmd-"));
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    if (u.startsWith("https://oauth2.googleapis.com/token")) return Response.json({ access_token: "at", expires_in: 3600 });
    if (u.includes("/calendar/v3/calendars/primary/events") && (init?.method ?? "GET") === "GET") {
      if (opts.google === "fail") return Response.json({ error: { code: 500, message: "가짜 오류" } }, { status: 500 });
      const q = new URL(u).searchParams.get("timeMin") ?? "";
      const day = new Date(Date.parse(q) + 9 * 3600_000).toISOString().slice(0, 10);
      const items = (opts.google as Gev[]).filter((e) => e.start.dateTime.startsWith(day));
      return Response.json({ items });
    }
    return new Response("{}", { status: 404 });
  }) as typeof fetch;
  core = await buildCore({
    env: { OTTO_DATA_DIR: dir, OTTO_SECRETS: "memory", OTTO_TEST_MODE: "1", OTTO_ACCESS: "off", OTTO_BACKGROUND: "off", OTTO_OWNER_EMAIL: OWNER, OTTO_POLICY_FILE: path.join(dir, "policy.yaml") },
    modules: MODULES.filter((m) => m.name !== "mcp").map((m) => (m.name === "google" ? createGoogleModule({ fetch: fakeFetch }) : m)),
    now: () => NOW,
    pushSender: async () => {},
    log: () => {},
  });
  const c = core;
  if (opts.google !== "off") {
    await c.ctx.services.get("google")!.auth.setClient("123-abc.apps.googleusercontent.com", "sec");
    await c.ctx.secrets.set(KEYCHAIN_NAMES.googleOauthGrant, JSON.stringify({ refreshToken: "rt", email: OWNER, scopes: [], connectedAt: "2026-12-08T00:00:00.000Z" }));
  }
  const add = (row: Record<string, unknown>) => c.ctx.services.get("records")!.create("calendar", row as never);
  // records 없음 = 기록 일정 읽는 길을 주입하지 않은 서비스(기록 캘린더가 없는 core 와 같은 길 — recordsOn 이 null)
  const svc = opts.records === false ? new CommandService({ repo: c.ctx.repo, approvals: c.ctx.approvals, notify: c.ctx.notify, bus: c.ctx.bus, tools: () => c.ctx.services.get("agent")?.tools, recordsOn: () => null, now: c.ctx.now, log: () => {} }) : c.ctx.services.get("commands")!;
  const ask = (text: string) => svc.handle({ text, via: "input", wake: true });
  return { c, add, ask };
}

describe("말 명령 일정 읽기 — 기록 캘린더도(H3-2)", () => {
  it("(a) Google 미연결 + 기록 일정 오늘 1개 → read, 답에 제목·시각", async () => {
    const t = await make({ google: "off" });
    t.add({ title: "가짜 모임", date: "2026-12-08", startTime: "21:00", endTime: "22:00" });
    const r = await t.ask("오토야 오늘 일정 뭐 있어");
    expect(r.status).toBe("read");
    expect(r.text).toContain("가짜 모임");
    expect(r.text).toContain("21:00");
    expect(r.run?.status).toBe("done");
    expect(t.c.ctx.repo.listAudit().some((e) => e.action === "command.read")).toBe(true);
  });

  it("(b) Google 일정 + 기록 일정 → 둘 다 시작 순으로 한 번씩", async () => {
    const t = await make({
      google: [
        { id: "g1", summary: "가짜 점심", start: { dateTime: "2026-12-08T12:00:00+09:00" }, end: { dateTime: "2026-12-08T13:00:00+09:00" } },
        { id: "g2", summary: "가짜 저녁", start: { dateTime: "2026-12-08T19:00:00+09:00" } },
      ],
    });
    t.add({ title: "가짜 모임", date: "2026-12-08", startTime: "15:00" });
    const r = await t.ask("오토야 오늘 일정 뭐 있어");
    expect(r.status).toBe("read");
    const text = r.text ?? "";
    const names = ["가짜 점심", "가짜 모임", "가짜 저녁"];
    const pos = names.map((s) => text.indexOf(s));
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect(pos).toEqual([...pos].sort((a, b) => a - b));
    for (const s of names) expect(text.split(s)).toHaveLength(2);
  });

  it("(c) 매주 반복 기록 일정이 내일 일정에 펼쳐진다", async () => {
    const t = await make({ google: "off" });
    t.add({ title: "주간 모임", date: "2026-11-25", startTime: "19:00", repeat: "weekly" }); // 수요일마다
    const r = await t.ask("오토야 내일 일정 알려줘");
    expect(r.status).toBe("read");
    expect(r.text).toContain("주간 모임");
    expect(r.text).toContain("19:00");
    expect((await t.ask("오토야 오늘 일정 뭐 있어")).text).not.toContain("주간 모임");
  });

  it("(d) Google 미연결 + 기록 일정 0개(기록 캘린더는 있음) → 실패 아닌 빈 답", async () => {
    const t = await make({ google: "off" });
    const r = await t.ask("오토야 오늘 일정 뭐 있어");
    expect(r.status).toBe("read");
    expect(r.text).toContain("일정 없어요");
  });

  it("Google 이 실패해도 기록 일정이 있으면 기록만으로 답한다", async () => {
    const t = await make({ google: "fail" });
    t.add({ title: "가짜 모임", date: "2026-12-08", startTime: "21:00" });
    const r = await t.ask("오토야 오늘 일정 뭐 있어");
    expect(r.status).toBe("read");
    expect(r.text).toContain("가짜 모임");
  });

  it("(e) Google 실패 + records 서비스 없음 → 기존처럼 failed", async () => {
    const t = await make({ google: "fail", records: false });
    const started = Date.now();
    expect((await t.ask("오토야 오늘 일정 뭐 있어")).status).toBe("failed");
    // Google 5xx 때 말 명령은 몇 초 안에 failed(C1-4: 다시 부르기 0.25·0.75초)
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("(e') Google 미연결 + records 서비스 없음 → 기존처럼 failed(Google 다시 연결 필요)", async () => {
    const t = await make({ google: "off", records: false });
    const r = await t.ask("오토야 오늘 일정 뭐 있어");
    expect(r.status).toBe("failed");
    expect(r.text).toContain("Google 다시 연결 필요");
  });

  it("(f) 안경 heard() 는 읽기에 null, 할 일 읽기는 그대로", async () => {
    const t = await make({ google: "off" });
    t.add({ title: "가짜 모임", date: "2026-12-08", startTime: "21:00" });
    expect(await t.c.ctx.services.get("commands")!.heard("오늘 일정 뭐 있어", "glass")).toBeNull();
    const r = await t.ask("오토야 오늘 할 일 뭐 있어");
    expect(r.run?.action).toBe("todos.todo_list");
  });
});
