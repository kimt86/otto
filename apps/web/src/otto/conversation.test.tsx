// OTTO 대화(D2-8, docs/design.md §5.6): 대화 줄 짓기·영수증·되돌리기가 부르는 API·대화는 하나(O-69)·peek 조판·자리별 제안.
import { readFileSync } from "node:fs";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Approval, type Message } from "../api.ts";
import { commandsApi, type CommandRunView } from "../heard/commands.tsx";
import {
  buildTurns,
  contextEyebrow,
  dayHead,
  failureOf,
  isRawFailureText,
  mergeById,
  originMark,
  originOf,
  receiptOfApproval,
  receiptOfRun,
  sentencesOf,
  splitSummary,
  viewOfOpen,
} from "./conversation-model.ts";
import { CONV_HALF, CONV_PEEK, hiddenUnder, loadTalkPage, moreDetent, OttoConversationHost, receiptActions, receiptFailText, sendPendingFirst, TurnList } from "./conversation.tsx";
import { installMiniDom, type MiniDocument, type MiniElement } from "../design/mini-dom.ts";
import { Sheet, sheetHeights, type Detent } from "../design/sheet.tsx";
import { OttoLine } from "./turn.tsx";
import { ReceiptLine, ReceiptWhat, splitWhere } from "./receipt-line.tsx";
import { Suggestions, TodaysWords } from "./suggestions.tsx";

afterEach(() => vi.unstubAllGlobals());

function findEl(n: unknown, cls: string): MiniElement | null {
  const el = n as MiniElement;
  if (el.nodeType === 1 && el.className.split(" ").includes(cls)) return el;
  for (const c of el.childNodes ?? []) {
    const f = findEl(c, cls);
    if (f) return f;
  }
  return null;
}

const T = "t1";
const msg = (id: string, role: "user" | "assistant", content: string, createdAt: string): Message => ({ id, threadId: T, role, content, status: "complete", model: null, meta: null, createdAt });
const run = (o: Partial<CommandRunView & { kind: string; summary: string }> = {}) => ({
  id: 7,
  status: "done" as const,
  action: "todo.create",
  notice: "넣었어요",
  reversible: true,
  via: "input" as const,
  threadId: T,
  createdAt: "2026-12-08T12:51:00.000Z",
  kind: "write",
  summary: "할 일: 들은 것 화면 와이어 그리기 (내일 10:00)",
  ...o,
});
const approval = (o: Partial<Approval> = {}): Approval =>
  ({
    id: "ap1",
    source: "agent",
    threadId: T,
    action: "calendar.create",
    summary: "일정 넣기: 하람이랑 장거리 러닝 (토 07:30)",
    detail: "",
    status: "pending",
    decidedBy: null,
    createdAt: "2026-12-09T00:40:00.000Z",
    expiresAt: "2026-12-16T00:40:00.000Z",
    decidedAt: null,
    ...o,
  }) as Approval;

const MSGS = [
  msg("u1", "user", "들은 것 화면 와이어 내일 10시에 넣어 줘", "2026-12-08T12:50:30.000Z"),
  msg("a1", "assistant", "넣었어요. 내일 10시에 「들은 것 화면 와이어 그리기」가 있어요.", "2026-12-08T12:51:00.500Z"),
  msg("u2", "user", "오늘 점심 어디였지?", "2026-12-09T00:05:00.000Z"),
  msg("a2", "assistant", "12시 반, **성수동 국숫집**이에요.", "2026-12-09T00:05:10.000Z"),
];

