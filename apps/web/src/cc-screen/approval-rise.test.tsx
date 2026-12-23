// 세션이 묻는 카드(2026-12-11, docs/design.md §5.4): 대화에서는 기록 맨 끝 한 항목(ApprovalInline) — 위로 굴리면 기록과 함께 사라지고
// 칸 밖일 때만 작은 「질문 1 ↓」(CardsJump). 폰의 다른 보기는 맨 아래 한 줄(ApprovalDock → FoldLine), 줄에서도 「허락」은 한 번(44px).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval } from "../api.ts";
import { ConflictError } from "../api.ts";
import { ApprovalDock, ApprovalInline, approveFromLine, CardsJump, foldDangerText, FoldLine, foldAnswerable, jumpLabel } from "./approval-rise.tsx";
import { askOutOfView, nearTop, Transcript } from "./transcript.tsx";

const card = (o: Partial<Approval> = {}): Approval => ({
  id: "ap1",
  source: "cc",
  threadId: null,
  action: "claude_code.permission",
  summary: "Claude Code 권한 · 시안-세션: Bash git push",
  detail: "호스트: mbp\n세션: 시안-세션 (w1:p2)\n폴더: /x\n도구: Bash\n\ngit push",
  status: "pending",
  decidedBy: null,
  payload: { host: "mbp", sessionId: "s1", toolName: "Bash", danger: false },
  createdAt: "2026-10-21T01:00:00Z",
  expiresAt: "2026-10-21T02:00:00Z",
  decidedAt: null,
  execStatus: null,
  execResult: null,
  executedAt: null,
  ...o,
});
const noop = () => {};

const ask = (o: Partial<Approval> = {}) =>
  card({ id: "q1", payload: { host: "mbp", sessionId: "s1", questions: [{ question: "어느 시안으로 갈까요?", header: "시안", options: [{ label: "타임라인" }], multiSelect: false }] }, ...o });

describe("기록 맨 끝 카드", () => {
  it("카드 한 장(허락 · 거절 · 나중에 · 자세히) — 고정 지면·접힌 줄 꼴이 아니다", () => {
    const html = renderToStaticMarkup(<ApprovalInline cards={[card()]} onChange={noop} />);
    expect(html).toContain('class="ccs-pend"');
    expect(html).toContain('class="ccs-pend__card"');
    for (const w of ["허락", "거절", "나중에", "자세히"]) expect(html).toContain(w);
    expect(html).not.toContain("ccs-rise");
    expect(html).not.toContain("ccs-fold");
  });
  it("여럿이면 맨 앞 하나 + 「다음 N」", () => {
    const html = renderToStaticMarkup(<ApprovalInline cards={[card(), card({ id: "ap2" }), card({ id: "ap3" })]} onChange={noop} />);
    expect(html.match(/class="ccs-pend__card"/g)).toHaveLength(1);
    expect(html).toContain("다음 2");
  });
  it("질문 카드는 고르는 칸을 그대로 그린다", () => {
    const html = renderToStaticMarkup(<ApprovalInline cards={[ask()]} onChange={noop} />);
    expect(html).toContain("타임라인");
  });
  it("기다리는 것이 없으면 그리지 않는다", () => {
    expect(renderToStaticMarkup(<ApprovalInline cards={[card({ status: "approved" })]} onChange={noop} />)).toBe("");
  });
  it("기록 안 자리: 차례들·children 뒤 맨 끝, 처음엔 「질문 1 ↓」 없음(바닥에서 연다)", () => {
    const page = { start: 0, end: 2, items: [{ kind: "user" as const, id: "u", at: "", text: "해 줘", images: [] }, { kind: "assistant" as const, id: "a", at: "", text: "어느 쪽?" }] };
    const html = renderToStaticMarkup(
      <Transcript page={page} problem={null} missing={false} loadingOlder={false} stickSignal={0} onOlder={noop} ask={{ key: "q1", label: "질문 1", node: <ApprovalInline cards={[ask()]} onChange={noop} /> }}>
        <p className="tail">작업 중</p>
      </Transcript>,
    );
    expect(html.indexOf('class="ccs-log__ask"')).toBeGreaterThan(html.indexOf('class="tail"'));
    expect(html.indexOf('class="ccs-log__ask"')).toBeGreaterThan(html.indexOf("어느 쪽?"));
    expect(html).not.toContain("ccs-jump");
  });
});

