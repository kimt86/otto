// Claude Code 화면 다시(2026-11-01, research/2026-11-01-cc-화면-다시/계획.md) — 웹 몫 G1·G3·G5·G8 시험.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval } from "../api.ts";
import { ApprovalCard, briefPath, briefTitle, contextOf, recommendedOf, remainingShort } from "../approvals.tsx";
import { bucketsOf, taskLineOf } from "./list-model.ts";
import { CurrentCardView, currentView, doingTitles, FlowCard, flowTime, NowCard, SubagentsCard, summaryLinesOf, waitLabel, WaitBand } from "./side-panel.tsx";
import { ses } from "./test-fixtures.ts";
import { CcScreen } from "./screen.tsx";

const NOW = Date.parse("2026-11-01T03:00:00Z");
const textOf = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&");

const ask = (o: Partial<Approval> = {}, payload: Record<string, unknown> = {}): Approval => ({
  id: "q1",
  source: "cc",
  threadId: null,
  action: "claude_code.permission",
  summary: "Claude Code 질문 · soom · client: 찢김을 어떤 길로 풀까요?",
  detail: "호스트: mbp\n세션: soom · client (w1:p2)\n도구: AskUserQuestion",
  status: "pending",
  decidedBy: null,
  payload: {
    host: "mbp",
    sessionId: "s4",
    toolName: "AskUserQuestion",
    danger: false,
    questions: [
      {
        question: "찢김을 어떤 길로 풀까요?",
        header: "찢김",
        multiSelect: false,
        options: [
          { label: "부드럽게 휘는 뼈대 (추천)", description: "엔진 변경 · 다른 인물에도 그대로" },
          { label: "맨몸·망토 따로 생성", description: "엔진 그대로" },
        ],
      },
    ],
    ...payload,
  },
  createdAt: "2026-11-01T02:57:00Z",
  expiresAt: "2026-11-02T02:00:00Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
  ...o,
});

const CTX = {
  why: "새로 만든 주인공이 걸으면 팔 둘레가 찢어집니다. 길마다 드는 품이 달라 정해 주셔야 합니다.",
  found: ["서 있을 땐 시안과 잘 맞음", "망토가 몸과 한 덩어리", "6조각이면 팔 위에 겉면이 없음", "넷째 줄은 버림"],
  links: [
    { label: "비교 페이지 · gen3d.html", url: "https://claude.ai/x" },
    { label: "찢김 메모", path: "research/a/찢김-메모.md" },
    { label: "나쁜 주소", url: "javascript:alert(1)" },
    { label: "밖 경로", path: "/etc/passwd" },
  ],
  at: "2026-11-01T02:57:05Z",
};

