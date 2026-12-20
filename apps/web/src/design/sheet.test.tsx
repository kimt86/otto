// Sheet 초점 — 열린 시트의 foot(OTTO 줄)에 초점을 준 뒤 부모가 다시 그려도 초점이 시트 판으로 빼앗기지 않는다(D2-8 다듬기).
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { installMiniDom, type MiniDocument, type MiniElement } from "./mini-dom.ts";
import { canDragDown, Sheet } from "./sheet.tsx";

let restore = () => {};
afterEach(() => restore());

function find(n: unknown, cls: string): MiniElement | null {
  const el = n as MiniElement;
  if (el.nodeType === 1 && el.className.split(" ").includes(cls)) return el;
  for (const c of el.childNodes ?? []) {
    const f = find(c, cls);
    if (f) return f;
  }
  return null;
}

describe("Sheet 초점", () => {
  it("열린 시트 foot 의 입력에 초점을 주고 부모를 다시 그려도(onClose 가 매번 새 함수여도) 초점은 그 입력에 남는다", async () => {
    const dom = installMiniDom();
    restore = dom.restore;
    const doc: MiniDocument = dom.doc;
    let bump = () => {};
    let closed = 0;
    function Host() {
      const [n, setN] = useState(0);
      bump = () => setN((x) => x + 1);
      return (
        <Sheet open onClose={() => (closed += 1)} detent="peek" foot={<textarea className="shell-line__input" />}>
          <p>답 {n}</p>
        </Sheet>
      );
    }
    const root = createRoot(doc.body as unknown as HTMLElement);
    await act(async () => root.render(<Host />));
    const panel = find(doc.body, "d-sheet")!;
    const input = find(doc.body, "shell-line__input")!;
    expect(doc.activeElement).toBe(panel); // 처음 보일 때 한 번 판에
    input.focus();
    for (let i = 0; i < 3; i++) await act(async () => bump());
    expect(doc.activeElement).toBe(input);
    expect(doc.focusLog).toEqual(["d-sheet", "shell-line__input"]);
    // Esc 는 마지막으로 받은 onClose 를 부른다
    await act(async () => void (globalThis as unknown as { window: { dispatchEvent: (e: unknown) => void } }).window.dispatchEvent({ type: "keydown", key: "Escape" }));
    expect(closed).toBe(1);
    await act(async () => root.unmount());
  });
});

describe("Sheet 어두운 판(J4-3)", () => {
  it("dark 면 포털된 층 전체가 .d-dark — 세션 화면(Stage) 위 시트가 밝은 종이로 뜨지 않는다. 주지 않으면 테마를 따른다", async () => {
    const dom = installMiniDom();
    restore = dom.restore;
    const root = createRoot(dom.doc.body as unknown as HTMLElement);
    await act(async () => root.render(<Sheet open onClose={() => {}} dark><p>x</p></Sheet>));
    expect(find(dom.doc.body, "d-sheet-layer")!.className.split(" ")).toContain("d-dark");
    await act(async () => root.render(<Sheet open onClose={() => {}}><p>x</p></Sheet>));
    expect(find(dom.doc.body, "d-sheet-layer")!.className.split(" ")).not.toContain("d-dark");
    await act(async () => root.unmount());
  });
  it("within 이면 판 자리에 가두되 색은 테마를 따른다(.d-dark 없음) — 종이 판인 세션 화면 위 시트", async () => {
    const dom = installMiniDom();
    restore = dom.restore;
    const root = createRoot(dom.doc.body as unknown as HTMLElement);
    await act(async () => root.render(<Sheet open onClose={() => {}} within><p>x</p></Sheet>));
    expect(find(dom.doc.body, "d-sheet-layer")!.className.split(" ")).not.toContain("d-dark");
    await act(async () => root.unmount());
  });
});

