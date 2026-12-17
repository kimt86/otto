// 질문·승인 카드를 기다리는 세션 강조(O-68): 판정 하나(asking-model.ts) + 주요 자리 그림(목차 단 · 작업실 목록 · 오늘 작업실 장 · 세션 띠 줄 · 찾기).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ReactNode } from "react";
import type { CcSession } from "./api.ts";
import { askingFirst, askingOf, askingOfMany, AskingContext, askKindOfCard, askKindsOf, type AskKind } from "./asking.tsx";
import { SessionsContext } from "./sessions.tsx";
import { ContentsColumn } from "./shell/contents-column.tsx";
import { placeAlerts } from "./shell/place-row.tsx";
import { ProjectListView } from "./projects/workshop-list.tsx";
import { FaceLine } from "./projects/room.tsx";
import { WorkshopNews } from "./today/workshop-news.tsx";
import { projectItems, sessionItems } from "./palette.ts";
import type { ProjectBoard, ProjectView } from "./projects/projects-api.ts";

const card = (sessionId: string, o: { questions?: unknown[]; action?: string; status?: string; source?: string } = {}) => ({
  source: (o.source ?? "cc") as "cc",
  action: o.action ?? "claude_code.permission",
  status: o.status ?? "pending",
  payload: { host: "mbp", sessionId, ...(o.questions ? { questions: o.questions } : {}) },
});
const S = (sessionId: string, state: string) => ({ host: "mbp", sessionId, state });

describe("판정(순수)", () => {
  it("카드 종류: questions 가 실린 카드·결정 카드는 질문, 권한 카드는 승인. 세션 없는 카드·다른 출처·끝난 카드는 셈하지 않는다", () => {
    expect(askKindOfCard(card("a", { questions: [{ question: "어느 쪽?" }] }))).toEqual({ key: "mbp/a", kind: "question" });
    expect(askKindOfCard(card("a", { action: "claude_code.decide" }))?.kind).toBe("question");
    expect(askKindOfCard(card("a"))?.kind).toBe("approval");
    expect(askKindOfCard(card("a", { questions: [] }))?.kind).toBe("approval");
    expect(askKindOfCard(card("a", { source: "otto" }))).toBeNull();
    expect(askKindOfCard(card("a", { status: "approved" }))).toBeNull();
    expect(askKindOfCard({ source: "cc", action: "claude_code.trust", payload: { host: "mbp", cwd: "/x" } })).toBeNull();
  });
  it("한 세션에 질문과 권한이 같이 있으면 질문", () => {
    const k = askKindsOf([card("a"), card("a", { questions: [{}] }), card("a"), card("b")]);
    expect([...k]).toEqual([
      ["mbp/a", "question"],
      ["mbp/b", "approval"],
    ]);
  });
  it("askingOf: 카드가 있으면 카드 종류, 카드 없이 needs_attention 이면 승인, 그 밖은 null", () => {
    const kinds = new Map<string, AskKind>([["mbp/q", "question"]]);
    expect(askingOf(S("q", "working"), kinds)).toBe("question");
    expect(askingOf(S("q", "needs_attention"), kinds)).toBe("question");
    expect(askingOf(S("p", "needs_attention"), kinds)).toBe("approval");
    expect(askingOf(S("w", "working"), kinds)).toBeNull();
  });
  it("여러 세션(프로젝트 줄): 질문이 하나라도 있으면 질문, 승인만이면 승인. 위로 올리기는 기다리는 것 먼저 · 나머지 차례 그대로", () => {
    const kinds = new Map<string, AskKind>([["mbp/q", "question"]]);
    expect(askingOfMany([S("p", "needs_attention"), S("q", "working")], kinds)).toBe("question");
    expect(askingOfMany([S("p", "needs_attention"), S("w", "working")], kinds)).toBe("approval");
    expect(askingOfMany([S("w", "working")], kinds)).toBeNull();
    expect(askingFirst([S("w", "working"), S("x", "done"), S("q", "working"), S("p", "needs_attention")], kinds).map((s) => s.sessionId)).toEqual(["q", "p", "w", "x"]);
  });
});

const wrap = (node: ReactNode, kinds: Map<string, AskKind>, live: CcSession[] = []) =>
  renderToStaticMarkup(
    <SessionsContext.Provider value={live}>
      <AskingContext.Provider value={kinds}>{node}</AskingContext.Provider>
    </SessionsContext.Provider>,
  );

const none = { momo: { n: 0, label: "" } } as never;

