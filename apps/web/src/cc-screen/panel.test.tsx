// 세션 화면 패널 규칙: 배치 경계(계획 M2) · 최근 작업 계산 · 서브 에이전트 차례 · 여러 세션에 같은 지시 · 승인 카드 모양.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ConflictError, type Approval, type CcSubagent, type TranscriptItem } from "../api.ts";
import { ApprovalCard, collapsedLine, isCcPermission, parseCcDetail } from "../approvals.tsx";
import { activityOf, durationText, isEmptyActivity } from "./activity.ts";
import { autoRows } from "./approvals-pane.tsx";
import { broadcast } from "./broadcast.tsx";
import { approvalsCollapsed, layoutOf, sideAlwaysOpen } from "./layout.ts";
import { orderSubagents } from "./side-panel.tsx";
import { ses } from "./test-fixtures.ts";

describe("배치 경계(<900 한 칸 · 900~1099 두 칸 · ≥1100 세 칸)", () => {
  it.each([
    [390, "narrow"],
    [899, "narrow"],
    [900, "mid"],
    [1099, "mid"],
    [1100, "wide"],
    [1440, "wide"],
  ] as const)("%ipx → %s", (w, l) => expect(layoutOf(w)).toBe(l));
  it("패널은 세 칸에서만 늘 펼침, 승인 카드는 폰에서만 한 줄로 접힘", () => {
    expect([sideAlwaysOpen("narrow"), sideAlwaysOpen("mid"), sideAlwaysOpen("wide")]).toEqual([false, false, true]);
    expect([approvalsCollapsed("narrow"), approvalsCollapsed("mid"), approvalsCollapsed("wide")]).toEqual([true, false, false]);
  });
});

const at = "2026-10-21T00:00:00Z";
let n = 0;
const tool = (name: string, summary: string, input = "{}"): TranscriptItem => ({ kind: "tool", id: `t${++n}`, at, toolUseId: `u${n}`, name, summary, input });
const res = (of: TranscriptItem, isError = false): TranscriptItem => ({ kind: "result", id: `r-${of.id}`, at, toolUseId: (of as { toolUseId: string }).toolUseId, text: "", isError });

describe("최근 작업(기록에서 바로 계산)", () => {
  it("지금 하는 일 · 할 일 · 바뀐 파일(겹치지 않게, 최근 것부터) · 최근 명령 4개(성공·실패·결과 전)", () => {
    const todo1 = tool("TodoWrite", "", JSON.stringify({ todos: [{ content: "옛 목록", status: "in_progress" }] }));
    const todo2 = tool("TodoWrite", "", JSON.stringify({ todos: [{ content: "분석", status: "completed" }, { content: "빌드", activeForm: "빌드 다시 하는 중", status: "in_progress" }] }));
    const b = [1, 2, 3, 4, 5].map((i) => tool("Bash", `명령 ${i}`, `cmd ${i}`));
    const items: TranscriptItem[] = [
      { kind: "user", id: "q", at, text: "고쳐 줘", images: [] },
      todo1,
      tool("Edit", "~/a/x.ts"),
      b[0]!,
      res(b[0]!),
      tool("Write", "~/a/y.ts"),
      tool("Edit", "~/a/x.ts"),
      b[1]!,
      res(b[1]!, true),
      b[2]!,
      res(b[2]!),
      b[3]!,
      res(b[3]!),
      todo2,
      b[4]!,
    ];
    const a = activityOf(items);
    expect(a.doing).toEqual({ label: "지금 하는 일", text: "빌드 다시 하는 중" });
    expect(a.todos.map((t) => t.status)).toEqual(["completed", "in_progress"]);
    expect(a.files).toEqual(["~/a/x.ts", "~/a/y.ts"]);
    expect(a.commands.map((c) => [c.summary, c.status])).toEqual([
      ["명령 5", "running"],
      ["명령 4", "ok"],
      ["명령 3", "ok"],
      ["명령 2", "failed"],
    ]);
  });
  it("할 일이 없으면 마지막 지시(첨부 줄은 뗌), 아무것도 없으면 빈 것", () => {
    const a = activityOf([{ kind: "user", id: "q", at, text: "이거 봐 줘\n\n첨부 파일: /tmp/a.md", images: [] }]);
    expect(a.doing).toEqual({ label: "마지막 지시", text: "이거 봐 줘" });
    expect(isEmptyActivity(activityOf([]))).toBe(true);
  });
  it("경과 시간 글자", () => {
    expect(durationText(47_000)).toBe("47초");
    expect(durationText(185_000)).toBe("3분 05초");
    expect(durationText(72 * 60_000)).toBe("1시간 12분");
  });
});

