// 세션 대화 얼굴(J1-2, docs/design.md §5.4): 말풍선·얼굴·알약 칩·화살표 없음. 내 말 칩 · Claude 맨 글 · 한 일(홈) → 결론(O-94) · 질문 · 기록 맨 끝 카드.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { bubbleTime, ReplyBlock, ReplyText, RequestBubble } from "./turn.tsx";
import { splitBlocks, toTurns } from "./turns.ts";

const here = import.meta.dirname;
const read = (f: string) => readFileSync(join(here, f), "utf8");

const user = (id: string, text = "해 줘") => ({ kind: "user" as const, id, at: "", text, images: [] });
const say = (id: string, text: string) => ({ kind: "assistant" as const, id, at: "", text });
const tool = (id: string, name: string, summary = "ls", input = "{}") => ({ kind: "tool" as const, id, at: "", toolUseId: id, name, summary, input });
const result = (id: string, text = "ok", isError = false) => ({ kind: "result" as const, id: `${id}-r`, at: "", toolUseId: id, text, isError });

describe("한 일(홈)과 결론", () => {
  const items = [user("u"), say("a", "먼저 **보겠습니다**.\n\n자세한 말"), tool("t1", "Bash"), result("t1"), tool("t2", "Artifact"), result("t2", "올렸습니다 https://claude.ai/artifact/abc-123"), say("b", "끝났습니다."), user("u2")];

  it("접힌 단계: 구슬(글로도) · 말의 첫 줄 · 페이지 열기. 속은 글로만 두고(찾기용) 도구 줄은 펼칠 때 그린다", () => {
    const html = renderToStaticMarkup(<ReplyBlock turn={toTurns(items)[0]!} />);
    expect(html).toContain('<section class="ccs-work"');
    expect(html).toContain('aria-label="도구 2개"');
    expect(html).toContain('data-kind="say">먼저 보겠습니다.</span>');
    expect(html).toContain('<a class="ccs-tl__open" href="https://claude.ai/artifact/abc-123"');
    expect(html).toContain('<pre class="ccs-step__find">');
    expect(html).not.toContain('<details class="ccs-tl"');
    expect(html.indexOf("ccs-answer")).toBeGreaterThan(html.indexOf("ccs-work"));
    expect(html).toContain("끝남");
  });

  it("도는 차례: 마지막 단계는 펼쳐지고 결론 자리엔 까닭 한 줄, 끝 줄·복사는 없다", () => {
    const html = renderToStaticMarkup(<ReplyBlock turn={toTurns([user("u"), say("a", "보겠습니다"), tool("t1", "Bash")])[0]!} live last />);
    expect(html).toContain('data-state="running"');
    expect(html).toContain('<details class="ccs-step" open="">');
    expect(html).toContain("아직 결론이 없어요");
    expect(html).not.toContain("ccs-foot");
  });

  it("펼친 단계는 말 전체를 본문 한 덩어리로 보인다: 줄에는 「접기」만, 같은 글이 두 번 나오지 않는다(O-108)", () => {
    const html = renderToStaticMarkup(<ReplyBlock turn={toTurns([user("u"), tool("t0", "Bash"), result("t0"), say("a", "네. **고정**돼 있습니다.\n\n1. 하나\n2. 둘")])[0]!} live last />);
    expect(html).toContain('<summary class="ccs-step__line ccs-step__line--open" aria-label="접기 · 네. 고정돼 있습니다."><span class="ccs-word">접기</span></summary>');
    expect(html).toContain("<p>네. <strong>고정</strong>돼 있습니다.</p>");
    expect(html.match(/돼 있습니다\./g)).toHaveLength(2); // 이름표 하나, 본문 하나
  });

  it("허락 기다림: 카드가 있으면 아래 지면을, 없으면 터미널을 가리킨다", () => {
    const turn = toTurns([user("u"), tool("t1", "Bash")])[0]!;
    expect(renderToStaticMarkup(<ReplyBlock turn={turn} last waitKind="approval" card />)).toContain("아래 지면에서 허락하면");
    expect(renderToStaticMarkup(<ReplyBlock turn={turn} last waitKind="approval" />)).toContain("터미널에서 답해 주세요");
  });

  it("안 고쳐진 실패는 접혀 있어도 오류 한 줄이 보이고 끝 줄에 남는다", () => {
    const turn = toTurns([user("u"), say("a", "돌립니다"), tool("t1", "Bash", "pnpm test", "pnpm test"), result("t1", "Exit code 1\nFAIL a.test.ts", true), say("b", "깨졌습니다."), user("u2")])[0]!;
    const html = renderToStaticMarkup(<ReplyBlock turn={turn} />);
    expect(html).toContain('<p class="ccs-err ccs-err--one" data-fate="open"><b>Bash</b> <span>FAIL a.test.ts</span></p>');
    expect(html).toContain("안 고쳐진 실패 1");
  });

  it("다시는 내가 쓴 지시에만, 보낼 수 있을 때만", () => {
    const mine = toTurns([user("u"), say("a", "네")])[0]!;
    const other = toTurns([user("u", '<cross-session-message from="x" from-name="crew">\n끝\n</cross-session-message>'), say("a", "네")])[0]!;
    const has = (t: typeof mine, redo = true) => renderToStaticMarkup(<ReplyBlock turn={t} last onRedo={redo ? () => {} : undefined} />).includes(">다시<");
    expect([has(mine), has(mine, false), has(other)]).toEqual([true, false, false]);
  });
});

