// 알림함(O-32)·새 버전 쪽지 시험. 시험 자료는 가짜.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { UpdateSlip } from "./App.tsx";
import { InboxBody } from "./inbox.tsx";
import { countText, dayLabel, groupByDay, inboxHref, isUnseen, kindWord, lineOf, type InboxItem } from "./inbox-model.ts";
import { parseHash, isDeep, screenOf } from "./nav.ts";
import { screenItems } from "./palette.ts";
import { Frame } from "./shell/frame.tsx";
import { readFileSync } from "node:fs";

const item = (id: number, at: string, o: Partial<InboxItem> = {}): InboxItem => ({ id, kind: "briefing", title: "아침 브리핑", body: "일정 둘", url: "/#/today", tag: null, at, status: "sent", ...o });

describe("알림함 셈", () => {
  it("종류 낱말: my_turn 은 tag·주소·제목으로 가르고, 승인만 인주 — 「내 차례」 낱말은 없다", () => {
    expect(kindWord({ kind: "briefing", tag: null, url: null, title: "" })).toEqual({ word: "브리핑", seal: false });
    expect(kindWord({ kind: "pre_event", tag: "todo-3", url: null, title: "" }).word).toBe("할 일");
    expect(kindWord({ kind: "pre_event", tag: "event-1", url: null, title: "" }).word).toBe("일정");
    expect(kindWord({ kind: "my_turn", tag: "errand-c1", url: "/#/errands", title: "심부름 끝" }).word).toBe("심부름");
    expect(kindWord({ kind: "my_turn", tag: "ap", url: "/#/workshop/session/h/s", title: "⚠ Claude Code 권한 요청" })).toEqual({ word: "승인", seal: true });
    expect(kindWord({ kind: "my_turn", tag: "cc-s", url: "/#/workshop/session/h/s", title: "Claude Code 완료 · x" }).word).toBe("세션");
    expect(kindWord({ kind: "my_turn", tag: "account-auto", url: "/#/settings", title: "" }).word).toBe("계정");
    expect(kindWord({ kind: "question", tag: null, url: null, title: "" }).word).toBe("질문");
    for (const k of ["briefing", "wrap", "midweek", "pre_event", "review", "my_turn", "command", "suggest", "question"] as const) expect(kindWord({ kind: k, tag: null, url: null, title: "" }).word).not.toMatch(/차례/);
  });
  it("주소: 「/#/…」·옛 「/today」 → 앱 주소, 없으면 오늘", () => {
    expect(inboxHref("/#/workshop/session/a/b")).toBe("#/workshop/session/a/b");
    expect(inboxHref("/today")).toBe("#/today");
    expect(inboxHref(null)).toBe("#/today");
  });
  it("한 줄: 제목이 OTTO 뿐이면 본문이 제목, 줄바꿈은 빈칸으로", () => {
    expect(lineOf({ title: "OTTO", body: "보고\n둘" })).toEqual({ title: "보고 둘", body: "" });
    expect(lineOf({ title: "저녁 정리", body: "할 일 넷" })).toEqual({ title: "저녁 정리", body: "할 일 넷" });
  });
  it("날 묶음: 오늘 · 어제 · 12월 9일 (수), 차례 그대로", () => {
    const now = new Date(2026, 11, 11, 15, 0).getTime();
    const g = groupByDay([item(3, new Date(2026, 11, 11, 9).toISOString()), item(2, new Date(2026, 11, 10, 21).toISOString()), item(1, new Date(2026, 11, 9, 7).toISOString())]);
    expect(g.map((d) => dayLabel(d.key, now))).toEqual(["오늘", "어제", "12월 9일 (수)"]);
    expect(dayLabel("2025-12-09", now)).toBe("2025년 12월 9일 (화)");
  });
  it("안 봄: 연 뒤에 나간 것만(미룬 것은 아님) · 수는 9 넘으면 9+", () => {
    expect(isUnseen({ at: "2026-12-11T05:00:00.000Z", status: "sent" }, "2026-12-11T04:00:00.000Z")).toBe(true);
    expect(isUnseen({ at: "2026-12-11T03:00:00.000Z", status: "sent" }, "2026-12-11T04:00:00.000Z")).toBe(false);
    expect(isUnseen({ at: "2026-12-11T05:00:00.000Z", status: "capped" }, null)).toBe(false);
    expect(countText(12)).toBe("9+");
  });
});

