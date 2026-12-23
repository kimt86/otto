import { describe, expect, it } from "vitest";
import { cleanFace, inText, nearText, readPage, withoutName } from "./say-page.ts";

const REPORT = `전문을 읽을게요.

\`가게\` 세션이 첫 화면 사진을 고쳐 배포했어요. 새로고침하면 바뀌어요.

- **사진:** 48장을 줄였어요. 3.8초에서 1.1초로 빨라졌어요.
- **순서:** 새 메뉴 사진이 맨 앞에 와요.

할 일은 첫 화면을 여는 거예요.`;

describe("readPage", () => {
  it("군말을 건너뛰고 첫 문장 · 나머지 · 칸 · 끝 문단으로 가른다(1.1초에서 끊지 않는다)", () => {
    const p = readPage(REPORT);
    expect(p.title).toBe("`가게` 세션이 첫 화면 사진을 고쳐 배포했어요.");
    expect(p.rest).toBe("새로고침하면 바뀌어요.");
    expect(p.tiles).toEqual([
      { label: "사진", body: "48장을 줄였어요. 3.8초에서 1.1초로 빨라졌어요." },
      { label: "순서", body: "새 메뉴 사진이 맨 앞에 와요." },
    ]);
    expect(p.tail).toBe("할 일은 첫 화면을 여는 거예요.");
  });
  it("굵은 제목 + 목록은 한 칸, 표·코드는 넓은 칸, 이름 붙은 문단은 한 칸, 「하실 일」은 끝 문단", () => {
    const p = readPage("배포했어요.\n\n**쓰는 곳**\n- 하나\n- 둘\n\n**다른 곳:** 계획 화면이에요.\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n**하실 일:** 열어 보세요.");
    expect(p.tiles.map((t) => [t.label, !!t.wide])).toEqual([["쓰는 곳", false], ["다른 곳", false], ["", true]]);
    expect(p.tiles[0]!.body).toBe("- 하나\n- 둘");
    expect([p.tailLabel, p.tail]).toEqual(["하실 일", "열어 보세요."]);
  });
  it("제안 묶음과 끝의 주소는 따로 뺀다. 앞글 있는 이름 없는 목록은 앞글과 한 칸", () => {
    const p = readPage("오늘은 비었어요.\n\n답할 것이에요.\n- 가\n- 나\n\n넣어 둘까요?\n\n## 제안\n- 규정 확인하기\n- 만기 확인하기");
    expect(p.suggest).toEqual(["규정 확인하기", "만기 확인하기"]);
    expect(p.tail).toBe("넣어 둘까요?");
    expect(p.tiles).toEqual([{ label: "", body: "답할 것이에요.\n\n- 가\n- 나" }]);
    expect(readPage("글이에요.\n\nhttps://example.org/a").link).toBe("https://example.org/a");
  });
  it("묶음 이름은 첫 칸에 달리고, 괄호 안의 점에서는 끊지 않는다", () => {
    const p = readPage("「나. 돌과 한 줄」을 적용했어요. 끝이에요.\n\n**적용된 것**\n- **탭:** 이어진 판\n- **글꼴:** 하나");
    expect(p.title).toBe("「나. 돌과 한 줄」을 적용했어요.");
    expect(p.tiles).toEqual([{ label: "탭", body: "이어진 판", group: "적용된 것" }, { label: "글꼴", body: "하나" }]);
  });
  it("짧은 말 · 군말뿐인 말 · 빈 글은 그대로", () => {
    expect(readPage("받았어요.").title).toBe("받았어요.");
    expect(readPage("확인할게요.").title).toBe("확인할게요.");
    expect(readPage("").title).toBe("");
  });
  it("글을 잃지 않는다: 원문의 모든 낱말이 어느 자리에든 있다", () => {
    const src = "첫 줄이에요. 둘째예요.\n\n중간 글 하나.\n\n중간 글 둘.\n\n1. **가** — 하나\n2. 나\n   - 속\n\n**이름**\n\n```\ncode\n```\n\n끝이에요.";
    const p = readPage(src);
    const all = [p.title, p.rest, ...p.tiles.flatMap((t) => [t.label, t.body]), p.tail].join(" ");
    for (const w of ["첫", "둘째예요", "중간 글 하나", "중간 글 둘", "하나", "나", "속", "이름", "code", "끝이에요"]) expect(all).toContain(w);
  });
});