describe("카드로 가는 낱말", () => {
  it("카드 머리가 칸 아래 끝 48px 안으로 들어오지 않았으면 칸 밖", () => {
    expect(askOutOfView(0, 600, 1200)).toBe(true);
    expect(askOutOfView(700, 600, 1200)).toBe(false);
    expect(askOutOfView(0, 600, 560)).toBe(true);
    expect(askOutOfView(0, 600, 540)).toBe(false);
  });
  it("글: 질문만이면 「질문 N」, 권한만이면 「허락 N」, 섞이면 「답할 것 N」, 없으면 null", () => {
    expect(jumpLabel([ask()])).toBe("질문 1");
    expect(jumpLabel([card(), card({ id: "ap2" })])).toBe("허락 2");
    expect(jumpLabel([card(), ask()])).toBe("답할 것 2");
    expect(jumpLabel([card({ action: "claude_code.trust", payload: { cwd: "/x" } })])).toBe("답할 것 1");
    expect(jumpLabel([card({ status: "denied" })])).toBeNull();
  });
  it("작은 알약 하나(인주 점 + 「질문 1 ↓」)", () => {
    const html = renderToStaticMarkup(<CardsJump label="질문 1" onJump={noop} />);
    expect(html).toContain('class="ccs-jump"');
    expect(html).toContain("질문 1");
    expect(html).toContain("↓");
    expect(html).toContain('aria-label="질문 1 — 카드로 내려가기"');
  });
});

describe("다른 보기의 한 줄(폰)", () => {
  it("인주 점 + 「Bash 허락을 기다려요」 + 명령 엿보기 — 허락 · 보기, 여럿이면 「외 N」", () => {
    const html = renderToStaticMarkup(<ApprovalDock cards={[card(), card({ id: "ap2" })]} onChange={noop} onOpen={noop} />);
    expect(html).toContain('class="ccs-dockcard"');
    expect(html).toContain('class="ccs-fold__dot"');
    expect(html).toContain("Bash 허락을 기다려요");
    expect(html).toContain('<span class="ccs-fold__peek">git push</span>');
    expect(html).toMatch(/class="d-word d-word--seal"[^>]*><span class="d-word__text">허락<\/span>/);
    expect(html).toContain(">보기</span>");
    expect(html).toContain('<span class="ccs-fold__count">외 1</span>');
    expect(html).not.toContain("d-button");
  });
  it("질문·폴더 신뢰는 줄에서 답하지 않고 「답하기」(대화로 가서 카드)", () => {
    expect(foldAnswerable(ask())).toBe(false);
    expect(foldAnswerable(card({ action: "claude_code.trust", payload: { cwd: "/x" } }))).toBe(false);
    expect(foldAnswerable(card())).toBe(true);
    const html = renderToStaticMarkup(<ApprovalDock cards={[ask()]} onChange={noop} onOpen={noop} />);
    expect(html).toContain(">답하기</span>");
    expect(html).not.toContain(">허락</span>");
  });
  it("기다리는 것이 없으면 그리지 않는다", () => {
    expect(renderToStaticMarkup(<ApprovalDock cards={[card({ status: "approved" })]} onChange={noop} onOpen={noop} />)).toBe("");
  });
});

