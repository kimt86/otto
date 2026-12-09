// 작업실 2(U41) 받아들임: 세션 화면 주소·옆 칸 탭·왼쪽 목록 「진행 중」 강조 묶음·대화 기록은 접지 않음, 작업실 칸 고르기.
// 왼쪽 목록 시험은 모모 side-nav.test 「코드 목록」을 OTTO 틀(SideNav 칸 + workshop.tsx WorkshopList)로 옮긴 것(docs/open-items.md U17 — side-nav 시험은 목록이 오는 단위로).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TokenSummary } from "@otto/shared/cc-tokens";
import type { Approval, CcHost, OcState, TranscriptPage } from "./api.ts";
import { screenTitle } from "./App.tsx";
import { Frame, type FrameProps } from "./shell/frame.tsx";
import { ses } from "./cc-screen/test-fixtures.ts";
import { Transcript } from "./cc-screen/transcript.tsx";
import { ocTabView } from "./cc-screen/oc-tab.tsx";
import { sessionUsageRows } from "./cc-screen/session-usage-tab.tsx";
import { isDeep, parseHash, sessionHash, tabOf } from "./nav.ts";
import { workshopBare, WorkshopList, workshopPane, WorkshopScreen, type WorkshopActions, type WorkshopData, type WorkshopPane } from "./workshop.tsx";

const now = Date.parse("2026-10-21T01:05:00Z");
const host = { name: "mbp", connected: true } as CcHost;
const sessions = [
  ses("a1", "working", { name: "main", workspace: "otto" }),
  ses("a2", "needs_attention", { name: "리뷰", workspace: "otto" }),
  ses("b1", "waiting_input", { name: "main", workspace: "atelier", cwd: "/Users/a/Projects/atelier" }),
  ses("c1", "done", { name: "main", workspace: "soom", cwd: "/Users/a/Projects/soom" }),
  ses("z", "ended", { name: "끝난-것", endedAt: "2026-10-21T00:30:00Z" }),
];
const data = (o: Partial<WorkshopData> = {}): WorkshopData => ({
  sessions,
  hosts: [host],
  shells: [],
  pending: [],
  pendingBySession: new Map([["mbp/a2", 1]]),
  loaded: true,
  dockShell: null,
  ...o,
});
const act: WorkshopActions = {
  onNewSession: () => {},
  onRefresh: async () => {},
  onReload: () => {},
  onOpenShell: () => {},
  onKillShell: () => {},
  onApprovalChange: () => {},
  onError: () => {},
};
const pane = (hash: string): WorkshopPane => workshopPane(parseHash(hash).route)!;
const list = (o: { hash?: string; data?: Partial<WorkshopData>; page?: boolean } = {}) =>
  renderToStaticMarkup(
    <nav className="snav snav--workshop" aria-label="작업실 목록">
      <WorkshopList pane={pane(o.hash ?? sessionHash("mbp", "a1"))} data={data(o.data)} now={now} page={!!o.page} act={act} />
    </nav>,
  );
const tasks = { data: null, reload: () => {} };
const frame = (hash: string, o: Partial<FrameProps> & { wide?: boolean } = {}) => {
  const route = parseHash(hash).route;
  const p = workshopPane(route);
  const { wide: w, ...rest } = o;
  const wide = w ?? true;
  return renderToStaticMarkup(
    <Frame route={route} layout={wide ? "wide" : "phone"} onBack={() => {}} bare={workshopBare(p, wide)} {...rest}>
      {p ? <WorkshopScreen pane={p} wide={wide} data={data()} now={now} refreshKey={0} tasks={tasks} onBack={() => {}} act={act} /> : undefined}
    </Frame>,
  );
};
const tabNames = (html: string) => [...html.matchAll(/role="tab"[^>]*>(?:<svg[^]*?<\/svg>)?([^<]+)</g)].map((m) => m[1]);