describe("서브 에이전트 차례(계약 2)", () => {
  it("실행 중은 시작 순, 끝난 것은 끝난 시각 최근 순", () => {
    const list: CcSubagent[] = [
      { id: "d1", state: "done", startedAt: "2026-10-21T00:00:00Z", endedAt: "2026-10-21T00:05:00Z" },
      { id: "r2", state: "running", startedAt: "2026-10-21T00:03:00Z" },
      { id: "d2", state: "done", startedAt: "2026-10-21T00:01:00Z", endedAt: "2026-10-21T00:09:00Z" },
      { id: "r1", state: "running", startedAt: "2026-10-21T00:02:00Z" },
    ];
    const o = orderSubagents(list);
    expect(o.running.map((a) => a.id)).toEqual(["r1", "r2"]);
    expect(o.done.map((a) => a.id)).toEqual(["d2", "d1"]);
  });
});

describe("여러 세션에 같은 지시(설계서 §5.3 — api.ccPrompt 를 세션마다)", () => {
  it("차례로 보내고 세션별 결과, 하나가 실패해도 나머지는 보낸다", async () => {
    const send = vi.fn(async (_h: string, id: string, _text: string) => {
      if (id === "b") throw new Error("relay 끊김");
      return { ok: true };
    });
    const r = await broadcast([ses("a", "working", { name: "가" }), ses("b", "done", { name: "나" }), ses("c", "waiting_input", { name: "다" })], "정리해 줘", send);
    expect(send.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      ["a", "정리해 줘"],
      ["b", "정리해 줘"],
      ["c", "정리해 줘"],
    ]);
    expect(r).toEqual([
      { key: "mbp/a", name: "otto · 가", ok: true },
      { key: "mbp/b", name: "otto · 나", ok: false, error: "relay 끊김" },
      { key: "mbp/c", name: "otto · 다", ok: true },
    ]);
  });
});

const base: Approval = {
  id: "ap",
  source: "cc",
  threadId: null,
  action: "claude_code.permission",
  summary: "Claude Code 권한 · 빌드 정리: Bash rm -rf dist",
  detail: "호스트: mbp\n세션: 빌드 정리 (w1:p3)\n폴더: /x\n도구: Bash\n\nrm -rf dist\n\n⚠ 주의 — 파일을 지우는 명령(rm -rf)",
  status: "pending",
  decidedBy: null,
  payload: { host: "mbp", sessionId: "s3", toolName: "Bash", danger: true },
  createdAt: "2026-10-21T00:00:00Z",
  expiresAt: "2099-01-01T00:00:00Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
};

