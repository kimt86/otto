// 「여러 세션에 보내기」 시트(J2-2) — 프로젝트별 묶음 · 고리 → 인주 점 줄 · 고르기 낱말 · 주 단추 글 · 아이콘·체크상자 없음
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BroadcastBody, BroadcastFoot, bunchByProject, isAsking, keyOf, sendLabel } from "./broadcast.tsx";
import { ses } from "./test-fixtures.ts";

const NOW = Date.parse("2026-10-21T02:00:00Z");
const pool = [
  ses("a", "working", { name: "오늘 화면 움직임", cwd: "/Users/demo/Projects/otto-ui-very-long-project-name", lastPrompt: "카드 움직임을 부드럽게" }),
  ses("b", "needs_attention", { name: "기록 화면 시안", cwd: "/Users/demo/Projects/otto-ui-very-long-project-name" }),
  ses("c", "done", { name: "신청 폼", cwd: "/Users/demo/Projects/run-crew" }),
];

const body = (picked: string[], o: Partial<Parameters<typeof BroadcastBody>[0]> = {}) =>
  renderToStaticMarkup(
    <BroadcastBody pool={pool} picked={new Set(picked)} fixed={false} results={null} busy={false} showHost={false} now={NOW} onToggle={() => {}} onPreset={() => {}} {...o} />,
  );

describe("묶음과 고르기", () => {
  it("프로젝트별로 묶고, 승인 기다림이 있는 묶음과 줄이 먼저", () => {
    const b = bunchByProject(pool);
    expect(b.map((x) => x.label)).toEqual(["otto-ui-very-long-project-name", "run-crew"]);
    expect(b[0]!.sessions.map((s) => s.sessionId)).toEqual(["b", "a"]);
    expect(isAsking(pool[1]!)).toBe(true);
    expect(isAsking(pool[0]!)).toBe(false);
  });
  it("주 단추 글은 고른 수 그대로", () => {
    expect(sendLabel(0)).toBe("보낼 세션을 고르세요");
    expect(sendLabel(3)).toBe("세션 3곳에 보내기");
  });
});

describe("시트 몸", () => {
  it("체크상자·아이콘 없이 줄 전체가 누름 단추(aria-pressed), 고른 줄만 인주 점", () => {
    const h = body([keyOf(pool[1]!)]);
    expect(h).not.toContain('type="checkbox"');
    expect(h).not.toContain("<svg");
    const rows = [...h.matchAll(/<button type="button" class="bcast-row([^"]*)" aria-pressed="(true|false)"/g)].map((m) => [m[1], m[2]]);
    expect(rows).toEqual([
      [" bcast-row--on", "true"],
      ["", "false"],
      ["", "false"],
    ]);
    expect(h.match(/bcast-mark--on/g)?.length).toBe(1);
  });
  it("프로젝트 이름을 자르지 않고 묶음 머리에 그대로, 세션 줄은 세션 이름만", () => {
    const h = body([]);
    expect(h).toContain('<span class="bcast-bunch__name">otto-ui-very-long-project-name</span>');
    expect(h).toContain('<span class="bcast-row__title">기록 화면 시안</span>');
    expect(h).not.toContain("…");
  });
  it("맨 위 낱말 「승인 기다림만 · 모두 · 모두 풀기」와 고른 수, 아무것도 안 골랐으면 「모두 풀기」 막힘", () => {
    const h = body([]);
    const words = [...h.matchAll(/<button type="button" class="d-word"( disabled="")?[^>]*><span class="d-word__text">([^<]+)</g)].map((m) => [m[2], !!m[1]]);
    expect(words).toEqual([
      ["승인 기다림만", false],
      ["모두", false],
      ["모두 풀기", true],
    ]);
    expect(h).toMatch(/3<\/span>곳 중 <span class="bcast-num">0<\/span>곳/);
  });
  it("승인 기다림 줄은 공통 강조(낱말 표 「승인」), 보낸 뒤에는 줄마다 「보냄」 / 「확인 필요 · 까닭」", () => {
    // 질문·승인 카드를 기다리는 줄은 상태 낱말 대신 공통 낱말 표 + 줄 강조(asking.tsx, O-68)
    expect(body([])).toContain('<li class="ask-hl">');
    expect(body([])).toContain('data-ask-kind="approval"');
    const h = body([keyOf(pool[0]!), keyOf(pool[2]!)], {
      results: [
        { key: keyOf(pool[0]!), name: "x", ok: true },
        { key: keyOf(pool[2]!), name: "y", ok: false, error: "relay 끊김" },
      ],
    });
    expect(h).toContain('<span class="bcast-row__sent">보냄</span>');
    expect(h).toContain('<span class="bcast-row__fail">확인 필요</span> · relay 끊김');
  });
  it("정해진 세션(targets)이면 고르기 낱말 없이 모두 켜진 줄", () => {
    const h = body([], { fixed: true });
    expect(h).not.toContain("승인 기다림만");
    expect(h).not.toContain("<button");
    expect(h.match(/bcast-mark--on/g)?.length).toBe(3);
  });
});

describe("아래 자리와 파일", () => {
  it("지시 입력 + 글만 있는 주 단추, 0곳이면 막힘", () => {
    const zero = renderToStaticMarkup(<BroadcastFoot text="" count={0} busy={false} onText={() => {}} onSend={() => {}} />);
    expect(zero).toMatch(/<button type="button" class="d-button d-button--wide" disabled="">\s*<span>보낼 세션을 고르세요<\/span>/);
    const three = renderToStaticMarkup(<BroadcastFoot text="정리해 줘" count={3} busy={false} onText={() => {}} onSend={() => {}} />);
    expect(three).toContain("<span>세션 3곳에 보내기</span>");
    expect(three).toContain('<label class="t-label bcast-say__label" for="bcast-say">지시</label>');
  });
  it("broadcast.tsx 는 ui/icon·ui 시트를 쓰지 않고, CSS 는 .bcast- 접두만", () => {
    const src = readFileSync(new URL("./broadcast.tsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/ui\/icon|ui\/index|ui\/sheet/);
    const css = readFileSync(new URL("./broadcast.css", import.meta.url), "utf8");
    const own = [...css.matchAll(/^\s*\.([a-z][\w-]*)/gm)].map((m) => m[1]!);
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((c) => c.startsWith("bcast"))).toBe(true);
  });
});
