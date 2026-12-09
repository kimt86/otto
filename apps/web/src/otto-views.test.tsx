// 화면 첫 그리기(모모 momo-views.test 에서 옮김, U18): 설정 「앱」 묶음. 대화 시트 조각 시험은 otto/conversation.test.tsx 로 옮겼다(D2-8).
// 소식 「바로 해야 할 것」(news-waiting — U41b)·기억(memory-view — U19)·설정 첫 화면(settings — U19) 시험은 그 파일이 오는 단위가 되살린다.
// 데이터는 첫 그리기(서버 렌더 — effect 는 안 돈다).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppPanel } from "./app-panel.tsx";


describe("설정", () => {
  it("앱 묶음: 테마 카드(시스템·밝은·어두운 — 색 테마 여러 벌 없음) → 버전 → 위험 구역(완전히 새로 받기)", () => {
    const h = renderToStaticMarkup(<AppPanel />);
    expect(h.indexOf(">테마<")).toBeLessThan(h.indexOf(">버전<"));
    expect(h.indexOf(">버전<")).toBeLessThan(h.indexOf(">위험 구역<"));
    for (const t of ["시스템", "밝은", "어두운"]) expect(h).toContain(t);
    expect(h).not.toContain("색 테마");
    expect(h).toContain("ui-card--red");
    expect(h).toContain("완전히 새로 받기");
  });
});
