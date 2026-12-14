// 세션 자리 영어판(O-51 ②-2b) — 파일 탭·자료실·첨부 글: 한국어는 옮기기 전과 바이트가 같고, en 은 영어로 나온다.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { agoText } from "./files-model.ts";
import { attachError } from "../prompt-file.ts";
import { copyLabel } from "../code-block.tsx";
import { DraftListBody } from "./drafts.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const NOW = Date.parse("2026-12-14T12:00:00Z");

describe("세션 자리 글(p2)", () => {
  it("한국어는 옮기기 전 글 그대로", () => {
    expect(agoText("2026-12-14T11:55:00Z", NOW)).toBe("수정 5분 전");
    expect(attachError(5, [])).toBe("사진은 한 번에 4장까지 보낼 수 있습니다");
    expect(attachError(0, [1, 1, 1, 1])).toBe("파일은 한 번에 3개까지 보낼 수 있습니다");
    expect(copyLabel("idle")).toBe("코드 복사");
    const html = renderToStaticMarkup(<DraftListBody list={[]} now={NOW} />);
    expect(html).toContain("세션이 올린 시안이 아직 없어요.");
    expect(html).toContain(">자료실<");
  });

  it("en 은 영어(셈 꼴 포함)", () => {
    setLanguage("en");
    expect(agoText("2026-12-14T11:55:00Z", NOW)).toBe("Edited 5 min ago");
    expect(agoText("2026-12-14T11:00:00Z", NOW)).toBe("Edited 1 hour ago");
    expect(attachError(5, [])).toBe("You can send up to 4 photos at a time");
    expect(copyLabel("idle")).toBe("Copy code");
    const html = renderToStaticMarkup(<DraftListBody list={[]} now={NOW} />);
    expect(html).toContain("No drafts from sessions yet.");
    expect(html).toContain(">Library<");
    expect(html).not.toMatch(/[가-힣]/);
  });
});
