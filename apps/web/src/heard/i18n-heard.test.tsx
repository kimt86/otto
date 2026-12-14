// 들은 것 영어판(O-51 ②-2b): 한국어는 옮기기 전 글 그대로(바이트 같음), en 이면 같은 함수·표가 영어.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { setLanguage } from "@otto/shared/i18n";
import en from "@otto/shared/i18n/en/all-web";
import { addBundle } from "../i18n.ts";
import { notesMarkdown, shownText, statusParts, type LiveDevice } from "../g2-live.ts";
import { SOUND_LABEL, daySummary } from "../sounds.ts";
import { span, talkLine } from "../talk-lines.ts";
import { receiptText, runMeta } from "./commands.tsx";
import { todayEyebrow, talkStatus } from "./heard.tsx";
import { SETTINGS_PARTS } from "./listen-settings.tsx";
import { micGuide } from "./mics.tsx";
import { candidateMeta, dayLabel, JustNowBody } from "./talk-page.tsx";

beforeAll(() => addBundle("en", en));
afterEach(() => setLanguage("ko"));

const NOW = Date.parse("2026-12-09T05:00:00Z"); // 서울 12월 9일 수요일 14:00
const text = (html: string) => html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");
const noop = () => {};
const act = { accept: async () => {}, drop: async () => {} };
const talk = { id: 7, startedAt: "2026-12-09T04:00:00Z", endedAt: "2026-12-09T04:38:00Z", title: "", summary: "", summaryState: "pending" as const };

describe("한국어는 옮기기 전 글 그대로", () => {
  it("글 만들기 함수", () => {
    expect(todayEyebrow(NOW)).toBe("12월 9일 수요일");
    expect(dayLabel("2026-12-09T03:00:00Z")).toBe("12월 9일 수");
    expect(span("2026-12-09T04:00:00Z", "2026-12-09T05:05:00Z")).toBe("1시간 5분");
    expect(talkLine({ state: "done", summary: "", summaryState: "retry", segments: 4 } as never)).toBe("요약 못 함, 잠시 뒤 다시, 4문장");
    expect(talkStatus({ state: "done", summary: "", summaryState: "short", segments: 3 } as never)).toBe("짧은 대화 · 3문장");
    expect(shownText({ shown: "off", shownAt: null, glassAt: null } as never)).toBe("안경 힌트 꺼짐 — 여기서만");
    expect(SOUND_LABEL.vehicle).toBe("차·지하철");
    expect(daySummary([{ main: "talk", minutes: 182 }, { main: "music", minutes: 48 }] as never)).toBe("말소리 3시간 2분, 음악 48분");
    expect(SETTINGS_PARTS.map((p) => p.label)).toEqual(["마이크", "힌트", "소리·장소", "목소리", "받아쓴 원문"]);
    expect(micGuide({ data: null, browserOk: false, thisId: "web-x" })).toBe("이 브라우저에서는 마이크를 쓸 수 없어요. 아래 「마이크 연결하기」에서 다른 마이크를 이어 주세요.");
    expect(candidateMeta({ kind: "todo", dueDate: "2026-12-11", dueTime: "11:00", projectName: null })).toBe("할 일 · 12월 11일 11:00");
    expect(notesMarkdown({ kind: "meeting", title: "", summary: "", topics: [], decisions: ["a"], todos: [], questions: ["b"] })).toBe("# 회의록\n\n## 정한 것\n- a\n\n## 남은 물음\n- b");
  });
  it("영수증 낱말과 명령 줄 메타", () => {
    expect(receiptText({ notice: "가계부(지출 12,000원 식비 김치찌개) · 식사(점심 김치찌개)에 넣었어요", action: "record.add", status: "undone" })).toEqual({ what: "김치찌개 12,000", where: "돈·먹은 것 · 되돌림" });
    expect(runMeta({ id: 1, status: "asked", action: "x", notice: "", reversible: false, via: "glass" } as never)).toBe("안경, 확인 카드");
  });
  it("방금 대화 한 장", () => {
    const html = renderToStaticMarkup(<JustNowBody t={talk} cands={[]} act={act} projects={[]} attached={null} onAttach={noop} onOther={noop} onClose={noop} />);
    expect(text(html)).toContain("방금 대화 · ");
    expect(text(html)).toContain("방금 끝난 대화");
    expect(text(html)).toContain("요점을 정리하는 중이에요.");
    expect(text(html)).toContain("프로젝트에 붙이지 않았어요.");
  });
});

describe("주인 언어가 en 이면 영어", () => {
  it("같은 함수·표가 영어로", () => {
    setLanguage("en");
    expect(todayEyebrow(NOW)).toBe("Wednesday, Dec 9");
    expect(dayLabel("2026-12-09T03:00:00Z")).toBe("Wed, Dec 9");
    expect(span("2026-12-09T04:00:00Z", "2026-12-09T05:05:00Z")).toBe("1 h 5 min");
    expect(SETTINGS_PARTS.map((p) => p.label)).toEqual(["Mics", "Hints", "Sounds · places", "Voices", "Transcript"]);
    expect(statusParts({ battery: 72, connectedAt: "2026-12-09T04:00:00Z", conversation: null, glasses: "disconnected", percent: null, translate: true } as unknown as LiveDevice, NOW)).toEqual([
      expect.stringMatching(/^Connected /),
      "Battery 72%",
      "Glasses↔phone disconnected",
      "Translation on",
    ]);
    const html = renderToStaticMarkup(<JustNowBody t={talk} cands={[]} act={act} projects={[]} attached={null} onAttach={noop} onOther={noop} onClose={noop} />);
    expect(text(html)).toContain("Talk that just ended");
    expect(text(html)).not.toMatch(/[가-힣]/);
  });
});