describe("승인 카드(설계서 §5.5)", () => {
  it("core detail 을 머리 줄 · 명령 · 위험 까닭으로 나눈다", () => {
    expect(parseCcDetail(base.detail)).toEqual({
      fields: { 호스트: "mbp", 세션: "빌드 정리 (w1:p3)", 폴더: "/x", 도구: "Bash" },
      body: "rm -rf dist",
      dangerReason: "파일을 지우는 명령(rm -rf)",
    });
    expect(parseCcDetail("그냥 글")).toEqual({ fields: {}, body: "그냥 글", dangerReason: null });
  });
  it("위험 허용: 「도구 실행 허용」 + 도구 + 「항상 묻는 행동」, 빨간 까닭 상자, 명령 상자, 세션 링크, 거절·허용", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={base} onChange={() => {}} />);
    expect(html).toContain("apc apc--red");
    expect(html).toContain("도구 실행 허용");
    expect(html).toContain('apc-tool">Bash<');
    expect(html).toContain("항상 묻는 행동");
    expect(html).toContain("apc-reason apc-reason--danger");
    expect(html).toContain("파일을 지우는 명령(rm -rf)");
    expect(html).toContain('<pre class="apc-cmd">rm -rf dist</pre>');
    expect(html).toContain('href="#/workshop/session/mbp/s3"');
    expect(html).toContain(">빌드 정리<");
    expect(html).toContain("터미널에서 먼저 답해도 됩니다");
    expect(html).toContain(">거절<");
    expect(html).toContain(">허락<");
    // J1-4 지면 말투: 아이콘 원·배지·빨강 상자 없이 인주 눈썹 글
    expect(html).not.toMatch(/ui-badge|apc-icon|ui-btn/);
    expect(html).toContain('apc-who__danger t-seal">항상 묻는 행동<');
  });
  it("권한 카드 이름: 운영(core)의 claude_code.permission 이 기본, 옛 cc.permission 도 같은 모양", () => {
    expect(base.action).toBe("claude_code.permission");
    expect(isCcPermission(base)).toBe(true);
    expect(isCcPermission({ ...base, action: "cc.permission" })).toBe(true);
    expect(renderToStaticMarkup(<ApprovalCard approval={{ ...base, action: "cc.permission" }} onChange={() => {}} />)).toContain("도구 실행 허용");
    // OTTO 대화 승인은 이름이 같아도 cc 가 아니면 권한 카드가 아니다
    expect(isCcPermission({ ...base, source: "agent" })).toBe(false);
    expect(isCcPermission({ ...base, action: "calendar.create" })).toBe(false);
  });
  it("compact(오른쪽 패널)는 힌트 줄이 없고, collapsible(폰)은 한 줄 요약으로 접혀 시작", () => {
    expect(renderToStaticMarkup(<ApprovalCard approval={base} onChange={() => {}} compact />)).not.toContain("터미널에서 먼저 답해도 됩니다");
    const folded = renderToStaticMarkup(<ApprovalCard approval={base} onChange={() => {}} compact collapsible />);
    expect(folded).toContain("apc-summary apc-summary--danger");
    expect(folded).toContain("허용 요청, Bash");
    expect(folded).toContain("rm -rf dist");
    expect(folded).toContain("펼치기");
    expect(folded).not.toContain("apc-foot");
  });
  it("질문: 「Claude의 질문」, 접힌 줄은 「질문 · 머리글」 + 첫 질문 외 n개", () => {
    const ask: Approval = {
      ...base,
      detail: "호스트: mbp\n세션: 자막 (w1:p4)\n도구: AskUserQuestion",
      payload: {
        host: "mbp",
        sessionId: "s4",
        toolName: "AskUserQuestion",
        danger: false,
        questions: [
          { question: "몇 줄?", header: "줄 수", multiSelect: false, options: [{ label: "3줄", description: "" }] },
          { question: "무엇을?", header: "더", multiSelect: true, options: [{ label: "시계", description: "" }] },
        ],
      },
    };
    expect(collapsedLine(ask)).toEqual({ title: "질문, 줄 수", peek: "몇 줄? 외 1개" });
    const html = renderToStaticMarkup(<ApprovalCard approval={ask} onChange={() => {}} />);
    expect(html).toContain("Claude의 질문");
    expect(html).toContain('type="radio"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("답하지 않기");
    expect(html).toContain("답 보내기");
  });
  it("세션 결정 카드(claude_code.decide): 「정해 주실 것」, 질문마다 설명(detail), 접힌 줄도 「정해 주실 것」", () => {
    const decide: Approval = {
      ...base,
      action: "claude_code.decide",
      summary: "Claude Code 질문 · momo · main: 배포할까요? (외 1개)",
      detail: "호스트: mbp\n세션: momo · main",
      payload: {
        host: "mbp",
        sessionId: "s4",
        questions: [
          { question: "1. 배포할까요?", header: "", detail: "core 재시작이 필요합니다.", multiSelect: false, options: [{ label: "추천대로", description: "지금 배포" }, { label: "나중에", description: "" }] },
          { question: "2. 폭은?", header: "", multiSelect: false, options: [{ label: "나중에", description: "" }] },
        ],
      },
    };
    expect(collapsedLine(decide)).toEqual({ title: "정해 주실 것", peek: "1. 배포할까요? 외 1개" });
    const html = renderToStaticMarkup(<ApprovalCard approval={decide} onChange={() => {}} />);
    expect(html).toContain("정해 주실 것");
    expect(html).not.toContain("Claude의 질문");
    expect(html).toContain('<p class="apc-q__detail">core 재시작이 필요합니다.</p>');
    expect(html).toContain("직접 쓰기");
  });
  it("OTTO 대화 승인(일정 등)은 요약을 제목으로, 「허락하고 실행」", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={{ ...base, source: "agent", action: "calendar.create", summary: "일정 추가: 치과", detail: "시작: 금 15:00", payload: undefined }} onChange={() => {}} />);
    expect(html).toContain("일정 추가: 치과");
    expect(html).toContain("허락하고 실행");
    expect(html).not.toContain("항상 묻는 행동");
  });
});