describe("Claude 의 말 · 내 말", () => {
  it("답 글은 한 덩어리 맨 글 — 코드 블록(복사 단추)과 표(가로로 굴리는 칸)는 본문 안, 말풍선·첨부 카드 없음", () => {
    const html = renderToStaticMarkup(<ReplyText text={"고쳤습니다\n\n```ts\nconst a = 1;\n```\n\n| 칸 | 값 |\n|---|---|\n| a | 1 |"} />);
    expect(html).toMatch(/^<div class="ccs-prose"><p>고쳤습니다<\/p>/);
    expect(html).toContain('<div class="cb">');
    expect(html).toContain('<div class="ccs-prose__table"><table>');
    for (const no of ["ccs-bubble", "ccs-attach"]) expect(html).not.toContain(no);
  });

  it("긴 답도 접지 않는다(11-19 「접는거 없애」) — 더보기·펼치기 없음, 본문 규칙에 높이 제한 없음", () => {
    const html = renderToStaticMarkup(<ReplyText text={`${"가나다 ".repeat(3000)}끝`} />);
    expect(html).toContain("끝");
    for (const no of ["더 보기", "더보기", "펼치기", "<details"]) expect(html).not.toContain(no);
    const css = read("cc-screen.css");
    const prose = css.slice(css.indexOf("\n.ccs-prose {"), css.indexOf("}", css.indexOf("\n.ccs-prose {")));
    expect(prose).not.toMatch(/max-height|line-clamp|overflow:\s*hidden/);
  });

  it("한 차례의 답에 얼굴·아바타가 없다", () => {
    const [turn] = toTurns([
      { kind: "user", id: "u", at: "", text: "해 줘", images: [] },
      { kind: "assistant", id: "a", at: "", text: "하나" },
      { kind: "tool", id: "t", at: "", toolUseId: "x", name: "Bash", summary: "ls", input: "{}" },
      { kind: "assistant", id: "b", at: "", text: "둘" },
    ]);
    const html = renderToStaticMarkup(<ReplyBlock turn={turn!} />);
    expect(html).toMatch(/^<div class="ccs-cc" data-state="done">/);
    expect(html).not.toContain("ccs-avatar");
    // 결론은 맨 글, 앞의 말은 홈의 한 줄
    expect(html.match(/class="ccs-prose"/g)).toHaveLength(1);
    expect(html).toContain('data-kind="say">하나</span>');
  });

  it("내 말: 오른쪽 칩 + 아래 시각(모르면 없음), 첨부 파일은 아이콘 없이 이름", () => {
    const at = new Date(2026, 11, 3, 10, 42).toISOString();
    expect(bubbleTime(at)).toBe("오전 10:42");
    expect(bubbleTime(new Date(2026, 11, 3, 0, 5).toISOString())).toBe("오전 12:05");
    expect(bubbleTime(new Date(2026, 11, 3, 15, 0).toISOString())).toBe("오후 3:00");
    expect(bubbleTime("")).toBe("");
    const req = { text: "좋아", images: [] };
    const html = renderToStaticMarkup(<RequestBubble request={req} at={at} onPhoto={() => {}} />);
    expect(html).toMatch(/^<div class="ccs-me"><div class="ccs-me__chip"><div class="ccs-me__text">좋아<\/div><\/div><time class="ccs-me__time"/);
    expect(renderToStaticMarkup(<RequestBubble request={req} onPhoto={() => {}} />)).not.toContain("ccs-me__time");
    const withFile = renderToStaticMarkup(<RequestBubble request={{ text: "봐 줘\n\n첨부 파일: /tmp/a/b.pdf", images: [] }} onPhoto={() => {}} />);
    expect(withFile).toContain("b.pdf");
    expect(withFile).not.toContain("<svg");
  });

  it("기다리는 질문 지면이 있으면 기록은 물음·선택지를 또 그리지 않고 한 줄만", () => {
    const [turn] = toTurns([
      { kind: "user", id: "u", at: "", text: "해 줘", images: [] },
      { kind: "tool", id: "t", at: "", toolUseId: "x", name: "AskUserQuestion", summary: "어느 쪽?", input: JSON.stringify({ questions: [{ question: "어느 쪽으로 할까요?", header: "방향", options: [{ label: "가", description: "" }, { label: "나", description: "" }], multiSelect: false }] }) },
    ]);
    const withCard = renderToStaticMarkup(<ReplyBlock turn={turn!} last waitKind="question" askCard />);
    expect(withCard).toContain("아래 지면에서 답할 수 있어요");
    expect(withCard).not.toContain("어느 쪽으로 할까요?");
    const noCard = renderToStaticMarkup(<ReplyBlock turn={turn!} last />);
    expect(noCard).toContain("어느 쪽으로 할까요?");
    expect(noCard).toContain("가 · 나");
    expect(noCard).toContain("터미널에서 답하세요");
  });

  it("답 글 나누기(공통 부품 splitBlocks)는 OTTO 대화가 그대로 쓴다", () => {
    expect(splitBlocks("첫 글\n\n```ts\nconst a = 1;\n```").map((s) => s.kind)).toEqual(["prose", "code"]);
  });
});

