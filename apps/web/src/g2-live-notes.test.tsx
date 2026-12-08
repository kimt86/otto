// 실시간 회의록·대화록 칸(2026-11-16): 모델(이벤트 반영·이름·복사 글)과 그리기
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LiveNotesPanel, notesMeta } from "./g2-live-notes.tsx";
import { applyEvent, notesMarkdown, notesName, type LiveDevice, type LiveModel, type LiveNotes } from "./g2-live.ts";

const notes = (o: Partial<LiveNotes> = {}): LiveNotes => ({
  conversationId: 7,
  kind: "meeting",
  title: "주간 회의 — 납품 일정",
  summary: "납품을 다음 주 화요일로 미루기로 했다.",
  topics: [{ title: "납품 일정", points: ["화요일로 미룸", "견적 320만 원 유지"] }],
  decisions: ["납품 다음 주 화요일"],
  todos: [{ who: "나", what: "거래처에 메일", due: "내일까지" }, { who: null, what: "검수 일정 잡기", due: null }],
  questions: ["검수는 누가 하나"],
  startedAt: "2026-11-16T05:05:00Z",
  at: "2026-11-16T05:32:00Z",
  lines: 42,
  ended: false,
  ...o,
});

describe("모델", () => {
  it("이름: 회의면 「회의록」, 대화면 「대화록」, 아직 없으면 「기록」", () => {
    expect([notesName("meeting"), notesName("talk"), notesName(null), notesName(undefined)]).toEqual(["회의록", "대화록", "기록", "기록"]);
  });
  it("notes 이벤트가 오면 기기 값에 반영하고, null 이면 지운다", () => {
    const d = { deviceId: "dev", captions: [], hints: [], waits: [], interim: null, interimKo: null, recap: null, situation: null, song: "" } as unknown as LiveDevice;
    const m0 = { device: d } as LiveModel;
    const m1 = applyEvent(m0, { t: "notes", deviceId: "dev", notes: notes() });
    expect(m1.device?.notes?.title).toBe("주간 회의 — 납품 일정");
    expect(applyEvent(m1, { t: "notes", deviceId: "dev", notes: null }).device?.notes).toBeNull();
  });
  it("phrases 이벤트(영어 답 표현)가 오면 기기 값에 반영하고, null 이면 지운다", () => {
    const d = { deviceId: "dev", captions: [], hints: [], waits: [], interim: null, interimKo: null, recap: null, situation: null, song: "" } as unknown as LiveDevice;
    const p = { conversationId: 1, segmentId: 2, question: "Can you deliver by Tuesday?", questionKo: "화요일까지 납품할 수 있나요?", phrases: [{ en: "Yes, we can ___ by ___.", ko: "네, ~ 까지 ~ 할 수 있습니다.", example: "" }], at: "2026-11-17T01:00:00.000Z" };
    const m1 = applyEvent({ device: d } as LiveModel, { t: "phrases", deviceId: "dev", phrases: p });
    expect(m1.device?.phrases?.phrases[0]?.en).toBe("Yes, we can ___ by ___.");
    expect(applyEvent(m1, { t: "phrases", deviceId: "dev", phrases: null }).device?.phrases).toBeNull();
  });
  it("복사 글(마크다운): 제목 · 요약 · 주제 · 정한 것 · 할 일 · 남은 물음", () => {
    expect(notesMarkdown(notes())).toBe(
      ["# 주간 회의 — 납품 일정", "", "납품을 다음 주 화요일로 미루기로 했다.", "", "## 납품 일정", "- 화요일로 미룸", "- 견적 320만 원 유지", "", "## 정한 것", "- 납품 다음 주 화요일", "", "## 할 일", "- 나: 거래처에 메일 (내일까지)", "- 검수 일정 잡기", "", "## 남은 물음", "- 검수는 누가 하나"].join("\n"),
    );
    expect(notesMarkdown(notes({ kind: "talk", title: "", summary: "", topics: [], decisions: [], todos: [], questions: [] }))).toBe("# 대화록");
  });
});

describe("기록 칸", () => {
  it("아직 없으면 언제 쓰이기 시작하는지 안내", () => {
    const h = renderToStaticMarkup(<LiveNotesPanel notes={null} />);
    expect(h).toContain("아직 쓴 기록이 없습니다.");
    expect(h).toContain("네 문장쯤");
    expect(h).toContain("30초쯤 간격으로");
    const off = renderToStaticMarkup(<LiveNotesPanel notes={null} off />);
    expect(off).toContain("회의록 쓰기가 꺼져 있습니다.");
    expect(off).not.toContain("아직 쓴 기록이 없습니다.");
  });
  it("회의록: 종류 딱지 · 제목 · 시작/고친 때/문장 수 · 쓰는 중 · 요약 · 주제 · 정한 것 · 할 일(맡은 사람·기한) · 남은 물음 · 복사", () => {
    const h = renderToStaticMarkup(<LiveNotesPanel notes={notes()} />);
    expect(h).toContain('glv-notes__kind glv-notes__kind--meeting">회의록<');
    expect(h).toContain("<h2>주간 회의 — 납품 일정</h2>");
    expect(notesMeta(notes())).toBe("14:05 시작, 14:32 고침, 문장 42개");
    expect(h).toContain("쓰는 중");
    expect(h).toContain("납품을 다음 주 화요일로 미루기로 했다.");
    expect([...h.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1])).toEqual(["납품 일정", "정한 것", "할 일", "남은 물음"]);
    expect(h).toContain('<b class="glv-notes__who">나</b>거래처에 메일<span class="glv-notes__due">내일까지</span>');
    expect(h).toContain("<li>검수 일정 잡기</li>");
    expect(h).toContain("복사");
  });
  it("대화록·끝남·내용 없음", () => {
    const h = renderToStaticMarkup(<LiveNotesPanel notes={notes({ kind: "talk", ended: true, topics: [], decisions: [], todos: [], questions: [] })} />);
    expect(h).toContain('glv-notes__kind--talk">대화록<');
    expect(h).toContain("끝남");
    expect(h).not.toContain("쓰는 중");
    expect(h).toContain("아직 적을 만한 내용이 없습니다.");
  });
});
