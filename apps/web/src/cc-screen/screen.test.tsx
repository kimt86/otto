// Claude Code 화면(리디자인 S2b)의 실제 마크업(react-dom/server). 효과(API 읽기)는 돌지 않는다.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval, CcHost } from "../api.ts";
import { ses } from "./test-fixtures.ts";
import { CcScreen, refreshMessage } from "./screen.tsx";
import { startHref } from "./cc-start.tsx";
import { headSummary, SessionHeader, summaryText } from "./session-header.tsx";
import { MoreMenu } from "./session-sheets.tsx";
import { ReplyBlock, RequestBubble, ToolRow } from "./turn.tsx";
import { toTurns } from "./turns.ts";
import { sendBlock } from "./composer.tsx";

const host: CcHost = { name: "mbp", connected: true } as CcHost;
const now = Date.parse("2026-10-21T01:05:00Z");
const sessions = [
  ses("busy", "working", { cwd: "/Users/a/Projects/g2", name: "g2-작업", branch: "feature/x", subagents: [{ id: "a", state: "running", startedAt: "2026-10-21T01:00:00Z" }] }),
  ses("ask", "needs_attention", { name: "권한-기다림", lastMessage: "push 전에 확인합니다" }),
  ses("gone", "ended", { name: "끝난-것", endedAt: "2026-10-21T00:30:00Z" }),
];
const approval = (id: string): Approval => ({
  id,
  source: "cc",
  threadId: null,
  action: "claude_code.permission",
  summary: "Claude Code 권한 · 권한-기다림: Bash git push",
  detail: "호스트: mbp\n세션: 권한-기다림 (w1:p2)\n폴더: /x\n도구: Bash\n\ngit push",
  status: "pending",
  decidedBy: null,
  payload: { host: "mbp", sessionId: "ask", toolName: "Bash", danger: false },
  createdAt: "2026-10-21T01:00:00Z",
  expiresAt: "2026-10-21T02:00:00Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
});

const screen = (o: Partial<Parameters<typeof CcScreen>[0]> = {}) =>
  renderToStaticMarkup(
    <CcScreen
      sessions={sessions}
      hosts={[host]}
      shells={[]}
      pending={[approval("ap1"), approval("ap2")]}
      pendingBySession={new Map([["mbp/ask", 2]])}
      selected={null}
      wide={false}
      now={now}
      refreshKey={0}
      dockShell={null}
      onNewSession={() => {}}
      onOpenShell={() => {}}
      onKillShell={() => {}}
      onBack={() => {}}
      onError={() => {}}
      {...o}
    />,
  );

describe("코드 첫 자리 #/workshop/sessions(2026-12-01 — 예전 첫 화면 없앰, 폰은 App 이 세션 목록 cc-list 를 그림)", () => {
  it("넓은 화면: 다음 할 일 맨 위(가장 오래 밀린 일)의 세션을 연다 — 그동안 빈 칸, 예전 문장·세션 줄·발 줄은 없다", () => {
    expect(startHref(sessions, [approval("ap1")], new Map([["mbp/ask", 1]]), now)).toBe("#/workshop/session/mbp/ask");
    const h = screen({ wide: true });
    expect(h).toContain('<div class="ccs-start" aria-busy="true"></div>');
    for (const k of ['class="cch"', "home__say", "home__date", "hsec", "cch__foot", "답을 기다림"]) expect(h).not.toContain(k);
  });
  it("할 일이 없으면 가장 최근에 움직인 떠 있는 세션, 떠 있는 세션이 없으면 null", () => {
    const list = [ses("old", "done", { updatedAt: "2026-10-21T00:10:00Z" }), ses("new", "working", { updatedAt: "2026-10-21T01:00:00Z" }), ses("gone", "ended", { updatedAt: "2026-10-21T01:04:00Z" })];
    expect(startHref(list, [], new Map(), now)).toBe("#/workshop/session/mbp/new");
    expect(startHref([sessions[2]!], [], new Map(), now)).toBeNull();
  });
  it("처음 받기 전: 빈 칸(아직 고르지 않음)", () => {
    expect(screen({ loaded: false, wide: true })).toContain('<div class="ccs-start" aria-busy="true"></div>');
  });
  it("호스트 0: 연결 안내 + 설정 「연결」", () => {
    const html = screen({ hosts: [], sessions: [], wide: true });
    expect(html).toContain("먼저 호스트를 연결하세요");
    expect(html).toContain('href="#/settings/connect"');
  });
  it("떠 있는 세션 0: 새 세션 단추와 띄우는 법 한 줄", () => {
    const h = screen({ sessions: [sessions[2]!], pendingBySession: new Map(), pending: [], wide: true });
    expect(h).toContain("실행 중인 세션이 없습니다");
    expect(h).toContain("herdr 에서 claude 를 실행하면");
    expect(h).toContain('<span class="ui-btn__label">새 세션</span>');
  });
});

