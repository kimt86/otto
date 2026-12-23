// 세션 화면 패널 규칙: 배치 경계(계획 M2) · 최근 작업 계산 · 서브 에이전트 차례 · 여러 세션에 같은 지시 · 승인 카드 모양.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ConflictError, type Approval, type CcSubagent, type TranscriptItem } from "../api.ts";
import { ApprovalCard, collapsedLine, decidedWord, isCcPermission, parseCcDetail, whyAsk } from "../approvals.tsx";
import { activityOf, durationText, isEmptyActivity } from "./activity.ts";
import { autoRows, mineLine, mineRows } from "./approvals-pane.tsx";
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
  it("위험 허락(J1-4 다듬기): Row 머리(때 · 세션 링크) → Lead 사람 말 질문 → 명령 → 인주 경고 → 「허락」 + 「거절 · 나중에 · 자세히」", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={base} onChange={() => {}} />);
    expect(html).toContain("apv apv--danger apv--pending");
    expect(html).toContain("d-row d-row--open");
    expect(html).toContain("d-lead");
    expect(html).toContain("Bash 를 실행해도 될까요?");
    expect(html).toContain('<pre class="apv-cmd">rm -rf dist</pre>');
    expect(html).toContain("파일을 지우는 명령(rm -rf)");
    expect(html).toContain('<a class="apv-who" href="#/workshop/session/mbp/s3">빌드 정리</a>');
    for (const w of [">허락<", ">거절<", ">나중에<", ">자세히<"]) expect(html).toContain(w);
    // 구현 말투·옛 카드 없음, 「자세히」 전에는 덧붙는 줄도 없음
    expect(html).not.toMatch(/도구 실행 허용|항상 묻는 행동|할 일<|class="apc|ui-badge|ui-btn/);
    expect(html).not.toContain("apv-more");
    expect(whyAsk(base)).toBe("지우는 명령이라 늘 여쭤봐요.");
  });
  it("답한 뒤: 그 자리에 영수증 한 줄 — 거절함 · 세션, 위험한 것을 허락했으면 「되돌릴 수 없음」", () => {
    const denied = renderToStaticMarkup(<ApprovalCard approval={{ ...base, status: "denied", decidedBy: "me" }} onChange={() => {}} />);
    expect(denied).toContain("d-receipt");
    expect(denied).toMatch(/거절함[^]*빌드 정리/);
    expect(denied).not.toContain("되돌릴 수 없음");
    expect(denied).not.toContain(">허락<");
    const ok = renderToStaticMarkup(<ApprovalCard approval={{ ...base, status: "approved", decidedBy: "me", execStatus: "succeeded" }} onChange={() => {}} />);
    expect(ok).toMatch(/허락함[^]*빌드 정리 · 되돌릴 수 없음/);
    expect(decidedWord({ ...base, status: "withdrawn", decidedBy: "terminal" }).what).toBe("터미널에서 정함");
  });
  it("권한 카드 이름: 운영(core)의 claude_code.permission 이 기본, 옛 cc.permission 도 같은 모양", () => {
    expect(base.action).toBe("claude_code.permission");
    expect(isCcPermission(base)).toBe(true);
    expect(isCcPermission({ ...base, action: "cc.permission" })).toBe(true);
    expect(renderToStaticMarkup(<ApprovalCard approval={{ ...base, action: "cc.permission" }} onChange={() => {}} />)).toContain("Bash 를 실행해도 될까요?");
    // OTTO 대화 승인은 이름이 같아도 cc 가 아니면 권한 카드가 아니다
    expect(isCcPermission({ ...base, source: "agent" })).toBe(false);
    expect(isCcPermission({ ...base, action: "calendar.create" })).toBe(false);
  });
  it("compact(세션 위 지면)는 힌트 줄이 없고, collapsible(폰)은 한 줄 Row 로 접혀 시작(사람 말 「Bash 허락을 기다려요」)", () => {
    expect(renderToStaticMarkup(<ApprovalCard approval={base} onChange={() => {}} compact />)).not.toContain("터미널에서 먼저 답해도 돼요");
    const folded = renderToStaticMarkup(<ApprovalCard approval={base} onChange={() => {}} compact collapsible />);
    expect(folded).toContain("apv--folded");
    expect(folded).toContain("Bash 허락을 기다려요");
    expect(folded).toContain("펼치기");
    expect(folded).not.toContain("apv-acts");
  });
  it("질문: 「Claude 가 물어요」, 접힌 줄은 「답을 기다려요」 + 첫 질문 외 n개", () => {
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
    expect(collapsedLine(ask)).toEqual({ title: "답을 기다려요", peek: "몇 줄? 외 1개" });
    const html = renderToStaticMarkup(<ApprovalCard approval={ask} onChange={() => {}} />);
    expect(html).toContain("Claude 가 물어요");
    expect(html).toContain('type="radio"');
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("답하지 않기");
    expect(html).toContain("답 보내기");
  });
  it("세션 결정 카드(claude_code.decide): 「세션이 정해 달라고 해요」, 질문마다 설명(detail)", () => {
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
    expect(collapsedLine(decide)).toEqual({ title: "정해 주실 것을 기다려요", peek: "1. 배포할까요? 외 1개" });
    const html = renderToStaticMarkup(<ApprovalCard approval={decide} onChange={() => {}} />);
    expect(html).toContain("세션이 정해 달라고 해요");
    expect(html).toContain('<p class="t-caption apv-q__detail">core 재시작이 필요합니다.</p>');
    expect(html).toContain("직접 쓰기");
  });
  it("OTTO 대화 승인(일정 등)은 요약을 제목으로, 「허락하고 실행」", () => {
    const html = renderToStaticMarkup(<ApprovalCard approval={{ ...base, source: "agent", action: "calendar.create", summary: "일정 추가: 치과", detail: "시작: 금 15:00", payload: undefined }} onChange={() => {}} />);
    expect(html).toContain("일정 추가: 치과");
    expect(html).toContain("허락하고 실행");
    expect(html).not.toContain("apv--danger");
  });
});