describe("Sheet 시트끼리 넘어가기(J4-3 다듬기)", () => {
  // 폰 세션 화면: Stage(390×844)가 뒤 화면(.d-behind) 안에 있다. 첫 시트가 떠 있으면 뒤 화면이 scale(0.97)·origin 50% 0 으로 물러나 있다
  function stageInBehind(dom: { doc: MiniDocument }, scaled: () => boolean) {
    const behind = dom.doc.createElement("div");
    behind.className = "shell-main d-behind";
    const stage = dom.doc.createElement("section");
    stage.className = "d-dark d-stage";
    behind.appendChild(stage);
    dom.doc.body.appendChild(behind);
    const rect = () => {
      const s = scaled() ? 0.97 : 1;
      const width = 390 * s;
      const left = (390 - width) / 2;
      return { x: left, y: 0, left, top: 0, right: left + width, bottom: 844 * s, width, height: 844 * s };
    };
    for (const el of [behind, stage]) {
      Object.assign(el, { offsetWidth: 390, offsetHeight: 844, getBoundingClientRect: rect });
    }
    Object.assign(stage, { closest: (sel: string) => (sel === ".d-behind" ? behind : sel === ".d-stage" ? stage : null) });
    Object.assign(dom.doc, { querySelector: (sel: string) => (sel === ".d-stage" ? stage : null) });
    return { behind, stage };
  }
  function layers(n: unknown, out: MiniElement[] = []): MiniElement[] {
    const el = n as MiniElement;
    if (el.nodeType === 1 && el.className.split(" ").includes("d-sheet-layer")) out.push(el);
    for (const c of el.childNodes ?? []) layers(c, out);
    return out;
  }

  it("다른 시트가 떠 있어 Stage 가 물러나 있어도 새 dark 시트의 층 상자는 Stage 의 원래 크기·자리(0,0,390×844)다", async () => {
    const dom = installMiniDom();
    restore = dom.restore;
    const html = dom.doc.documentElement;
    stageInBehind(dom, () => html.dataset.sheet === "open");
    const host = dom.doc.createElement("div");
    dom.doc.body.appendChild(host);
    const root = createRoot(host as unknown as HTMLElement);
    await act(async () => root.render(<Sheet open onClose={() => {}} dark><p>더보기</p></Sheet>));
    expect(html.dataset.sheet).toBe("open");
    await act(async () =>
      root.render(
        <>
          <Sheet open onClose={() => {}} dark><p>더보기</p></Sheet>
          <Sheet open onClose={() => {}} dark><p>이름 바꾸기</p></Sheet>
        </>,
      ),
    );
    const second = layers(dom.doc.body)[1]!;
    expect(parseFloat(second.style.left!)).toBeCloseTo(0, 5);
    expect(parseFloat(second.style.top!)).toBeCloseTo(0, 5);
    expect(second.style.width).toBe("390px");
    expect(second.style.height).toBe("844px");
    await act(async () => root.unmount());
  });

  it("닫히는 시트가 사라져도 남은 시트가 있으면 data-sheet 를 지우지 않는다 — 둘째 시트 동안 뒤 화면이 물러나 있다", async () => {
    const dom = installMiniDom();
    restore = dom.restore;
    const html = dom.doc.documentElement;
    const host = dom.doc.createElement("div");
    dom.doc.body.appendChild(host);
    const root = createRoot(host as unknown as HTMLElement);
    await act(async () => root.render(<Sheet key="more" open onClose={() => {}}><p>더보기</p></Sheet>));
    await act(async () =>
      root.render(
        <>
          <Sheet key="more" open onClose={() => {}}><p>더보기</p></Sheet>
          <Sheet key="rename" open onClose={() => {}}><p>이름 바꾸기</p></Sheet>
        </>,
      ),
    );
    // 더보기 시트가 닫혀 없어진다(닫힘 스프링이 끝난 자리)
    await act(async () => root.render(<><Sheet key="rename" open onClose={() => {}}><p>이름 바꾸기</p></Sheet></>));
    expect(html.dataset.sheet).toBe("open");
    // peek 시트만 남으면 peek, 모두 닫히면 지운다
    await act(async () => root.render(<><Sheet key="rename" open onClose={() => {}} detent="peek"><p>이름 바꾸기</p></Sheet></>));
    expect(html.dataset.sheet).toBe("peek");
    await act(async () => root.render(<></>));
    expect(html.dataset.sheet).toBeUndefined();
    await act(async () => root.unmount());
  });
});

describe("Sheet 내리기(2026-12-19 폰 보고 「밖을 눌러도 끌어 내려도 안 내려가」)", () => {
  it("아래로 끌기: peek 이나 본문 밖에서 시작하면 본문이 스크롤돼 있어도 된다. 펼친 본문 안에서는 맨 위일 때만", () => {
    expect(canDragDown(true, true, 240)).toBe(true);
    expect(canDragDown(false, false, 240)).toBe(true);
    expect(canDragDown(false, true, 240)).toBe(false);
    expect(canDragDown(false, true, 0)).toBe(true);
  });
  it("peek 에서 시트 밖을 누르면 닫고, 시트 안을 누르면 그대로. half 는 덮개가 맡는다", async () => {
    const dom = installMiniDom();
    restore = dom.restore;
    const doc = dom.doc;
    let closed = 0;
    const root = createRoot(doc.body as unknown as HTMLElement);
    await act(async () => root.render(<Sheet open onClose={() => (closed += 1)} detent="peek"><p>답</p></Sheet>));
    const panel = find(doc.body, "d-sheet")!;
    await act(async () => void doc.dispatchEvent({ type: "pointerdown", target: panel.childNodes[0] } as { type: string }));
    expect(closed).toBe(0);
    await act(async () => void doc.dispatchEvent({ type: "pointerdown", target: doc.body } as { type: string }));
    expect(closed).toBe(1);
    await act(async () => root.render(<Sheet open onClose={() => (closed += 1)} detent="half"><p>답</p></Sheet>));
    await act(async () => void doc.dispatchEvent({ type: "pointerdown", target: doc.body } as { type: string }));
    expect(closed).toBe(1);
    await act(async () => root.unmount());
  });
});

// 오르는 애니메이션이 끝난 뒤 끝 자리(transform: none)를 쥐고 있으면 끌기의 인라인 transform 이 먹지 않는다(2026-12-20)
describe("시트 오르기 애니메이션", () => {
  it("끝난 뒤 transform 을 놓는다(both·forwards 아님)", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const css = readFileSync(join(import.meta.dirname, "parts.css"), "utf8");
    const rule = /\n\.d-sheet \{[^}]*\}/.exec(css)?.[0] ?? "";
    const anim = /animation:\s*d-sheet-in[^;]*;/.exec(rule)?.[0] ?? "";
    expect(anim).toContain("d-sheet-in");
    expect(anim).not.toMatch(/\b(both|forwards)\b/);
  });
});