describe("대화 줄 짓기", () => {
  it("OTTO 가 한 일(명령)은 그 시각 바로 뒤 OTTO 말 아래 영수증, 답 뒤에 물은 확인(승인)은 그것을 물은 OTTO 말 바로 아래", () => {
    const turns = buildTurns(MSGS, [run(), run({ id: 8, threadId: "other" }), run({ id: 9, kind: "read" })], [approval()], T);
    expect(turns.map((t) => t.kind)).toEqual(["me", "otto", "me", "otto"]);
    const a1 = turns[1]!;
    expect(a1.kind === "otto" && a1.receipts.map((r) => r.key)).toEqual(["run:7"]);
    const a2 = turns[3]!;
    expect(a2.kind === "otto" && a2.receipts[0]).toMatchObject({ state: "asked", approvalId: "ap1", what: "일정 넣을까요" });
  });
  it("새로 보낸 내 말은 확인 줄 위로 끼어들지 않는다(확인 줄은 물은 OTTO 말 아래, 새 말은 그 아래)", () => {
    const more = [...MSGS, msg("u3", "user", "오늘 뭐부터 할까요?", "2026-12-09T01:00:00.000Z")];
    const turns = buildTurns(more, [], [approval()], T);
    expect(turns.map((t) => `${t.kind}:${t.id}`)).toEqual(["me:u1", "otto:a1", "me:u2", "otto:a2", "me:u3"]);
    const a2 = turns[3]!;
    expect(a2.kind === "otto" && a2.receipts.map((r) => r.key)).toEqual(["ap:ap1"]);
  });
  it("OTTO 말이 아직 없으면 영수증은 끝에 따로", () => {
    const turns = buildTurns([MSGS[0]!], [run()], [], T);
    expect(turns.map((t) => t.kind)).toEqual(["me", "receipts"]);
  });
  it("영수증 글: 「할 일 넣음 · 들은 것 화면 와이어 그리기 · 내일 10:00」, 되돌린 것은 되돌리기 없음, 못 한 것은 「못 함」", () => {
    expect(splitSummary("할 일: 러닝 (내일 07:00 알림)")).toEqual(["할 일", "러닝 · 내일 07:00 알림"]);
    expect(receiptOfRun(run())).toMatchObject({ what: "할 일 넣음", where: "들은 것 화면 와이어 그리기 · 내일 10:00", state: "done", runId: 7 });
    expect(receiptOfRun(run({ status: "undone" }))).not.toHaveProperty("runId");
    expect(receiptOfRun(run({ status: "failed" }))!.what).toBe("할 일 못 함");
    expect(receiptOfRun(run({ summary: "", action: "google.calendar_create_event", notice: "내일 15:00 치과 넣었어요" }))).toMatchObject({ what: "일정 넣음", where: "내일 15:00 치과" });
    expect(receiptOfApproval(approval({ status: "approved" }))!.what).toBe("일정 넣음");
    expect(receiptOfApproval(approval({ status: "withdrawn" }))).toBeNull();
  });
  it("흘러오는 글은 문장으로 가른다(마지막은 덜 온 문장)", () => {
    expect(sentencesOf("오늘은 둘이에요. 11시 리뷰! 그리고 3시")).toEqual(["오늘은 둘이에요. ", "11시 리뷰! ", "그리고 3시"]);
  });
  it("날 머리: 오늘은 없음, 어제는 「어제」, 그 전은 「12월 7일 월」", () => {
    const now = Date.parse("2026-12-09T03:00:00.000Z");
    expect(dayHead("2026-12-09T00:05:00.000Z", now)).toBeNull();
    expect(dayHead("2026-12-08T12:51:00.000Z", now)).toBe("어제");
    expect(dayHead("2026-12-07T03:00:00.000Z", now)).toBe("12월 7일 월");
  });
});

