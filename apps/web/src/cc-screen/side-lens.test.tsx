// J1-2 다듬기: 옆 판 「정보」 세션 이름 줄의 마크업
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { infoName } from "./side-panel.tsx";
import { ses } from "./test-fixtures.ts";

describe("정보 렌즈 세션 이름 줄", () => {
  it("워크스페이스와 세션 이름 사이 빗금은 하나", () => {
    const s = ses("x", "working", { cwd: "/Users/demo/Projects/otto-ui", title: "기록 화면 시안" });
    const name = infoName(s);
    expect((name.match(/\//g) ?? []).length).toBeLessThanOrEqual(1);
    expect(name).not.toContain("/ /");
  });
});
