// 영어판 ②-2b(shell·common 자리): 한국어 글은 옮기기 전과 바이트 같고, 주인 언어가 en 이면 같은 표·함수가 영어를 낸다.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { PALETTE_KINDS, actionList, talkItems } from "../palette.ts";
import { Receipt } from "../design/words.tsx";
import { stateLabel } from "../ui/marks.tsx";
import { THEME_CHOICES } from "../ui/theme.ts";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");

describe("한국어는 옮기기 전 글 그대로", () => {
  it("찾기·OTTO 줄·부품", () => {
    expect(PALETTE_KINDS.map((k) => k.label)).toEqual(["OTTO와 나눈 말", "주제", "자료", "프로젝트", "ASIDE", "기록", "세션", "화면", "하기"]);
    const hit = { id: "m1", threadId: "t", role: "user" as const, createdAt: "2026-12-14T00:00:00Z", text: "치과", main: false };
    expect(talkItems([hit], Date.parse("2026-12-14T01:00:00Z"))[0]!.sub).toBe("나 · 따로 나눈 이야기");
    expect(actionList(true, true, true).map((a) => a.title)).toEqual(["새 Claude Code 세션", "새 프로젝트", "단축키"]);
    expect(stateLabel("needs_attention")).toBe("승인 대기");
    expect(THEME_CHOICES.map((c) => c.label)).toEqual(["시간 따라", "밝은", "어두운", "기기 따라"]);
    const html = renderToStaticMarkup(<Receipt what="점심" where="먹은 것" fail onRetry={() => {}} />);
    expect(text(html)).toBe("확인 필요점심 · 먹은 것다시");
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 표·함수가 영어", () => {
    setLanguage("en");
    expect(PALETTE_KINDS.map((k) => k.label)).toEqual(["With OTTO", "Topics", "Sources", "Projects", "ASIDE", "Records", "Sessions", "Screens", "Actions"]);
    expect(stateLabel("working")).toBe("Working");
    const html = renderToStaticMarkup(<Receipt what="Lunch" fail onRetry={() => {}} />);
    expect(text(html)).toBe("Needs a lookLunchRetry");
  });
});
