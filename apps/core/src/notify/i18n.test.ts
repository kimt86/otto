// 영어판(O-51 ②-2b) coreNotify — 한국어는 옮기기 전과 바이트가 같고, 주인 언어가 en 이면 영어로 나오는지.
import { afterEach, describe, expect, it } from "vitest";
import { limitMessage } from "../account-limit.ts";
import { pushLead } from "../daily/service.ts";
import { setLanguage } from "../i18n.ts";
import { describeRepeat } from "../todos/repeat.ts";
import type { Todo } from "../todos/store.ts";
import { defaultDraftProvider } from "./drafts.ts";

const NOW = Date.parse("2026-11-16T03:00:00Z");
const todo = (title: string) => ({ title }) as Todo;
const drafts = defaultDraftProvider(() => ({ listToday: () => [todo("a"), todo("b")], listFinished: () => [todo("c")] }));

describe("coreNotify 글", () => {
  afterEach(() => setLanguage("ko"));

  it("ko: 옮기기 전 글 그대로", () => {
    expect(limitMessage({ email: "acct-a@x" }, [{ label: "5시간", resetsAt: "2026-11-16T06:00:00Z" }], [{ email: "acct-b@x", usage: { session: { percent: 12, resetsAt: null }, weekly: { percent: 40, resetsAt: null } }, swapReady: false }] as never, NOW)).toEqual({
      title: "OTTO · Claude 구독 한도",
      body: "acct-a 계정이 5시간 한도(15:00 에 풀림)에 걸렸습니다. acct-b 는 5시간 12% · 7일 40%(바꿀 수 없음).",
    });
    expect(describeRepeat("FREQ=WEEKLY;BYDAY=MO,WE")).toBe("매주 월·수");
    expect(describeRepeat("FREQ=MONTHLY;BYMONTHDAY=15")).toBe("매월 15일");
    expect(drafts.draft("briefing", "2026-11-16")).toEqual({ title: "아침 브리핑", body: "오늘 할 일 2개예요.", items: ["a", "b"] });
    expect((drafts.draft("wrap", "2026-11-16") as { body: string }).body).toBe("오늘 끝낸 할 일 1개, 남은 할 일 2개예요.");
    expect(pushLead("evening", [{ qid: "x", text: "오늘 어땠어요?" }, { qid: "y", text: "b" }])).toBe("오늘 어땠어요? (질문 2개)");
  });

  it("en: 주인 언어가 en 이면 영어", () => {
    setLanguage("en");
    expect(limitMessage({ email: "acct-a@x" }, [{ label: "5-hour", resetsAt: "2026-11-16T06:00:00Z" }], [], NOW).title).toBe("OTTO · Claude plan limit");
    expect(describeRepeat("FREQ=WEEKLY;BYDAY=MO,WE")).toBe("Every Mon, Wed");
    expect(describeRepeat("weekdays")).toBe("Weekdays");
    expect(drafts.draft("briefing", "2026-11-16")).toEqual({ title: "Morning briefing", body: "You have 2 to-dos today.", items: ["a", "b"] });
    expect((drafts.draft("wrap", "2026-11-16") as { body: string }).body).toBe("Done today: 1. Still open: 2.");
    expect(pushLead("evening", [{ qid: "x", text: "How was today?" }, { qid: "y", text: "b" }])).toBe("How was today? (2 questions)");
  });
});
