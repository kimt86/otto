// 작업실 2(U41) 받아들임: 세션 화면 주소·옆 칸 탭·대화 기록은 접지 않음, 작업실 칸 고르기.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { TokenSummary } from "@otto/shared/cc-tokens";
import type { Approval, CcHost, TranscriptPage } from "./api.ts";
import { screenTitle } from "./App.tsx";
import { Frame, type FrameProps } from "./shell/frame.tsx";
import { ses } from "./cc-screen/test-fixtures.ts";
import { Transcript } from "./cc-screen/transcript.tsx";
import { sessionUsageRows } from "./cc-screen/session-usage-tab.tsx";
import { isDeep, parseHash, sessionHash, tabOf } from "./nav.ts";
import { workshopBare, workshopPane, WorkshopScreen, type WorkshopActions, type WorkshopData, type WorkshopPane } from "./workshop.tsx";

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
  pending: [],
  pendingBySession: new Map([["mbp/a2", 1]]),
  loaded: true,
  ...o,
});
const act: WorkshopActions = {
  onNewSession: () => {},
  onRefresh: async () => {},
  onReload: () => {},
  onNewTerm: () => {},
  onApprovalChange: () => {},
  onError: () => {},
};
const pane = (hash: string): WorkshopPane => workshopPane(parseHash(hash).route)!;
const frame = (hash: string, o: Partial<FrameProps> & { wide?: boolean } = {}) => {
  const route = parseHash(hash).route;
  const p = workshopPane(route);
  const { wide: w, ...rest } = o;
  const wide = w ?? true;
  return renderToStaticMarkup(
    <Frame route={route} layout={wide ? "wide" : "phone"} onBack={() => {}} bare={workshopBare(p)} {...rest}>
      {p ? <WorkshopScreen pane={p} wide={wide} data={data()} now={now} refreshKey={0} onBack={() => {}} act={act} /> : undefined}
    </Frame>,
  );
};
const tabNames = (html: string) => [...html.matchAll(/role="tab"[^>]*>(?:<svg[^]*?<\/svg>)?([^<]+)</g)].map((m) => m[1]);

