// 코드 세션 모델 바꾸기(2026-11-10): 머리의 지금 모델 글자 · 시트(그 세션만, 넷) · 못 바꾸는 까닭
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { modelBlock, ModelSheet } from "./model-sheet.tsx";
import { SessionHeader } from "./session-header.tsx";
import { ses } from "./test-fixtures.ts";

const head = (s = ses("a1", "waiting_input", { model: "Opus 5.5" }), withSettings = true) =>
  renderToStaticMarkup(
    <SessionHeader session={s} now={Date.parse("2026-10-21T02:00:00Z")} layout="narrow" back showHost={false} sendable infoOpen={false} onBack={() => {}} onInfo={() => {}} onInterrupt={() => {}} onMore={() => {}} onSettings={withSettings ? () => {} : undefined} />,
  );

describe("머리의 지금 모델(12-03 리디자인 8 — 모델 묶음 안)", () => {
  it("모델 묶음에 지금 모델(폰에서도) — 누르면 모델 시트. 모르면 없음, 끝난 세션·onSettings 없음이면 단추가 아니다", () => {
    expect(head()).toMatch(/<button type="button" class="ccs-head__set ccs-head__part ccs-head__part--b" aria-haspopup="dialog" aria-label="모델 바꾸기 — 지금 Opus 5\.5"/);
    expect(head(ses("a1", "waiting_input"))).not.toContain("ccs-head__cfg");
    expect(head(ses("a1", "ended", { model: "Opus 5.5" }))).not.toContain("Opus 5.5");
    expect(head(undefined, false)).toContain('<span class="ccs-head__set ccs-head__part ccs-head__part--b">Opus 5.5</span>');
  });
});

describe("못 바꾸는 까닭", () => {
  it("쉬는 herdr 세션만 — 일하는 중·답 기다림·보기 전용·relay 끊김·opencode·끝남은 까닭 한 줄", () => {
    expect(modelBlock(ses("a", "waiting_input"), false)).toBeNull();
    expect(modelBlock(ses("a", "done"), false)).toBeNull();
    expect(modelBlock(ses("a", "working"), false)).toContain("일하는 중");
    expect(modelBlock(ses("a", "needs_attention"), false)).toContain("답을 기다리는 중");
    expect(modelBlock(ses("a", "waiting_input", { viaHerdr: false }), false)).toContain("보기 전용");
    expect(modelBlock(ses("a", "waiting_input", { hostConnected: false }), false)).toContain("relay");
    expect(modelBlock(ses("a", "waiting_input"), true)).toContain("opencode");
    expect(modelBlock(ses("a", "ended"), false)).toContain("끝난");
  });
});

describe("판 고르기(11-12)", () => {
  it("판 줄(rows)을 알면 판마다 한 줄 — 지금 판(Fable 5.1)은 막히고 Fable 5.2 는 고를 수 있다", () => {
    const rows = ["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Fable 5.1"];
    const h = renderToStaticMarkup(<ModelSheet open s={ses("a1", "waiting_input", { model: "Fable 5.1" })} ocOn={false} onClose={() => {}} onChanged={() => {}} onError={() => {}} initialRows={rows} />);
    const items = [...h.matchAll(/<button type="button" class="ui-sheet-item"( disabled="")?[^>]*>[\s\S]*?ui-sheet-item__label">([^<]+)</g)].map((m) => [m[2], !!m[1]]);
    expect(items).toEqual([
      ["Opus 5.5", false],
      ["Fable 5.2", false],
      ["Sonnet 5.5", false],
      ["Haiku 5.5", false],
      ["Fable 5.1, 지금", true],
    ]);
  });
});

describe("모델 바꾸기 시트", () => {
  const sheet = (s = ses("a1", "waiting_input", { model: "Opus 5.5" })) =>
    renderToStaticMarkup(<ModelSheet open s={s} ocOn={false} onClose={() => {}} onChanged={() => {}} onError={() => {}} />);
  it("넷(Opus·Fable·Sonnet·Haiku), 지금 모델 줄은 「· 지금」으로 막힘, 이 세션만·확인은 OTTO 가 「예」 안내", () => {
    const h = sheet();
    const items = [...h.matchAll(/<button type="button" class="ui-sheet-item"( disabled="")?[^>]*>[\s\S]*?ui-sheet-item__label">([^<]+)</g)].map((m) => [m[2], !!m[1]]);
    expect(items).toEqual([
      ["Opus 5.5, 지금", true],
      ["Fable", false],
      ["Sonnet", false],
      ["Haiku", false],
    ]);
    expect(h).toContain("이 세션만 바뀝니다(새 세션 기본값은 그대로)");
    expect(h).toContain("OTTO 가 「예」로 넘깁니다");
  });
  it("종류별 버전 이름(core /api/cc/models)이 있으면 「Fable 5.2」처럼, 없는 종류는 이름만", () => {
    const h = renderToStaticMarkup(<ModelSheet open s={ses("a1", "waiting_input", { model: "Opus 5.5" })} ocOn={false} onClose={() => {}} onChanged={() => {}} onError={() => {}} initialLabels={{ fable: "Fable 5.2", sonnet: "Sonnet 5.5" }} />);
    const labels = [...h.matchAll(/ui-sheet-item__label">([^<]+)</g)].map((m) => m[1]);
    expect(labels).toEqual(["Opus 5.5, 지금", "Fable 5.2", "Sonnet 5.5", "Haiku"]);
  });
  it("일하는 중이면 까닭을 보이고 넷 다 막는다", () => {
    const h = sheet(ses("a1", "working", { model: "Sonnet 5.5" }));
    expect(h).toContain("일하는 중이라 지금은 바꿀 수 없습니다");
    expect(h.match(/class="ui-sheet-item" disabled=""/g)).toHaveLength(4);
  });
});