describe("조판(말풍선 없음)", () => {
  const now = Date.parse("2026-12-09T03:00:00.000Z");
  const turns = buildTurns(MSGS, [run()], [approval()], T);
  it("펼친 대화: 말풍선 0, 내 말은 오른쪽 칩, OTTO 말은 명조 + 인주 점, 그 아래 괘선 사이 영수증 「할 일 넣음 · … — 되돌리기」, 확인 줄 「넣기 · 그만」", () => {
    const h = renderToStaticMarkup(<TurnList turns={turns} draft={null} now={now} acts={{ onUndo: () => {}, onApprove: () => {}, onDeny: () => {} }} />);
    for (const old of ["ccs-bubble", "ccs-avatar", "msg--", "chatsheet", "mo-"]) expect(h).not.toContain(old);
    expect(h.match(/class="otto-me__chip"/g)).toHaveLength(2);
    expect(h.match(/class="otto-says__dot"/g)).toHaveLength(2);
    expect(h).toContain("할 일 넣음");
    expect(h).toContain('data-undo="7"');
    expect(h).toContain(">되돌리기<");
    expect(h).toContain('data-approve="ap1"');
    expect(h).toContain(">그만<");
    expect(h).toContain(">어제<");
  });
  it("답 속 그림은 카카오톡 사진 중계 주소만 보이고 나머지는 숨긴다(O-76)", () => {
    const ok = `/api/kakaotalk/media/${"a".repeat(40)}`;
    const content = `사진이에요 ![카톡](${ok}) ![밖](https://x.co/a.png) ![다른 길](/api/kakaotalk/media/../../threads)`;
    const m = { ...MSGS.find((x) => x.role === "assistant")!, content };
    const h = renderToStaticMarkup(<OttoLine m={m} />);
    expect(h.match(/<img/g)).toHaveLength(1);
    expect(h).toContain(`<img src="${ok}" alt="카톡"`);
  });
  it("peek: 마지막 답 하나 + 그 앞 내 말 칩 한 줄(무엇에 대한 답인지) — 앞 대화는 접힘", () => {
    const h = renderToStaticMarkup(<TurnList compact turns={buildTurns(MSGS, [], [], T)} draft={null} now={now} />);
    expect(h).toContain("성수동 국숫집");
    expect(h).toContain('<span class="otto-me-brief__chip">오늘 점심 어디였지?</span>');
    expect(h).not.toContain("otto-me__chip");
    expect(h).not.toContain("들은 것 화면");
    expect(h.indexOf("otto-me-brief")).toBeLessThan(h.indexOf("성수동"));
  });
  it("peek 에서 답을 기다리는 동안·흘러오는 동안: 내 말 칩 한 줄이 늘 위에, 그 아래 OTTO 점 thinking 줄 + 「그만」(점 세 개 없음), 글은 문장마다", () => {
    const wait = renderToStaticMarkup(<TurnList compact onStop={() => {}} turns={[]} draft={{ threadId: T, userText: "오늘 일정", text: "", tool: null, tools: [], phase: "waiting" }} />);
    expect(wait).toContain(">오늘 일정<");
    expect(wait).not.toContain("otto-me__chip");
    expect(wait).toContain("otto-me-brief");
    expect(wait).toContain('data-state="thinking"');
    expect(wait).toContain(">그만<");
    expect(wait.indexOf("otto-me-brief")).toBeLessThan(wait.indexOf("otto-thinking"));
    const flowing = renderToStaticMarkup(<TurnList compact turns={[]} draft={{ threadId: T, userText: "오늘 일정", text: "셋이에요. 먼저", tool: null, tools: [], phase: "streaming" }} />);
    expect(flowing).toContain(">오늘 일정<");
    expect(flowing.match(/otto-sentence/g)).toHaveLength(2);
  });
  it("펼친 대화: 보내는 중 칩은 저장된 칩과 같은 틀(시각 칸 자리 포함), 서버가 저장하면(savedId) 보내는 중 칩은 접힌다", () => {
    const d = { threadId: T, userText: "오늘 일정 몇 개야?", text: "", tool: null, tools: [], phase: "waiting" as const };
    const pending = renderToStaticMarkup(<TurnList turns={[]} draft={d} />);
    expect(pending).toContain("data-pending");
    expect(pending).toContain('class="otto-me__at"');
    expect(pending).toContain('class="otto-me__chip"');
    const saved = renderToStaticMarkup(<TurnList turns={buildTurns([msg("u9", "user", "오늘 일정 몇 개야?", "2026-12-09T00:10:00.000Z")], [], [], T)} draft={{ ...d, savedId: "u9" }} />);
    expect(saved.match(/class="otto-me__chip"/g)).toHaveLength(1);
    expect(saved).not.toContain("data-pending");
  });
  it("영수증은 괘선 사이 한 줄: 넣은 것만 말줄임, 시각은 한 덩어리(줄 머리에 가운뎃점이 홀로 오지 않음)", () => {
    expect(splitWhere("들은 것 화면 와이어 그리기 · 내일 10:00")).toEqual(["들은 것 화면 와이어 그리기", "내일 10:00"]);
    expect(splitWhere("러닝")).toEqual(["러닝", ""]);
    const h = renderToStaticMarkup(<ReceiptWhat word="할 일 넣음" where="점심 도시락 싸기 · 내일 08:00" />);
    expect(h).toMatch(/class="otto-receipt__title"[^>]*>.*점심 도시락 싸기<\/span>/);
    expect(h).toMatch(/class="otto-receipt__when"> <span class="otto-receipt__dot" aria-hidden="true">·<\/span> 내일 08:00<\/span>/);
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.otto-receipt__what \{[^}]*white-space: nowrap;/);
    expect(css).toMatch(/\.otto-receipt__title \{[^}]*text-overflow: ellipsis;/);
    // 좁으면 시각은 아래 caption 줄로, 가운뎃점 없이
    expect(css).toMatch(/\.otto-receipt__when \.otto-receipt__dot \{\s*display: none;/);
  });
  it("방금 온 답의 영수증도 다시 읽은 답과 같은 폭(괘선에 음수 여백 없음 — 물빛만 ::before 로 번짐)", () => {
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    const fresh = /\.otto-turn--otto\[data-fresh\] \+ \.otto-receipts \.otto-receipt\[data-state="done"\] \{([^}]*)\}/.exec(css)![1]!;
    expect(fresh).not.toMatch(/margin/);
    expect(fresh).not.toMatch(/padding/);
  });
  it("peek: 영수증은 답 글과 떼어 아래 끝 자리(sticky)에 늘 보이고, 답 글만 그 위에서 잘린다", () => {
    const h = renderToStaticMarkup(<TurnList compact turns={turns} draft={null} now={now} acts={{ onUndo: () => {} }} onMore={() => {}} />);
    const foot = h.indexOf('class="otto-peek-foot"');
    expect(foot).toBeGreaterThan(h.indexOf("성수동 국숫집"));
    // 영수증(확인 줄 「넣기」)은 foot 안에만
    expect(h.indexOf('data-approve="ap1"')).toBeGreaterThan(foot);
    expect(h.match(/data-approve="ap1"/g)).toHaveLength(1);
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.otto-peek-foot \{\s*position: sticky;\s*bottom: 0;/);
    // 답을 기다리는 동안은 foot 없음
    expect(renderToStaticMarkup(<TurnList compact turns={turns} draft={{ threadId: T, userText: "더", text: "", tool: null, tools: [], phase: "waiting" }} onMore={() => {}} />)).not.toContain("otto-peek-foot");
  });
  it("peek 넘침: 답 글 아래 끝이 foot 에 가려질 때만 페이드 + 「더 보기」", () => {
    expect(hiddenUnder({ bottom: 700 }, { top: 680 })).toBe(true);
    expect(hiddenUnder({ bottom: 668 }, { top: 680 })).toBe(false);
    expect(hiddenUnder(null, { top: 680 })).toBe(false);
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.otto-peek-foot\[data-over\]::before \{[^}]*height: 28px;/);
  });
  it("peek 아래 끝에 틈 없음: 본문 아래 여백 0, 그 여백은 foot 안(paper-raised)으로 — 가려진 답 글이 비치지 않는다", () => {
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.d-sheet__body:has\(> \.otto-conv\[data-detent="peek"\]\) \{\s*padding-bottom: 0;\s*\}/);
    expect(css).toMatch(/\.otto-peek-foot \{[^}]*padding-bottom: var\(--s-2\);[^}]*background: var\(--paper-raised\);/);
  });
  it("「더 보기」는 페이드 위에 겹치지 않고 영수증 괘선 바로 위 자기 줄(오른쪽 맞춤, paper-raised)", () => {
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    const more = css.match(/\.otto-peek-foot__more \{[^}]*\}/)?.[0] ?? "";
    expect(more).not.toMatch(/position: absolute/);
    expect(more).toContain("background: var(--paper-raised)");
    expect(css).toMatch(/\.otto-peek-foot__morerow \{[^}]*justify-content: flex-end;[^}]*background: var\(--paper-raised\);/);
  });
  it("「더 보기」: half 는 peek 과 뚜렷이 다르고(0.5 → 0.7), 답+영수증이 half 에 안 들어가면 full", () => {
    expect(sheetHeights(CONV_PEEK, CONV_HALF)).toEqual({ peek: 0.5, half: 0.7, full: 0.92 });
    expect(sheetHeights()).toEqual({ peek: 0.3, half: 0.55, full: 0.92 });
    // 폰 844: peek 본문 233 → half 본문 ≈ 233 + 0.2×844 = 401.8
    expect(moreDetent(300, 233, 844)).toBe("half");
    expect(moreDetent(451, 233, 844)).toBe("full");
  });
  it("peek 에서 답하지 못한 때: 영어 날 오류 글 없이 인주 「확인 필요」 한 줄, 영수증 자리 없음", () => {
    const fail = buildTurns([msg("u1", "user", "내일 날씨 어때?", "2026-12-09T00:05:00.000Z"), { ...msg("a1", "assistant", "Not logged in · Please run /login", "2026-12-09T00:05:02.000Z"), status: "error" }], [], [], T);
    const h = renderToStaticMarkup(<TurnList compact turns={fail} draft={null} now={now} onRetry={() => {}} />);
    expect(h).not.toMatch(/Not logged|Please run|\/login/i);
    expect(h).toContain('<span class="t-label otto-fail__label">확인 필요</span>');
    expect(h).not.toContain("otto-says__body");
    expect(h).not.toContain("otto-peek-foot");
  });
  it("되돌린 영수증은 글 위로 줄 + 「되돌림」, 되돌리기 없음", () => {
    const h = renderToStaticMarkup(<ReceiptLine r={receiptOfRun(run({ status: "undone" }))!} acts={{ onUndo: () => {} }} />);
    expect(h).toContain("otto-receipt__word--off");
    expect(h).toContain("되돌림");
    expect(h).not.toContain("data-undo");
  });
});

