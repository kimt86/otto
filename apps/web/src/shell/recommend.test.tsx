import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { CcSession } from "../api.ts";
import type { AskKind } from "../asking-model.ts";
import { ContentsColumn, fitPicks } from "./contents-column.tsx";
import { placeAlerts } from "./place-row.tsx";
import { DONE_FOR_MS, DONE_MAX, sessionPicks } from "./recommend.ts";

const NOW = Date.parse("2026-12-22T09:00:00Z");
const s = (id: string, state: CcSession["state"], min: number, o: Partial<CcSession> = {}): CcSession =>
  ({ host: "mbp", sessionId: id, state, stateAt: new Date(NOW - min * 60_000).toISOString(), updatedAt: new Date(NOW - min * 60_000).toISOString(), name: `일 ${id}`, title: "", workspace: "otto", cwd: null, ...o }) as CcSession;
const no = new Map<string, AskKind>();

describe("접기(O-104)", () => {
  const look = { head: 60, rows: [60, 68, 68, 68] };
  const run = { head: 50, rows: [34, 34, 34, 34, 34, 34] };
  it("위 묶음이 길어도 도는 중의 이름과 첫 줄은 남고, 남은 자리는 앞에서부터", () => {
    expect(fitPicks(1000, [look, run])).toEqual([4, 6]);
    expect(fitPicks(350, [look, run])).toEqual([3, 1]);
    expect(fitPicks(204, [look, run])).toEqual([1, 1]);
    expect(fitPicks(150, [run])).toEqual([2]);
  });
  it("그만큼도 안 들어가면 접지 않는다(굴린다)", () => {
    expect(fitPicks(203, [look, run])).toBeNull();
    expect(fitPicks(500, [])).toEqual([]);
  });
});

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
  it("그림: 질문은 인주 강조, 도는 세션은 한 줄에 고리 + 이름 + 「12분」(O-104), WORK 상태 줄에 도는 수", () => {
    const kinds = new Map<string, AskKind>([["mbp/q", "question"]]);
    const picks = sessionPicks([s("a", "working", 12), s("q", "working", 3)], kinds, {}, NOW);
    const h = renderToStaticMarkup(<ContentsColumn here="workshop" alerts={placeAlerts({ momo: null } as never)} hashOf={(x) => `#/${x}`} picks={picks} currentSession="mbp/a" alert={false} />);
    expect(h).toMatch(/<li class="shell-pick ask-hl" data-kind="question">[^]*data-ask-kind="question"/);
    expect(h).toMatch(/<li class="shell-pick shell-pick--run" data-kind="running"><a class="shell-pick__in" href="#\/workshop\/session\/mbp\/a" aria-current="page"[^]*run-ring[^]*aria-label="도는 중"[^]*일 a<[^]*12분</);
    expect(h).toMatch(/shell-big__name">WORK<\/span><span class="shell-big__now"><span class="shell-big__run"><svg[^]*?<\/svg>도는 중 1<\/span>/);
    expect(h).toContain("도는 중 1");
  });
});