describe("G1 승인 카드 — 결정 브리프(시안 승인 B)", () => {
  it("맥락 칸 모양 거르기: 알아낸 것 3줄까지, http(s) 아닌 주소는 버림, 남는 게 없으면 null", () => {
    const c = contextOf(ask({}, { context: CTX }))!;
    expect(c.found).toHaveLength(3);
    expect(c.links.map((l) => l.label)).toEqual(["비교 페이지 · gen3d.html", "찢김 메모", "밖 경로"]);
    expect(contextOf(ask())).toBeNull();
    expect(contextOf(ask({}, { context: { why: "", found: [], links: [{ label: "x", url: "ftp://a" }] } }))).toBeNull();
    expect(contextOf(ask({}, { context: "글" }))).toBeNull();
  });
  it("추천 표시: 「(추천)」·「[추천]」·「(Recommended)」는 떼고 딱지, 결정 카드의 「추천대로」도 추천", () => {
    expect(recommendedOf("부드럽게 휘는 뼈대 (추천)")).toEqual({ text: "부드럽게 휘는 뼈대", rec: true });
    expect(recommendedOf("[추천] 지금 배포")).toEqual({ text: "지금 배포", rec: true });
    expect(recommendedOf("지금은 감수 (Recommended)")).toEqual({ text: "지금은 감수", rec: true });
    expect(recommendedOf("추천대로")).toEqual({ text: "추천대로", rec: true });
    expect(recommendedOf("추천하지 않는 길")).toEqual({ text: "추천하지 않는 길", rec: false });
  });
  it("머리: 질문 제목 · 세션 · 「n시간 남음」. 짧은 질문 하나는 제목으로, 선택 칸은 「고를 길」", () => {
    expect(remainingShort("2026-11-02T02:00:00Z", NOW)).toBe("23시간 남음");
    expect(remainingShort("2026-11-01T03:12:00Z", NOW)).toBe("12분 남음");
    expect(remainingShort("2026-11-05T03:00:00Z", NOW)).toBe("4일 남음");
    expect(briefTitle(ask())).toEqual({ title: "찢김을 어떤 길로 풀까요?", questionInTitle: true });
    const html = renderToStaticMarkup(<ApprovalCard approval={ask({}, { context: CTX })} onChange={() => {}} />);
    expect(html).toContain("apc--brief");
    expect(html).toMatch(/<span class="apc-title__text">찢김을 어떤 길로 풀까요\?<\/span>/);
    expect(html).toContain('href="#/workshop/session/mbp/s4"');
    expect(html).toContain('class="apc-left"');
    expect(html).toContain("고를 길");
  });
  it("맥락이 있으면 두 칸(맥락 | 선택): 왜 묻나 · 알아낸 것 · 근거(주소는 새 창, 세션 폴더 안 경로는 파일 탭, 밖은 글만)", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={ask({}, { context: CTX })} onChange={() => {}} />);
    expect(html).toContain('class="apc-brief"');
    expect(html.indexOf("apc-ctx")).toBeLessThan(html.indexOf("apc-pick"));
    for (const t of ["왜 묻나", "알아낸 것", "근거", CTX.why, "서 있을 땐 시안과 잘 맞음"]) expect(html).toContain(t);
    expect(html).not.toContain("넷째 줄은 버림");
    expect(html).toMatch(/<a class="apc-ctx__link" href="https:\/\/claude.ai\/x" target="_blank" rel="noreferrer noopener"/);
    expect(html).not.toContain("javascript:");
    // 세션 목록에 없는 세션이라 폴더를 모름 → 경로는 글만(링크 아님)
    expect(html).toContain("apc-ctx__link apc-ctx__link--plain");
    expect(html).not.toContain('href="#/workshop/session/mbp/s4/docs');
  });
  it("근거 경로 → 파일 탭 상대 경로: 폴더 안 절대·상대·폴더 없는 이름, 밖·..·~ 는 null", () => {
    expect(briefPath("/Users/a/Projects/soom/research/a.md", "/Users/a/Projects/soom")).toBe("research/a.md");
    expect(briefPath("research/a/찢김-메모.md", "/Users/a/Projects/soom")).toBe("research/a/찢김-메모.md");
    expect(briefPath("CURRENT.md", "/Users/a/Projects/soom")).toBe("CURRENT.md");
    expect(briefPath("/etc/passwd", "/Users/a/Projects/soom")).toBeNull();
    expect(briefPath("../x.md", "/Users/a/Projects/soom")).toBeNull();
    expect(briefPath("CURRENT.md", null)).toBeNull();
  });
  it("맥락이 없는 카드(옛 카드·못 만듦)는 선택 칸만", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={ask()} onChange={() => {}} />);
    expect(html).toContain('class="apc-brief apc-brief--solo"');
    expect(html).not.toContain("apc-ctx");
    expect(html).not.toContain("왜 묻나");
  });
  it("선택 칸: 추천 보기 강조 · 직접 쓰기(여러 줄) · 「나중에」 · 「추천대로 답하기」", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={ask()} onChange={() => {}} />);
    expect(html).toContain("apc-opt apc-opt--rec");
    expect(html).toMatch(/부드럽게 휘는 뼈대<span class="apc-opt__rec">추천<\/span>/);
    expect(html).toContain("<textarea");
    expect(html).toContain(">나중에<");
    expect(html).toContain(">추천대로 답하기<");
    // 추천이 없는 질문이면 늘 「답 보내기」(고른 뒤에만)
    const noRec = ask({}, { questions: [{ question: "몇 줄?", header: "", multiSelect: false, options: [{ label: "3줄", description: "" }] }] });
    expect(renderToStaticMarkup(<ApprovalCard approval={noRec} onChange={() => {}} />)).toContain(">답 보내기<");
  });
  it("바깥 폭 560px(안쪽 558px) 이상이면 두 칸, 아래면 한 칸(@container)", () => {
    const css = readFileSync(join(import.meta.dirname, "..", "approvals.css"), "utf8");
    expect(css).toMatch(/\.apc--brief\s*\{[^}]*container-type:\s*inline-size/);
    expect(css).toMatch(/@container apc \(min-width: 558px\)\s*\{\s*\.apc-brief:not\(\.apc-brief--solo\)\s*\{\s*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.apc-brief\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/);
  });
  it("권한 카드도 브리프 머리 + 할 일(명령) + 나중에 · 거절 · 허용. 신뢰 카드·OTTO 대화 승인은 예전 모양", () => {
    const perm = ask({ summary: "Claude Code 권한 · 빌드: Bash", detail: "호스트: mbp\n세션: 빌드 (w1:p3)\n도구: Bash\n\npnpm build" }, { questions: undefined, toolName: "Bash" });
    const html = renderToStaticMarkup(<ApprovalCard approval={perm} onChange={() => {}} />);
    expect(html).toContain("apc--brief");
    expect(html).toContain("도구 실행 허용");
    expect(html).toContain('<pre class="apc-cmd">pnpm build</pre>');
    for (const b of [">나중에<", ">거절<", ">허용<"]) expect(html).toContain(b);
    const trust = renderToStaticMarkup(<ApprovalCard approval={ask({ action: "claude_code.trust" }, { questions: undefined, cwd: "/x" })} onChange={() => {}} />);
    expect(trust).not.toContain("apc--brief");
  });
  it("결정된 카드는 브리프가 아니다(예전 모양으로 상태만)", () => {
    expect(renderToStaticMarkup(<ApprovalCard approval={ask({ status: "approved", execStatus: "succeeded" })} onChange={() => {}} />)).not.toContain("apc--brief");
  });
});