describe("답하지 못한 때(J1-6) — 영어 날 오류는 화면 어디에도 없다", () => {
  const fail = (o: Partial<Message>) => ({ ...msg("a9", "assistant", "", "2026-12-09T00:06:00.000Z"), ...o });
  it("「Not logged in · Please run /login」 답: 명조 OTTO 말 대신 인주 label 「확인 필요 · 구독 연결이 없어 답하지 못해요 · 다시」", () => {
    const turns = buildTurns([MSGS[2]!, fail({ content: "Not logged in · Please run /login" })], [], [], T);
    const retried: string[] = [];
    for (const compact of [false, true]) {
      const h = renderToStaticMarkup(<TurnList compact={compact} turns={turns} draft={null} onRetry={(t) => retried.push(t)} />);
      expect(h).not.toMatch(/Not logged|\/login|Please run/i);
      expect(h).toContain('<span class="t-label otto-fail__label">확인 필요</span>');
      expect(h).toContain("구독 연결이 없어 답하지 못해요");
      expect(h).toContain(">다시<");
      expect(h).not.toContain("otto-says__body");
    }
    expect(failureOf(turns[1]!.kind === "otto" ? turns[1]!.m : fail({}))).toMatchObject({ kind: "login", hideBody: true });
  });
  it("상태 error 의 내부 글(meta.error)·「(응답 실패)」도 보이지 않는다 — 한도·끊김·Google 은 쉬운 말", () => {
    const cases: [Partial<Message>, string][] = [
      [{ status: "error", content: "(응답 실패)", meta: { error: "API Error: 529 overloaded_error" } }, "답이 중간에 끊겼어요"],
      [{ status: "complete", content: "You've hit your session limit · resets 6:30pm" }, "사용 한도에 닿아 지금은 답하지 못해요"],
      [{ status: "error", content: "", meta: { error: "세션이 예기치 않게 끝남" } }, "답이 중간에 끊겼어요"],
    ];
    for (const [o, text] of cases) {
      const h = renderToStaticMarkup(<TurnList turns={buildTurns([fail(o)], [], [], T)} draft={null} />);
      expect(h).toContain(text);
      expect(h).not.toMatch(/API Error|overloaded|hit your|응답 실패|예기치/);
    }
    // 한국어 답 속 「rate limit」 같은 말은 실패가 아니다
    expect(isRawFailureText("rate limit 이 뭐예요? 요청 수 상한이에요.")).toBe(false);
    expect(failureOf(msg("a", "assistant", "좋아요.", "2026-12-09T00:00:00.000Z"))).toBeNull();
  });
  it("흘러오는 글이 날 실패 글이면 OTTO 목소리로 흘리지 않는다(생각 중 줄만)", () => {
    const h = renderToStaticMarkup(<TurnList compact turns={[]} draft={{ threadId: T, userText: "안녕", text: "Not logged in · Please run /login", tool: null, tools: [], phase: "streaming" }} />);
    expect(h).not.toContain("Not logged");
    expect(h).toContain('data-state="thinking"');
  });
});

