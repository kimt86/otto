// 시안 전용 보기(2026-11-05): OTTO 시안 링크만 가로채고, 넓은 화면은 따로 창·폰은 같은 창
import { describe, expect, it } from "vitest";
import { draftLinkId, draftViewId, openDraftView, plainClick, type OpenEnv } from "./draft-view.ts";
import { parseHash } from "./nav.ts";

const ORIGIN = "https://otto.akadia.app";

describe("draftLinkId — OTTO 시안 링크가 확실할 때만", () => {
  it("옛 모모 꼴 앱 안 주소 #/cc/drafts/<id> 도 받는다(시안 스크립트가 아직 찍을 수 있다)", () => {
    expect(draftLinkId("#/cc/drafts/abcdef12", ORIGIN)).toBe("abcdef12");
  });
  it("시안 스크립트가 찍는 주소·지금 출처 주소", () => {
    expect(draftLinkId("https://otto.akadia.app/#/workshop/drafts/dbe8650992", ORIGIN)).toBe("dbe8650992");
    expect(draftLinkId("http://localhost:5173/#/workshop/drafts/abcdef12", "http://localhost:5173")).toBe("abcdef12");
    // 시험 서버에서도 운영 주소 링크는 시안으로(같은 OTTO)
    expect(draftLinkId("https://otto.akadia.app/#/workshop/drafts/abcdef12", "http://localhost:5173")).toBe("abcdef12");
  });
  it("앱 안 주소 #/workshop/drafts/<id>(아티팩트 목록의 카드)도 아티팩트 링크(2026-11-14 새 창으로)", () => {
    expect(draftLinkId("#/workshop/drafts/abcdef12", ORIGIN)).toBe("abcdef12");
    expect(draftLinkId(" #/workshop/drafts/774406af92 ", ORIGIN)).toBe("774406af92");
  });
  it("그 밖은 그대로(null): 목록 주소·다른 출처·다른 화면·다른 경로", () => {
    for (const h of [
      "#/workshop/drafts",
      "#/workshop/drafts/abcdef12/x",
      "#/cc/approvals",
      "#/draft-view/abcdef12",
      "https://evil.example/#/workshop/drafts/abcdef12",
      "https://otto.akadia.app.evil.example/#/workshop/drafts/abcdef12",
      "https://otto.akadia.app/#/workshop/drafts",
      "https://otto.akadia.app/#/workshop/drafts/abcdef12/x",
      "https://otto.akadia.app/#/sessions/h/s",
      "https://otto.akadia.app/api/drafts/abcdef12/v/1/a.html",
      "https://otto.akadia.app/x/#/workshop/drafts/abcdef12",
      "javascript:alert(1)",
      "",
      null,
    ])
      expect(draftLinkId(h, ORIGIN), String(h)).toBeNull();
  });
});

describe("openDraftView", () => {
  const env = (o: Partial<OpenEnv> = {}) => {
    const calls: { open: unknown[][]; push: string[] } = { open: [], push: [] };
    const e: OpenEnv = {
      origin: ORIGIN,
      separate: true,
      open: (...a) => (calls.open.push(a), {}),
      push: (h) => calls.push.push(h),
      screenW: 1728,
      screenH: 1117,
      ...o,
    };
    return { e, calls };
  };
  it("넓은 화면: 시안마다 이름 붙은 작은 창 하나(popup)", () => {
    const { e, calls } = env();
    expect(openDraftView("abcdef12", e)).toBe("window");
    expect(calls.open).toEqual([[`${ORIGIN}/#/draft-view/abcdef12`, "otto-draft-abcdef12", "popup,width=1280,height=960"]]);
    expect(calls.push).toEqual([]);
  });
  it("폰(따로 창 아님): 같은 창에서 주소만 바꿈", () => {
    const { e, calls } = env({ separate: false });
    expect(openDraftView("abcdef12", e)).toBe("same");
    expect(calls.open).toEqual([]);
    expect(calls.push).toEqual(["#/draft-view/abcdef12"]);
  });
  it("창이 막히면(window.open null) 같은 창으로", () => {
    const { e, calls } = env({ open: () => null });
    expect(openDraftView("abcdef12", e)).toBe("same");
    expect(calls.push).toEqual(["#/draft-view/abcdef12"]);
  });
});

describe("나머지", () => {
  it("draftViewId", () => {
    expect(draftViewId("#/draft-view/abcdef12")).toBe("abcdef12");
    expect(draftViewId("#/workshop/drafts/abcdef12")).toBeNull();
  });
  it("⌘·Ctrl·Shift·Alt·가운데 단추는 브라우저 기본대로", () => {
    const base = { button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false };
    expect(plainClick(base)).toBe(true);
    for (const o of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) expect(plainClick({ ...base, ...o })).toBe(false);
  });
  it("앱이 #/draft-view 를 잠깐 봐도 주소를 바꾸지 않는다(그 자료로)", () => {
    expect(parseHash("#/draft-view/abcdef12")).toEqual({ route: { view: "tab", tab: "workshop", path: ["drafts", "abcdef12"] }, canonical: null });
  });
});