describe("G3 세션 묶음 나누기", () => {
  const list = [
    ses("w", "working", { workspace: "momo", name: "app", taskLine: "시험 돌리는 중" }),
    ses("wq", "working", { workspace: "soom", name: "client" }),
    ses("n", "needs_attention", { workspace: "soom", name: "mind" }),
    ses("i", "waiting_input", { workspace: "atelier", name: "main" }),
    ses("e", "ended", { name: "끝", endedAt: "2026-11-01T01:00:00Z" }),
  ];
  it("작업 중 → 지금 일하는 중, 기다리는 카드가 있으면 작업 중이어도 답을 기다림, 세션 목록(워크스페이스)엔 끝나지 않은 모든 세션(11-09 — 강조 묶음 세션도 그대로), 끝난 것은 따로", () => {
    const b = bucketsOf(list, new Map([["mbp/wq", 1]]), NOW);
    expect(b.working.map((s) => s.sessionId)).toEqual(["w"]);
    expect(b.waiting.map((x) => [x.s.sessionId, x.pending])).toEqual([
      ["wq", 1],
      ["n", 0],
    ]);
    expect(b.groups.map((g) => [g.label, g.sessions.map((s) => s.sessionId)])).toEqual([
      ["atelier", ["i"]],
      ["momo", ["w"]],
      ["soom", ["wq", "n"]],
    ]);
    expect(b.ended.map((s) => s.sessionId)).toEqual(["e"]);
  });
  it("폰 칩·찾기는 나누기 전에 거른다", () => {
    const b = bucketsOf(list, new Map(), NOW, "working", "");
    expect(b.groups.flatMap((g) => g.sessions).map((s) => s.sessionId).sort()).toEqual(["w", "wq"]);
    expect([...b.working, ...b.waiting.map((x) => x.s)].map((s) => s.sessionId).sort()).toEqual(["w", "wq"]);
    expect(b.ended).toEqual([]);
  });
  it("지금 한 줄: taskLine, 없으면(옛 core) 지시 첫 줄 — 줄이지 않음(11-01), 다른 세션 메시지는 겉포장 벗김", () => {
    expect(taskLineOf({ taskLine: "시험 돌리는 중", lastPrompt: "x" })).toBe("시험 돌리는 중");
    expect(taskLineOf({ lastPrompt: "가".repeat(50) })).toBe("가".repeat(50));
    expect(taskLineOf({ lastPrompt: "첫 줄\n둘째 줄" })).toBe("첫 줄");
    const cross = '<cross-session-message from="uds:/tmp/c.sock" from-name="soom" from-mode="prompting">\n작업 폴더 규칙 공지\n</cross-session-message>';
    expect(taskLineOf({ lastPrompt: cross })).toBe("soom: 작업 폴더 규칙 공지");
    // 예전 core 가 겉포장째 저장한 taskLine 도 고쳐 보인다
    expect(taskLineOf({ taskLine: '<cross-session-message from="uds:/tmp/c...', lastPrompt: cross })).toBe("soom: 작업 폴더 규칙 공지");
    expect(taskLineOf({ taskLine: null, lastPrompt: null })).toBeNull();
  });
  it("도는 고리·점은 움직임 줄이기면 멈춘다", () => {
    const css = readFileSync(join(import.meta.dirname, "cc-screen.css"), "utf8");
    const reduce = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    for (const sel of [".ccs-ring__spin", ".ccs-dots > span", ".ccs-spin"]) expect(reduce).toContain(sel);
    expect(reduce).toMatch(/animation:\s*none/);
  });
});