describe("peek 시트는 화면을 가리지 않는다(§5.6 「화면은 그대로 보인다」)", () => {
  it("peek: 덮개 층이 data-detent=peek(덮개 투명·손 통과), 뒤 화면 scale 없음(html data-sheet=peek), aria-modal 없음. half 로 올리면 data-sheet=open + aria-modal", async () => {
    const dom = installMiniDom();
    const doc: MiniDocument = dom.doc;
    try {
      let setD: (d: Detent) => void = () => {};
      function Host() {
        const [d, set] = useState<Detent>("peek");
        setD = set;
        return (
          <Sheet open onClose={() => {}} detent={d} peekAt={CONV_PEEK}>
            <p>답</p>
          </Sheet>
        );
      }
      const root = createRoot(doc.body as unknown as HTMLElement);
      await act(async () => root.render(<Host />));
      const layer = findEl(doc.body, "d-sheet-layer")!;
      const panel = findEl(doc.body, "d-sheet")!;
      expect(layer.getAttribute("data-detent")).toBe("peek");
      expect(doc.documentElement.dataset.sheet).toBe("peek");
      expect(panel.getAttribute("aria-modal")).toBeNull();
      await act(async () => setD("half"));
      expect(findEl(doc.body, "d-sheet-layer")!.getAttribute("data-detent")).toBe("half");
      expect(doc.documentElement.dataset.sheet).toBe("open");
      expect(findEl(doc.body, "d-sheet")!.getAttribute("aria-modal")).toBe("true");
      await act(async () => root.unmount());
      expect(doc.documentElement.dataset.sheet).toBeUndefined();
    } finally {
      dom.restore();
    }
  });
  it("CSS: peek 덮개는 투명·손 통과, 뒤 화면 물러남(scale)은 data-sheet=open 일 때만", () => {
    const parts = readFileSync(new URL("../design/parts.css", import.meta.url), "utf8");
    expect(parts).toMatch(/\.d-sheet-layer\[data-detent="peek"\]\s*\{\s*pointer-events: none;/);
    expect(parts).toMatch(/\.d-sheet-layer--open\[data-detent="peek"\] \.d-sheet-overlay\s*\{\s*opacity: 0;/);
    const base = readFileSync(new URL("../design/base.css", import.meta.url), "utf8");
    expect(base).toMatch(/:root\[data-sheet="open"\] \.d-behind/);
    expect(base).not.toMatch(/data-sheet="peek"\] \.d-behind/);
  });
});

describe("영수증 단추가 부르는 API", () => {
  function fakeFetch(body: (url: string) => unknown) {
    const calls: { url: string; method: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? "GET" });
        return Response.json(body(url));
      }),
    );
    return calls;
  }
  it("되돌리기 = POST /api/commands/:id/undo, 넣기 = POST /api/approvals/:id/approve, 그만 = POST /api/approvals/:id/deny", async () => {
    const calls = fakeFetch((url) => (url.includes("/commands/") ? { status: "undone", notice: "되돌렸어요", run: { ...run(), status: "undone" } } : { ...approval(), status: url.endsWith("approve") ? "approved" : "denied" }));
    const runs: CommandRunView[] = [];
    const aps: Approval[] = [];
    const busy: (string | null)[] = [];
    const acts = receiptActions({ undo: commandsApi.undo, approve: api.approve, deny: api.deny, onRun: (r) => runs.push(r), onApproval: (a) => aps.push(a), onError: (e) => { throw e; }, setBusy: (k) => busy.push(k) });
    acts.onUndo(7);
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    acts.onApprove("ap1");
    await vi.waitFor(() => expect(aps).toHaveLength(1));
    acts.onDeny("ap1");
    await vi.waitFor(() => expect(aps).toHaveLength(2));
    expect(calls).toEqual([
      { url: "/api/commands/7/undo", method: "POST" },
      { url: "/api/approvals/ap1/approve", method: "POST" },
      { url: "/api/approvals/ap1/deny", method: "POST" },
    ]);
    expect(runs[0]!.status).toBe("undone");
    expect(aps.map((a) => a.status)).toEqual(["approved", "denied"]);
    expect(busy).toEqual(["run:7", null, "ap:ap1", null, "ap:ap1", null]);
  });
});

