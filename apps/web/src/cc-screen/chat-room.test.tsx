// 세션 대화 얼굴(J1-2, docs/design.md §5.4): 말풍선·얼굴·알약 칩·화살표 없음. 내 말 칩 · Claude 맨 글 · 도구 mono 한 줄 · 질문 · 줄 위 지면.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { bubbleTime, groupNames, ReplyBlock, ReplyText, RequestBubble, ToolGroup } from "./turn.tsx";
import { groupReply, splitBlocks, toolGroupLabel, toolGroupNames, toTurns, type ToolStep } from "./turns.ts";

const step = (id: string, name: string, status: ToolStep["status"] = "ok", result: string | null = "ok"): ToolStep => ({ id, name, summary: `${name} 요약`, input: "{}", status, result });
const here = import.meta.dirname;
const read = (f: string) => readFileSync(join(here, f), "utf8");

describe("도구 묶음", () => {
  it("연달은 도구 줄은 한 묶음, 글·질문·알림이 끼면 끊긴다", () => {
    const [turn] = toTurns([
      { kind: "user", id: "u", at: "", text: "해 줘", images: [] },
      { kind: "tool", id: "t1", at: "", toolUseId: "a", name: "Read", summary: "a.ts", input: "{}" },
      { kind: "result", id: "r1", at: "", toolUseId: "a", text: "ok", isError: false },
      { kind: "tool", id: "t2", at: "", toolUseId: "b", name: "Bash", summary: "pnpm test", input: "{}" },
      { kind: "assistant", id: "x", at: "", text: "끝났습니다" },
      { kind: "tool", id: "t3", at: "", toolUseId: "c", name: "Edit", summary: "b.ts", input: "{}" },
    ]);
    const g = groupReply(turn!.reply);
    expect(g.map((x) => (x.kind === "tools" ? x.steps.map((s) => s.name).join("+") : x.part.kind))).toEqual(["Read+Bash", "text", "Edit"]);
  });

  it("opencode 칩 글(공통 부품): 몇 개를 썼는지, 도는 중, 실패 수", () => {
    expect(toolGroupLabel([step("1", "Bash"), step("2", "Read")])).toBe("도구 2개를 썼습니다");
    expect(toolGroupLabel([step("1", "Bash", "failed")])).toBe("Bash 를 썼습니다, 실패");
    expect(toolGroupNames(["A", "B", "C", "D", "E"].map((n, i) => step(String(i), n)))).toBe("A, B, C 외 2");
  });

  it("도구 하나는 그 줄 그대로 — caption mono 한 줄(이름 · 요약), 화살표·아이콘 상자 없음, 줄을 누르면 그 자리에서 입력·결과", () => {
    const html = renderToStaticMarkup(<ToolGroup steps={[step("1", "Bash")]} />);
    expect(html).toMatch(/^<details class="ccs-tl" data-status="ok"><summary class="ccs-tl__line"><span class="ccs-tl__name">Bash<\/span>/);
    expect(html).not.toContain("썼습니다");
    for (const no of ["chevron", "ccs-tools", "ui-icon", "<svg", "⌄"]) expect(html).not.toContain(no);
    expect(html).toContain('class="ccs-tl__body"');
  });

  it("여럿은 묶음 한 줄 「도구 N  이름 · 이름」 — 펼치면 도구마다 한 줄, 도는 중·실패는 줄 끝 낱말, 아티팩트 주소는 접혀 있어도", () => {
    const html = renderToStaticMarkup(
      <ToolGroup steps={[step("1", "Bash"), { ...step("2", "Artifact"), result: "올렸습니다 https://claude.ai/artifact/abc-123" }, step("3", "Read", "running", null), step("4", "Bash", "failed")]} />,
    );
    expect(html).toMatch(/^<details class="ccs-tl ccs-tl--group" data-status="running">/);
    expect(html).toContain('<span class="ccs-tl__name">도구 4</span>');
    expect(html).toContain("도는 중");
    expect(html).toContain("실패");
    expect(html.match(/<details class="ccs-tl" data-status=/g)).toHaveLength(4);
    expect(html).toContain('<a class="ccs-tl__open" href="https://claude.ai/artifact/abc-123"');
    expect(groupNames([step("1", "Bash"), step("2", "Bash"), step("3", "Read")])).toBe("Bash · Read");
    expect(groupNames(["A", "B", "C", "D", "E"].map((n, i) => step(String(i), n)))).toBe("A · B · C 외 2");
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
    expect(html).toMatch(/^<div class="ccs-cc">/);
    expect(html).not.toContain("ccs-avatar");
    expect(html.match(/class="ccs-prose"/g)).toHaveLength(2);
    expect(html).toContain("ccs-tl");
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
    const withCard = renderToStaticMarkup(<ReplyBlock turn={turn!} askCard />);
    expect(withCard).toContain("아래 지면에서 답할 수 있어요");
    expect(withCard).not.toContain("어느 쪽으로 할까요?");
    const noCard = renderToStaticMarkup(<ReplyBlock turn={turn!} />);
    expect(noCard).toContain("어느 쪽으로 할까요?");
    expect(noCard).toContain("가 · 나");
    expect(noCard).toContain("터미널에서 답하세요");
  });

  it("답 글 나누기(공통 부품 splitBlocks)는 OTTO 대화가 그대로 쓴다", () => {
    expect(splitBlocks("첫 글\n\n```ts\nconst a = 1;\n```").map((s) => s.kind)).toEqual(["prose", "code"]);
  });
});

