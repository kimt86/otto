import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CcSession } from "../api.ts";
import type { AskKind } from "../asking-model.ts";
import { ContentsColumn } from "./contents-column.tsx";
import { placeAlerts } from "./place-row.tsx";
import { DONE_FOR_MS, DONE_MAX, placePicks, sessionPicks } from "./recommend.ts";

const NOW = Date.parse("2026-12-22T09:00:00Z");
const s = (id: string, state: CcSession["state"], min: number, o: Partial<CcSession> = {}): CcSession =>
  ({ host: "mbp", sessionId: id, state, stateAt: new Date(NOW - min * 60_000).toISOString(), updatedAt: new Date(NOW - min * 60_000).toISOString(), name: `일 ${id}`, title: "", workspace: "otto", cwd: null, ...o }) as CcSession;
const no = new Map<string, AskKind>();

describe("지금 볼 것(O-78)", () => {
  it("차례: 질문 → 승인 → 오류 → 방금 끝남 → 도는 중, 쉬는 것·끝난 세션은 없음", () => {
    const kinds = new Map<string, AskKind>([["mbp/q", "question"]]);
    const all = [s("run", "working", 12), s("idle", "waiting_input", 5), s("end", "ended", 1), s("done", "done", 4), s("err", "error", 9), s("ok", "needs_attention", 2), s("q", "working", 30)];
    expect(sessionPicks(all, kinds, {}, NOW).map((p) => [p.key, p.kind])).toEqual([
      ["mbp/q", "question"],
      ["mbp/ok", "approval"],
      ["mbp/err", "error"],
      ["mbp/done", "done"],
      ["mbp/run", "running"],
    ]);
  });
  it("도는 것은 얼마나 돌았나와 지금 하는 일, 백그라운드 에이전트만 남은 세션도 도는 중", () => {
    const [a, b] = sessionPicks([s("a", "working", 12, { taskLine: "시험  돌리는 중" }), s("b", "waiting_input", 130, { background: 2 })], no, {}, NOW);
    expect([a!.when, a!.doing, a!.project]).toEqual(["12분", "시험 돌리는 중", "otto"]);
    expect([b!.kind, b!.when]).toEqual(["running", "2시간"]);
  });
  it("끝남은 3시간 안 · 아직 안 연 것만 · 넷까지. 연 뒤에 다시 끝나면 다시 선다", () => {
    const old = DONE_FOR_MS / 60_000 + 1;
    expect(sessionPicks([s("x", "done", old)], no, {}, NOW)).toEqual([]);
    expect(sessionPicks([s("x", "done", 10)], no, { "mbp/x": NOW - 5 * 60_000 }, NOW)).toEqual([]);
    expect(sessionPicks([s("x", "done", 10)], no, { "mbp/x": NOW - 20 * 60_000 }, NOW)).toHaveLength(1);
    expect(sessionPicks(Array.from({ length: 9 }, (_, i) => s(`d${i}`, "done", i + 1)), no, {}, NOW)).toHaveLength(DONE_MAX);
  });
  it("볼 화면은 볼 일이 있을 때만", () => {
    expect(placePicks({ approvals: 0, errandsCheck: 0, inboxUnseen: 0, planDue: false, today: "" })).toEqual([]);
    expect(placePicks({ approvals: 1, errandsCheck: 2, inboxUnseen: 3, planDue: true, today: "할 일 3" }).map((p) => p.href)).toEqual(["#/otto", "#/errands", "#/inbox", "#/plan", "#/today"]);
  });
  it("그림: 질문은 인주 강조, 도는 세션은 고리 + 「도는 중 12분」 + 소나무 강조, WORK 옆에 도는 수", () => {
    const kinds = new Map<string, AskKind>([["mbp/q", "question"]]);
    const picks = sessionPicks([s("a", "working", 12), s("q", "working", 3)], kinds, {}, NOW);
    const h = renderToStaticMarkup(<ContentsColumn current="workshop" alerts={placeAlerts({ momo: null } as never)} hashOf={(x) => `#/${x}`} picks={picks} currentSession="mbp/a" onMe={() => {}} alert={false} />);
    expect(h).toMatch(/<li class="shell-pick ask-hl" data-kind="question">[^]*data-ask-kind="question"/);
    expect(h).toMatch(/<li class="shell-pick run-hl" data-kind="running"><a class="shell-pick__in" href="#\/workshop\/session\/mbp\/a" aria-current="page"[^]*run-ring[^]*도는 중 12분/);
    expect(h).toMatch(/shell-big__name">WORK<\/span><span class="shell-big__run">/);
    expect(h).toContain("도는 중 1");
  });
});