describe("G5 오른쪽 패널 A", () => {
  const s = ses("s1", "working", { stateAt: "2026-11-01T02:58:26Z", taskLine: "고친 경로 링크를 시험으로 확인하는 중", lastPrompt: "세션에서 파일 경로를\n누르면 열리게", ctx: { percent: 26.4, at: "2026-11-01T02:59:00Z" } });
  it("① 지금 카드: 일하는 중 · 경과 · 컨텍스트% · 지금 한 줄 · 지시 한 줄", () => {
    const t = textOf(renderToStaticMarkup(<NowCard s={s} now={NOW} />));
    expect(t).toContain("일하는 중, 1분 34초");
    expect(t).toContain("컨텍스트 26%");
    expect(t).toContain("고친 경로 링크를 시험으로 확인하는 중");
    expect(t).toContain("지시");
    // 지시는 원문 줄바꿈 그대로(한 줄로 붙이지 않음)
    expect(t).toContain("세션에서 파일 경로를\n누르면 열리게");
  });
  it("① 지금 카드: 다른 세션 메시지는 겉포장 없이 「soom 에서 온 메시지」, 긴 지시는 말줄임 없이 「더 보기」(11-01)", () => {
    const cross = '<cross-session-message from="uds:/tmp/c.sock" from-name="soom" from-mode="prompting">\n작업 폴더 규칙 공지\n</cross-session-message>';
    const h = renderToStaticMarkup(<NowCard s={{ ...s, taskLine: null, lastPrompt: cross }} now={NOW} />);
    expect(h).not.toContain("cross-session-message");
    expect(textOf(h)).toContain("soom 에서 온 메시지");
    expect(textOf(h)).toContain("soom: 작업 폴더 규칙 공지");
    const long = renderToStaticMarkup(<NowCard s={{ ...s, lastPrompt: "가".repeat(400) }} now={NOW} />);
    expect(long).toContain("더 보기 (400자)");
    expect(long).toContain('aria-expanded="false"');
  });
  it("② 띠: 질문 n개 · 첫 질문 제목 · 답하기", () => {
    expect(waitLabel([ask(), ask()])).toBe("질문 2개가 답을 기다림");
    expect(waitLabel([ask({}, { questions: undefined })])).toBe("허용 요청 1개가 답을 기다림");
    const t = textOf(renderToStaticMarkup(<WaitBand cards={[ask()]} onAnswer={() => {}} />));
    expect(t).toContain("질문 1개가 답을 기다림");
    expect(t).toContain("찢김을 어떤 길로 풀까요?");
    expect(t).toContain("답하기");
    expect(renderToStaticMarkup(<WaitBand cards={[]} onAnswer={() => {}} />)).toBe("");
  });
  it("③ 서브 에이전트: 실행 중은 설명 · 종류 · 지금 도구 · 경과, 도구를 모르면(옛 relay) 그 줄 없이 경과만", () => {
    const sub = [{ id: "a1", type: "momo-measurer", description: "화면 측정", state: "running" as const, startedAt: new Date(Date.now() - 60_000).toISOString() }];
    const t = textOf(renderToStaticMarkup(<SubagentsCard subagents={sub} tools={[{ id: "a1", tool: "Bash", summary: "./run.sh M1", at: "x" }]} />));
    expect(t).toContain("화면 측정");
    expect(t).toContain("momo-measurer");
    expect(t).toMatch(/지금, Bash \.\/run\.sh M1, 1분 0\d초째/);
    expect(t).toContain("1개 일하는 중");
    const old = textOf(renderToStaticMarkup(<SubagentsCard subagents={sub} />));
    expect(old).not.toContain("지금 ·");
  });
  it("④ 흐름: 최근 5개 · 시각 · 맨 아래가 지금, 바뀐 파일 칩 3개 + 외 N, 옛 core(404)면 바뀐 파일만", () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ at: `2026-11-01T02:${String(10 + i).padStart(2, "0")}:00Z`, title: `일 ${i}`, detail: i === 6 ? "시험 8개" : null }));
    const files = ["/p/a.ts", "/p/b.ts", "/p/c.ts", "/p/d.ts", "/p/e.ts"];
    const html = renderToStaticMarkup(<FlowCard timeline={{ kind: "ok", items }} files={files} s={s} now={NOW} />);
    const t = textOf(html);
    expect(t).not.toContain("일 1");
    for (const i of [2, 3, 4, 5, 6]) expect(t).toContain(`일 ${i}`);
    expect(t).toContain(`${flowTime(items[6]!.at, NOW)}, 시험 8개`);
    expect(t.lastIndexOf("고친 경로 링크를 시험으로 확인하는 중")).toBeGreaterThan(t.indexOf("일 6"));
    expect(t).toContain("지금, ");
    expect(html.match(/ccs-flow__item--now/g)).toHaveLength(1);
    expect(t).toContain("외 2개");
    const old = textOf(renderToStaticMarkup(<FlowCard timeline={{ kind: "missing" }} files={files} s={s} now={NOW} />));
    expect(old).toContain("바뀐 파일");
    expect(old).not.toContain("지금까지의 흐름");
    expect(renderToStaticMarkup(<FlowCard timeline={{ kind: "missing" }} files={[]} s={s} now={NOW} />)).toBe("");
  });
  it("「OTTO 에게 요약」 단추가 어디에도 없다(세션 화면 넓은·폰)", () => {
    for (const layout of ["wide", "mid", "narrow"] as const) {
      const html = renderToStaticMarkup(
        <CcScreen
          sessions={[s]}
          hosts={[{ name: "mbp", connected: true } as never]}
          shells={[]}
          pending={[]}
          pendingBySession={new Map()}
          selected={{ host: "mbp", sessionId: "s1" }}
          wide={layout !== "narrow"}
          layout={layout}
          now={NOW}
          refreshKey={0}
          dockShell={null}
          onNewSession={() => {}}
          onOpenShell={() => {}}
          onKillShell={() => {}}
          onBack={() => {}}
          onError={() => {}}
        />,
      );
      expect(html).not.toContain("OTTO 에게 요약");
      if (layout === "wide") expect(html.indexOf('aria-label="지금"')).toBeGreaterThan(html.indexOf('class="ccs-side"'));
    }
  });
});

