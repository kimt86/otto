// 심부름(O-31) 사실 셈 · 알림 · 서비스 묶음·「확인함」.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { migrate } from "../db/db.ts";
import type { AsideCli, AsideTurn } from "./aside-cli.ts";
import { asideRoutes } from "../api/aside.ts";
import { askLine, CHECK_DAYS, errandFacts, errandNotice, resultLine, settle, type Errand } from "./errand.ts";
import { TaskService } from "./service.ts";

const answer = (text: string) => ({ role: "aside" as const, kind: "answer" as const, text });

describe("한 줄 결과 · 물음", () => {
  it("resultLine: 첫 뜻 있는 줄(머리표·목록·굵게·코드·그림 뗌), 없으면 null", () => {
    expect(resultLine("## 세 곳을 찾았어요\n\n- **서울숲** 놀이터")).toBe("세 곳을 찾았어요");
    expect(resultLine("## 요약\n\n세 곳 모두 **토요일**에 와요.")).toBe("세 곳 모두 토요일에 와요.");
    expect(resultLine("```js\nx\n```\n![a](b.png)\n\n- 하나")).toBe("하나");
    expect(resultLine("| a | b |\n|---|---|\n")).toBeNull();
    expect(resultLine(null)).toBeNull();
    expect(resultLine("가".repeat(300))!.length).toBe(140);
  });
  it("askLine: 마지막 두 줄 안의 물음 꼴(물음표 · 「~할까요」 · 「알려 주세요」), 맺음 인사는 뺌", () => {
    expect(askLine("세 곳을 찾았어요.\n\n어느 날짜로 예약할까요?")).toBe("세 곳을 찾았어요. 어느 날짜로 예약할까요?");
    expect(askLine("서울숲·어린이대공원·과학관 세 곳을 찾았어요.\n\n어린이대공원 먹이 주기 체험을 토요일 10시로 예약할까요?")).toBe("어린이대공원 먹이 주기 체험을 토요일 10시로 예약할까요?");
    expect(askLine("결제 직전이에요.\n결제를 진행할까요")).toBe("결제 직전이에요. 결제를 진행할까요");
    expect(askLine("로그인이 필요해요. 아이디로 로그인해 주세요.")).toBe("로그인이 필요해요. 아이디로 로그인해 주세요.");
    expect(askLine("다 했어요.\n\n더 필요하시면 알려 주세요.")).toBeNull();
    expect(askLine("다 했어요.\n\n다른 것도 더 도와드릴까요?")).toBeNull();
    expect(askLine("표로 정리했어요.\n\n- 끝")).toBeNull();
    expect(askLine("Which date works?\n\nAnything else?")).toBe("Which date works?");
  });
});

describe("errandFacts", () => {
  const done = { status: "done" as const, error: null };
  it("실패 → 확인 필요(까닭은 오류 한 줄)", () => {
    expect(errandFacts({ status: "failed", error: "Aside\n오류" }, null, null)).toMatchObject({ state: "check", why: "failed", ask: "Aside 오류" });
  });
  it("끝남 + 마지막 말이 물음으로 끝난 답 → 확인 필요(동의 낱말이면 consent)", () => {
    expect(errandFacts(done, answer(""), "어느 날로 할까요?")).toMatchObject({ state: "check", why: "asks", ask: "어느 날로 할까요?" });
    expect(errandFacts(done, answer(""), "장바구니에 담았어요.\n결제할까요?")).toMatchObject({ state: "check", why: "consent" });
    expect(errandFacts(done, answer(""), "메시지를 이대로 보낼까요?")).toMatchObject({ why: "consent" });
    // 동의 낱말은 물음 자체에서만(앞 줄의 「로그인」은 세지 않음)
    expect(errandFacts(done, answer(""), "로그인 없이 찾았어요.\n어느 날로 할까요?")).toMatchObject({ why: "asks" });
  });
  it("물음이 아니거나 마지막 말이 내 말이면 끝남, 하는 중·멈춤은 그대로", () => {
    expect(errandFacts(done, answer(""), "## 찾았어요\n서울숲")).toMatchObject({ state: "done", why: null, result: "서울숲" });
    expect(errandFacts(done, { role: "me", kind: "say" }, "어느 날로 할까요?").state).toBe("done");
    expect(errandFacts({ status: "running", error: null }, null, null).state).toBe("running");
    expect(errandFacts({ status: "stopped", error: null }, null, null).state).toBe("stopped");
  });
  it("settle: 확인함이거나 CHECK_DAYS 넘게 조용하면 끝남 묶음(settled)", () => {
    const f = errandFacts({ status: "failed", error: "x" }, null, null);
    const now = Date.parse("2026-12-11T00:00:00Z");
    expect(settle(f, { seen: false, updatedAt: "2026-12-10T00:00:00Z", now }).state).toBe("check");
    expect(settle(f, { seen: true, updatedAt: "2026-12-10T00:00:00Z", now })).toMatchObject({ state: "done", settled: true, why: "failed" });
    expect(settle(f, { seen: false, updatedAt: new Date(now - (CHECK_DAYS + 1) * 86_400_000).toISOString(), now }).settled).toBe(true);
  });
});

