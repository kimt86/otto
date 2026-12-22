// 영어판(O-51 ②-2b) — 세션 화면 사용량·메모·정보 판·탭·코드 칸 낱말 줄: 한국어는 옮기기 전 글 그대로(바이트 같음), en 은 영어.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { MAIN_TABS } from "./panel-tabs.ts";
import { CcNav } from "./toolbar.tsx";
import { saveLabel, toMemoName } from "./memo-model.ts";
import { pct } from "./usage.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");

describe("한국어는 그대로", () => {
  it("탭·낱말 줄·메모 글·사용량", () => {
    expect(MAIN_TABS.map((x) => x.label)).toEqual(["대화", "정보", "터미널", "파일", "메모", "자료실", "사용량"]);
    const html = renderToStaticMarkup(<CcNav pane="approvals" approvals={2} />);
    expect(html).toContain('aria-label="코드 칸"');
    expect(html).toContain('aria-label="승인함 2개 기다림"');
    expect(text(html)).toBe("세션승인함2사용량자료실ASIDE");
    expect(saveLabel.saving).toBe("저장 중…");
    expect(toMemoName("a/b")).toEqual({ ok: false, why: "이름에 / \\ : 를 쓰거나 점으로 시작할 수 없습니다" });
    expect(pct(0.01)).toBe("0.1% 미만");
  });
});

describe("en", () => {
  it("같은 자리가 영어로", () => {
    setLanguage("en");
    expect(MAIN_TABS.map((x) => x.label)).toEqual(["Chat", "Info", "Terminal", "Files", "Memo", "Library", "Usage"]);
    const html = renderToStaticMarkup(<CcNav pane="approvals" approvals={2} />);
    expect(html).toContain('aria-label="Approvals, 2 waiting"');
    expect(saveLabel.saving).toBe("Saving…");
    expect(pct(0.01)).toBe("<0.1%");
  });
});
