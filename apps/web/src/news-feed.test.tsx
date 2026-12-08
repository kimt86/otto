// 소식 카드(A6)·대화 오른쪽 「이 대화」 칸(A7) — 계산과 첫 그리기(서버 렌더 — effect 는 안 돈다).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval, Message } from "./api.ts";
import { ses } from "./cc-screen/test-fixtures.ts";
import { actionItems, feedGroups, newsCard, newsTime, sourceOf, untilShort } from "./news-feed.ts";
import { NewsFeed, waitCard } from "./news-feed.tsx";
import { SessionsContext } from "./sessions.tsx";

const NOW = Date.parse("2026-11-01T06:00:00.000Z"); // 15:00 KST
const msg = (id: string, createdAt: string, content: string, meta: Record<string, unknown> | null, o: Partial<Message> = {}): Message => ({
  id,
  threadId: "main",
  role: "assistant",
  content,
  status: "complete",
  model: null,
  meta,
  createdAt,
  ...o,
});
const appr = (id: string, o: Partial<Approval> = {}): Approval => ({
  id,
  source: "agent",
  threadId: "main",
  action: "calendar.create",
  summary: "일정 추가: 금요일 19:00 테니스",
  detail: "",
  status: "pending",
  decidedBy: null,
  payload: {},
  createdAt: "2026-11-01T05:00:00.000Z",
  expiresAt: "2026-11-02T05:00:00.000Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
  ...o,
});
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const report = msg("r1", "2026-11-01T05:50:00.000Z", "## 질문 카드 형식을 맞추고 메인에 확정을 요청함\n\n- follow 칸으로\n- 검사기 약 200줄\n- 셋째\n- 넷째", { report: true, title: "질문 카드 형식을 맞추고 메인에 확정을 요청함", source: { host: "mbp", sessionId: "s1" } });
const oldReport = msg("r0", "2026-10-31T10:00:00.000Z", "어제 끝난 일입니다.\n\n밤사이 세션 3개가 끝났어요.", { report: true });
const briefing = msg("b1", "2026-10-31T23:00:00.000Z", "**일정** 14:00 테니스\n**할 일** 견적 회신", { report: true, briefing: true });
const user = msg("u1", "2026-10-20T01:00:00.000Z", "예전 기본 대화에서 한 말", null, { role: "user" });

describe("소식 카드 계산(A6)", () => {
  it("보고·브리핑만, 거르기(전체 · 보고 · 브리핑), 최근 것부터 날짜 묶음, 승인 카드는 전체에만", () => {
    const all = feedGroups([user, oldReport, briefing, report], [appr("a1")], "all");
    expect(all.map((g) => g.day)).toEqual(["2026-11-01", "2026-10-31"]);
    expect(all[0]!.items.map((i) => (i.kind === "message" ? i.m.id : i.a.id))).toEqual(["r1", "a1", "b1"]); // b1 = 11-01 08:00 KST
    expect(all[1]!.items.map((i) => (i.kind === "message" ? i.m.id : i.a.id))).toEqual(["r0"]);
    expect(feedGroups([user, oldReport, briefing, report], [appr("a1")], "report").flatMap((g) => g.items.map((i) => (i.kind === "message" ? i.m.id : "a")))).toEqual(["r1", "r0"]);
    expect(feedGroups([user, oldReport, briefing, report], [appr("a1")], "briefing").flatMap((g) => g.items.map((i) => (i.kind === "message" ? i.m.id : "a")))).toEqual(["b1"]);
  });

  it("제목은 meta.title, 없으면(옛 메시지) 본문 첫 줄. 요점은 목록 앞 3줄 또는 첫 문단, 브리핑은 줄마다", () => {
    expect(newsCard(report)).toEqual({ title: "질문 카드 형식을 맞추고 메인에 확정을 요청함", points: ["follow 칸으로", "검사기 약 200줄", "셋째"], list: true });
    expect(newsCard(oldReport)).toEqual({ title: "어제 끝난 일입니다.", points: ["밤사이 세션 3개가 끝났어요."], list: false });
    expect(newsCard(briefing)).toEqual({ title: "일정 · 14:00 테니스", points: ["할 일 · 견적 회신"], list: true });
    expect(newsCard(msg("e", "2026-11-01T00:00:00.000Z", "", { briefing: true })).title).toBe("브리핑");
  });

  it("출처는 meta.source 모양이 맞을 때만, 시각은 한 시간 안 「N분 전」 아니면 HH:MM(한국 시각)", () => {
    expect(sourceOf(report)).toEqual({ host: "mbp", sessionId: "s1" });
    expect(sourceOf(oldReport)).toBeNull();
    expect(sourceOf(msg("x", "", "", { source: { host: "mbp" } }))).toBeNull();
    expect(newsTime("2026-11-01T05:50:00.000Z", NOW)).toBe("10분 전");
    expect(newsTime("2026-11-01T05:59:30.000Z", NOW)).toBe("방금");
    expect(newsTime("2026-10-31T23:00:00.000Z", NOW)).toBe("08:00");
  });
});

