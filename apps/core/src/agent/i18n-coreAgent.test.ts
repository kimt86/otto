// coreAgent 영어판(O-51 ②-2b): 한국어 글은 옮기기 전과 바이트 같고, 주인 언어가 en 이면 영어.
import { afterEach, describe, expect, it } from "vitest";
import { setLanguage, t } from "../i18n.ts";
import { PreviewLook, previewReply } from "./preview-answers.ts";

afterEach(() => void setLanguage("ko"));

const look = new PreviewLook(null, () => Date.parse("2026-12-14T03:00:00Z"));

describe("한국어 글은 그대로", () => {
  it("말 명령 알림·되돌리기·첨부 오류", () => {
    expect(t("coreAgent.todoAdded", { when: t("coreAgent.todoWhen", { when: "내일" }), repeat: "", title: "우유 사기" })).toBe("내일 할 일 「우유 사기」 넣었어요");
    expect(t("coreAgent.undone", { what: "내일 할 일 「우유 사기」" })).toBe("되돌렸어요 — 내일 할 일 「우유 사기」");
    expect(t("coreAgent.nothingToUndoOlder")).toBe("되돌릴 명령이 없어요 — 들은 것 화면에서 골라 주세요");
    expect(t("coreAgent.attachPdfTooBig", { name: "a.pdf" })).toBe("a.pdf: PDF 가 너무 큽니다(10MB 까지)");
    expect(t("coreAgent.todosDueHead", { when: "내일", span: "2026-12-15", count: 2 })).toBe("내일(2026-12-15) 할 일 2개");
  });

  it("미리 보기 답(가짜 DB 없음 — 지어낸 값)", () => {
    expect(previewReply("오늘 일정 사이에 빈 시간은?", look)?.text).toBe("오늘은 **13:30~15:00**과 **17:00 뒤**가 비어 있어요.\n\n점심 뒤 한 시간 반은 집중하는 일에, 저녁은 운동에 쓰기 좋아요.");
    const food = previewReply("이번 달 식비 얼마야?", look)!;
    expect(food.text).toBe("이번 달 식비는 **21만 4,500원** · 23번이에요. 내일 점심 도시락을 할 일에 넣었어요.");
    expect(food.todo).toEqual({ title: "점심 도시락 싸기", dueDate: "2026-12-15", dueTime: "08:00", when: "내일 08:00" });
    expect(previewReply("지난달 이맘때랑 비교해 줘", look)?.text).toContain("12만 8,000원 덜 썼어요.");
  });
});

describe("영어", () => {
  it("물음은 두 언어 다 받고 답은 주인 언어로", () => {
    setLanguage("en");
    const food = previewReply("How much did I spend on food this month?", look)!;
    expect(food.text).toBe("Food this month: **₩214,500** across 23 purchases. I added packing lunch tomorrow to your to-dos.");
    expect(food.todo?.when).toBe("Tomorrow 08:00");
    expect(previewReply("이번 달 식비 얼마야?", look)?.text).toBe(food.text);
    expect(previewReply("Something else", look)).toBeNull();
    expect(t("coreAgent.todosDueHead", { when: "tomorrow", span: "2026-12-15", count: 1 })).toBe("tomorrow (2026-12-15): 1 to-do");
    expect(t("coreAgent.attachMax", { max: 5 })).toBe("Up to 5 attachments at a time");
  });
});