describe("접힌 줄의 허락 누름", () => {
  it("허락 한 번 → approve 로 보내고 답한 카드를 넘긴다", async () => {
    const calls: [string, string][] = [];
    const got: Approval[] = [];
    const ok = await approveFromLine(card(), (a) => got.push(a), async (id, kind) => {
      calls.push([id, kind]);
      return card({ status: "approved" });
    });
    expect(ok).toBe(true);
    expect(calls).toEqual([["ap1", "approve"]]);
    expect(got.map((a) => a.status)).toEqual(["approved"]);
  });
  it("위험 명령을 한 번 누른 줄(armed): 제목 자리에 인주색 까닭, 알림 칸에 읽어 줄 글, 「—」·엿보기 없이 「한 번 더」", () => {
    const rm = card({ payload: { host: "mbp", sessionId: "s1", toolName: "Bash", danger: true }, summary: "Claude Code 권한 · 시안-세션: Bash rm -rf dist" });
    const html = renderToStaticMarkup(<FoldLine a={rm} more={1} onChange={noop} onOpen={noop} initialArmed />);
    expect(foldDangerText()).toBe("지우는 명령이 들어 있어요");
    expect(html).toContain('class="ccs-fold ccs-fold--armed"');
    expect(html).toContain(`<span class="ccs-fold__title ccs-fold__title--warn">${foldDangerText()}</span>`);
    expect(html).toMatch(/aria-live="polite">지우는 명령이 들어 있어요\. 한 번 더 누르면 허락해요\.<\/span>/);
    expect(html).toContain(">한 번 더</span>");
    expect(html).not.toContain("ccs-fold__dash");
    expect(html).not.toContain("ccs-fold__peek");
    expect(html).not.toContain('<span class="ccs-fold__title">');
  });
  it("누르기 전(armed 아님): 원래 제목, 알림 칸은 비어 있다", () => {
    const html = renderToStaticMarkup(<FoldLine a={card()} more={0} onChange={noop} onOpen={noop} />);
    expect(html).toContain("Bash 허락을 기다려요");
    expect(html).toContain('aria-live="polite"></span>');
    expect(html).toContain("ccs-fold__dash");
    expect(html).not.toContain(foldDangerText());
  });
  it("이미 다른 곳에서 답했으면 그 카드로 바꾼다", async () => {
    const got: Approval[] = [];
    const ok = await approveFromLine(card(), (a) => got.push(a), async () => {
      throw new ConflictError("이미 답함", card({ status: "denied" }));
    });
    expect(ok).toBe(false);
    expect(got.map((a) => a.status)).toEqual(["denied"]);
  });
});

describe("지면 CSS", () => {
  const css = readFileSync(join(import.meta.dirname, "cc-screen.css"), "utf8");
  const rule = (selector: string) => {
    const i = css.indexOf(`\n${selector} {`);
    if (i < 0) return null;
    return css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
  };
  it("접힌 줄의 낱말(허락·보기)은 44px 누름 칸", () => {
    expect(rule(".ccs-fold__acts .d-word")).toMatch(/min-width:\s*var\(--hit\)/);
    expect(rule(".ccs-fold__open")).toMatch(/min-height:\s*var\(--hit\)/);
  });
  it("허락·보기 낱말 둘레에 틈(좌우 --s-1), 좁은 줄에서는 명령 엿보기를 통째로 숨긴다", () => {
    expect(rule(".ccs-fold__acts .d-word")).toMatch(/padding:\s*0 var\(--s-1\)/);
    expect(rule(".ccs-fold")).toMatch(/container-type:\s*inline-size/);
    expect(css).toMatch(/@container \(max-width: 459px\) \{\s*\.ccs-fold__peek \{\s*display: none;/);
    expect(rule(".ccs-fold__title--warn")).toMatch(/color:\s*var\(--seal\)/);
    expect(css).toMatch(/@container \(max-width: 359px\) \{\s*\.ccs-fold__dash \{\s*display: none;/);
  });
  it("「질문 1 ↓」는 기록 칸 아래 가운데 알약(44px) — 기록 칸을 감싼 .ccs-logwrap 기준", () => {
    expect(rule(".ccs-logwrap")).toMatch(/position:\s*relative/);
    const j = rule(".ccs-jump");
    expect(j).toMatch(/position:\s*absolute/);
    expect(j).toMatch(/min-height:\s*var\(--hit\)/);
  });
  it("prefers-reduced-motion: 카드 등장도 이동 없이 페이드, 인주 점 숨쉼 멈춤", () => {
    const rm = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(rm).toMatch(/\.ccs-log__ask,[\s\S]*animation: d-fade/);
    expect(rm).toMatch(/\.ccs-fold__dot,[\s\S]*animation: none/);
  });
});

describe("이전 기록(O-101)", () => {
  it("위쪽에 남은 것이 화면 두 장보다 적으면 미리 받는다", () => {
    expect([nearTop(0, 800), nearTop(1599, 800), nearTop(1600, 800)]).toEqual([true, true, false]);
  });
  it("「더 보기」 단추는 없고, 못 받았을 때만 「다시」", () => {
    const page = { items: [{ kind: "user" as const, id: "u", at: "2026-12-23T01:00:00Z", text: "지시", images: [] }], start: 9, end: 10 };
    const draw = (failed: boolean) => renderToStaticMarkup(<Transcript page={page} problem={null} missing={false} loadingOlder={false} olderFailed={failed} stickSignal={0} onOlder={() => {}} />);
    expect(draw(false)).toContain("이전 기록 읽는 중");
    expect(draw(false)).not.toMatch(/더 보기|다시/);
    expect(draw(true)).toMatch(/이전 기록을 못 읽었어요[^]*다시/);
  });
});
