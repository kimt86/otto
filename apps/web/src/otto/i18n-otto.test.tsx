// 영어판(O-51 ②-2b) 자리 otto: 한국어는 옮기기 전 글 그대로(바이트 같음), 주인 언어가 en 이면 영어.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { toolChipLabel, toolChipNames } from "../chat-parts.tsx";
import { KIND, FACT_DONE } from "../memory.ts";
import { planOttoAttach } from "../otto-attach.ts";
import { ARTIFACT, toolInfo } from "../otto-chat.ts";
import { contextEyebrow, dayHead, receiptOfApproval, receiptOfRun } from "./conversation-model.ts";
import { MarginQuiet, Suggestions } from "./suggestions.tsx";
import { kindCaption, shortDate } from "./find.tsx";
import { thinkingText } from "./turn.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");
const run = { id: 1, action: "todo_add", status: "done", notice: "", reversible: true, createdAt: "2026-12-14T00:00:00Z" } as unknown as Parameters<typeof receiptOfRun>[0];
const approval = { id: "a", action: "calendar_add", status: "pending", summary: "", createdAt: "2026-12-14T00:00:00Z" } as unknown as Parameters<typeof receiptOfApproval>[0];
// 2026-12-07(월) 정오 KST — 오늘(12-14)에서 이레 전
const dec7 = "2026-12-07T03:00:00Z";
const now = Date.parse("2026-12-14T03:00:00Z");

describe("한국어는 옮기기 전 글 그대로", () => {
  it("도구 칩·영수증·맥락 눈썹·날 머리", () => {
    expect(toolChipLabel(1, false, 1, "Bash")).toBe("Bash 를 썼습니다, 실패");
    expect(toolChipLabel(1, true, 0, "일정")).toBe("일정을 쓰는 중");
    expect(toolChipLabel(3, false, 2)).toBe("도구 3개를 썼습니다, 실패 2개");
    expect(toolChipNames(["a", "b", "c", "d", "e"])).toBe("a, b, c 외 2");
    expect(toolInfo("mcp__google__calendar_list_events").label).toBe("일정 살펴봄");
    expect(toolInfo("mcp__google__gmail_create_draft").running).toBe("메일 승인 요청 만드는 중");
    expect(ARTIFACT.draft.note).toBe("아직 보내지 않았습니다. Gmail에서 확인하고 보내세요.");
    expect(receiptOfRun(run)!.what).toBe("할 일 넣음");
    expect(receiptOfApproval(approval)!.what).toBe("일정 넣을까요");
    expect(receiptOfApproval({ ...approval, action: "x" })!.what).toBe("쓰기 넣을까요");
    expect(contextEyebrow({ tab: "today" } as never)).toBe("오늘을 보며");
    expect(contextEyebrow({ tab: "settings" } as never)).toBe("나와 OTTO를 보며");
    expect(dayHead(dec7, now)).toBe("12월 7일 월");
    expect(shortDate("2026-12-08")).toBe("12월 8일");
    expect(kindCaption({ kind: "conv" })).toBe("대화");
    expect(thinkingText({ tool: null, phase: "lost" })).toBe("연결이 잠깐 끊겼어요. 답은 계속 만들고 있어요");
    expect(KIND.plan).toBe("계획·약속");
    expect(FACT_DONE.close).toBe("‘더는 아님’으로 옮겼습니다");
    expect(planOttoAttach([{ name: "a.zip", size: 3, type: "application/zip" }], []).error).toBe("a.zip: 사진·PDF·글 파일만 붙일 수 있습니다");
  });
  it("여백 단 빈 자리", () => {
    const html = renderToStaticMarkup(<Suggestions tab="today" lead="이렇게 물어보세요" />);
    expect(html).toContain('aria-label="이렇게 물어보세요"');
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 함수·표가 영어로", () => {
    setLanguage("en");
    expect(toolChipLabel(1, false, 1, "Bash")).toBe("Used Bash, failed");
    expect(toolChipLabel(1, true, 0, "Calendar")).toBe("Using Calendar");
    expect(toolChipLabel(3, false, 2)).toBe("Used 3 tools, 2 failed");
    expect(toolInfo("mcp__google__calendar_list_events").label).toBe("Checked Calendar");
    expect(receiptOfRun(run)!.what).toBe("To-do added");
    expect(receiptOfApproval(approval)!.what).toBe("Add Event?");
    expect(contextEyebrow({ tab: "today" } as never)).toBe("Viewing Today");
    expect(dayHead(dec7, now)).toBe("Mon, Dec 7");
    expect(shortDate("2026-12-08")).toBe("Dec 8");
    expect(KIND.plan).toBe("Plans · promises");
    expect(planOttoAttach([{ name: "a.zip", size: 3, type: "application/zip" }], []).error).toBe("a.zip: only photos, PDFs and text files can be attached");
    const html = renderToStaticMarkup(<MarginQuiet tab="today" />);
    expect(text(html)).toContain("Try asking");
  });
});