describe("승인함 「OTTO 가 대신 한 판단」", () => {
  it("감사 로그에서 자동 허용·전달 실패만", () => {
    const row = (id: number, action: string) => ({ id, ts: at, actor: "policy", action, target: "mbp/s", detail: {} });
    expect(autoRows([row(1, "cc.permission.auto_allowed"), row(2, "approval.approved"), row(3, "cc.permission.delivery_failed")]).map((r) => r.id)).toEqual([1, 3]);
  });
  it("내가 정한 것: approval.approved·denied 만, 권한은 도구와 명령을 가른다", () => {
    const row = (id: number, action: string, summary: string) => ({ id, ts: at, actor: "me", action, target: "claude_code.permission", detail: { summary } });
    const log = [row(1, "approval.denied", "Claude Code 권한 · otto-ui · 기록 화면 시안: Bash rm -rf apps/web/dist"), row(2, "cc.permission.auto_allowed", ""), row(3, "approval.approved", "일정 넣기: 치과")];
    expect(mineRows(log).map((r) => r.id)).toEqual([1, 3]);
    expect(mineLine(log[0]!)).toEqual({ who: "otto-ui / 기록 화면 시안", tool: "Bash", what: "rm -rf apps/web/dist", word: "거절함" });
    expect(mineLine(log[2]!)).toMatchObject({ who: "OTTO", tool: null, what: "일정 넣기: 치과", word: "허락함" });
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

describe("기록 맨 끝 카드: 긴 질문 카드(2026-12-11)", () => {
  // 카드는 대화 기록 안 한 항목이라 높이 상한·제 굴림이 없다(기록과 함께 굴러간다).
  // 발(답 보내기·허용)은 기록 칸 아래에 붙어 긴 선택지를 읽는 동안에도 보인다. 머리 위 칸(.ccs-top)·줄 위 지면(.ccs-rise)은 없앴다.
  const css = readFileSync(join(import.meta.dirname, "cc-screen.css"), "utf8");
  /** 선택자 그대로의 규칙 본문 */
  const rule = (selector: string) => {
    const i = css.indexOf(`\n${selector} {`);
    if (i < 0) return null;
    return css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  };
  it("카드는 제 굴림·높이 상한 없이 기록 안에 놓인다", () => {
    const r = rule(".ccs-pend__card");
    expect(r).not.toBeNull();
    expect(r).not.toMatch(/max-height|overflow/);
  });
  it("발은 기록 칸 아래에 붙는다", () => {
    expect(rule(".ccs-pend__card .apv--pending .apv-acts")).toMatch(/position:\s*sticky[\s\S]*bottom:\s*calc\(-1 \* var\(--log-foot, 0px\)\)/);
    // 기록 칸 아래 여백과 같은 값이어야 그 틈으로 뒤 선택지가 비치지 않는다
    expect(rule(".ccs-log")).toContain("var(--log-foot)");
  });
  it("머리 아래 위 칸(.ccs-top)·줄 위 지면(.ccs-rise) 규칙은 없다", () => {
    expect(css).not.toContain(".ccs-top");
    expect(css).not.toContain(".ccs-rise");
  });
});