describe("지면 자리", () => {
  it("대화: 승인·질문 카드는 기록 맨 끝 한 항목(Transcript ask) — 입력 줄 위 고정 지면은 없다. 다른 보기: 맨 아래 줄(.ccs-dockline) 안 한 줄. 머리 아래(.ccs-top)에는 두지 않는다", () => {
    const src = read("session-view.tsx");
    expect(src).not.toContain("ccs-chatcards");
    expect(src).not.toContain("<ApprovalCard");
    expect(src).not.toContain('className="ccs-top"');
    expect(src).not.toContain("ApprovalRise");
    expect(src).not.toContain("useRiseFold");
    // 대화: 카드는 Transcript 의 ask 로 들어간다(기록과 함께 굴러간다)
    expect(src.match(/<ApprovalInline /g)).toHaveLength(1);
    const chat = src.indexOf("<ApprovalInline ");
    expect(src.lastIndexOf("<Transcript", chat)).toBeGreaterThan(0);
    expect(src.lastIndexOf("ask={", chat)).toBeGreaterThan(src.lastIndexOf("<Transcript", chat));
    expect(src.indexOf("</Transcript>", chat)).toBeGreaterThan(chat);
    // 다른 보기: 보기 칸 뒤 맨 아래 줄 안에서 한 줄 → 세션에게 말하는 줄. 「답하기」는 대화로
    const dock = src.lastIndexOf("<ApprovalDock ");
    expect(src.lastIndexOf('className="ccs-dockline"', dock)).toBeGreaterThan(src.lastIndexOf("{panelBody(tab)}", dock));
    expect(src.indexOf("<PromptComposer", dock)).toBeGreaterThan(dock);
    expect(src.slice(dock, src.indexOf("/>", dock))).toContain('onOpen={() => setTab("chat")}');
    // 기록 안: 카드는 children(작업 중 · 알림) 뒤 맨 끝
    const tr = read("transcript.tsx");
    expect(tr.indexOf('className={`ccs-log__ask')).toBeGreaterThan(tr.indexOf("{children}"));
  });

  it("세션 화면 마크업에는 공통 말풍선 부품을 쓰지 않는다(OTTO 대화는 그대로 씀)", () => {
    expect(read("turn.tsx")).not.toMatch(/<MeBubble|<ReplyRow|<MdBubbles|<ToolChip/);
    expect(read("../otto-chat.tsx")).toMatch(/<MeBubble/);
  });
});
