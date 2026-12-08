import { measureTextWrap } from "@evenrealities/pretext";
import { describe, expect, it } from "vitest";
import { connHealthy, connText, fitLines, joinCaptions, wordWrapLines, type Conn } from "./hud.ts";

const ok: Conn = { link: "ready", micOn: true, rttMs: 85, pongAgeMs: 3000, bufferedMs: 0, audioAgeMs: 200, newer: false };

describe("연결 상태·줄 맞추기", () => {
  it("연결 상태(짧게): 좋음 ●, 느림·답 없음·끊김·연결 중·글라스 소리 없음, 멈춤은 뺌", () => {
    expect(connText(ok)).toBe("●");
    expect(connText({ ...ok, rttMs: null })).toBe("●");
    expect(connText({ ...ok, rttMs: 1240 })).toBe("◐ 느림");
    expect(connText({ ...ok, pongAgeMs: 31_000 })).toBe("◐ 답 없음");
    expect(connText({ ...ok, link: "down", bufferedMs: 12_400 })).toBe("○ 끊김");
    expect(connText({ ...ok, link: "connecting" })).toBe("○ 연결 중");
    // 마이크 꺼짐은 가운데 안내로 보이니 연결 토막엔 없다
    expect(connText({ ...ok, micOn: false })).toBe("●");
    expect(connText({ ...ok, audioAgeMs: 8000 })).toBe("◐ 소리 없음");
    expect(connText({ ...ok, audioAgeMs: 8000, newer: true })).toBe("◐ 소리 없음 새 버전");
  });

  it("좋은 연결(●)만 건강 — 빈 화면은 그 밖일 때 연결 상태를 띄운다", () => {
    expect(connHealthy(connText(ok))).toBe(true);
    expect(connHealthy(connText({ ...ok, rttMs: null }))).toBe(true);
    expect(connHealthy(connText({ ...ok, rttMs: 1240 }))).toBe(false);
    expect(connHealthy(connText({ ...ok, link: "down" }))).toBe(false);
    expect(connHealthy(connText({ ...ok, audioAgeMs: 8000 }))).toBe(false);
  });

  it("줄 세기: 띄어쓰기에서만 끊는다고 쳐도 정한 줄 수를 넘지 않게(순간적으로 한 줄 늘던 것)", () => {
    // 긴 어절이 많으면 띄어쓰기 단위로 끊을 때 줄이 더 많아진다
    const t = "국제해사기구사무총장선거에서 대한민국후보가 압도적인표차로 당선되었다는 소식이 전해졌습니다 해양수산부관계자들은";
    const w = 300;
    expect(wordWrapLines(t, w)).toBeGreaterThanOrEqual(measureTextWrap(t, w).lineCount);
    const fit = fitLines(t, 2, w);
    expect(wordWrapLines(fit, w)).toBeLessThanOrEqual(2);
    expect(measureTextWrap(fit, w).lineCount).toBeLessThanOrEqual(2);
  });

  it("자막은 줄 수에 맞게 앞을 잘라 최신 글이 보이게", () => {
    const t = "오늘 회의는 세 시에 시작합니다 그리고 디자인 리뷰도 있어요 끝나고 나서 저녁 먹으러 갈까요 아니면 내일로 미룰까요";
    expect(fitLines("짧은 말", 2, 568)).toBe("짧은 말");
    const one = fitLines(t, 1, 568);
    expect(measureTextWrap(one, 568).lineCount).toBe(1);
    expect(one.startsWith("…")).toBe(true);
    expect(t.endsWith(one.slice(1))).toBe(true);
    expect(measureTextWrap(fitLines(t, 2, 568), 568).lineCount).toBeLessThanOrEqual(2);
  });
});

describe("자막 이어 붙이기(0.2.8 — 0.1.26 되살림)", () => {
  it("같은 사람은 띄어 쓰고, 사람이 바뀌거나 연결이 새로 열리면 줄을 바꾼다", () => {
    expect(
      joinCaptions([
        { text: "어디 가요?", speaker: "1", stream: 1 },
        { text: "지금요?", speaker: "1", stream: 1 },
        { text: "회사요.", speaker: "2", stream: 1 },
        { text: "네.", speaker: "1", stream: 2 },
        { text: "" },
        { text: "맥북 받아쓰기" },
        { text: "이어서" },
      ]),
    ).toBe("어디 가요? 지금요?\n회사요.\n네. 맥북 받아쓰기 이어서");
  });

  it("줄바꿈도 한 줄로 세어 자막 칸 줄 수에 맞춘다", () => {
    const t = fitLines("첫째 사람 말\n둘째 사람 말\n셋째 사람 말", 2, 400);
    expect(t.split("\n")).toHaveLength(2);
    expect(t.endsWith("셋째 사람 말")).toBe(true);
  });
});
