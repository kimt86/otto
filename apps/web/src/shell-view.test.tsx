// J2-1: 터미널 화면(shell-view · term-keys · shell-dock)을 새 디자인으로 — 늘 돌아가는 길, 끊김은 명조 한 문장 + 낱말 링크.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ShellHead, ShellNotice, ShellTools, shellNotice, STATUS_WORD } from "./shell-view.tsx";
import { TermKeys } from "./term-keys.tsx";
import { DockControls, ShellTabDot } from "./shell-dock.tsx";

const noop = () => {};
const css = readFileSync(path.join(import.meta.dirname, "shell-view.css"), "utf8");

describe("머리 줄 — 늘 돌아가는 길", () => {
  it("← 프로젝트 / 세션 / 터미널 이 누를 수 있는 한 단추이고 상태 낱말이 붙는다", () => {
    const h = renderToStaticMarkup(<ShellHead project="otto-ui" session="기록 화면 시안" status="closed" backLabel="대화로" onBack={noop} />);
    expect(h).toMatch(/<button type="button" class="shv__back"[^>]*aria-label="대화로 — otto-ui \/ 기록 화면 시안"/);
    expect(h).toContain('<span class="shv__project">otto-ui</span>');
    expect(h).toContain('<span class="shv__session">기록 화면 시안</span>');
    expect(h).toContain('<span class="shv__here">터미널</span>');
    expect(h).toContain("shv__state--closed");
    expect(h).toContain(">끊김<");
  });
  it("세션 없이 연 셸도 ← 터미널 로 돌아갈 길이 있다", () => {
    const h = renderToStaticMarkup(<ShellHead project={null} session={null} status="open" backLabel="내려 두기" onBack={noop} />);
    expect(h).toContain('aria-label="내려 두기 — 터미널"');
    expect(h).not.toContain("shv__sep");
    expect(h).toContain(">이어짐<");
  });
  it("상태 낱말 넷", () => {
    expect(STATUS_WORD).toEqual({ connecting: "잇는 중", open: "이어짐", closed: "끊김", exited: "끝남" });
  });
});