describe("세션 화면 주소 #/workshop/session/<호스트>/<세션>", () => {
  it("세션 화면을 열고 옆 칸 낱말 줄에 문서·메모·아티팩트·사용량이 보인다(넓은 화면, opencode 는 쓸 수 있을 때만 — J1-2)", () => {
    const h = frame("#/workshop/session/mbp/a1");
    expect(h).toContain('class="ccs-session ccs-session--');
    expect(h).toContain('<aside class="ccs-side ccs-side--info" aria-label="세션 패널"');
    const side = h.slice(h.indexOf('aria-label="세션 패널"'));
    for (const t of ["문서", "메모", "아티팩트", "사용량"]) expect(tabNames(side), t).toContain(t);
    // 앱 머리줄(「세션」 ‹ 뒤로)은 그리지 않는다 — 세션 머리가 맨 위
    expect(h).not.toContain('class="topbar');
    // 옛 옆 목록 칸은 없다(docs/design.md §4.3 — 넓은 화면 왼쪽은 목차 단)
    expect(h).not.toContain('aria-label="작업실 목록"');
  });
  it("폰: 위 탭 줄 없이 대화(나머지 보기는 ⋯ 시트 목차), 앱 머리줄 없이 세션 머리의 ‹ 뒤로", () => {
    const h = frame("#/workshop/session/mbp/a1", { wide: false });
    expect(tabNames(h)).toEqual([]);
    expect(h).toContain('id="ccs-pane-chat"');
    expect(h).not.toContain('class="topbar');
    expect(h).toContain('aria-label="세션 목록"');
  });
  it("문서 탭 주소(…/docs/<경로>)는 옆 칸 문서 탭을 연다", () => {
    expect(frame("#/workshop/session/mbp/a1/docs")).toContain('class="ccs-side ccs-side--docs"');
  });
  it("주소 → 작업실 칸, 세션은 작업실 탭 깊이 1", () => {
    const r = parseHash("#/workshop/session/mbp/a1").route;
    expect(tabOf(r)).toBe("workshop");
    expect(isDeep(r)).toBe(true);
    expect(pane("#/workshop/session/mbp/a1")).toEqual({ kind: "session", host: "mbp", sessionId: "a1" });
    expect(pane("#/workshop/session/mbp/a1/docs/a.md")).toEqual({ kind: "session", host: "mbp", sessionId: "a1", doc: "a.md" });
    expect(pane("#/workshop/projects")).toEqual({ kind: "projects" });
    expect(pane("#/workshop/sessions")).toEqual({ kind: "sessions" });
    expect(pane("#/workshop/approvals")).toEqual({ kind: "approvals" });
    expect(pane("#/workshop/usage")).toEqual({ kind: "usage" });
    expect(pane("#/workshop/drafts")).toEqual({ kind: "drafts", draft: null });
    expect(pane("#/workshop/drafts/abcdef12")).toEqual({ kind: "drafts", draft: "abcdef12" });
    expect(pane("#/workshop/aside/new")).toEqual({ kind: "aside", route: { fresh: true } });
    expect(pane("#/workshop/zzz")).toEqual({ kind: "unknown" });
    expect(workshopPane(parseHash("#/today").route)).toBeNull();
    // 모모 꼴 주소도 같은 칸으로
    expect(parseHash("#/cc").canonical).toBe("#/workshop/sessions");
    expect(parseHash("#/sessions/mbp/a1").canonical).toBe("#/workshop/session/mbp/a1");
  });
  it("머리 이름: 작업실 안 칸은 그 이름", () => {
    expect(screenTitle(parseHash("#/workshop/approvals").route)).toBe("승인함");
    expect(screenTitle(parseHash("#/workshop/aside/new").route)).toBe("맡긴 일");
    expect(screenTitle(parseHash("#/workshop/drafts/abcdef12").route)).toBe("아티팩트");
  });
  it("앱 머리줄을 빼는 칸: 세션은 늘, 넓은 화면 코드 칸(세션 첫 자리·승인함·사용량·아티팩트)", () => {
    expect(workshopBare(pane("#/workshop/session/mbp/a1"), false)).toBe(true);
    expect(workshopBare(pane("#/workshop/approvals"), true)).toBe(true);
    expect(workshopBare(pane("#/workshop/approvals"), false)).toBe(false);
    expect(workshopBare(pane("#/workshop/projects"), true)).toBe(false);
    expect(workshopBare(pane("#/workshop/aside"), true)).toBe(false);
  });
});