describe("영수증 단추가 실패하면", () => {
  it("상자 토스트(onError) 대신 그 줄 아래 「확인 필요」 한 줄 — 되돌리기는 POST /api/commands/:id/undo 를 부르고 쉬운 말로", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        return Response.json({ error: "conflict", message: "되돌리기 함수가 없는 행동이에요" }, { status: 409 });
      }),
    );
    const fails: ({ key: string; text: string } | null)[] = [];
    const onError = vi.fn();
    const acts = receiptActions({ undo: commandsApi.undo, approve: api.approve, deny: api.deny, onRun: () => {}, onApproval: () => {}, onError, onFail: (f) => fails.push(f), setBusy: () => {} });
    acts.onUndo(4);
    await vi.waitFor(() => expect(fails.filter(Boolean)).toHaveLength(1));
    expect(calls).toEqual(["POST /api/commands/4/undo"]);
    expect(onError).not.toHaveBeenCalled();
    expect(fails.at(-1)).toEqual({ key: "run:4", text: "이 일은 되돌릴 수 없어요" });
    const h = renderToStaticMarkup(<ReceiptLine r={receiptOfRun(run({ id: 4 }))!} acts={{ onUndo: () => {}, fail: { key: "run:4", text: "이 일은 되돌릴 수 없어요" } }} />);
    expect(h).toContain('<span class="t-label">확인 필요</span><span class="t-caption">이 일은 되돌릴 수 없어요</span>');
    expect(h).not.toContain("함수");
    expect(receiptFailText("run:4", new Error("이미 되돌렸어요"))).toBe("이미 되돌린 일이에요");
  });
  it("서버가 되돌릴 수 없다고 한 명령(reversible=false)에는 「되돌리기」를 그리지 않는다", () => {
    const h = renderToStaticMarkup(<ReceiptLine r={receiptOfRun(run({ reversible: false }))!} acts={{ onUndo: () => {} }} />);
    expect(h).toContain("할 일 넣음");
    expect(h).not.toContain("되돌리기");
  });
});