describe("errandNotice", () => {
  const base: Errand = {
    id: "c1",
    asideId: "s",
    account: null,
    source: "otto",
    title: "주말 갈 곳",
    status: "done",
    error: null,
    progress: null,
    projectId: null,
    turnAt: "2026-12-11T01:00:00Z",
    createdAt: "",
    updatedAt: "",
    state: "done",
    settled: false,
    why: null,
    ask: null,
    result: "세 곳을 찾았어요",
  };
  it("끝남: 조용 시간을 따름(live 아님), 누르면 그 심부름, ref 는 차례마다 하나", () => {
    expect(errandNotice(base)).toEqual({ kind: "my_turn", live: false, title: "심부름 · 끝났어요", body: "주말 갈 곳 — 세 곳을 찾았어요", url: "/#/errands/c/c1", tag: "errand-c1", ref: "errand:c1:2026-12-11T01:00:00Z" });
  });
  it("확인 필요는 live, 동의면 「승인이 필요해요」", () => {
    expect(errandNotice({ ...base, state: "check", why: "consent", ask: "결제할까요?" })).toMatchObject({ live: true, title: "심부름 · 승인이 필요해요", body: "주말 갈 곳 — 결제할까요?" });
    expect(errandNotice({ ...base, state: "check", why: "failed", ask: "오류" })!.title).toBe("심부름 · 실패했어요");
  });
  it("멈춤 · 하는 중 · 맥에서 직접 한 대화 · 마스터가 맡긴 것은 알리지 않음", () => {
    expect(errandNotice({ ...base, state: "stopped" })).toBeNull();
    expect(errandNotice({ ...base, state: "running" })).toBeNull();
    expect(errandNotice({ ...base, source: "aside" })).toBeNull();
    expect(errandNotice({ ...base, source: "master" })).toBeNull();
  });
});

describe("TaskService 심부름", () => {
  function make(answer: string) {
    const db = new DatabaseSync(":memory:");
    migrate(db);
    const cli = {
      exec: async (): Promise<AsideTurn> => ({ id: "ses_1", outcome: "completed", answer, error: null }),
      profiles: async () => ({ profiles: [], defaultAccount: null }),
      sessions: async () => [],
      inspect: async () => ({ status: "idle", answer: null, error: null, title: null }),
      archive: async () => {},
      killAll: () => {},
    } as unknown as AsideCli;
    const events: string[] = [];
    const audits: string[] = [];
    const svc = new TaskService({ db, cli, publish: (t) => events.push(t), audit: (_a, action) => audits.push(action), pollMs: 5, syncEveryMs: 0 });
    return { svc, events, audits };
  }
  it("물음으로 끝난 답은 확인 필요, 「확인함」 뒤 끝남 묶음(수에서 빠짐), 끝날 때 훅이 사실을 읽을 수 있음", async () => {
    const { svc, audits } = make("장바구니에 담았어요.\n\n결제할까요?");
    const seen: string[] = [];
    svc.onChatFinished((c) => seen.push(svc.errand(c.id)!.state));
    const c = svc.start("기저귀 주문해 줘");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    expect(seen).toEqual(["check"]);
    expect(svc.errand(c.id)).toMatchObject({ state: "check", why: "consent", ask: "장바구니에 담았어요. 결제할까요?", result: "장바구니에 담았어요." });
    expect(svc.errandCounts()).toEqual({ check: 1, running: 0 });
    expect(svc.errandSeen(c.id)).toMatchObject({ state: "done", settled: true });
    expect(svc.errandCounts()).toEqual({ check: 0, running: 0 });
    expect(audits).toContain("aside.seen");
  });
  it("결과만 있는 답은 끝남 + 한 줄 결과", async () => {
    const { svc } = make("## 세 곳을 찾았어요\n- 서울숲");
    const c = svc.start("주말 갈 곳");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    expect(svc.errands()[0]).toMatchObject({ state: "done", result: "세 곳을 찾았어요" });
  });
  it("API: /aside/errands 수·목록(Aside 를 부르지 않음), /aside/chats/:id/seen, 모르는 id 404", async () => {
    const { svc } = make("어느 날로 할까요?");
    const c = svc.start("병원 예약");
    await vi.waitFor(() => expect(svc.chat(c.id)!.status).toBe("done"));
    const app = asideRoutes(svc, {});
    const r = (await (await app.request("/aside/errands")).json()) as { check: number; running: number; errands: Errand[] };
    expect(r.check).toBe(1);
    expect(r.errands[0]).toMatchObject({ id: c.id, state: "check", why: "asks" });
    expect((await app.request(`/aside/chats/${c.id}/seen`, { method: "POST" })).status).toBe(200);
    expect(((await (await app.request("/aside/errands")).json()) as { check: number }).check).toBe(0);
    expect((await app.request("/aside/chats/nope/seen", { method: "POST" })).status).toBe(404);
  });
});
