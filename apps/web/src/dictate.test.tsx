// 받아쓰기(2026-11-27): 입력창에 넣는 자리 계산 · 단추
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { applySaid, placeText, replaceAt, startSpot } from "./dictate.ts";

vi.mock("./phone-mic.ts", async (orig) => ({ ...(await orig<typeof import("./phone-mic.ts")>()), micSupported: () => true }));

describe("넣는 자리", () => {
  it("앞 글자와 붙지 않게 한 칸 띄우고, 받아쓴 글 앞 빈칸은 지운다", () => {
    expect(placeText("", " 안녕")).toBe("안녕");
    expect(placeText("메모:", "안녕")).toBe(" 안녕");
    expect(placeText("메모 ", " 안녕")).toBe("안녕");
    expect(placeText("첫 줄\n", "안녕")).toBe("안녕");
    expect(placeText("메모", "  ")).toBe("");
  });

  it("커서가 있으면 그 자리(고른 글은 지움), 없으면 글 끝", () => {
    expect(startSpot("가나다라", true, 2, 2)).toEqual({ value: "가나다라", spot: { at: 2, before: "가나", put: "", skip: 0, len: 0 } });
    expect(startSpot("가나다라", true, 1, 3).value).toBe("가라");
    expect(startSpot("가나다라", false, 1, 3)).toEqual({ value: "가나다라", spot: { at: 4, before: "가나다라", put: "", skip: 0, len: 0 } });
  });

  it("받는 동안 그 자리만 새 글로 바꾼다(뒤 글은 그대로)", () => {
    let { value, spot } = startSpot("앞 뒤", true, 2, 2);
    ({ value, spot } = applySaid(value, spot, "안녕하"));
    expect(value).toBe("앞 안녕하뒤");
    ({ value, spot } = applySaid(value, spot, "안녕하세요 모모"));
    expect(value).toBe("앞 안녕하세요 모모뒤");
    ({ value, spot } = applySaid(value, spot, "안녕하세요 모모야"));
    expect(value).toBe("앞 안녕하세요 모모야뒤");
    expect(spot.at).toBe(2);
  });

  it("그사이 손으로 고치면 넣은 데까지는 두고 나머지만 글 끝에 잇는다", () => {
    let { value, spot } = startSpot("", false, null, null);
    ({ value, spot } = applySaid(value, spot, "오늘 회의"));
    expect(value).toBe("오늘 회의");
    value = "오늘 오후 회의"; // 사람이 고침
    ({ value, spot } = applySaid(value, spot, "오늘 회의 정리해 줘"));
    expect(value).toBe("오늘 오후 회의 정리해 줘");
    ({ value, spot } = applySaid(value, spot, "오늘 회의 정리해 줘."));
    expect(value).toBe("오늘 오후 회의 정리해 줘.");
  });

  it("replaceAt: 자리가 그대로가 아니면 null", () => {
    expect(replaceAt("abcd", 1, "bc", "X")).toBe("aXd");
    expect(replaceAt("abcd", 1, "cc", "X")).toBeNull();
  });
});

describe("마이크 단추", () => {
  it("꺼져 있을 때 「말로 입력」, Dictate 는 입력창 뒤에 작은 단추를 얹는다", async () => {
    const { Dictate, DictateButton } = await import("./dictate-button.tsx");
    const b = renderToStaticMarkup(<DictateButton target={() => null} />);
    expect(b).toContain('aria-label="말로 입력"');
    expect(b).toContain('aria-pressed="false"');
    const w = renderToStaticMarkup(
      <Dictate>
        <textarea aria-label="글" />
      </Dictate>,
    );
    expect(w).toMatch(/^<div class="dict-wrap"><textarea aria-label="글"><\/textarea><button type="button" class="ui-btn ui-btn--ghost ui-btn--sm ui-btn--icon dict-btn dict-wrap__btn"/);
  });
});
