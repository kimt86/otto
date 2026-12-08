// 폰 아래 탭(tabbar.tsx) — 모모 tabbar.test 를 OTTO 탭 다섯으로 옮김(docs/migration.md U17).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TabBar } from "./tabbar.tsx";
import type { SpaceBadges } from "./badges.ts";
import { tabLinkHash } from "./nav.ts";

const none: SpaceBadges = { home: null, momo: null, ccWorking: 0, ccWaiting: 0, ccError: false, g2Off: false, nanalog: 0, settingsDot: false };
const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>/g)].map((m) => m[1]);
const labels = (html: string) => [...html.matchAll(/tabbar__label">([^<]+)</g)].map((m) => m[1]);

describe("폰 아래 탭", () => {
  it("오늘 · 계획 · 기록 · 작업실 · 들은 것 — 정확히 다섯(더보기·설정 단추 없음)", () => {
    const html = renderToStaticMarkup(<TabBar current="today" badges={none} busy={false} />);
    expect(links(html)).toEqual(["#/today", "#/plan", "#/records", "#/workshop", "#/heard"]);
    expect(labels(html)).toEqual(["오늘", "계획", "기록", "작업실", "들은 것"]);
    expect(html.match(/class="tabbar__tab /g)).toHaveLength(5);
    expect(html).not.toContain("<button");
    expect(html).not.toContain("#/settings");
    expect(html).not.toContain("더보기");
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/tabbar__tab--on" href="#\/today" aria-current="page"/);
  });

  it("설정 화면이면 켜진 탭이 없다, 세션·작업실 화면이면 「작업실」이 켜진다", () => {
    expect(renderToStaticMarkup(<TabBar current="settings" badges={none} busy={false} />)).not.toContain('aria-current="page"');
    expect(renderToStaticMarkup(<TabBar current="workshop" badges={none} busy={false} />)).toMatch(/tabbar__tab--on" href="#\/workshop" aria-current="page"/);
  });

  it("탭 링크는 hashOf 주소 — 작업실 규칙(처음 누르면 마지막 작업실 경로, 이미 작업실이면 목록)", () => {
    const mem = { workshop: "#/workshop/session/mbp/s1" };
    const fromToday = renderToStaticMarkup(<TabBar current="today" badges={none} busy={false} hashOf={(t) => tabLinkHash(t, "today", mem)} />);
    expect(links(fromToday)[3]).toBe("#/workshop/session/mbp/s1");
    const inWorkshop = renderToStaticMarkup(<TabBar current="workshop" badges={none} busy={false} hashOf={(t) => tabLinkHash(t, "workshop", mem)} />);
    expect(links(inWorkshop)[3]).toBe("#/workshop/projects");
  });

  it("목록: onList 가 있으면 지금 탭에만 목록 표시, 다른 탭은 그대로 링크", () => {
    const html = renderToStaticMarkup(<TabBar current="workshop" badges={none} busy={false} onList={() => {}} />);
    expect(html.match(/목록 열기/g)).toHaveLength(1);
    expect(html).toMatch(/href="#\/workshop" aria-current="page" aria-haspopup="dialog" title="작업실 목록"/);
    expect(renderToStaticMarkup(<TabBar current="workshop" badges={none} busy={false} />)).not.toContain("목록 열기");
    expect(renderToStaticMarkup(<TabBar current="settings" badges={none} busy={false} onList={() => {}} />)).not.toContain("목록 열기");
  });

  it("오늘 = 내 차례 수(주황, 없으면 새 소식 수 → 보고 쓰는 중 점), 작업실 = 답 기다림 수 → 오류 점 → 일하는 중 점, 들은 것 = 끊김 점, 기록 = 기록할 줄 수", () => {
    const html = renderToStaticMarkup(<TabBar current="workshop" badges={{ ...none, home: { n: 4, label: "내 차례 4개", warn: true }, ccWaiting: 3, ccWorking: 1, g2Off: true }} busy={false} />);
    expect(html).toContain('class="ui-count tabbar__badge tabbar__badge--warn" role="img" aria-label="내 차례 4개">4<');
    expect(html).toContain('aria-label="답 기다림 3">3<');
    expect(html).toContain("안경 연결 끊김");
    expect(renderToStaticMarkup(<TabBar current="today" badges={{ ...none, home: { n: 2, label: "새 소식 2개", warn: false } }} busy={false} />)).toContain('class="ui-count tabbar__badge" role="img" aria-label="새 소식 2개">2<');
    const working = renderToStaticMarkup(<TabBar current="today" badges={{ ...none, ccWorking: 2 }} busy />);
    expect(working).toContain('aria-label="2 일하는 중"');
    expect(working).toContain('aria-label="보고 쓰는 중"');
    expect(renderToStaticMarkup(<TabBar current="today" badges={{ ...none, ccWorking: 2, ccError: true }} busy={false} />)).toContain("오류 난 세션 있음");
    expect(renderToStaticMarkup(<TabBar current="today" badges={{ ...none, nanalog: 4 }} busy={false} />)).toContain('aria-label="기록할 줄 4개"');
    // 배지가 없으면 표시도 없다
    const quiet = renderToStaticMarkup(<TabBar current="today" badges={none} busy={false} />);
    expect(quiet).not.toContain("tabbar__badge");
    expect(quiet).not.toContain("tabbar__dot");
  });
});
