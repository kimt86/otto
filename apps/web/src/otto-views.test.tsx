// 화면 첫 그리기(모모 momo-views.test 에서 옮김, U18): 이 단위에 오는 화면만 — 설정 「앱」 묶음과 대화 시트 조각.
// 소식 「바로 해야 할 것」(news-waiting — U41b)·기억(memory-view — U19)·설정 첫 화면(settings — U19) 시험은 그 파일이 오는 단위가 되살린다.
// 데이터는 첫 그리기(서버 렌더 — effect 는 안 돈다).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AppPanel } from "./app-panel.tsx";
import { PendingBody } from "./chat-sheet.tsx";
import { Conversation } from "./otto-chat.tsx";

const GLYPHS = /[▸▾›×]/;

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

describe("대화 시트 조각", () => {
  it("빈 대화: 안내 글과 예시 칩(누르면 입력칸에 채움), 글자 기호 없음", () => {
    const h = renderToStaticMarkup(<Conversation messages={[]} approvals={[]} hasMore={false} loadingOlder={false} loaded onOlder={() => {}} onApprovalChange={() => {}} draft={null} reporting={false} onPick={() => {}} />);
    expect(h).toContain("일정, 메일, 할 일, 개발 일, 기억해 둘 것을 말해 보세요.");
    expect(h).toContain("mo-suggest__chip");
    expect(h).not.toMatch(GLYPHS);
  });
  it("불러오기 전: 자리 상자(「불러오는 중…」 글 대신)", () => {
    const h = renderToStaticMarkup(<Conversation messages={[]} approvals={[]} hasMore={false} loadingOlder={false} loaded={false} onOlder={() => {}} onApprovalChange={() => {}} draft={null} reporting={false} />);
    expect(h).toContain('aria-label="대화 불러오는 중"');
    expect(h).not.toContain("불러오는 중…");
  });
  it("새 대화를 여는 중·못 엶: 보낸 글은 내 말풍선, 그 아래 상태 한 줄", () => {
    const ctx = { tab: "today" as const, screen: "today" };
    expect(renderToStaticMarkup(<PendingBody v={{ kind: "creating", text: "내일 일정", context: ctx }} />)).toMatch(/chatsheet__me">내일 일정<.*대화를 여는 중/s);
    expect(renderToStaticMarkup(<PendingBody v={{ kind: "failed", text: "내일 일정", context: ctx, error: "전송 실패 (500)" }} />)).toContain("대화를 열지 못했습니다: 전송 실패 (500)");
  });
});