describe("대화는 하나(O-69)", () => {
  const ctx = { tab: "today" as const, screen: "today" };
  it("글·빈 열림·하나의 대화 번호는 하나의 대화로, 다른 대화 번호는 따로 연 대화(읽기만). 찾은 말은 focus", () => {
    expect(viewOfOpen({ text: " 오늘 일정 ", context: ctx }, "main")).toEqual({ kind: "talk", context: ctx });
    expect(viewOfOpen({ context: ctx }, null)).toEqual({ kind: "talk", context: ctx });
    expect(viewOfOpen({ threadId: "main", context: ctx }, "main")).toEqual({ kind: "talk", context: ctx });
    expect(viewOfOpen({ threadId: "main", messageId: "m9", context: ctx }, "main")).toEqual({ kind: "talk", context: ctx, focus: "m9" });
    expect(viewOfOpen({ threadId: "old", messageId: "m1", context: ctx }, "main")).toEqual({ kind: "side", threadId: "old", context: ctx, focus: "m1" });
    // 따로 연 대화를 가리켜도 글이 있으면 하나의 대화로 보낸다
    expect(viewOfOpen({ threadId: "old", text: "안녕", context: ctx }, "main")).toEqual({ kind: "talk", context: ctx });
  });
  it("더 예전 쪽·다시 읽기는 같은 말을 하나로 합치고(뒤에 온 것이 이긴다) 시간순", () => {
    const a = [msg("2", "assistant", "답", "2026-12-08T12:01:00.000Z"), msg("3", "user", "또", "2026-12-08T12:02:00.000Z")];
    const older = [msg("1", "user", "처음", "2026-12-08T12:00:00.000Z"), msg("2", "assistant", "답(고침)", "2026-12-08T12:01:00.000Z")];
    expect(mergeById(a, older).map((m) => [m.id, m.content])).toEqual([
      ["1", "처음"],
      ["2", "답(고침)"],
      ["3", "또"],
    ]);
  });
  it("읽기: 하나의 대화는 GET /api/otto(마지막 한 쪽 + 더 있음), 따로 연 대화는 GET /api/threads/:id(전부)", async () => {
    const otto = vi.fn(async () => ({ thread: { id: "main", busy: true }, messages: [msg("1", "user", "x", "2026-12-08T12:00:00.000Z")], hasMore: true, approvals: [], shift: null }));
    const thread = vi.fn(async (id: string) => ({ thread: { id, title: "", createdAt: "", updatedAt: "" }, messages: [], approvals: [] }));
    expect(await loadTalkPage(null, { otto, thread })).toMatchObject({ threadId: "main", busy: true, hasMore: true });
    expect(await loadTalkPage("old", { otto, thread })).toMatchObject({ threadId: "old", busy: false, hasMore: false });
    expect(thread).toHaveBeenCalledWith("old");
  });
  it("대화가 아직 답하는 중이면 보내지 않고 OTTO 줄에 글을 돌려준다", async () => {
    const send = vi.fn(async () => {});
    const fill = vi.fn();
    const r = await sendPendingFirst({ text: "다시", attachments: [] }, { load: async () => ({ busy: true }), send, fill, busy: () => {} });
    expect(r).toBe("busy");
    expect(send).not.toHaveBeenCalled();
    expect(fill).toHaveBeenCalledWith("다시");
  });
  it("머리에 「새 대화」·「지난 대화」가 없다(넓은 화면 여백 단은 늘 하나의 대화)", () => {
    const h = renderToStaticMarkup(<OttoConversationHost tab="today" variant="margin" onError={() => {}} context={ctx} />);
    expect(h).toContain("오늘을 보며");
    expect(h).not.toContain("새 대화");
    expect(h).not.toContain("지난 대화");
    expect(h).toContain('aria-busy="true"');
    const src = readFileSync(new URL("./conversation.tsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/createThread|saveLastThread|pendingFirst/);
  });
  it("찾은 말은 data-msg 로 찾을 수 있고, 고른 말에만 data-found(인주 물)", () => {
    const turns = buildTurns([msg("a", "user", "치과 언제야?", "2026-12-08T12:00:00.000Z"), msg("b", "assistant", "내일 15:00 이에요.", "2026-12-08T12:00:05.000Z")], [], [], T);
    const h = renderToStaticMarkup(<TurnList turns={turns} draft={null} foundId="b" now={Date.parse("2026-12-08T13:00:00.000Z")} />);
    expect(h).toContain('data-msg="a"');
    expect(h).toMatch(/data-msg="b" data-found=""/);
    expect(h.match(/data-found/g)).toHaveLength(1);
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.otto-turn\[data-found\][^}]*d-wash/);
  });
  it("맥락 눈썹 글", () => {
    expect(contextEyebrow(ctx)).toBe("오늘을 보며");
    expect(contextEyebrow({ tab: "settings", screen: "settings" })).toBe("설정을 보며");
    expect(contextEyebrow({ tab: "settings", screen: "inbox" })).toBe("알림함을 보며");
    expect(contextEyebrow({ tab: "settings", screen: "tools/youtube" })).toBe("TOOL을 보며");
    expect(contextEyebrow({ tab: "workshop", screen: "workshop/drafts" })).toBe("자료실을 보며");
  });
});

describe("빈 대화", () => {
  it("자리별 제안 문장 셋 — 오늘·기록·계획이 다르다", () => {
    const pick = (tab: "today" | "records" | "plan") => [...renderToStaticMarkup(<Suggestions tab={tab} />).matchAll(/<span>([^<]+)<\/span>/g)].map((m) => m[1]);
    expect(pick("today")).toContain("오늘 뭐부터 할까요?");
    expect(pick("records")).toContain("이번 달 식비 얼마야?");
    expect(pick("plan")).toContain("이번 주 목표 같이 잡자");
    expect(pick("today")).toHaveLength(3);
  });
  it("오늘 OTTO 가 먼저 한 말: 시각 + 명조 문장, 첫 말만 숨쉬는 점", () => {
    const h = renderToStaticMarkup(<TodaysWords words={[{ id: "1", at: "09:05", text: "점심은 12시 반이에요." }, { id: "2", at: "07:31", text: "좋은 아침이에요." }]} />);
    expect(h).toContain("09:05");
    expect(h.match(/data-state="idle"/g)).toHaveLength(1);
  });
});