describe("그림: 모든 자리에서 같은 강조(ask-hl + 낱말 표)", () => {
  const kinds = new Map<string, AskKind>([["mbp/q1", "question"]]);
  it("넓은 화면 목차 단: 질문을 기다리는 프로젝트는 강조 + 「질문」 + 아래 그 세션 한 줄, 맨 위로 오르고 9개 너머라도 남는다", () => {
    const quiet = Array.from({ length: 10 }, (_, i) => ({ id: `z${i}`, name: `조용 ${i}`, approvals: 0, quiet: true, sessions: [] }));
    const projects = [...quiet, { id: "p1", name: "OTTO 새 화면", approvals: 0, quiet: true, sessions: [{ host: "mbp", sessionId: "q1", name: "otto · 기록 화면 시안", state: "working" }] }];
    const h = wrap(<ContentsColumn current="workshop" currentProject={null} lines={{ today: "", plan: "", records: "", errands: "", workshop: "", heard: "" }} alerts={placeAlerts(none)} projects={projects} hashOf={((t: string) => `#/${t}`) as never} onMe={() => {}} alert={false} />, kinds);
    expect(h).toMatch(/<li class="ask-hl" data-ask="1"><a class="shell-proj" href="#\/workshop\/projects\/p1"><span class="shell-proj__name">OTTO 새 화면<\/span><span class="ask-mark t-label" data-ask-kind="question"[^>]*>[^]*>질문<\/span>/);
    expect(h).toMatch(/<a class="shell-proj__ask t-caption" href="#\/workshop\/session\/mbp\/q1"><span class="shell-proj__ask-title">기록 화면 시안<\/span>/);
    expect(h.indexOf("OTTO 새 화면")).toBeLessThan(h.indexOf("조용 0"));
    expect(h).toContain("조용 7");
    expect(h).not.toContain("조용 8");
    expect(h.match(/ask-hl/g)).toHaveLength(1);
  });
  it("작업실 목록: 승인만 기다리면 「승인」, 같은 모양(ask-hl). 30일 조용한 프로젝트도 기다리면 움직이는 쪽으로", () => {
    const view = (id: string, name: string, sessions: ProjectView["sessions"], o: Partial<ProjectView> = {}): ProjectView =>
      ({ id, key: id, name, kind: "repo", createdBy: "auto", createdAt: "", lastActiveAt: null, lastAt: 1_000, archivedAt: null, repos: [], goalTags: [], summary: null, cwd: null, doing: null, doingFrom: null, counts: { working: 0, waiting: 0, needsYou: 0, done: 0 }, approvals: 0, sessions, folded: false, ...o }) as ProjectView;
    const board: ProjectBoard = {
      now: 1_000,
      projects: [view("a", "승인 쪽", [{ host: "mbp", sessionId: "p1", name: "a · 배포", state: "needs_attention", cwd: null }], { approvals: 1 })],
      quietOver30d: [view("b", "옛 일", [{ host: "mbp", sessionId: "q1", name: "b · 물음", state: "working", cwd: null }], { lastAt: null })],
    };
    const h = wrap(<ProjectListView board={board} now={1_000 + 40 * 86_400_000} />, kinds);
    expect(h).toMatch(/<li class="ws-proj ws-proj--ask ask-hl" data-ask="1"><a class="ws-proj__in" href="#\/workshop\/projects\/a">[^]*data-ask-kind="approval"/);
    expect(h).toMatch(/<li class="ws-proj ws-proj--ask ask-hl" data-ask="1"><a class="ws-proj__in" href="#\/workshop\/projects\/b">[^]*data-ask-kind="question"/);
    expect(h).not.toContain("ws-quiet__item");
  });
  it("오늘 작업실 장: 같은 강조, 세션 목록(App)이 이미 답했다고 알면 보고판의 옛 needs_attention 은 강조하지 않는다", () => {
    const board = { projects: [{ id: "p", name: "otto", approvals: 1, folded: false, doing: null, summary: null, notes: null, asideRunning: 0, sessions: [{ host: "mbp", sessionId: "s1", name: "otto · 리뷰", state: "needs_attention" }] }], others: null };
    expect(wrap(<WorkshopNews board={board} quietOpen={false} onQuiet={() => {}} />, new Map())).toMatch(/<li class="today-ws__proj today-ws__proj--ask ask-hl"[^]*data-ask-kind="approval"/);
    const answered = [{ host: "mbp", sessionId: "s1", state: "working" } as CcSession];
    const h = wrap(<WorkshopNews board={board} quietOpen={false} onQuiet={() => {}} />, new Map(), answered);
    expect(h).not.toContain("ask-hl");
    expect(h).not.toContain("ws-ask-row");
  });
  it("세션 띠 줄(방·모든 세션): 상태 낱말 자리에 낱말 표, 질문과 승인은 낱말만 다르다", () => {
    const q = renderToStaticMarkup(<FaceLine f={{ id: "s:mbp/q1", title: "물음", state: "ask", ask: true, asking: "question" }} />);
    const a = renderToStaticMarkup(<FaceLine f={{ id: "s:mbp/p1", title: "배포", state: "ask", ask: true }} />);
    expect(q).toMatch(/^<li class="ws-line ws-line--ask ask-hl" data-ask="1">[^]*data-ask-kind="question"[^]*>질문</);
    expect(a).toMatch(/^<li class="ws-line ws-line--ask ask-hl" data-ask="1">[^]*data-ask-kind="approval"[^]*>승인</);
    // 같은 무게: 낱말·뜻 글만 빼면 같은 모양
    const bare = (h: string) => h.replace(/aria-label="[^"]*"/, "").replace(/question|approval|질문|승인|물음|배포/g, "");
    expect(bare(q)).toBe(bare(a));
    expect(q).not.toContain("ws-state");
  });
  it("찾기: 기다리는 세션이 맨 위에 asking 표, 그런 세션을 품은 프로젝트도 표", () => {
    const ses = (id: string, state: CcSession["state"], updatedAt: string) => ({ host: "mbp", sessionId: id, state, updatedAt, stateAt: updatedAt, name: id, title: null, cwd: null }) as unknown as CcSession;
    const items = sessionItems([ses("w", "working", "2026-12-17T10:00:00Z"), ses("q1", "working", "2026-12-17T08:00:00Z"), ses("e", "ended", "2026-12-17T11:00:00Z")], new Map(), kinds);
    expect(items.map((i) => [i.id, i.asking ?? null])).toEqual([
      ["s:mbp/q1", "question"],
      ["s:mbp/w", null],
      ["s:mbp/e", null],
    ]);
    const p = projectItems([{ id: "p", name: "otto", archivedAt: null, approvals: 0, repos: [], sessions: [{ host: "mbp", sessionId: "q1", name: "x", state: "working", cwd: null }] } as unknown as ProjectView], kinds);
    expect(p[0]!.asking).toBe("question");
  });
});