describe("세션 화면 주소 #/workshop/session/<호스트>/<세션>", () => {
  it("세션 화면을 열고 옆 칸 낱말 줄에 파일·메모·사용량이 보인다(넓은 화면 — J1-2)", () => {
    const h = frame("#/workshop/session/mbp/a1");
    expect(h).toContain('class="ccs-session ccs-session--');
    expect(h).toContain('<aside class="ccs-side ccs-side--info" aria-label="세션 패널"');
    const side = h.slice(h.indexOf('aria-label="세션 패널"'));
    for (const t of ["파일", "메모", "사용량"]) expect(tabNames(side), t).toContain(t);
    // 자료실은 없앴다(O-106)
    expect(tabNames(side)).not.toContain("자료실");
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
  it("파일 탭 주소(…/files/<경로>)는 옆 칸 파일 탭을 연다(O-24)", () => {
    expect(frame("#/workshop/session/mbp/a1/files")).toContain('class="ccs-side ccs-side--files"');
  });
  it("주소 → 작업실 칸, 세션은 작업실 탭 깊이 1", () => {
    const r = parseHash("#/workshop/session/mbp/a1").route;
    expect(tabOf(r)).toBe("workshop");
    expect(isDeep(r)).toBe(true);
    expect(pane("#/workshop/session/mbp/a1")).toEqual({ kind: "session", host: "mbp", sessionId: "a1" });
    expect(pane("#/workshop/session/mbp/a1/docs/a.md")).toEqual({ kind: "session", host: "mbp", sessionId: "a1", file: "a.md" });
    expect(pane("#/workshop/session/mbp/a1/files/a.md?l=3")).toEqual({ kind: "session", host: "mbp", sessionId: "a1", file: "a.md", line: 3 });
    expect(pane("#/workshop/projects")).toEqual({ kind: "projects" });
    expect(pane("#/workshop/sessions")).toEqual({ kind: "sessions" });
    // 없앤 두 칸의 옛 주소: 승인함은 세션 목록, 자료실은 작업실 첫 화면(O-106)
    expect(pane("#/workshop/approvals")).toEqual({ kind: "sessions" });
    expect(pane("#/workshop/usage")).toEqual({ kind: "usage" });
    expect(pane("#/workshop/drafts")).toEqual({ kind: "projects" });
    expect(pane("#/workshop/drafts/abcdef12")).toEqual({ kind: "projects" });
    // 맡긴 일은 O-31 부터 아래 자리 「심부름」 — 옛 주소는 심부름 탭으로 옮겨 적혀 작업실 칸이 아니다
    expect(pane("#/workshop/aside/new")).toBeNull();
    // 지킴이 칸이면 옛 agent 주소라도 실제 터미널(O-120)
    expect(pane("#/workshop/term/mbp/wk1234567890%3Ap1")).toEqual({ kind: "term", host: "mbp", pane: "wk1234567890:p1" });
    expect(pane("#/workshop/agent/mbp/wk1234567890%3Ap1")).toMatchObject({ kind: "term" });
    expect(pane("#/workshop/agent/mbp/w3%3Ap1")).toMatchObject({ kind: "agent" });
    expect(pane("#/workshop/zzz")).toEqual({ kind: "unknown" });
    expect(workshopPane(parseHash("#/today").route)).toBeNull();
    // 모모 꼴 주소도 같은 칸으로
    expect(parseHash("#/cc").canonical).toBe("#/workshop/sessions");
    expect(parseHash("#/sessions/mbp/a1").canonical).toBe("#/workshop/session/mbp/a1");
  });
  it("머리 이름: 작업실 안 칸은 그 이름", () => {
    expect(screenTitle(parseHash("#/workshop/sessions").route)).toBe("세션");
    expect(screenTitle(parseHash("#/workshop/aside/new").route)).toBe("ASIDE");
  });
  it("앱 머리줄을 빼는 칸은 제 머리가 있는 세션 화면뿐 — 세션 목록·사용량은 「‹ WORK」로 돌아간다(O-106)", () => {
    expect(workshopBare(pane("#/workshop/session/mbp/a1"))).toBe(true);
    expect(workshopBare(pane("#/workshop/sessions"))).toBe(false);
    expect(workshopBare(pane("#/workshop/usage"))).toBe(false);
    expect(workshopBare(pane("#/workshop/projects"))).toBe(false);
    expect(workshopBare(pane("#/workshop/aside"))).toBe(false);
  });
});

describe("작업실 칸 화면", () => {
  it("모든 세션(#/workshop/sessions): display 「세션」 + 장(승인 기다림 → 도는 중 → …), 한 세션은 한 번만, 알약·상자 없음(D2-6)", () => {
    for (const wide of [true, false]) {
      const html = frame("#/workshop/sessions", { wide });
      expect(html).toContain('<h1 class="t-display ws-sessions__title">세션</h1>');
      expect(html).not.toContain("snav__grp--active");
      expect(html).not.toContain("snav__badge");
      // 줄은 방의 세션 줄 부품(ws-line), 같은 세션 열쇠가 두 번 나오지 않는다
      const hrefs = [...html.matchAll(/<a class="ws-line__in" href="([^"]+)"/g)].map((m) => m[1]);
      expect(hrefs.length).toBeGreaterThan(0);
      expect(new Set(hrefs).size).toBe(hrefs.length);
      // 맨 위 코드 칸 낱말 줄은 없앴다(O-106) — 돌아가는 길은 「‹ WORK」
      expect(html).not.toMatch(/class="ccn"|승인함|자료실/);
      expect(html).toContain("shell-back");
      expect(html).not.toContain("ws-sessions__foot");
    }
  });
  it("세션에 붙지 않은 승인 카드(새 폴더 신뢰 질문)는 세션 목록 맨 위에서 바로 답한다(O-106)", () => {
    const trust = { id: "tr1", source: "cc", threadId: null, action: "claude_code.trust", summary: "Claude Code 폴더 신뢰 · mbp: /p/new", detail: "", status: "pending", decidedBy: null, payload: { host: "mbp", cwd: "/p/new", spots: [], risky: false }, createdAt: new Date(now).toISOString(), expiresAt: "2099-01-01T00:00:00Z", decidedAt: null, execStatus: null, execResult: null, executedAt: null } as never;
    const draw = (o: Partial<WorkshopData>) => renderToStaticMarkup(<WorkshopScreen pane={{ kind: "sessions" }} wide data={data(o)} now={now} refreshKey={0} onBack={() => {}} act={act} />);
    const html = draw({ pending: [trust] });
    expect(html).toContain('data-approval-id="tr1"');
    expect(html).toContain("신뢰하고 열기");
    expect(html.indexOf('data-approval-id="tr1"')).toBeLessThan(html.indexOf('class="ws-line__in"'));
    // 같은 것이 줄로 또 나오지 않는다
    expect(html).not.toContain("?card=tr1");
    // 세션이 하나도 없어도 보인다
    expect(draw({ sessions: [], pending: [trust] })).toContain('data-approval-id="tr1"');
    expect(draw({})).not.toContain("ws-sessions__cards");
  });
  it("작업실 첫 화면(#/workshop/projects)은 작업실 목록 지면(display 「작업실」 — 세션 목록 아님)", () => {
    for (const wide of [true, false]) {
      const html = frame("#/workshop/projects", { wide });
      expect(html).toContain('<h1 class="t-display ws-list__title">WORK</h1>');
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
  it("사용량은 작업실 종이 지면(ws-page, 좌우 24) 안의 세션 화면 틀(CcScreen)", () => {
    expect(frame("#/workshop/usage")).toMatch(/class="ws-page"><div class="ccs ccs--wide"/);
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

describe("옆 칸 「사용량」 탭(OTTO U41)", () => {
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
});
