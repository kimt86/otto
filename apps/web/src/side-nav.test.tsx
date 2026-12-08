// 넓은 화면 탭 안 왼쪽 목록(side-nav.tsx) — 모모 side-nav.test 를 OTTO 틀로 옮김(docs/migration.md U17).
// 모모 목록 안(코드 세션 묶음 · 나날로그 앱 목록) 시험은 그 목록이 오는 단위(U41·U42b 작업실, U37a 기록)가 옮긴다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseHash } from "./nav.ts";
import { SideNav, sideNavOf } from "./side-nav.tsx";

const of = (h: string) => sideNavOf(parseHash(h).route);

describe("옆 목록이 붙는 화면", () => {
  it("작업실: 세션·하위 화면에만(목록 화면 자체에는 없다)", () => {
    expect(of("#/workshop/session/mbp/s1")).toBe("workshop");
    expect(of("#/workshop/usage")).toBe("workshop");
    expect(of("#/workshop/drafts/abcdef12")).toBe("workshop");
    expect(of("#/workshop/projects")).toBeNull();
  });
  it("기록: 앱 안쪽에만(첫 화면은 앱 격자)", () => {
    expect(of("#/records/memo")).toBe("records");
    expect(of("#/records")).toBeNull();
  });
  it("오늘·계획·들은 것·설정에는 없다", () => {
    for (const h of ["#/today", "#/plan", "#/plan/week", "#/heard", "#/heard/talks", "#/settings", "#/settings/app"]) expect(of(h), h).toBeNull();
  });
});

describe("목록 칸", () => {
  it("tab 이 없으면(설정 등) 아무것도 그리지 않는다", () => {
    expect(renderToStaticMarkup(<SideNav tab={null} />)).toBe("");
  });
  it("이름은 「<탭> 목록」, 안은 뒤 단위가 넣는다(없으면 빈 자리 글) — 모모 대화·설정 링크는 없다", () => {
    const html = renderToStaticMarkup(<SideNav tab="workshop" />);
    expect(html).toMatch(/^<nav class="snav snav--workshop" aria-label="작업실 목록"><div class="snav__scroll">/);
    expect(html).toContain("snav__empty");
    expect(html).not.toContain('href="#/settings"');
    expect(html).not.toContain("conv-list");
    const filled = renderToStaticMarkup(
      <SideNav tab="records">
        <a href="#/records/memo">메모</a>
      </SideNav>,
    );
    expect(filled).toContain('aria-label="기록 목록"');
    expect(filled).toContain('<a href="#/records/memo">메모</a>');
    expect(filled).not.toContain("snav__empty");
  });
  it("폰 목록 화면(page): 같은 목록을 화면 전체로", () => {
    expect(renderToStaticMarkup(<SideNav tab="workshop" page />)).toMatch(/^<nav class="snav snav--workshop snav--page" aria-label="작업실 목록">/);
  });
});
