// 터미널 복사 키(ttyd 판과 같은 수준) — 맥 ⌘C, 맥이 아니면 Ctrl+V 붙여넣기·Ctrl+Shift+C 복사, OSC 52, 접힌 줄 합치기.
import { describe, expect, it } from "vitest";
import { clipboardKey, isMacLike, joinWrapped, osc52Text, type KeyLike } from "./shell-clipboard.ts";

const k = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({ type: "keydown", key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });

describe("복사 키", () => {
  it("맥: ⌘C 는 고른 글이 있을 때만 복사, ⌘V·Ctrl+V·Ctrl+C 는 xterm 에", () => {
    expect(clipboardKey(k("c", { metaKey: true }), true, true)).toBe("copy");
    expect(clipboardKey(k("c", { metaKey: true }), true, false)).toBe("pass");
    expect(clipboardKey(k("v", { metaKey: true }), true, false)).toBe("pass");
    expect(clipboardKey(k("v", { ctrlKey: true }), true, false)).toBe("pass");
    expect(clipboardKey(k("c", { ctrlKey: true }), true, true)).toBe("pass");
  });

  it("맥이 아니면: Ctrl+V 는 브라우저 붙여넣기(ttyd 판), Ctrl+Shift+V 도. Ctrl+C 는 늘 ^C", () => {
    expect(clipboardKey(k("v", { ctrlKey: true }), false, false)).toBe("paste");
    expect(clipboardKey(k("V", { ctrlKey: true, shiftKey: true }), false, false)).toBe("paste");
    expect(clipboardKey(k("c", { ctrlKey: true }), false, true)).toBe("pass");
    expect(clipboardKey(k("C", { ctrlKey: true, shiftKey: true }), false, true)).toBe("copy");
    expect(clipboardKey(k("C", { ctrlKey: true, shiftKey: true }), false, false)).toBe("pass");
    expect(clipboardKey(k("v", { ctrlKey: true, altKey: true }), false, false)).toBe("pass");
  });

  it("keydown 만 본다(keyup·keypress 는 그대로)", () => {
    expect(clipboardKey({ ...k("v", { ctrlKey: true }), type: "keyup" }, false, false)).toBe("pass");
  });

  it("맥인지: platform·userAgent 글로", () => {
    expect(isMacLike("MacIntel")).toBe(true);
    expect(isMacLike("iPhone")).toBe(true);
    expect(isMacLike("Win32")).toBe(false);
    expect(isMacLike("Linux x86_64")).toBe(false);
  });
});

describe("OSC 52", () => {
  const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
  it("「c;BASE64」 → 글(한글 포함)", () => {
    expect(osc52Text(`c;${b64("복사할 글 abc")}`)).toBe("복사할 글 abc");
    expect(osc52Text(`;${b64("x")}`)).toBe("x");
  });
  it("읽기 요청(?)·빈 값·깨진 값은 넣지 않는다", () => {
    expect(osc52Text("c;?")).toBeNull();
    expect(osc52Text("c;")).toBeNull();
    expect(osc52Text("c;@@@")).toBeNull();
    expect(osc52Text(`c;${btoa("\xff\xfe")}`)).toBeNull();
  });
});

describe("폰 「글 고르기」 줄", () => {
  it("접힌 줄은 앞줄에 붙이고 끝의 빈 줄은 뺀다", () => {
    expect(
      joinWrapped([
        { text: "% ls", wrapped: false },
        { text: "aaaa", wrapped: false },
        { text: "bb", wrapped: true },
        { text: "", wrapped: false },
        { text: "", wrapped: false },
      ]),
    ).toEqual(["% ls", "aaaabb"]);
  });
});