describe("넓은 화면(세션 화면·승인함의 세션 목록은 앱 왼쪽 목록 — side-nav.test.tsx)", () => {
  it("세션을 고르면 세션 화면, 뒤로 없음", () => {
    const html = screen({ wide: true, layout: "wide", selected: { host: "mbp", sessionId: "busy" } });
    expect(html).not.toContain("ccs-list");
    expect(html).toContain("ccs-session");
    expect(html).not.toContain('aria-label="세션 목록"');
  });
  it("세션 화면은 App 이 넘긴 목록에서 바로 세션을 찾는다(목록을 다시 받기 전에도 이름이 첫 그림에)", () => {
    const html = screen({ wide: true, layout: "wide", selected: { host: "mbp", sessionId: "ask" } });
    expect(html).toMatch(/ccs-head__name" title="[^"]*권한-기다림/);
    expect(screen({ wide: true, layout: "wide", loaded: false, selected: { host: "mbp", sessionId: "ask" } })).toMatch(/ccs-head__name">세션</);
    expect(screen({ wide: true, layout: "wide", selected: { host: "mbp", sessionId: "없음" } })).toContain("세션을 찾을 수 없습니다");
  });
  it("승인함 칸(#/workshop/approvals): 대기 카드 + 「OTTO 가 대신 한 판단」", () => {
    const html = screen({ wide: true, pane: "approvals" });
    // 칸 고르기는 아이콘 탭 막대가 아니라 낱말 줄 「세션 · 승인함 · 사용량 · 아티팩트」(D2-6 — 폰·넓은 화면 같게)
    expect(html).not.toContain("ccs-nav__opt");
    // J1-4: 켜진 낱말은 지금 화면(승인함) 하나뿐 — 기다리는 수는 낱말을 칠하지 않고 인주 숫자로
    const nav = screen({ pane: "approvals" });
    expect(nav).toMatch(/<nav class="ccn"[^]*class="ccn__item t-ui ccn__item--on" href="#\/workshop\/approvals" aria-current="page"[^>]*>승인함<span class="ccn__count" aria-hidden="true">2<\/span>/);
    expect(nav.match(/ccn__item--on/g)).toHaveLength(1);
    const usageNav = screen({ pane: "usage" });
    expect(usageNav.match(/ccn__item--on/g)).toHaveLength(1);
    expect(usageNav).toMatch(/ccn__item--on" href="#\/workshop\/usage"/);
    expect(usageNav).not.toContain("d-word--seal");
    expect(html).toContain('<h1 class="t-display apx-head__title">승인함</h1>');
    expect(html).toContain("기다리는 것 2");
    expect(html).toContain("OTTO 가 대신 정한 것");
    // 승인 한 건 = design Row(늘 펼침) + Lead 질문 + 「허락」 + 낱말. 옛 apc 카드·세그먼트 탭·색 점 없음
    expect(html).not.toMatch(/class="apc[ -]/);
    expect(html.match(/<li class="apx-item">/g)).toHaveLength(2);
    expect(html.match(/class="apv apv--danger apv--pending"|class="apv apv--pending"/g)?.length).toBe(2);
    expect(html).toContain("d-row d-row--open");
    expect(html).toContain("내가 정한 것");
  });
});

describe("세션 화면 배치(계획 D3·M2)", () => {
  const sel = { host: "mbp", sessionId: "busy" };
  const tabNames = (html: string) => [...html.matchAll(/role="tab"[^>]*>(?:<svg[^]*?<\/svg>)?([^<]+)</g)].map((m) => m[1]);
  it("폰: 목록 대신 세션 화면, ‹ 세션 목록, 위 탭 줄 없음(대화가 기본 — 나머지 보기는 ⋯ 시트의 「보기」 목차, D2-6), ⓘ 없음", () => {
    const html = screen({ selected: sel, layout: "narrow" });
    expect(html).not.toContain("ccs-list");
    expect(html).toContain("ccs-session--narrow");
    expect(html).toContain('aria-label="세션 목록"');
    expect(tabNames(html)).toEqual([]);
    expect(html).toContain('id="ccs-pane-chat"');
    // 옆 세션 ‹ › 는 폰에서 감춘다(좌우 밀기)
    expect(html).not.toContain("ccs-head__steps");
    expect(html).not.toContain("ccs-side");
    expect(html).not.toContain('aria-label="세션 정보');
  });
  it("세 칸(≥1100): 가운데는 대화만, 옆 판 낱말 줄(LensRail) 정보·터미널·문서·메모·아티팩트·사용량 — opencode 는 쓸 수 있을 때만, 처음은 정보", () => {
    const html = screen({ wide: true, layout: "wide", selected: sel });
    expect(html).toContain("ccs-session--wide");
    expect(html).toContain('class="ccs-side ccs-side--info"');
    expect(tabNames(html)).toEqual(["정보", "터미널", "문서", "메모", "아티팩트", "사용량"]);
    expect(html).toContain('<div class="ccs-sidetabs"><div class="d-rail" role="tablist" aria-label="세션 옆 판"');
    // 접힌 「ⓘ 세션 정보」 카드·아이콘 없이 장 「세션」이 늘 펼쳐져 있다
    expect(html).toContain("ccs-pn--info");
    expect(html).not.toContain("ccs-info-card");
    expect(html).not.toMatch(/aria-label="세션 정보"|chevron/);
    expect(html).toContain('id="ccs-pane-chat"');
    // 파일 주소면 패널의 파일 탭(대화는 그대로)
    const doc = screen({ wide: true, layout: "wide", selected: { ...sel, doc: "" } });
    expect(doc).toContain('class="ccs-side ccs-side--docs"');
    expect(doc).toContain('id="ccs-pane-chat"');
    // 폰 파일 주소면 위 탭이 파일
    const phone = screen({ layout: "narrow", selected: { ...sel, doc: "" } });
    expect(phone).toContain('id="ccs-pane-docs"');
    expect(phone).not.toContain('id="ccs-pane-chat"');
  });
  it("두 칸(900~1099): 오른쪽 패널 없음(대화 위로 접어 올림)", () => {
    const html = screen({ wide: true, layout: "mid", selected: sel });
    expect(html).toContain("ccs-session--mid");
    expect(html).not.toContain('class="ccs-side"');
  });
  it("머리(12-03 리디자인 8): 제목 + git 묶음(보이기만) + 모델 묶음(조각마다 그 시트), ⓘ 는 1100 아래만, 「중단」은 일하는 중에만, 종료는 ⋯ 안", () => {
    const s = { ...sessions[0]!, workspace: "momo-g2", model: "Opus 5.5", effort: "medium" as const };
    const picked: string[] = [];
    const head = (layout: "narrow" | "mid" | "wide", o: Partial<Parameters<typeof SessionHeader>[0]> = {}) =>
      renderToStaticMarkup(
        <SessionHeader session={s} now={now} layout={layout} back={layout === "narrow"} showHost={false} sendable infoOpen={false} onBack={() => {}} onInfo={() => {}} onInterrupt={() => {}} onMore={() => {}} onSettings={(k) => picked.push(k)} mode="auto" {...o} />,
      );
    const wide = head("wide");
    expect(wide).not.toContain('aria-label="세션 정보');
    expect(wide).toContain('<header class="ccs-head ccs-head--one">');
    // git 묶음: 브랜치(워크스페이스는 이름 알약에), 단추 아님
    expect(wide).toMatch(/<span class="ccs-head__git" title="mbp, [^"]*feature\/x">.*<span class="ccs-head__part">feature\/x<\/span><\/span>/);
    // 모델 묶음: 조각마다 단추(그 시트를 바로 연다)
    expect(wide).toContain('<span class="ccs-head__cfg" role="group" aria-label="모델 설정">');
    expect(wide).toContain('aria-label="모델 바꾸기 — 지금 Opus 5.5"');
    expect(wide).toContain('aria-label="effort 바꾸기 — 지금 effort medium"');
    expect(wide).toContain('aria-label="권한 모드 바꾸기 — 지금 auto"');
    expect(wide.match(/<button/g)).toHaveLength(5); // 모델, effort, 모드, 중단, ⋯
    expect(wide).toContain(">중단<");
    expect(wide).not.toContain(">종료<");
    expect(wide).toContain('aria-label="더보기"');
    // 두 칸·폰은 effort 값만, 폰도 브랜치가 보인다(git 묶음이 먼저 줄어든다)
    expect(head("mid")).toContain('aria-label="effort 바꾸기 — 지금 medium"');
    const narrow = head("narrow");
    expect(narrow).toContain('<header class="ccs-head">');
    expect(narrow).toContain('<span class="ccs-head__part">feature/x</span>');
    expect(narrow).not.toContain('<span class="ccs-head__part">momo-g2</span>');
    expect(narrow).not.toContain(">중단<");
    expect(narrow).toContain('aria-label="중단"');
    expect(narrow).not.toContain("ui-badge");
    // 쉬는 세션: 「중단」도 머리에 없다(⋯ 안)
    expect(head("wide", { session: { ...s, state: "waiting_input" } })).not.toContain('aria-label="중단"');
    // auto 가 아니면 모드 조각이 노랑
    expect(head("wide", { mode: "default" })).toContain("ccs-head__part--warn\" aria-haspopup=\"dialog\" aria-label=\"권한 모드 바꾸기 — 지금 수동(auto 꺼짐)\"");
    expect(head("wide", { update: { installed: "2.1.325", outdated: true, onOpen: () => {} } })).toContain("ccs-head__update");
    // 끝난 세션: 모델 묶음 없음, git 만
    const ended = head("wide", { session: { ...s, state: "ended" } });
    expect(ended).not.toContain("ccs-head__cfg");
    expect(ended).toContain("ccs-head__git");
    // onSettings 없음: 조각은 글자만
    expect(head("wide", { onSettings: undefined })).not.toContain("바꾸기 — 지금");
    const mid = head("mid");
    expect(mid).toContain('aria-pressed="false"');
    expect(mid).toContain("서브 에이전트 1개 실행 중");
  });
  it("요약 조각(순수 함수): 호스트는 여럿(넓은 화면)·끊겼을 때만, 모르는 값은 뺀다, 묶음은 git·model", () => {
    const s = ses("a", "waiting_input", { workspace: "momo", branch: "main", model: "Fable 5.2", effort: "high" });
    expect(summaryText(headSummary(s, "auto", { showHost: false, narrow: false }))).toBe("momo, main, Fable 5.2, effort high, auto");
    expect(summaryText(headSummary(s, null, { showHost: true, narrow: false }))).toBe("mbp, momo, main, Fable 5.2, effort high");
    expect(summaryText(headSummary(s, "plan", { showHost: true, narrow: true }))).toBe("momo, main, Fable 5.2, high, 계획(auto 꺼짐)");
    expect(summaryText(headSummary({ ...s, hostConnected: false, model: null, effort: null }, null, { showHost: false, narrow: true }))).toBe("mbp (연결 끊김), momo, main");
    expect(summaryText(headSummary({ ...s, state: "ended" }, "auto", { showHost: false, narrow: false }))).toBe("momo, main");
    expect(headSummary(s, "auto", { showHost: false, narrow: false, noWorkspace: true }).map((p) => `${p.group}:${p.key ?? ""}`)).toEqual(["git:", "model:model", "model:effort", "model:mode"]);
  });
  it("⋯ 더보기(세션 화면): 이름 바꾸기 · 중단 · opencode 로 이어 하기 · 터미널 · 세션 종료 · 목록에서 지우기", () => {
    const h = renderToStaticMarkup(
      <MoreMenu s={sessions[0]!} canManage onPick={() => {}} onInterrupt={() => {}} onPopOut={() => {}} oc={{ on: false, hint: "옮겨 이어 합니다", busy: false, onToggle: () => {} }} onClose={() => {}} />,
    );
    // 낱말 줄(이름 + caption) — 아이콘 줄·상자 단추 없음, 지우기는 인주 낱말
    expect([...h.matchAll(/ccs-mline__label t-body-strong">([^<]+)</g)].map((m) => m[1])).toEqual(["이름 바꾸기", "중단", "opencode 로 이어 하기", "떠 있는 터미널 창으로 열기", "세션 종료", "목록에서 지우기"]);
    expect(h).toContain('class="ccs-mline ccs-mline--seal"');
    expect(h).not.toContain("ui-sheet-item");
    expect(h).not.toContain("<svg");
    // 폰: 맨 위 「보기」 목차(대화·정보·터미널…)
    const phone = renderToStaticMarkup(<MoreMenu s={sessions[0]!} canManage onPick={() => {}} onClose={() => {}} views={{ now: "chat", items: [{ id: "chat", label: "대화" }, { id: "info", label: "정보" }], onPick: () => {} }} />);
    expect(phone).toMatch(/class="ccs-views"[^]*대화[^]*정보/);
    // 보기 낱말은 구분점 없이 간격만, 고른 낱말은 밑줄(aria-pressed) 하나 — 인주 점 없음
    expect(phone).not.toContain("ccs-views__sep");
    expect(phone).not.toContain("d-word--dot");
    expect(phone).toContain('aria-pressed="true"');
  });
  it("⋯ 더보기(폰, J4-3): 「opencode」는 보기 낱말 줄에 혼자 서지 않고 아래 동작 줄로 — 이어 하는 중이면 「opencode 상태 보기」", () => {
    const items = [
      { id: "chat" as const, label: "대화" },
      { id: "info" as const, label: "정보" },
      { id: "oc" as const, label: "opencode" },
    ];
    const menu = (on: boolean, now: "chat" | "oc" = "chat") =>
      renderToStaticMarkup(
        <MoreMenu s={sessions[0]!} canManage onPick={() => {}} onClose={() => {}} oc={{ on, hint: "옮겨 이어 합니다", busy: false, onToggle: () => {} }} views={{ now, items, onPick: () => {} }} />,
      );
    const words = (h: string) => [...(/class="ccs-views">([^]*?)<\/p>/.exec(h)?.[1] ?? "").matchAll(/d-word__text">([^<]+)</g)].map((m) => m[1]);
    const lines = (h: string) => [...h.matchAll(/ccs-mline__label t-body-strong">([^<]+)</g)].map((m) => m[1]);
    expect(words(menu(false))).toEqual(["대화", "정보"]);
    expect(lines(menu(false))).toContain("opencode 로 이어 하기");
    expect(lines(menu(false))).not.toContain("opencode 상태 보기");
    const on = menu(true);
    expect(words(on)).toEqual(["대화", "정보"]);
    expect(lines(on)).toEqual(expect.arrayContaining(["Claude Code 로 돌아가기", "opencode 상태 보기"]));
    // 그 보기를 보는 중이면 그 줄이 「지금」
    expect(menu(true, "oc")).toMatch(/ccs-mline ccs-mline--now"><button[^>]*aria-current="true"><span class="ccs-mline__label t-body-strong">opencode 상태 보기/);
  });
  it("불러오는 동안 기록 자리는 글자·회색 상자 없이 빈 자리(aria-busy)", () => {
    const h = screen({ selected: sel });
    expect(h).toContain('class="ccs-log__loading" aria-busy="true"');
    expect(h).not.toContain("ui-skeleton");
  });
});

describe("부품", () => {
  it("긴 답·긴 요청도 접지 않는다(11-19 「접는거 없애」): 글이 다 있고 펼치기 단추가 없다, 얼굴·아바타 없음", () => {
    const text = "가".repeat(5000) + "끝";
    const [turn] = toTurns([
      { kind: "user", id: "q", at: "", text, images: [] },
      { kind: "assistant", id: "a", at: "", text },
    ]);
    const reply = renderToStaticMarkup(<ReplyBlock turn={turn!} />);
    expect(reply).not.toContain('aria-label="Claude"');
    expect(reply).toContain("끝");
    const req = renderToStaticMarkup(<RequestBubble request={turn!.request!} onPhoto={() => {}} />);
    expect(req).toContain("끝");
    for (const h of [reply, req]) {
      expect(h).not.toContain("ccs-fold");
      expect(h).not.toContain("펼치기");
    }
  });
  it("도구 줄: 고정폭 이름 · 요약 · 줄 끝 「실패」 낱말(아이콘 없음), 펼치면 입력·결과(잘렸으면 글자 수)", () => {
    const html = renderToStaticMarkup(
      <ToolRow step={{ id: "t", name: "Bash", summary: "시험 — pnpm test", input: "pnpm test", status: "failed", result: "1 failed", truncated: 12000 }} />,
    );
    expect(html).toContain('<details class="ccs-tl" data-status="failed"');
    expect(html).toContain('<span class="ccs-tl__state ccs-tl__state--bad">실패</span>');
    expect(html).toContain('ccs-tl__name">Bash<');
    expect(html).toContain('ccs-tl__text">시험<');
    expect(html).toContain('ccs-tl__mono">pnpm test<');
    expect(html).not.toContain("<svg");
    expect(html).toContain("12,000자 중 일부");
  });
  it("보낼 수 없는 세션은 까닭 한 줄", () => {
    expect(sendBlock(ses("x", "ended"))).toContain("끝난 세션입니다");
    expect(sendBlock(ses("x", "done", { viaHerdr: false }))).toContain("보기만");
    expect(sendBlock(ses("x", "done", { viaHerdr: false }))).toContain("웹 터미널");
    expect(sendBlock(ses("x", "done", { hostConnected: false }))).toContain("relay");
    expect(sendBlock(ses("x", "done"))).toBeNull();
  });
  it("새로고침 결과 한 줄(계약 8)", () => {
    expect(refreshMessage({ ok: true, hosts: [{ host: "mbp", ok: true }] })).toEqual({ title: "호스트 1대에서 새로 받았습니다", tone: "success" });
    expect(refreshMessage({ ok: false, hosts: [] }).title).toBe("연결된 호스트가 없습니다");
    const mixed = refreshMessage({ ok: true, hosts: [{ host: "mbp", ok: true }, { host: "imac", ok: false, error: "옛 버전" }] });
    expect(mixed).toEqual({ title: "호스트 1대에서 새로 받았습니다", body: "imac: 옛 버전", tone: "warn" });
    expect(refreshMessage({ ok: true }).title).toBe("새로 받았습니다");
  });
});

describe("S3 측정 뒤 고침", () => {
  it("고침 2: 세 칸(≥1100) 세션 화면에 폭 손잡이(separator), 두 칸·폰엔 없음", () => {
    const wide = screen({ wide: true, layout: "wide", selected: { host: "mbp", sessionId: "busy" } });
    expect(wide).toMatch(/class="ccs-resizer"[^>]*role="separator"[^>]*aria-orientation="vertical"[^>]*aria-label="사이드 패널 폭"/);
    expect(wide).toContain('title="끌어서 폭 조절, 더블클릭하면 기본 폭"');
    expect(wide).toContain('aria-valuemin="260"');
    expect(screen({ wide: true, layout: "mid", selected: { host: "mbp", sessionId: "busy" } })).not.toContain("ccs-resizer");
    expect(screen({ layout: "narrow", selected: { host: "mbp", sessionId: "busy" } })).not.toContain("ccs-resizer");
  });
  it("고침 5: 폰 세션 머리에 실시간 연결 낱말(이어지지 않았을 때만 — D1-F2 상태 점 낱말), 넓은 화면은 목차 단 상태 점이 있어 안 넣는다", () => {
    const head = (back: boolean) =>
      renderToStaticMarkup(
        <SessionHeader
          session={sessions[0]!}
          now={now}
          layout={back ? "narrow" : "wide"}
          back={back}
          showHost={false}
          sendable
          infoOpen={false}
          onBack={() => {}}
          onInfo={() => {}}
          onInterrupt={() => {}}
          onMore={() => {}}
        />,
      );
    expect(head(true)).toMatch(/class="shell-connword t-caption" role="status">붙는 중</);
    expect(head(false)).not.toContain("shell-connword");
  });
});

/** cc-screen.css 의 한 선택자 규칙 몸통(주석 뺌) — 화면 시험이 DOM 없이 돌므로 선언을 직접 본다 */
const ccCss = readFileSync(new URL("./cc-screen.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const ruleBody = (sel: string) => {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return [...ccCss.matchAll(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^{}]*)\\}`, "g"))].map((m) => m[1]!).join(";");
};

describe("세션 머리 위 여백(J3-3)", () => {
  it("폰 머리는 safe-area + 16px 에서 시작한다 — 다른 깊은 화면의 「← 뒤로」 글과 같은 높이", () => {
    expect(ruleBody(".ccs-head")).toMatch(/padding:\s*calc\(env\(safe-area-inset-top\) \+ var\(--s-4\)\)/);
  });
  it("넓은 화면 머리는 다른 지면 리듬(J5-4): 위 48 에 label 눈썹 글, 12 아래 명조 display 표제", () => {
    expect(ruleBody(".ccs-head--one")).toMatch(/padding:\s*var\(--s-7\) var\(--s-5\) var\(--s-4\) var\(--s-6\)/);
    const proj = ruleBody(".ccs-head--one .ccs-head__proj");
    expect(proj).toMatch(/font-size:\s*0\.6875rem/);
    expect(proj).toMatch(/letter-spacing:\s*0\.08em/);
    const name = ruleBody(".ccs-head--one .ccs-head__name");
    expect(name).toMatch(/margin-top:\s*var\(--s-3\)/);
    expect(name).toMatch(/font-size:\s*2\.125rem/);
    expect(name).toMatch(/line-height:\s*2\.625rem/);
    // ≥1100px display 44/54 — 작업실·계획 표제와 같은 줄 높이
    expect(name).toMatch(/font-size:\s*2\.75rem/);
    expect(name).toMatch(/line-height:\s*3\.375rem/);
    // 눈썹 줄과 표제 사이에 줄 간격(gap)이 끼지 않는다
    expect(ruleBody(".ccs-head--one .ccs-head__title")).toMatch(/gap:\s*0 var\(--s-3\)/);
  });
  it("머리 괘선 아래 종이색 페이드가 대화 첫 줄을 덮고, 누름은 통과한다", () => {
    const fade = ruleBody(".ccs-head::after");
    expect(fade).toMatch(/top:\s*100%/);
    expect(fade).toMatch(/linear-gradient\(var\(--paper\)/);
    expect(fade).toMatch(/pointer-events:\s*none/);
    expect(ruleBody(".ccs-head")).toMatch(/position:\s*relative/);
  });
  it("뒤로·더보기·상태 점은 44px 누름 칸이고, 상태 점은 머리 줄 가운데로 내려온다", () => {
    expect(ruleBody(".ccs-head__more")).toMatch(/width:\s*var\(--hit\);\s*height:\s*var\(--hit\)/);
    expect(ruleBody(".shell[data-session] .shell-main__status")).toMatch(/top:\s*calc\(env\(safe-area-inset-top\) \+ var\(--s-4\)/);
    const phone = renderToStaticMarkup(
      <SessionHeader session={ses("head-gap", "needs_attention")} now={Date.now()} layout="narrow" back showHost={false} sendable onBack={() => {}} onInterrupt={() => {}} onMore={() => {}} />,
    );
    expect(phone).toContain('class="ccs-head__back"');
    expect(phone).toContain('class="ccs-head__more"');
  });
});