it("withoutName: 세션 이름과 조사만 뗀다", () => {
  expect(withoutName("`가게` 세션이 사진을 고쳤어요.", "가게")).toBe("사진을 고쳤어요.");
  expect(withoutName("`otto-worker-1`이 보내 주신 화면을 봤어요.", "otto-worker-1")).toBe("보내 주신 화면을 봤어요.");
  expect(withoutName("가게에 불이 켜졌어요.", "가게")).toBe("가게에 불이 켜졌어요.");
});

describe("cleanFace", () => {
  const p = readPage(REPORT);
  it("원문에 있는 숫자만 남는다", () => {
    expect(inText("48장", REPORT)).toBe(true);
    expect(inText("8장", REPORT)).toBe(false);
    expect(inText("1초", REPORT)).toBe(false);
    expect(cleanFace({ pair: [{ i: 0, from: "3.8초", to: "1.1초" }], big: [{ i: 1, text: "9장" }] }, p, REPORT)).toEqual({ pair: [{ i: 0, from: "3.8초", to: "1.1초" }] });
    expect(cleanFace({ pair: [{ i: 0, from: "3.8초", to: "0.9초" }], big: [{ i: 0, text: "48장" }, { i: 7, text: "48장" }] }, p, REPORT)).toEqual({ big: [{ i: 0, text: "48장" }] });
    expect(cleanFace({ big: [{ i: 1, text: "맨 앞" }] }, p, REPORT)).toBeNull();
    expect(cleanFace("x", p, REPORT)).toBeNull();
  });
  it("선택지: 이름은 원문 그대로, 풀어 쓴 값은 숫자가 맞고 반은 겹쳐야 한다. 추천은 원문에 추천이 있을 때만", () => {
    const src = "사진 둘 곳을 정해 주세요. 가게 컴퓨터는 돈이 들지 않아요. 바깥 저장소는 한 달에 약 2,000원이에요.";
    const ask = (best: string) => ({ asks: [{ q: "사진 둘 곳", best, options: [{ label: "가게 컴퓨터", facts: [["값", "돈이 들지 않음"]] }, { label: "바깥 저장소", facts: [["값", "한 달 약 2,000원"], ["값", "한 달 3,000원"], ["속도", "아주 빠름"]] }, { label: "우주", facts: [] }] }] });
    expect(cleanFace(ask("바깥 저장소"), readPage(src), src)).toEqual({ asks: [{ q: "사진 둘 곳", options: [{ label: "가게 컴퓨터", facts: [["값", "돈이 들지 않음"]] }, { label: "바깥 저장소", facts: [["값", "한 달 약 2,000원"]] }] }] });
    expect(cleanFace(ask("바깥 저장소"), readPage(src), `${src} 추천은 바깥 저장소예요.`)?.asks?.[0]?.best).toBe("바깥 저장소");
    expect(nearText("한 달 200원", src)).toBe(false);
  });
  it("시각: 둘 이상, 원문에 있는 시각과 이름만", () => {
    const src = "오늘은 15:00 치과, 19:30 달리기 모임이 있어요.";
    expect(cleanFace({ day: [{ at: "19:30", name: "달리기 모임" }, { at: "15:00", end: "16:00", name: "치과" }, { at: "12:00", name: "점심" }] }, readPage(src), src)).toEqual({ day: [{ at: "15:00", name: "치과" }, { at: "19:30", name: "달리기 모임" }] });
  });
});