describe("끊긴 판 — 명조 한 문장 + 낱말 링크", () => {
  const draw = (status: "closed" | "exited" | "connecting" | "open", reason: string | null, backLabel = "대화로") =>
    renderToStaticMarkup(<ShellNotice status={status} reason={reason} host="demo-studio" backLabel={backLabel} onRetry={noop} onFresh={noop} onBack={noop} />);

  it("relay 가 없으면 구현 말투 대신 사람 말, 「다시 잇기 · 대화로」", () => {
    const h = draw("closed", "demo-studio relay 가 연결되어 있지 않습니다");
    expect(h).toContain('<p class="t-lead shv__sentence">demo-studio 와 아직 이어지지 않았어요.</p>');
    expect(h).not.toContain("relay");
    expect(h).not.toContain("btn");
    expect(h).toMatch(/d-word d-word--seal"[^>]*><span class="d-word__text">다시 잇기<\/span>/);
    expect(h).toContain('<span class="d-word__text">대화로</span>');
  });
  it("끝난 셸은 「새 셸 열기」, 떠 있는 창은 「내려 두기」", () => {
    const h = draw("exited", "exit 0", "내려 두기");
    expect(h).toContain("셸이 끝났어요.");
    expect(h).toContain(">새 셸 열기<");
    expect(h).toContain(">내려 두기<");
    expect(h).not.toContain("다시 잇기");
  });
  it("잇는 중은 글자 없이 OTTO 점 하나, 이어지면 아무것도 덮지 않는다", () => {
    const h = draw("connecting", null);
    expect(h).toContain("shv__notice--wait");
    expect(h).not.toContain("연결 중");
    expect(draw("open", null)).toBe("");
  });
  it("까닭마다 해요체 한 문장 — 어느 것도 core 의 원문을 그대로 보이지 않는다", () => {
    const reasons = [
      "demo-studio relay 연결이 끊겼습니다. 다시 붙으면 이어서 쓸 수 있습니다.",
      "다른 창에서 이 셸을 열었습니다",
      "셸이 닫혔습니다",
      "연결이 끊겼습니다",
      null,
    ];
    for (const r of reasons) {
      const n = shellNotice("closed", r, "demo-studio")!;
      expect(n.sentence).toMatch(/요\.$/);
      expect(n.sentence).not.toMatch(/relay|습니다/);
      expect(n.sub ?? "").not.toMatch(/relay|습니다/);
    }
    expect(shellNotice("closed", reasons[0]!, "demo-studio")!.sentence).toBe("demo-studio 와 연결이 끊겼어요.");
    expect(shellNotice("open", null, "h")).toBeNull();
  });
});

describe("도구 줄과 창 낱말", () => {
  const tools = (status: "connecting" | "open" | "closed" | "exited", controls?: ReactNode) =>
    renderToStaticMarkup(<ShellTools host="demo-studio" status={status} onZoom={noop} onKill={noop} controls={controls} />);

  it("글자 크기는 「글자 − · ＋」 한 묶음, 이어지면 「셸 끝내기」 — 아이콘·네모 단추 없음", () => {
    const h = tools("open");
    expect(h).toContain(">글자<");
    expect(h).toContain('aria-label="글자 작게"');
    expect(h).toContain('aria-label="글자 크게"');
    expect(h).toContain(">셸 끝내기<");
    expect(h).not.toContain("<svg");
    expect(h).not.toContain("btn");
    // 묶음 사이는 가운뎃점이 아니라 괘선(shv__group) — 글자 묶음 안의 점 하나만
    expect(h.match(/d-words__sep/g)).toHaveLength(1);
  });
  it("끊김·잇는 중·끝남에는 끝내기 낱말이 없다(누르면 「요청이 거절됨 (400)」 이 뜨던 막다른 길)", () => {
    for (const st of ["connecting", "closed", "exited"] as const) expect(tools(st)).not.toContain("끝내기");
  });
  it("창 낱말은 따로 묶인다 — 줄 끝에 가운뎃점이 홀로 남지 않는다", () => {
    const h = tools("open", <DockControls large={false} onLarge={noop} onClose={noop} />);
    expect(h).toMatch(/class="shv__group shv__controls"/);
    expect(h).not.toMatch(/·<\/span><\/span><\/div><\/div>$/);
  });
  it("떠 있는 창: 「창 크게 · 닫기」 낱말", () => {
    const h = renderToStaticMarkup(<DockControls large={false} onLarge={noop} onClose={noop} />);
    expect(h).toContain(">창 크게<");
    expect(h).toContain(">닫기<");
    expect(h).not.toContain("<svg");
    expect(renderToStaticMarkup(<DockControls large onLarge={noop} onClose={noop} />)).toContain(">창 작게<");
  });
  it("내려 둔 손잡이 점: 이어짐만 숨 쉬고, 끊김은 빈 고리", () => {
    expect(renderToStaticMarkup(<ShellTabDot status="open" />)).toContain("shdock__tabdot--open");
    expect(renderToStaticMarkup(<ShellTabDot status="closed" />)).toContain(">끊김<");
    expect(css).toMatch(/\.shdock__tabdot--open \{[^}]*d-breathe/);
    expect(css).not.toMatch(/\.shdock__tabdot \{[^}]*d-breathe/);
    expect(css).toMatch(/\.shdock__tabdot--closed \{[^}]*box-shadow: inset 0 0 0 1\.5px var\(--seal\)/);
  });
});

describe("머리 줄 화살표와 좁은 세션 옆 판", () => {
  it("떠 있는 창(내려 두기)의 ← 는 아래로 돈다", () => {
    expect(renderToStaticMarkup(<ShellHead project={null} session={null} status="open" backLabel="내려 두기" onBack={noop} />)).toContain("shv__backicon--down");
    expect(renderToStaticMarkup(<ShellHead project={null} session={null} status="open" backLabel="대화로" onBack={noop} />)).not.toContain("--down");
  });
  it("좁은 세션 옆 판은 머리·도구를 한 줄로 합치고 프로젝트/세션 이름·맥 이름을 감춘다", () => {
    expect(css).toMatch(/\.shv--merged > \.shv__head \{[^}]*grid-area: 1 \/ 1;/);
    expect(css).toMatch(/\.shv--merged > \.shv__tools \{[^}]*grid-area: 1 \/ 2;/);
    expect(css).toMatch(/\.shv--merged \.shv__project,\s*\.shv--merged \.shv__session,\s*\.shv--merged \.shv__sep,\s*\.shv--merged \.shv__host \{\s*display: none;/);
  });
  it("합친 줄에서는 「셸 끝내기」를 「끝내기」로 줄이고, 「터미널」은 줄지 않는다", () => {
    const h = renderToStaticMarkup(<ShellTools host="demo-studio" status="open" onZoom={noop} onKill={noop} compact />);
    expect(h).toContain(">끝내기<");
    expect(h).not.toContain(">셸 끝내기<");
    expect(h).toContain('aria-label="이 셸 끝내기"');
    expect(css).toMatch(/\.shv__here \{[^}]*flex: none;/);
    expect(css).toMatch(/\.shv--merged \.shv__crumbs \{[^}]*overflow: visible;/);
  });
  it("세션 옆 판은 「글자」 딱지를 감춰 맥 이름·「터미널」 자리를 남긴다", () => {
    expect(css).toMatch(/\.shv--side \.shv__zoomlabel \{\s*display: none;/);
  });
  it("묶음 사이 괘선 양쪽 틈은 같은 값(--shv-gap) — 왼쪽 margin-left, 오른쪽 column-gap", () => {
    expect(css).toMatch(/\.shv__group \{[^}]*column-gap: var\(--shv-gap\);/);
    expect(css).toMatch(/\.shv__group \+ \.shv__group \{[^}]*margin-left: var\(--shv-gap\);/);
    expect(css).toMatch(/\.shv__group \+ \.shv__group::before \{[^}]*margin: 0;/);
    // − · ＋ 는 글자 폭만(상자 여유가 괘선 왼쪽 틈만 넓히지 않게), 누르는 자리는 ::after 로 넓힌다
    expect(css).toMatch(/\.shv__zoom \.d-word \{\s*min-width: 0;/);
    expect(css).toMatch(/\.shv__zoom \.d-word::after \{[^}]*position: absolute;/);
  });
  it("shell-view.css 에 옛 앱 규칙·hex 색이 없고 굵기는 400·700 뿐(O-93)", () => {
    expect(css).not.toMatch(/옛 앱/);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/font-weight:(?!\s*(?:400|700|inherit)\b)/);
  });
});

describe("열쇠 줄 — 낱말·괘선 꼴", () => {
  const h = renderToStaticMarkup(<TermKeys onKey={noop} onFocus={noop} ctrl={false} onCtrl={noop} />);
  it("키 이름만, 자판은 낱말 「자판」, Enter 는 「실행」", () => {
    expect(h).toContain(">자판<");
    expect(h).toContain(">실행<");
    expect(h).not.toContain("⌨");
    expect(h).not.toContain("⏎");
    expect(h).not.toContain("term__key");
  });
  it("Ctrl 은 눌림 상태를 알린다", () => {
    expect(h).toMatch(/aria-pressed="false"[^>]*>Ctrl</);
    expect(renderToStaticMarkup(<TermKeys onKey={noop} onFocus={noop} ctrl onCtrl={noop} />)).toMatch(/aria-pressed="true"[^>]*>Ctrl</);
  });
});

describe("shell-view.css — 새 디자인 규칙", () => {
  it("옛 앱에서 옮겨 온 규칙이 없다", () => {
    expect(css).not.toContain("옛 앱에서 옮겨 온 규칙");
    for (const old of [".topbar", ".btn", ".dock ", ".dock-tab", ".sd__", ".term__", ".conversation"]) expect(css).not.toContain(old);
  });
  it("hex 색 0, 400·700 밖 굵기 0, 글꼴 이름 직접 쓰기 0", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/font-weight:(?!\s*(?:400|700|inherit)\b)/);
    expect(css).not.toMatch(/font-family:\s*["']?[A-Z]/);
  });
  it("안내 판·xterm 은 판 안에 갇힌다(판 바깥 본문을 덮지 않게 — 1440 에서 본문 전체가 검게 덮이던 탓)", () => {
    expect(css).toMatch(/\.shv \{[^}]*position: relative;/);
    expect(css).toMatch(/\.shv__screen \{[^}]*position: relative;/);
  });
  it("움직임 줄이기에서는 이동 없이", () => {
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});
