// Sheet 초점 — 열린 시트의 foot(OTTO 줄)에 초점을 준 뒤 부모가 다시 그려도 초점이 시트 판으로 빼앗기지 않는다(D2-8 다듬기).
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { installMiniDom, type MiniDocument, type MiniElement } from "./mini-dom.ts";
import { Sheet } from "./sheet.tsx";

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
});