describe("승인함 「OTTO 가 대신 한 판단」", () => {
  it("감사 로그에서 자동 허용·전달 실패만", () => {
    const row = (id: number, action: string) => ({ id, ts: at, actor: "policy", action, target: "mbp/s", detail: {} });
    expect(autoRows([row(1, "cc.permission.auto_allowed"), row(2, "approval.approved"), row(3, "cc.permission.delivery_failed")]).map((r) => r.id)).toEqual([1, 3]);
  });
});

describe("계약 4: 아직 없음은 200 + null, 진짜 실패는 오류(2026-10-21 계약 고침 — 계약 3 「OTTO 에게 요약」은 2026-11-01 없앰)", () => {
  afterEach(() => vi.unstubAllGlobals());
  const reply = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));

  it("상태 문서: 없음 → doc null, 있음 → 그 문서, 실패(409 폴더 밖 링크) → ConflictError", async () => {
    reply(200, { doc: null });
    expect((await api.ccStatusDoc("mbp", "s1")).doc).toBeNull();
    const doc = { path: "/p/momo/CURRENT.md", text: "# 지금", mtime: at };
    reply(200, { doc });
    expect((await api.ccStatusDoc("mbp", "s1")).doc).toEqual(doc);
    reply(409, { error: "unavailable", message: "CURRENT.md 가 세션 폴더 밖을 가리켜서 읽지 않았습니다" });
    await expect(api.ccStatusDoc("mbp", "s1")).rejects.toThrow("폴더 밖");
  });
});

describe("폰 세션 화면: 펼친 긴 질문 카드(J2, 2026-10-24)", () => {
  // 예전: 카드(약 821px)가 위 칸(max-height 55% ≈ 450px) 안에 갇혀, 선택지와 「답 보내기」를 보려면 칸 안을 굴려야 했다.
  // 지금: 펼친 기다리는 카드가 있으면 위 칸 상한을 풀고, 발(답 보내기·허용)을 칸 아래에 붙인다. 화면 측정은 J2 measure.ts(CDP 390×844).
  const css = readFileSync(join(import.meta.dirname, "cc-screen.css"), "utf8");
  /** 선택자 그대로의 규칙 본문 */
  const rule = (selector: string) => {
    const i = css.indexOf(`${selector} {`);
    if (i < 0) return null;
    return css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  };
  const OPEN = ".apc:not(.apc--decided)";
  it("펼친 카드가 있으면 위 칸의 55% 상한을 푼다(대화는 남는 만큼)", () => {
    const r = rule(`.ccs-session--narrow .ccs-top:has(> .ccs-cards > ${OPEN})`);
    expect(r).not.toBeNull();
    expect(r).toMatch(/max-height:\s*none/);
    expect(r).toMatch(/flex:\s*0 1 auto/);
  });
  it("발(답하지 않기·답 보내기 / 거절·허용)은 위 칸 아래에 붙고, 카드는 sticky 를 막지 않게 overflow: clip", () => {
    expect(rule(`.ccs-session--narrow .ccs-top ${OPEN} .apc-foot`)).toMatch(/position:\s*sticky[\s\S]*bottom:\s*0/);
    expect(rule(`.ccs-session--narrow .ccs-top ${OPEN}`)).toMatch(/overflow:\s*clip/);
  });
  it("넓은 화면(오른쪽 패널)·두 칸에는 걸지 않는다(폰만)", () => {
    expect(css).not.toMatch(/\.ccs-session--(?:mid|wide)[^{]*\.apc-foot\s*\{[^}]*sticky/);
  });
});
