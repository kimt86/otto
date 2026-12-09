// Claude Code 「시안」 칸 첫 그리기: 목록·시안 하나·HTML 은 sandbox iframe(allow-same-origin 없음)·주소
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Draft, DraftSummary } from "../api.ts";
import { parseHash } from "../nav.ts";
import { DRAFT_IFRAME_SANDBOX, DraftBody, DraftListBody, durText, groupByProject } from "./drafts.tsx";

const NOW = Date.parse("2026-11-03T03:00:00Z");
const draft: Draft = {
  id: "abcdef1234",
  title: "썸네일 시안",
  desc: "두 가지 안",
  from: "sample-youtube",
  createdAt: "2026-11-03T01:00:00Z",
  updatedAt: "2026-11-03T02:00:00Z",
  versions: [
    { n: 1, at: "2026-11-03T01:00:00Z", note: null, files: [{ name: "old.png", size: 10, type: "image/png", kind: "image" }] },
    {
      n: 2,
      at: "2026-11-03T02:00:00Z",
      note: "글자 키움",
      files: [
        { name: "새 안.png", size: 2048, type: "image/png", kind: "image" },
        { name: "v.mp4", size: 2097152, type: "video/mp4", kind: "video" },
        { name: "p.html", size: 100, type: "text/html; charset=utf-8", kind: "page" },
      ],
    },
  ],
};

describe("아티팩트 칸(11-03 프로젝트별 묶음, 11-09 「자료 → 아티팩트」)", () => {
  const sum = (id: string, updatedAt: string, project: string | null): DraftSummary => ({ id, title: id, desc: null, from: null, project, createdAt: updatedAt, updatedAt, versions: 1, cover: null });
  it("프로젝트별 묶음: 새로 고친 묶음 먼저, 묶음 안도 새것 먼저, 프로젝트 없는 옛 것은 맨 끝 「그 밖」", () => {
    const g = groupByProject([sum("old1", "2026-11-01T00:00:00Z", null), sum("m1", "2026-11-02T00:00:00Z", "otto"), sum("a1", "2026-11-03T00:00:00Z", "sample-app"), sum("m2", "2026-11-03T01:00:00Z", "otto")]);
    expect(g.map((x) => [x.label, x.items.map((d) => d.id)])).toEqual([
      ["otto", ["m2", "m1"]],
      ["sample-app", ["a1"]],
      ["그 밖", ["old1"]],
    ]);
    const h = renderToStaticMarkup(<DraftListBody now={NOW} list={[sum("m1", "2026-11-02T00:00:00Z", "otto")]} />);
    expect(h).toContain(">아티팩트</h2>");
    expect(h).not.toContain("자료");
    expect(h).toContain("otto");
  });
});