describe("알림함 자리", () => {
  it("#/inbox 는 깊이 1 화면, ⌘K 화면 목록에 「알림함」", () => {
    const { route, canonical } = parseHash("#/inbox");
    expect(route).toEqual({ view: "inbox" });
    expect(canonical).toBeNull();
    expect(isDeep(route)).toBe(true);
    expect(screenOf(route)).toBe("inbox");
    expect(screenItems().some((x) => x.title === "알림함" && x.href === "#/inbox")).toBe(true);
  });
  it("자료실(O-34): ⌘K 화면 목록에 「자료실」(아티팩트로 찾아도), 화면 이름도 자료실", () => {
    expect(screenItems().some((x) => x.title === "자료실" && x.href === "#/workshop/drafts")).toBe(true);
    expect(screenItems().some((x) => x.title === "아티팩트")).toBe(false);
  });
  it("화면: 날 장마다 줄, 안 본 줄 표시, 더 보기, 새 버전 한 줄", () => {
    // 실제 시계를 쓰면 자정 직후 1분 동안 「1분 전」이 어제가 되어 깨졌다 — 정한 시각으로
    const now = new Date(2026, 11, 11, 15, 0).getTime();
    const html = renderToStaticMarkup(
      <InboxBody
        items={[item(2, new Date(now - 60_000).toISOString(), { kind: "my_turn", title: "Claude Code 권한 요청", tag: "a", url: "/#/workshop/approvals" }), item(1, new Date(now - 3 * 86_400_000).toISOString())]}
        seenAt={new Date(now - 3600_000).toISOString()}
        now={now}
        more
        busy={false}
        newBuild
        onMore={() => {}}
        onUpdate={() => {}}
      />,
    );
    expect(html).toContain("알림함");
    expect(html).toContain(">오늘<");
    expect(html.match(/inbox-row--new/g)?.length).toBe(1);
    expect(html).toContain('href="#/workshop/approvals"');
    expect(html).toContain("더 보기");
    expect(html).toContain("지금 바꾸기");
    expect(renderToStaticMarkup(<InboxBody items={[]} seenAt={null} now={now} more={false} busy={false} newBuild={false} onMore={() => {}} onUpdate={() => {}} />)).toContain("아직 지나간 알림이 없어요.");
  });
});

describe("알림함 줄 두 층(O-48)", () => {
  it("윗줄 종류 낱말 · 시각, 아랫줄 제목 + 본문(두 줄까지 — 한 줄 말줄임 없음)", () => {
    const now = new Date(2026, 11, 11, 15, 0).getTime();
    const html = renderToStaticMarkup(
      <InboxBody items={[item(1, new Date(now - 60_000).toISOString(), { title: "아침 브리핑", body: "일정 다섯 개 · 승인 기다림 1 · 밀린 일 3" })]} seenAt={null} now={now} more={false} busy={false} newBuild={false} onMore={() => {}} onUpdate={() => {}} />,
    );
    expect(html).toMatch(/<span class="inbox-row__top"><span class="inbox-row__kind t-label">브리핑<\/span><span class="inbox-row__time t-caption">\d\d:\d\d<\/span><\/span><span class="inbox-row__text t-body"><span class="inbox-row__title">아침 브리핑<\/span>/);
    const css = readFileSync(new URL("./inbox.css", import.meta.url), "utf8");
    const text = css.slice(css.indexOf(".inbox-row__text {"), css.indexOf("}", css.indexOf(".inbox-row__text {")));
    expect(text).toContain("-webkit-line-clamp: 2");
    expect(text).not.toContain("nowrap");
    expect(css).not.toMatch(/grid-template-columns: 3\.5rem/);
  });
  it("폰 상태 점 자리 44px 는 깊이 1 화면(뒤로 줄이 먼저)에는 걸지 않는다 — 무게(0,5,0)는 그대로", () => {
    const css = readFileSync(new URL("./shell/shell.css", import.meta.url), "utf8");
    expect(css).toContain('.shell:not([data-layout="mid"]):not([data-layout="wide"]) .shell-screen:where(.shell-main > :first-child) > :first-child {');
    expect(css).not.toMatch(/\]\) \.shell-screen > :first-child \{/);
    // 깊이 1 화면에서는 뒤로 줄이 본문 단 첫 자식이다(.shell-screen 은 둘째)
    const deep = renderToStaticMarkup(<Frame route={parseHash("#/inbox").route} layout="phone" onBack={() => {}} />);
    expect(deep).toMatch(/class="shell-main[^"]*"[^>]*><div class="shell-back">/);
  });
});

describe("새 버전 쪽지(O-32)", () => {
  it("「새 버전이 있어요 · 지금 바꾸기」 + 닫기, 흐름 밖 쪽지(shell-slip)", () => {
    const html = renderToStaticMarkup(<UpdateSlip onUpdate={() => {}} onClose={() => {}} />);
    expect(html).toContain('class="shell-slip"');
    expect(html).toContain("새 버전이 있어요");
    expect(html).toContain("지금 바꾸기");
    expect(html).toContain('aria-label="닫기');
  });
});

describe("새 버전 쪽지는 흐름 밖(O-32 — 세션 화면이 한 줄 밀려 입력칸 아래가 잘리던 것)", () => {
  it("Frame 은 쪽지를 본문 단(shell-main) 밖에 두고, 쪽지는 absolute", () => {
    const html = renderToStaticMarkup(
      <Frame route={parseHash("#/workshop/session/mbp/a1").route} layout="phone" onBack={() => {}} notice={<UpdateSlip onUpdate={() => {}} onClose={() => {}} />} bare>
        <p>세션</p>
      </Frame>,
    );
    const main = html.slice(html.indexOf('class="shell-main'), html.indexOf("</div>", html.indexOf('class="shell-screen"')));
    expect(main).not.toContain("shell-slip");
    expect(html).toContain("shell-slip");
    const css = readFileSync(new URL("./shell/shell.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.shell-slip \{\s*position: absolute;/);
  });
});