describe("G8 현재 상태 카드", () => {
  const NEW = [
    "## 요약",
    "화면 정리를 올렸고, 세션 경로 링크를 만드는 중.",
    "사용자가 답할 것 1개(질문 카드 맥락 시안).",
    "",
    "## 진행 중",
    "### 세션 경로 링크 · 보통 일",
    "- 지금: 시험 통과, 배포 승인 기다림",
    "- 다음: 운영에서 한 번 눌러 보기",
    "### 나날로그 탭 · 큰 일",
    "- 지금: 첫 자동 초안 기다림",
    "### 자막 성능 · 큰 일",
    "- 다음: 다시 재기",
    "### 넷째 · 작은 일",
    "",
    "## 사용자가 답해야 하는 것",
    "- 시안 고르기",
  ].join("\n");
  const doc = { path: "/p/momo/CURRENT.md", text: NEW, mtime: "2026-11-01T02:50:00Z" };
  it("문서 `## 요약` 칸이 있으면 그 글(3줄까지), `### 이름 · 단계` 제목과 「지금:」 줄", () => {
    expect(summaryLinesOf(NEW)).toEqual(["화면 정리를 올렸고, 세션 경로 링크를 만드는 중.", "사용자가 답할 것 1개(질문 카드 맥락 시안)."]);
    expect(doingTitles(NEW)).toEqual([
      { title: "세션 경로 링크", note: "시험 통과, 배포 승인 기다림" },
      { title: "나날로그 탭", note: "첫 자동 초안 기다림" },
      { title: "자막 성능", note: "큰 일" },
      { title: "넷째", note: "작은 일" },
    ]);
    const v = currentView(doc, undefined, NOW);
    expect(v.summary).toHaveLength(2);
    expect(v.summarySource).toBe("doc");
    expect(v.doing).toHaveLength(3);
    expect(v.doingCount).toBe(4);
    expect(v.ask).toBe(1);
  });
  it("서버 요약(haiku 안전망)이 오면 그것을, 옛 꼴 「- 제목(…): …」 도 제목만", () => {
    const old = { ...doc, text: "## 진행 중\n- Claude Code 화면 다시(큰 일, momo-app): 시안에서 …\n- 목소리 구별: 측정 끝\n" };
    const v = currentView(old, { lines: ["하나", "둘", "셋", "넷"], source: "haiku", at: "x" }, NOW);
    expect(v.summary).toEqual(["하나", "둘", "셋"]);
    expect(v.summarySource).toBe("haiku");
    expect(v.doing.map((d) => d.title)).toEqual(["Claude Code 화면 다시", "목소리 구별"]);
  });
  it("카드 = 요약 + 진행 중 제목 3개 + 답할 것 수 + 전체 보기(외 N개)", () => {
    const t = textOf(renderToStaticMarkup(<CurrentCardView view={currentView(doc, undefined, NOW)} path={doc.path} href="#/x" now={NOW} onAnswer={() => {}} />));
    expect(t).toContain("현재 상태");
    expect(t).toContain("10분 전 갱신");
    expect(t).toContain("화면 정리를 올렸고");
    for (const x of ["세션 경로 링크", "나날로그 탭", "자막 성능"]) expect(t).toContain(x);
    expect(t).not.toContain("넷째");
    expect(t).toContain("답할 것 1개");
    expect(t).toContain("전체 보기, 진행 중 외 1개");
  });
  it("요약은 줄 수를 막아 카드 높이가 늘지 않는다(3줄 말줄임, 진행 중 줄은 한 줄)", () => {
    const css = readFileSync(join(import.meta.dirname, "cc-screen.css"), "utf8");
    expect(css).toMatch(/\.ccs-current__sum\s*\{[^}]*-webkit-line-clamp:\s*3/);
    expect(css).toMatch(/\.ccs-current__row\s*\{[^}]*white-space:\s*nowrap/);
  });
});