describe("시안 칸", () => {
  it("목록: 표지·제목·설명·올린 세션·판 수, 비었으면 안내", () => {
    const html = renderToStaticMarkup(
      <DraftListBody
        now={NOW}
        list={[{ id: "abcdef1234", title: "썸네일 시안", desc: "두 가지 안", from: "sample-youtube", createdAt: draft.createdAt, updatedAt: draft.updatedAt, versions: 2, cover: { v: 2, name: "새 안.png", kind: "image" } }]}
      />,
    );
    for (const t of ['href="#/workshop/drafts/abcdef1234"', "썸네일 시안", "두 가지 안", "sample-youtube", "v2", "/api/drafts/abcdef1234/v/2/%EC%83%88%20%EC%95%88.png"]) expect([t, html.includes(t)]).toEqual([t, true]);
    const empty = renderToStaticMarkup(<DraftListBody now={NOW} list={[]} />);
    // 빈 상태는 한 문장 + 덧말(「~ 없음」 줄을 늘어놓지 않는다)
    expect(empty).toContain("세션이 올린 시안이 아직 없어요.");
    expect(empty).not.toMatch(/없음/);
  });

  it("시안 하나: 마지막 판을 먼저, 판 고르기, 그림·영상·HTML, 새 창·받기", () => {
    const html = renderToStaticMarkup(<DraftBody draft={draft} now={NOW} />);
    for (const t of ["썸네일 시안", "글자 키움", "v1", "v2", "<video", "playsInline".toLowerCase(), "<iframe", "새 창", "받기", "?download=1"]) expect([t, html.toLowerCase().includes(t.toLowerCase())]).toEqual([t, true]);
    expect(html).not.toContain("old.png");
    expect(html).not.toMatch(/ style="/);
  });

  it("HTML 은 sandbox iframe — OTTO 출처·최상위 이동을 주지 않는다", () => {
    expect(DRAFT_IFRAME_SANDBOX).toContain("allow-scripts");
    expect(DRAFT_IFRAME_SANDBOX).not.toContain("allow-same-origin");
    expect(DRAFT_IFRAME_SANDBOX).not.toContain("allow-top-navigation");
    expect(DRAFT_IFRAME_SANDBOX).not.toContain("escape-sandbox");
    expect(renderToStaticMarkup(<DraftBody draft={draft} now={NOW} />)).toContain(`sandbox="${DRAFT_IFRAME_SANDBOX}"`);
  });

  it("PDF 는 sandbox 없는 iframe, HTML 은 sandbox — 둘 다 늦게 읽기", () => {
    const d: Draft = { ...draft, versions: [{ n: 1, at: draft.createdAt, note: null, files: [{ name: "a.pdf", size: 1, type: "application/pdf", kind: "pdf" }, { name: "p.html", size: 1, type: "text/html; charset=utf-8", kind: "page" }] }] };
    const html = renderToStaticMarkup(<DraftBody draft={d} now={NOW} />);
    const frames = html.match(/<iframe[^>]*>/g)!;
    expect(frames).toHaveLength(2);
    expect(frames[0]).not.toContain("sandbox=");
    expect(frames[1]).toContain("sandbox=");
    for (const x of frames) expect(x).toContain('loading="lazy"');
  });

  it("주소 #/workshop/drafts, #/workshop/drafts/<id>(작업실 안), 옛 #/cc/drafts/<id> 는 옮겨 적는다", () => {
    expect(parseHash("#/workshop/drafts").route).toEqual({ view: "tab", tab: "workshop", path: ["drafts"] });
    expect(parseHash("#/workshop/drafts/abcdef1234").route).toEqual({ view: "tab", tab: "workshop", path: ["drafts", "abcdef1234"] });
    expect(parseHash("#/cc/drafts/abcdef1234")).toEqual({ route: { view: "tab", tab: "workshop", path: ["drafts", "abcdef1234"] }, canonical: "#/workshop/drafts/abcdef1234" });
  });
});

describe("시안 전용 보기(2026-11-05)", () => {
  it("DraftBody back 을 주면 「아티팩트 목록」 대신 그것(창에선 「닫기」), sandbox 는 그대로", () => {
    expect(renderToStaticMarkup(<DraftBody draft={draft} now={NOW} />)).toContain("아티팩트 목록");
    const html = renderToStaticMarkup(<DraftBody draft={draft} now={NOW} back={<button type="button">닫기</button>} />);
    expect(html).not.toContain("아티팩트 목록");
    expect(html).toContain("닫기");
    expect(html).toContain(`sandbox="${DRAFT_IFRAME_SANDBOX}"`);
  });
});

describe("오늘호 꼴(J1-3)", () => {
  it("목록: 명조 표제·프로젝트 장·덮개 격자, 견본 페이지는 sandbox 축소 덮개, 상자·배지 꼴 없음", () => {
    const html = renderToStaticMarkup(
      <DraftListBody now={NOW} list={[{ id: "page123456", title: "움직임 견본", desc: null, from: null, project: "otto", createdAt: draft.createdAt, updatedAt: draft.updatedAt, versions: 1, cover: { v: 1, name: "m.html", kind: "page" } }]} />,
    );
    expect(html).toContain('<h2 class="t-display sart-list__title">아티팩트</h2>');
    expect(html).toContain('<h3 class="t-title sart-group__name">otto</h3>');
    expect(html).toMatch(/<iframe class="sart-cover__page"[^>]*sandbox="allow-scripts allow-popups allow-forms allow-modals allow-downloads"/);
    expect(html).toContain('tabindex="-1" aria-hidden="true"');
    expect(html).not.toMatch(/ui-card|ui-badge|ui-chip|ccd-/);
  });
  it("시안 하나: 판은 낱말 줄(지금 판 aria-pressed), 위 줄 「← 아티팩트 목록」", () => {
    const html = renderToStaticMarkup(<DraftBody draft={draft} now={NOW} />);
    expect(html).toMatch(/aria-pressed="true"[^>]*><span class="d-word__text">v2</);
    expect(html).toMatch(/aria-pressed="false"[^>]*><span class="d-word__text">v1</);
    expect(html).toContain('class="d-word sart-back" href="#/workshop/drafts"');
  });
});

describe("빨리 뜨게(11-09 미리보기판)", () => {
  const pv = { w: 1920, h: 1080, dur: 202.04, thumb: true, view: false, poster: true, play: true };
  const withPv: Draft = {
    ...draft,
    versions: [
      {
        n: 3,
        at: draft.updatedAt,
        note: null,
        files: [
          { name: "토론 5판.mp4", size: 40894464, type: "video/mp4", kind: "video", preview: pv },
          { name: "큰.png", size: 1468006, type: "image/png", kind: "image", preview: { w: 2048, h: 1152, dur: null, thumb: true, view: true, poster: false, play: false } },
        ],
      },
    ],
  };

  it("영상: 포스터·재생용 판·자리 크기, 길이·가로×세로·크기 글이 재생 전에 보인다. 받기는 원본", () => {
    const html = renderToStaticMarkup(<DraftBody draft={withPv} now={NOW} />);
    const video = html.match(/<video[^>]*>/)![0];
    expect(video).toContain('poster="/api/drafts/abcdef1234/v/3/%ED%86%A0%EB%A1%A0%205%ED%8C%90.mp4?p=poster"');
    expect(video).toContain('src="/api/drafts/abcdef1234/v/3/%ED%86%A0%EB%A1%A0%205%ED%8C%90.mp4?p=play"');
    expect(video).toContain('width="1920"');
    expect(video).toContain('height="1080"');
    expect(video).toContain('preload="none"');
    for (const t of ["3:22", "1920×1080", "39.0MB", "%ED%86%A0%EB%A1%A0%205%ED%8C%90.mp4?download=1"]) expect([t, html.includes(t)]).toEqual([t, true]);
    expect(html).not.toMatch(/ style="/);
  });

  it("그림: 본문은 가벼운 판, 누르면 원본", () => {
    const html = renderToStaticMarkup(<DraftBody draft={withPv} now={NOW} />);
    expect(html).toMatch(/<a href="\/api\/drafts\/abcdef1234\/v\/3\/%ED%81%B0\.png"[^>]*><img class="sart-file__img" src="\/api\/drafts\/abcdef1234\/v\/3\/%ED%81%B0\.png\?p=view"/);
  });

  it("미리보기판이 아직 없거나(null) 옛 core(칸 없음)면 원본 그대로·포스터 없음", () => {
    for (const pv of [{ preview: null }, {}]) {
      const d: Draft = { ...draft, versions: [{ n: 1, at: draft.createdAt, note: null, files: [{ name: "v.mp4", size: 10, type: "video/mp4", kind: "video", ...pv }, { name: "a.png", size: 10, type: "image/png", kind: "image", ...pv }] }] };
      const html = renderToStaticMarkup(<DraftBody draft={d} now={NOW} />);
      expect(html).not.toContain("?p=");
      expect(html).not.toContain("poster=");
      expect(html).toContain('preload="metadata"');
      expect(html).toContain('src="/api/drafts/abcdef1234/v/1/v.mp4"');
      expect(html).toContain('src="/api/drafts/abcdef1234/v/1/a.png"');
    }
  });

  it("목록 표지: 작은 판이 있으면 그것(영상은 첫 장면 + 재생 표시), 없으면 그림 원본·영상 아이콘", () => {
    const sum = (id: string, cover: DraftSummary["cover"]): DraftSummary => ({ id, title: id, desc: null, from: null, project: "otto", createdAt: draft.createdAt, updatedAt: draft.updatedAt, versions: 1, cover });
    const html = renderToStaticMarkup(
      <DraftListBody
        now={NOW}
        list={[sum("vid1234567", { v: 2, name: "a.mp4", kind: "video", thumb: true }), sum("img1234567", { v: 1, name: "b.png", kind: "image", thumb: true }), sum("old1234567", { v: 1, name: "c.png", kind: "image" }), sum("vid7654321", { v: 1, name: "d.mp4", kind: "video" })]}
      />,
    );
    expect(html).toContain('src="/api/drafts/vid1234567/v/2/a.mp4?p=thumb"');
    expect(html).toContain('src="/api/drafts/img1234567/v/1/b.png?p=thumb"');
    expect(html).toContain('src="/api/drafts/old1234567/v/1/c.png"');
    expect(html).not.toContain("d.mp4");
    expect(html.match(/sart-cover__play/g)).toHaveLength(1);
    // 덮개 없는 영상은 아이콘이 아니라 종류 낱말
    expect(html).toContain(">영상</span>");
  });

  it("길이 글", () => {
    expect([durText(5.6), durText(202.04), durText(598), durText(3725)]).toEqual(["0:06", "3:22", "9:58", "1:02:05"]);
  });
});

// J4-4: 좌우 여백은 작업실 지면(.ws-page 24) 하나 — 세션·승인함·사용량과 표제 왼선이 같다. 덮개는 테두리 없이 paper-sunk + 모서리 4
describe("아티팩트 지면 여백·덮개(J4-4)", () => {
  const css = readFileSync(new URL("./drafts.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = (sel: string) => css.match(new RegExp(`(?:^|\\n)${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? "";
  it("목록·시안 하나는 좌우 여백을 따로 더하지 않는다(48 → 24)", () => {
    expect(rule(".sart-list")).toMatch(/padding: var\(--s-7\) 0 /);
    expect(rule(".sart-page")).toMatch(/padding: var\(--s-2\) 0 /);
    expect(css).not.toMatch(/\.sart-(list|page) \{[^}]*--gutter/);
  });
  it("넓은 화면은 본문 단 폭을 채운다(읽는 폭 640 에 묶지 않음)", () => {
    expect(css).toMatch(/@media \(min-width: 1100px\) \{\s*\.ws-page:has\(> \.ccs > \.ccs-page > \.sart > \.sart-list\) \{\s*max-width: none;/);
  });
  it("덮개: 1px 테두리·안쪽 괘선 없이 paper-sunk 바닥 + 모서리 4", () => {
    const cover = rule(".sart-cover");
    expect(cover).toContain("background: var(--paper-sunk)");
    expect(cover).toContain("border-radius: var(--r-1)");
    expect(css).not.toMatch(/\.sart-cover[^{]*\{[^}]*(border: 1px|box-shadow)/);
    expect(css).not.toContain(".sart-cover::after");
  });
  it("타일은 줄 조판: 덮개 → 제목 → 설명 → 판·때(끊기지 않는 한 덩어리)", () => {
    const h = renderToStaticMarkup(
      <DraftListBody now={NOW} list={[{ id: "a1", title: "가짜 시안", desc: "설명 한 줄", from: "견본 세션", project: "sample", createdAt: draft.createdAt, updatedAt: draft.updatedAt, versions: 3, cover: null }]} />,
    );
    const order = ["sart-cover", "sart-tile__title", "sart-tile__desc", "sart-tile__meta", "sart-tile__when"].map((c) => h.search(new RegExp(`class="[^"]*\\b${c}\\b`)));
    expect(order.every((x) => x >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(h).toMatch(/<span class="sart-tile__when">v3 · /);
  });
});
