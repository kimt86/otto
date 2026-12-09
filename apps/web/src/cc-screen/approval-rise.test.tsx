// 폰 승인 지면 접기(J2-4, docs/design.md §5.4): 대화를 위로 굴리거나 다른 보기면 한 줄로 접히고, 줄을 누르거나 대화 바닥이면 펼친다.
// 접힌 줄에서도 「허락」을 한 번에 누른다(44px). 넓은 화면은 접지 않는다.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval } from "../api.ts";
import { ConflictError } from "../api.ts";
import { ApprovalRise, approveFromLine, FOLD_AWAY, FOLD_BOTTOM, FOLD_DANGER_TEXT, FoldLine, foldAfterScroll, foldAnswerable, foldOnView } from "./approval-rise.tsx";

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

describe("접힘 규칙(순수)", () => {
  it("대화는 펼친 채, 다른 보기는 접힌 채 시작한다", () => {
    expect(foldOnView("chat")).toBe(false);
    expect(foldOnView("other")).toBe(true);
  });
  it("대화를 위로 굴려 바닥에서 멀어지면 접힌다", () => {
    expect(foldAfterScroll(false, "chat", { top: 400, prevTop: 520, gap: FOLD_AWAY + 80 })).toBe(true);
  });
  it("바닥 근처에서 조금 흔들리면 그대로다(접혔다 펴졌다 하지 않게)", () => {
    expect(foldAfterScroll(false, "chat", { top: 500, prevTop: 520, gap: FOLD_AWAY - 20 })).toBe(false);
    expect(foldAfterScroll(true, "chat", { top: 500, prevTop: 520, gap: FOLD_AWAY - 20 })).toBe(true);
  });
  it("대화 맨 아래로 오면 다시 펼친다", () => {
    expect(foldAfterScroll(true, "chat", { top: 900, prevTop: 860, gap: FOLD_BOTTOM - 10 })).toBe(false);
    // 아래로 내려가는 중이라도 바닥 전이면 접힌 채
    expect(foldAfterScroll(true, "chat", { top: 700, prevTop: 600, gap: 300 })).toBe(true);
  });
  it("다른 보기에서 펼쳐 둔 지면도 글을 굴리기 시작하면 다시 접힌다", () => {
    expect(foldAfterScroll(false, "other", { top: 40, prevTop: 0, gap: 500 })).toBe(true);
    expect(foldAfterScroll(false, "other", { top: 2, prevTop: 0, gap: 500 })).toBe(false);
  });
});

describe("지면 마크업", () => {
  it("접힌 지면: 인주 점 + 「Bash 허락을 기다려요」 + 명령 엿보기 — 허락 · 보기. 펼친 얼굴(주 단추)은 없다", () => {
    const html = renderToStaticMarkup(<ApprovalRise cards={[card()]} onChange={noop} fold={{ folded: true, onFold: noop }} />);
    expect(html).toContain('class="ccs-rise ccs-rise--folded"');
    expect(html).toContain('class="ccs-fold__dot"');
    expect(html).toContain("Bash 허락을 기다려요");
    expect(html).toContain('<span class="ccs-fold__peek">git push</span>');
    expect(html).toMatch(/class="d-word d-word--seal"[^>]*><span class="d-word__text">허락<\/span>/);
    expect(html).toContain(">보기</span>");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("ccs-rise__card");
    expect(html).not.toContain("d-button");
  });
  it("펼친 지면: 카드 한 장(줄 위 지면) — 접기 조절이 없는 넓은 화면도 같은 꼴", () => {
    for (const fold of [{ folded: false, onFold: noop }, undefined]) {
      const html = renderToStaticMarkup(<ApprovalRise cards={[card()]} onChange={noop} fold={fold} />);
      expect(html).toContain('class="ccs-rise__card"');
      expect(html).not.toContain("ccs-fold");
      expect(html).toContain("허락");
    }
  });
  it("여럿이면 접힌 줄에 「외 N」", () => {
    const html = renderToStaticMarkup(<ApprovalRise cards={[card(), card({ id: "ap2" })]} onChange={noop} fold={{ folded: true, onFold: noop }} />);
    expect(html).toContain('<span class="ccs-fold__count">외 1</span>');
  });
  it("질문·폴더 신뢰는 줄에서 답하지 않고 「답하기」로 펼친다", () => {
    const ask = card({ payload: { host: "mbp", sessionId: "s1", questions: [{ question: "어느 시안으로 갈까요?", header: "시안", options: [{ label: "타임라인" }], multiSelect: false }] } });
    expect(foldAnswerable(ask)).toBe(false);
    expect(foldAnswerable(card({ action: "claude_code.trust", payload: { cwd: "/x" } }))).toBe(false);
    expect(foldAnswerable(card())).toBe(true);
    const html = renderToStaticMarkup(<ApprovalRise cards={[ask]} onChange={noop} fold={{ folded: true, onFold: noop }} />);
    expect(html).toContain(">답하기</span>");
    expect(html).not.toContain(">허락</span>");
  });
  it("기다리는 것이 없으면 그리지 않는다", () => {
    expect(renderToStaticMarkup(<ApprovalRise cards={[card({ status: "approved" })]} onChange={noop} fold={{ folded: true, onFold: noop }} />)).toBe("");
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
    expect(FOLD_DANGER_TEXT).toBe("지우는 명령이 들어 있어요");
    expect(html).toContain('class="ccs-fold ccs-fold--armed"');
    expect(html).toContain(`<span class="ccs-fold__title ccs-fold__title--warn">${FOLD_DANGER_TEXT}</span>`);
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
    expect(html).not.toContain(FOLD_DANGER_TEXT);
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
  it("접힘·펼침 움직임은 --m-settle 의 transform·opacity 만", () => {
    expect(rule(".ccs-rise--shift .ccs-rise__card")).toMatch(/ccs-unfold var\(--m-settle\)/);
    expect(rule(".ccs-rise--shift .ccs-fold")).toMatch(/ccs-fold var\(--m-settle\)/);
    for (const k of ["ccs-unfold", "ccs-fold"]) {
      const body = css.slice(css.indexOf(`@keyframes ${k} {`), css.indexOf("}\n}", css.indexOf(`@keyframes ${k} {`)));
      expect(body).toMatch(/opacity/);
      expect(body.replace(/opacity|transform|translateY|from|[\s{}:;0-9px().-]|@keyframes|ccs-unfold|ccs-fold/g, "")).toBe("");
    }
  });
  it("prefers-reduced-motion: 접힘·펼침도 이동 없이 페이드, 인주 점 숨쉼 멈춤", () => {
    const rm = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(rm).toMatch(/\.ccs-rise--shift \.ccs-rise__card,[\s\S]*\.ccs-rise--shift \.ccs-fold,[\s\S]*animation: d-fade/);
    expect(rm).toMatch(/\.ccs-fold__dot,[\s\S]*animation: none/);
  });
});