describe("예전에 따로 나눈 이야기를 하나의 대화에(O-70 — core v50 meta.fromThread)", () => {
  const from = (m: Message, id: string, title: string): Message => ({ ...m, meta: { ...(m.meta ?? {}), fromThread: { id, title, v: 50 } } });
  const now = Date.parse("2026-12-09T03:00:00.000Z");
  const ctx = { tab: "today" as const, screen: "today" };
  it("출처: meta.fromThread 가 있으면 그 대화, 바뀌는 자리마다 from(제목) · 하나의 대화로 돌아오면 back", () => {
    expect(originOf(msg("1", "user", "x", "2026-12-08T00:00:00.000Z"))).toBeNull();
    expect(originOf(from(msg("1", "user", "x", "2026-12-08T00:00:00.000Z"), "a", "회의"))).toEqual({ id: "a", title: "회의" });
    expect(originOf({ meta: { fromThread: { title: "번호 없음" } } })).toBeNull();
    expect(originMark(undefined, null)).toBeNull();
    expect(originMark(null, null)).toBeNull();
    expect(originMark(undefined, { id: "a", title: "회의" })).toEqual({ kind: "from", title: "회의" });
    expect(originMark("a", { id: "a", title: "회의" })).toBeNull();
    expect(originMark("a", { id: "b", title: "공유" })).toEqual({ kind: "from", title: "공유" });
    expect(originMark("a", null)).toEqual({ kind: "back" });
  });
  it("펼친 대화: 옮겨 온 이야기가 시작하는 자리에 「따로 나눴던 이야기 · 제목」, 하나의 대화로 돌아오면 「다시 이어 온 이야기」, 날이 바뀌면 다시 단다. peek 에는 없다", () => {
    const ms = [
      msg("m1", "user", "안녕", "2026-12-07T01:00:00.000Z"),
      from(msg("a1", "user", "회의 정리해 줘", "2026-12-07T01:01:00.000Z"), "a", "가짜 회의 이야기"),
      from(msg("a2", "assistant", "정리했어요", "2026-12-07T01:02:00.000Z"), "a", "가짜 회의 이야기"),
      msg("m2", "assistant", "네", "2026-12-07T01:03:00.000Z"),
      from(msg("b1", "user", "공유한 것", "2026-12-07T01:04:00.000Z"), "b", "공유 · 가짜.com"),
      from(msg("b2", "assistant", "읽었어요", "2026-12-08T01:00:00.000Z"), "b", "공유 · 가짜.com"),
    ];
    const h = renderToStaticMarkup(<TurnList turns={buildTurns(ms, [], [], T)} draft={null} now={now} />);
    expect(h.match(/data-origin="from"/g)).toHaveLength(3);
    expect(h.match(/data-origin="back"/g)).toHaveLength(1);
    expect(h).toContain("따로 나눴던 이야기 · 가짜 회의 이야기");
    expect(h).toContain("다시 이어 온 이야기");
    // 차례: 날 머리 → 안녕 → 시작 표시 → 회의 … → 돌아옴 → 네 → 공유 시작 → 어제 머리 → 공유 다시
    const at = (x: string) => h.indexOf(x);
    expect(at("안녕")).toBeLessThan(at("가짜 회의 이야기"));
    expect(at("가짜 회의 이야기")).toBeLessThan(at("회의 정리해 줘"));
    expect(at("정리했어요")).toBeLessThan(at("다시 이어 온 이야기"));
    expect(at("다시 이어 온 이야기")).toBeLessThan(at(">네<"));
    expect(h.lastIndexOf("공유 · 가짜.com")).toBeGreaterThan(at(">어제<"));
    const peek = renderToStaticMarkup(<TurnList compact turns={buildTurns(ms, [], [], T)} draft={null} now={now} />);
    expect(peek).not.toContain("otto-origin");
    const css = readFileSync(new URL("./otto.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.otto-origin \{[^}]*text-overflow: ellipsis/);
  });
  it("합쳐 없어진 대화(404)를 가리키면 하나의 대화에서 같은 말을 찾아 간다", async () => {
    const dom = installMiniDom();
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        calls.push(url);
        if (url.includes("/api/threads/old")) return Response.json({ error: "not_found" }, { status: 404 });
        if (url.includes("/api/otto")) return Response.json({ thread: { id: "main", busy: false }, messages: [from(msg("a1", "user", "옮겨 온 말", "2026-12-08T00:00:00.000Z"), "old", "옛 대화")], hasMore: false, approvals: [], shift: null });
        return Response.json({ runs: [] });
      }),
    );
    try {
      const root = createRoot(dom.doc.body as unknown as HTMLElement);
      await act(async () => root.render(<OttoConversationHost tab="today" variant="margin" onError={() => {}} context={ctx} />));
      await act(async () => {
        window.dispatchEvent(new CustomEvent("otto:chat-sheet", { detail: { threadId: "old", messageId: "a1", context: ctx } }));
      });
      for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 0)));
      expect(calls.some((u) => u.includes("/api/threads/old"))).toBe(true);
      expect(calls.filter((u) => /\/api\/otto(\?|$)/.test(u)).length).toBeGreaterThan(0);
      const text = JSON.stringify(dom.doc.body.textContent ?? "");
      expect(text).not.toContain("이 대화는 없어졌어요");
      expect(text).toContain("옮겨 온 말");
      await act(async () => root.unmount());
    } finally {
      dom.restore();
    }
  });
});