describe("작업실 칸 화면", () => {
  it("모든 세션(#/workshop/sessions): display 「세션」 + 장(내 차례 → 도는 중 → …), 한 세션은 한 번만, 알약·상자 없음(D2-6)", () => {
    for (const wide of [true, false]) {
      const html = frame("#/workshop/sessions", { wide });
      expect(html).toContain('<h1 class="t-display ws-sessions__title">세션</h1>');
      expect(html).not.toContain("snav__grp--active");
      expect(html).not.toContain("snav__badge");
      // 줄은 방의 세션 줄 부품(ws-line), 같은 세션 열쇠가 두 번 나오지 않는다
      const hrefs = [...html.matchAll(/<a class="ws-line__in" href="([^"]+)"/g)].map((m) => m[1]);
      expect(hrefs.length).toBeGreaterThan(0);
      expect(new Set(hrefs).size).toBe(hrefs.length);
      // 맨 위 코드 칸 낱말 줄(J1-4): 켜진 낱말은 「세션」 하나, 승인함·사용량·아티팩트·맡긴 일은 꺼진 낱말
      expect(html).toMatch(/<nav class="ccn" aria-label="코드 칸">[^]*승인함[^]*사용량[^]*아티팩트[^]*맡긴 일/);
      expect(html).toMatch(/<a class="ccn__item t-ui ccn__item--on" href="#\/workshop\/sessions" aria-current="page">세션<\/a>/);
      expect(html).not.toContain("ws-sessions__foot");
    }
  });
  it("작업실 첫 화면(#/workshop/projects)은 작업실 목록 지면(display 「작업실」 — 세션 목록 아님)", () => {
    for (const wide of [true, false]) {
      const html = frame("#/workshop/projects", { wide });
      expect(html).toContain('<h1 class="t-display ws-list__title">작업실</h1>');
      expect(html).not.toContain("snav__grp--active");
    }
  });
  it("프로젝트 방(#/workshop/projects/<id>): 옆 목록 칸 없이 방만(프로젝트 이름은 목차 단), 머리 이름은 「프로젝트」", () => {
    const h = frame("#/workshop/projects/p1");
    expect(h).not.toContain('aria-label="작업실 목록"');
    expect(h).not.toContain("snav__grp--active");
    expect(screenTitle(parseHash("#/workshop/projects/p1").route)).toBe("프로젝트");
    expect(isDeep(parseHash("#/workshop/projects/p1").route)).toBe(true);
  });
  it("승인함·사용량은 작업실 종이 지면(ws-page, 좌우 24) 안의 세션 화면 틀(CcScreen)", () => {
    expect(frame("#/workshop/approvals")).toMatch(/class="ws-page"[^]*class="apx"/);
    expect(frame("#/workshop/usage")).toMatch(/class="ws-page"><div class="ccs ccs--wide"/);
  });
});