describe("opencode 대화", () => {
  it("도구 줄은 세션 대화와 같은 묶음 한 줄 「도구 3  read · shell」 — 펼치면 도구마다 한 줄, 도는 중·실패 수", async () => {
    const { OcToolGroup } = await import("./opencode.tsx");
    const html = renderToStaticMarkup(
      <OcToolGroup tools={[{ name: "read", line: "a.md", status: "completed" }, { name: "shell", line: "ls", status: "error" }, { name: "shell", line: "pnpm test", status: "running" }]} />,
    );
    expect(html).toMatch(/^<details class="ccs-tl ccs-tl--group" data-status="running"><summary class="ccs-tl__line"/);
    expect(html).toContain('aria-label="도구 3개 — read · shell, 도는 중, 실패 1"');
    expect(html.match(/class="ccs-tl ccs-octool"/g)).toHaveLength(3);
  });
});

describe("지면 자리", () => {
  it("승인·질문은 늘 세션에게 말하는 줄 바로 위 — 대화에서 한 곳, 다른 보기에서는 맨 아래 줄(.ccs-dockline) 위 한 곳. 머리 아래(.ccs-top)에는 두지 않는다", () => {
    const src = read("session-view.tsx");
    expect(src).not.toContain("ccs-chatcards");
    expect(src).not.toContain("<ApprovalCard");
    expect(src).not.toContain('className="ccs-top"');
    expect(src.match(/<ApprovalRise /g)).toHaveLength(2);
    // 대화: 기록 뒤, 입력 줄 앞
    const chat = src.indexOf("<ApprovalRise ");
    expect(src.lastIndexOf("</SessionPathContext.Provider>", chat)).toBeGreaterThan(0);
    expect(src.indexOf("<PromptComposer", chat)).toBeGreaterThan(chat);
    // 다른 보기: 보기 칸 뒤 맨 아래 줄 안에서 지면 → 줄
    const dock = src.lastIndexOf("<ApprovalRise ");
    expect(src.lastIndexOf('className="ccs-dockline"', dock)).toBeGreaterThan(src.lastIndexOf("{panelBody(tab)}", dock));
    expect(src.indexOf("<PromptComposer", dock)).toBeGreaterThan(dock);
    // 폰(J2-4): 두 자리 모두 같은 접기 조절 — 대화 칸·다른 보기 칸 굴림을 보는 훅, 넓은 화면은 끔
    expect(src.match(/<ApprovalRise cards=\{d\.cards\} onChange=\{d\.updateCard\} fold=\{riseFold\} \/>/g)).toHaveLength(2);
    expect(src).toContain('useRiseFold(mainRef, tab === "chat" ? "chat" : "other", !wide)');
  });

  it("세션 화면 마크업에는 공통 말풍선 부품을 쓰지 않는다(OTTO 대화는 그대로 씀)", () => {
    expect(read("turn.tsx")).not.toMatch(/<MeBubble|<ReplyRow|<MdBubbles|<ToolChip/);
    expect(read("../otto-chat.tsx")).toMatch(/<MeBubble/);
  });
});
