// 칸 ↔ 화면 메시지 검사·다시 적용(decisions O-24, 명세 6.5·6.7절). 합성 자료만.
import { describe, expect, it } from "vitest";
import { editMarker, parseFrameMessage, reapplyEdits } from "./html-edit-msg.ts";
import { EDIT_MAX, EDIT_TEXT_MAX } from "./files.ts";

const H = { type: "otto-edit", v: 1 } as const;
const SHA = "a".repeat(64);

describe("parseFrameMessage", () => {
  it("네 가지 꼴을 받고 모르는 칸은 버린다", () => {
    expect(parseFrameMessage({ ...H, kind: "ready", sha256: SHA, count: 3, hash: "#2" })).toEqual({ ...H, kind: "ready", sha256: SHA, count: 3, hash: "#2" });
    expect(parseFrameMessage({ ...H, kind: "edits", edits: [{ i: 0, old: "a", text: "b", x: 1 }], hash: "", flush: "f1", extra: true })).toEqual({
      ...H,
      kind: "edits",
      edits: [{ i: 0, old: "a", text: "b" }],
      hash: "",
      flush: "f1",
    });
    expect(parseFrameMessage({ ...H, kind: "save" })).toEqual({ ...H, kind: "save" });
    expect(parseFrameMessage({ ...H, kind: "nav", hash: "#5" })).toEqual({ ...H, kind: "nav", hash: "#5" });
  });

  it("틀린 꼴은 null", () => {
    for (const bad of [
      null,
      "x",
      [],
      { ...H, v: 2, kind: "save" },
      { type: "teo-edit", v: 1, kind: "save" },
      { ...H, kind: "revert" },
      { ...H, kind: "ready", sha256: "XYZ", count: 1, hash: "" },
      { ...H, kind: "ready", sha256: SHA, count: -1, hash: "" },
      { ...H, kind: "ready", sha256: SHA, count: 1.5, hash: "" },
      { ...H, kind: "nav", hash: "#".repeat(2001) },
      { ...H, kind: "nav" },
      { ...H, kind: "edits", edits: "x", hash: "" },
      { ...H, kind: "edits", edits: [{ i: "0", old: "a", text: "b" }], hash: "" },
      { ...H, kind: "edits", edits: [{ i: -1, old: "a", text: "b" }], hash: "" },
      { ...H, kind: "edits", edits: [{ i: 0, old: 1, text: "b" }], hash: "" },
      { ...H, kind: "edits", edits: [], hash: "", flush: 3 },
      { ...H, kind: "edits", edits: [], hash: "", flush: "x".repeat(101) },
    ])
      expect(parseFrameMessage(bad)).toBeNull();
  });

  it("상한: 200개, 글 하나 20,000자, 합계 400,000자, 번호 중복", () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ i, old: "a", text: "b" }));
    expect(parseFrameMessage({ ...H, kind: "edits", edits: many(EDIT_MAX), hash: "" })).not.toBeNull();
    expect(parseFrameMessage({ ...H, kind: "edits", edits: many(EDIT_MAX + 1), hash: "" })).toBeNull();
    const long = "가".repeat(EDIT_TEXT_MAX);
    expect(parseFrameMessage({ ...H, kind: "edits", edits: [{ i: 0, old: long, text: long }], hash: "" })).not.toBeNull();
    expect(parseFrameMessage({ ...H, kind: "edits", edits: [{ i: 0, old: long + "x", text: "" }], hash: "" })).toBeNull();
    expect(parseFrameMessage({ ...H, kind: "edits", edits: [{ i: 0, old: "", text: long + "x" }], hash: "" })).toBeNull();
    // 10개 × (20,000 + 20,000) = 400,000 은 되고, 하나 더하면 넘는다
    const big = Array.from({ length: 10 }, (_, i) => ({ i, old: long, text: long }));
    expect(parseFrameMessage({ ...H, kind: "edits", edits: big, hash: "" })).not.toBeNull();
    expect(parseFrameMessage({ ...H, kind: "edits", edits: [...big, { i: 10, old: "a", text: "" }], hash: "" })).toBeNull();
    expect(
      parseFrameMessage({
        ...H,
        kind: "edits",
        edits: [
          { i: 1, old: "a", text: "b" },
          { i: 1, old: "a", text: "c" },
        ],
        hash: "",
      }),
    ).toBeNull();
  });

  it("주석 표식 꼴", () => {
    expect(editMarker("n0nce", 7)).toBe("otto-edit:n0nce:7");
  });
});

describe("reapplyEdits", () => {
  it("같은 번호 같은 글이면 그대로, 아니면 가장 가까운 안 쓴 같은 글, 없으면 실패", () => {
    const pieces = [
      { i: 0, text: "머리" },
      { i: 1, text: "새 줄" },
      { i: 2, text: "본문" },
      { i: 3, text: "같음" },
      { i: 4, text: "같음" },
      { i: 5, text: "꼬리" },
    ];
    const r = reapplyEdits(
      [
        { i: 0, old: "머리", text: "머리!" },
        { i: 1, old: "본문", text: "본문!" },
        { i: 5, old: "같음", text: "같음1" },
        { i: 6, old: "같음", text: "같음2" },
        { i: 7, old: "같음", text: "같음3" },
        { i: 8, old: "사라짐", text: "x" },
      ],
      pieces,
    );
    expect(r.applied).toEqual([
      { i: 0, old: "머리", text: "머리!" },
      { i: 2, old: "본문", text: "본문!" },
      { i: 4, old: "같음", text: "같음1" },
      { i: 3, old: "같음", text: "같음2" },
    ]);
    expect(r.failed).toEqual([
      { i: 7, old: "같음", text: "같음3" },
      { i: 8, old: "사라짐", text: "x" },
    ]);
  });

  it("제자리 것이 먼저 자리를 잡는다", () => {
    const pieces = [
      { i: 0, text: "a" },
      { i: 1, text: "a" },
    ];
    const r = reapplyEdits(
      [
        { i: 2, old: "a", text: "x" },
        { i: 1, old: "a", text: "y" },
      ],
      pieces,
    );
    expect(r.applied).toEqual([
      { i: 0, old: "a", text: "x" },
      { i: 1, old: "a", text: "y" },
    ]);
    expect(r.failed).toEqual([]);
  });
});