describe("왼쪽 세션 목록(모모 NOTES 23행 — 맨 위 「진행 중」 강조 묶음 + 프로젝트별 묶음)", () => {
  const html = list();
  const groups = (h: string) => [...h.matchAll(/<section class="snav__grp(?: snav__grp--active)?" aria-label="([^"]+)">/g)].map((m) => m[1]);
  const sit = (from: string, o: Record<string, unknown> = {}) => ({ asked: "시킨 것", did: "한 일", wait: null, next: null, from, at: from, ...o });

  it("맨 위가 「진행 중」 강조 묶음: 답을 기다림(카드 · 응답 필요) → 일하는 중, 이름 앞에 프로젝트 — 그 아래 프로젝트 묶음엔 제자리 그대로", () => {
    expect(groups(html)[0]).toBe("진행 중 2");
    expect(groups(html)).toEqual(["진행 중 2", "atelier 1", "otto 2", "soom 1"]);
    expect(html).toMatch(/<section class="snav__grp snav__grp--active" aria-label="진행 중 2"><h3 class="snav__grph">진행 중<span class="visually-hidden">답을 기다림 1<\/span><\/h3>/);
    const act = html.slice(html.indexOf("snav__grp--active"), html.indexOf('aria-label="atelier'));
    expect([...act.matchAll(/<span class="snav__liname">([^<]+)<\/span>/g)].map((m) => m[1])).toEqual(["otto · 리뷰", "otto · main"]);
    expect(act).toMatch(/hr__dot--warn"[^>]*><\/i><span class="snav__liname">otto · 리뷰<\/span><small class="snav__badge">답하기<\/small>/);
    expect(act).toContain("hr__dot--spin");
    expect(act).not.toContain("atelier");
    expect(act).not.toContain("soom");
    // 진행 중이 없으면 묶음도 없다
    expect(list({ data: { sessions: [sessions[2]!], pendingBySession: new Map() } })).not.toContain("snav__grp--active");
  });
  it("머리 「코드」 · 새로고침 · 새 세션 + 아래 작은 링크(승인함 · 사용량 · 아티팩트 · 맡긴 일) — 작업실 주소", () => {
    expect([...html.slice(html.indexOf('class="snav__links"')).matchAll(/<a href="([^"]+)"/g)].map((m) => m[1])).toEqual(["#/workshop/approvals", "#/workshop/usage", "#/workshop/drafts", "#/workshop/aside"]);
    expect(list({ hash: "#/workshop/usage" })).toContain('<a href="#/workshop/usage" aria-current="page">사용량</a>');
    expect(html).toContain('title="세션 상황 새로 받기');
    expect(html).toContain('title="새 Claude Code 세션"');
  });
  it("프로젝트별 묶음(이름 순) — 줄은 이름 줄 + 아래 한 줄(물음 · 지금 하는 일 · 세션이 한 일)", () => {
    expect(html).toMatch(
      /<a class="snav__li snav__li--two" href="#\/workshop\/session\/mbp\/a2"[^>]*><span class="snav__lirow"><i class="hr__dot hr__dot--warn"[^>]*><\/i><span class="snav__liname">리뷰<\/span><small class="snav__badge">답하기<\/small><\/span><span class="snav__lisub">답할 차례입니다<\/span><\/a>/,
    );
    const h = list({
      data: {
        sessions: [
          ses("w1", "working", { name: "도는 중", workspace: "otto", taskLine: "시험 돌리는 중" }),
          ses("i1", "done", { name: "쉼", workspace: "otto", lastMessage: "긴 답 첫 줄", lastMessageAt: "2026-10-21T00:40:00Z", situation: sit("2026-10-21T00:40:00Z", { did: "배포·정리 끝" }) }),
        ],
        pendingBySession: new Map(),
      },
    });
    expect(h).toContain('<span class="snav__lisub">시험 돌리는 중</span>');
    expect(h).toContain('<span class="snav__lisub">배포·정리 끝</span>');
  });
  it("지금 보는 세션 켜짐(진행 중 줄과 프로젝트 줄 둘 다), 끝난 세션을 보고 있으면 그 줄만 목록 끝에", () => {
    expect(html.match(/<a class="snav__li snav__li--two snav__li--on" href="#\/workshop\/session\/mbp\/a1" aria-current="page"/g)).toHaveLength(2);
    const ended = list({ hash: "#/workshop/session/mbp/z" });
    expect(groups(ended).at(-1)).toBe("끝난 세션 1");
  });
  it("접힌 「최근 끝난 세션」 · 여러 세션에 보내기, 처음 받기 전엔 skeleton", () => {
    expect(html).toContain("최근 끝난 세션 1개");
    expect(html).toContain(">여러 세션에 보내기</button>");
    const loading = list({ data: { loaded: false, sessions: [], hosts: [] } });
    expect(loading).toContain("quiet-wait__line");
    expect(loading).not.toContain("연결된 호스트가 없습니다");
    expect(list({ data: { sessions: [], hosts: [] } })).toContain("연결된 호스트가 없습니다");
  });
  it("기다리는 승인 수는 링크 점으로(숫자 배지는 아이콘 줄·아래 탭만 — 모모 NOTES 23행)", () => {
    const ap = { id: "p1", source: "cc", status: "pending", summary: "Claude Code 권한 · 리뷰: Bash ls", payload: { host: "mbp", sessionId: "a2" } } as unknown as Approval;
    const h = list({ data: { pending: [ap] } });
    expect(h).toContain('aria-label="승인 대기 1건"');
    expect(h).not.toMatch(/snav__grph">[^<]*<span class="ui-count/);
  });
});

describe("대화 기록 글은 길어도 접지 않는다(모모 NOTES 23행 11-19 결정)", () => {
  it("긴 요청·긴 답이 모두 그대로 그려지고 「더 보기」·details 가 없다", () => {
    const long = Array.from({ length: 60 }, (_, i) => `${i + 1}번째 줄 — ${"가".repeat(40)}`).join("\n");
    const at = "2026-10-21T01:00:00Z";
    const page: TranscriptPage = {
      items: [
        { kind: "user", id: "u1", at, text: long, images: [] },
        { kind: "assistant", id: "r1", at, text: long },
        { kind: "user", id: "u2", at, text: "다음 지시", images: [] },
        { kind: "assistant", id: "r2", at, text: "끝." },
      ],
      start: 0,
      end: 4,
    };
    const h = renderToStaticMarkup(<Transcript page={page} problem={null} missing={false} loadingOlder={false} stickSignal={0} onOlder={() => {}} />);
    expect(h.split("60번째 줄").length - 1).toBe(2);
    expect(h).not.toContain("더 보기");
    expect(h).not.toContain("펼치기");
    expect(h).not.toMatch(/<details(?![^>]*ccs-tools)/);
  });
});

describe("옆 칸 「사용량」·「opencode」 탭(OTTO U41)", () => {
  it("사용량: 컨텍스트 · 이 세션(상위 10개 안이면 양) · 이 프로젝트 · 전체", () => {
    const sums = (n: number) => ({ input: n, cacheWrite: 0, output: 0, cacheRead: 0, records: 1 });
    const t = {
      totals: sums(5_000_000),
      byProject: [{ project: "otto", sessions: 3, ...sums(2_000_000) }],
      topSessions: [{ host: "mbp", sessionId: "a1", project: "otto", name: "main", workspace: "otto", lastAt: "", ...sums(1_200_000) }],
    } as unknown as TokenSummary;
    const s = ses("a1", "working", { workspace: "otto", ctx: { percent: 42, at: "" } });
    const rows = sessionUsageRows(s, t);
    expect(rows.map((r) => r.label)).toEqual(["컨텍스트", "이 세션(이번 주기)", "otto 프로젝트", "전체(이번 주기)"]);
    expect(rows[0]!.value).toBe("42%");
    expect(rows[2]!.value).toContain("세션 3개");
    expect(sessionUsageRows(ses("b1", "done", { workspace: "otto" }), t)[0]).toEqual({ label: "이 세션(이번 주기)", value: "상위 10개 밖" });
    expect(sessionUsageRows(ses("b1", "done"), null)).toEqual([]);
  });
  it("opencode: 상태 없음 · 못 씀(까닭) · 켜짐/꺼짐 + 단추 설명", () => {
    expect(ocTabView(null)).toEqual({ kind: "none" });
    const base: OcState = { available: true, on: false, model: "openrouter/deepseek/deepseek-v4.1-flash", ocSessionId: null, status: "off", cost: 0, messages: [] };
    expect(ocTabView({ ...base, available: false, reason: "opencode 서버가 꺼져 있습니다" })).toEqual({ kind: "unavailable", reason: "opencode 서버가 꺼져 있어요." });
    const off = ocTabView(base);
    expect(off.kind === "ok" && off.on).toBe(false);
    const on = ocTabView({ ...base, on: true, status: "busy", cost: 0.5 });
    expect(on).toMatchObject({ kind: "ok", on: true, status: { text: "일하는 중" }, cost: "$0.5000", lead: "opencode 가 이 세션을 이어 받아 일하는 중이에요." });
    expect(off).toMatchObject({ lead: "지금은 Claude Code 가 이 세션을 맡고 있어요." });
  });
});
