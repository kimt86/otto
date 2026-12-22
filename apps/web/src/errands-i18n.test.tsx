// 심부름 영어판(O-51 ②-2b) — 한국어 글은 바이트 그대로, en 이면 영어(한글 없음).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "./i18n.ts";
import { ErrandsHome } from "./errands.tsx";
import { errandExamples, errandLine, errandSummary, GROUP_WORD } from "./errands-model.ts";
import { durationText, CHAT_STATE } from "./tasks-model.ts";
import { TASK_WORD } from "./tasks-view.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const HANGUL = /[가-힣]/;
const data = { available: true, chats: [], scripts: [], profiles: null, routines: [] };

describe("심부름 글 — 한국어는 그대로", () => {
  it("ko 글 바이트 고정", () => {
    expect(errandSummary({ check: 2, running: 0 })).toBe("확인 필요 2");
    expect(errandSummary({ check: 0, running: 0 })).toBe("조용해요");
    expect(GROUP_WORD.check).toBe("확인 필요");
    expect(TASK_WORD.running).toBe("도는 중");
    expect(CHAT_STATE.stopped.label).toBe("멈춤");
    expect(durationText(125_000)).toBe("2분 5초");
    expect(errandLine({ status: "running", progress: null, error: null })).toBe("시작했어요");
    expect(errandExamples()[0]).toBe("이번 주말 근처 아이랑 갈 만한 곳 찾아 줘");
    const h = renderToStaticMarkup(<ErrandsHome data={data} now={0} onReload={() => {}} onError={() => {}} />);
    expect(h).toContain("ASIDE · 웹 심부름을 대신 해요");
    expect(h).toContain("아직 시킨 심부름이 없어요.");
  });
});

describe("심부름 글 — 영어", () => {
  it("en 이면 영어, 한글 없음", () => {
    setLanguage("en");
    expect(errandSummary({ check: 2, running: 0 })).toBe("2 need you");
    expect(GROUP_WORD.done).toBe("Done");
    expect(durationText(125_000)).toBe("2m 5s");
    const h = renderToStaticMarkup(<ErrandsHome data={data} now={0} onReload={() => {}} onError={() => {}} />);
    expect(h).toContain("ASIDE · runs web errands for you");
    expect(h).toContain("No errands yet.");
    // 「예시」는 EmptyLine(common 자리) 글 — 그 자리가 옮긴다
    expect((h.match(/[^<>"]*[가-힣][^<>"]*/g) ?? []).filter((x) => x !== "예시")).toEqual([]);
  });
});