describe("소식 화면 첫 그리기(A6)", () => {
  const render = (o: { pending?: Approval[]; messages?: Message[]; attn?: boolean } = {}) =>
    renderToStaticMarkup(
      <SessionsContext.Provider value={[ses("s1", "working", { name: "soom-mind", cwd: "/Users/a/Projects/soom" }), ses("s3", o.attn ? "needs_attention" : "working", { name: "응답 세션" })]}>
        <NewsFeed
          messages={o.messages ?? [user, oldReport, briefing, report]}
          approvals={[]}
          pending={o.pending ?? []}
          now={NOW}
          hasMore
          loadingOlder={false}
          onOlder={() => {}}
          loaded
          reporting={false}
          googleBroken={false}
          agentMissing={false}
          canBrief
          onBriefing={() => {}}
          onContinue={() => {}}
          onApprovalChange={() => {}}
          onPendingChange={() => {}}
        />
      </SessionsContext.Provider>,
    );

  it("보고 카드마다 data-message-id(오늘 「새 소식」 → #/news?m=<id> 가 그 카드로 내려감)", () => {
    const h = render();
    for (const m of [oldReport, briefing, report]) expect(h).toContain(`data-message-id="${m.id}"`);
  });

  it("거르기 줄 · 브리핑 받기 · 날짜 구분(오늘·어제) · 카드(출처 워크스페이스·세션, 종류, 시각, 제목, 요점, 이걸로 대화·세션 열기·펼치기)", () => {
    const h = render();
    const t = text(h);
    for (const f of ["전체", "보고", "브리핑", "브리핑 받기", "예전 대화도 보기"]) expect(t).toContain(f);
    expect(h).toMatch(/news__filter news__filter--on" aria-pressed="true">전체</);
    expect(t.indexOf("오늘")).toBeLessThan(t.indexOf("어제"));
    expect(h).toContain('<span class="sname__ws">soom</span>');
    expect(t).toContain("soom-mind");
    expect(t).toContain("보고 10분 전");
    expect(t).toContain("질문 카드 형식을 맞추고 메인에 확정을 요청함");
    expect(h.match(/<li>/g)?.length).toBeGreaterThanOrEqual(3);
    expect(t).not.toContain("넷째");
    expect(h.match(/>이걸로 대화</g)).toHaveLength(3);
    // 세션 열기는 출처가 있는 보고에만
    expect(h.match(/>세션 열기</g)).toHaveLength(1);
    expect(h).toContain('href="#/workshop/session/mbp/s1"');
    expect(h.match(/>펼치기</g)).toHaveLength(3);
    // 출처 없는 보고는 「모모」, 브리핑은 배지 + 시각
    expect(t).toContain("OTTO 보고");
    expect(t).toContain("브리핑 08:00");
    // 사용자 말(예전 기본 대화)은 카드로 안 나온다
    expect(t).not.toContain("예전 기본 대화에서 한 말");
    expect(t).toContain("이전 소식 더 보기");
  });

  it("기다리는 것이 있으면 맨 위 가로 카드 2개까지 + 더 보기(남은 수), 없으면 칸이 없다", () => {
    expect(render()).not.toContain("news-wait2");
    const pending = [
      appr("q", { source: "cc", action: "claude_code.permission", threadId: null, summary: "Claude Code 질문 · soom: 어떤 길로?", payload: { host: "mbp", sessionId: "s1", questions: [{ question: "찢김을 어떤 길로 풀까요?" }] }, expiresAt: "2026-11-01T06:10:00.000Z" }),
      appr("m", { expiresAt: "2026-11-01T07:00:00.000Z" }),
      appr("p", { source: "cc", action: "claude_code.permission", threadId: null, summary: "Claude Code 권한 · soom: Bash git push", payload: { host: "mbp", sessionId: "s2" }, expiresAt: "2026-11-01T08:00:00.000Z" }),
    ];
    const h = render({ pending, attn: true });
    const t = text(h);
    expect(h.match(/news-wait2__card news-wait2__card--/g)).toHaveLength(2);
    expect(t).toContain("찢김을 어떤 길로 풀까요?");
    expect(t).toContain("금요일 19:00 테니스");
    expect(t).toContain("OTTO 승인");
    // 남은 것: 권한 1 + 응답 필요 세션 1(s3)
    expect(t).toContain("더 보기 +2");
    expect(t).not.toContain("git push");
  });

  it("가로 카드가 갈 곳: 세션 카드는 그 세션, 대화 있는 OTTO 승인도 갈 곳 없음(누르면 목록 — 대화 주소가 따로 없다)(누르면 목록)", () => {
    const by = new Map([["mbp/s1", ses("s1", "working", { name: "soom-mind", cwd: "/p/soom" })]]);
    expect(waitCard({ kind: "approval", a: appr("q", { source: "cc", payload: { host: "mbp", sessionId: "s1", questions: [{ question: "몇 줄?" }] }, summary: "Claude Code 질문 · x: 몇 줄?" }) }, by, "main")).toEqual({
      kind: "질문",
      title: "몇 줄?",
      sub: "soom · soom-mind, 질문",
      href: "#/workshop/session/mbp/s1",
    });
    expect(waitCard({ kind: "approval", a: appr("m", { threadId: "t9" }) }, by, "main").href).toBeNull();
    expect(waitCard({ kind: "approval", a: appr("m") }, by, "main").href).toBeNull();
    expect(waitCard({ kind: "session", s: ses("s5", "needs_attention", { lastMessage: "확인해 주세요" }) }, by, "main")).toMatchObject({ kind: "응답 필요", title: "확인해 주세요", href: "#/workshop/session/mbp/s5" });
  });
});

describe("바로 해야 할 것 계산", () => {
  it("승인은 만료 빠른 순, 카드 있는 세션은 따로 안 세고 카드 없는 응답 필요 세션만 뒤에", () => {
    const a1 = appr("a1", { expiresAt: "2026-11-02T00:00:00.000Z" });
    const a2 = appr("a2", { source: "cc", payload: { host: "mbp", sessionId: "s3" }, expiresAt: "2026-11-01T07:00:00.000Z" });
    const items = actionItems([a1, a2, appr("done", { status: "approved" })], [ses("s3", "needs_attention"), ses("s4", "needs_attention"), ses("s5", "working")]);
    expect(items.map((i) => (i.kind === "approval" ? i.a.id : i.s.sessionId))).toEqual(["a2", "a1", "s4"]);
  });
  it("만료까지 말: 곧·분·시간·일", () => {
    expect([30_000, 600_000, 7_200_000, 3 * 86_400_000].map((d) => untilShort(new Date(NOW + d).toISOString(), NOW))).toEqual(["곧", "10분", "2시간", "3일"]);
  });
});
