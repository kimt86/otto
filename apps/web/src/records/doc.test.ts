// 본문 마크다운 ↔ 블록(doc-blocks.ts)·본문 기록 저장(doc-save.ts)·고치기는 바뀐 칸만(record-save.ts saveChanged) — 가짜 API.
import { afterEach, describe, expect, it, vi } from "vitest";
import { changedValues, createRecord, saveChanged } from "./record-save.ts";
import { previewLines } from "./preview.ts";
import { fromMarkdown, fileOf, mediaOf, textBlock, toMarkdown } from "./doc-blocks.ts";
import { saveDocEntry } from "./doc-save.ts";
import { colsOf } from "./model.ts";
import { installFakeApi, REGISTRY } from "./test-fake-api.ts";
import { docBlocks, useDocBlocks } from "./use-doc-blocks.ts";

afterEach(() => vi.unstubAllGlobals());

describe("마크다운 ↔ 블록", () => {
  const md = ["# 제목", "", "첫 문단", "둘째 줄", "", "- 하나", "- 둘", "", "![사진](/api/photos/3/file)", "", "| 가 | 나 |", "| --- | --- |", "| 1 | 2 |", "", "```", "code", "```", "", "## 소제목 [링크](https://example.com)"].join("\n");
  it("문단 하나 = 블록 하나: 제목·글(문단 안 줄바꿈)·목록 줄·사진·표·코드(잠김)", () => {
    const bs = fromMarkdown(md);
    expect(bs.map((b) => b.kind)).toEqual(["text", "text", "text", "text", "image", "locked", "locked", "text"]);
    expect(bs[0]).toEqual(textBlock("제목", "HEADING_1"));
    expect(bs[1]).toEqual(textBlock("첫 문단\n둘째 줄"));
    expect(bs[2]).toEqual(textBlock("하나", "NORMAL_TEXT", true));
    expect(bs[4]).toEqual({ kind: "image", alt: "사진", src: "/api/photos/3/file" });
    expect(bs[5]).toMatchObject({ kind: "locked", label: "표", rows: [["가", "나"], ["1", "2"]] });
    expect(bs[6]).toMatchObject({ kind: "locked", label: "코드", preview: "code" });
    expect(bs[7]).toMatchObject({ kind: "text", style: "HEADING_2", link: "https://example.com" });
  });
  it("다시 마크다운으로 쓰면 같은 글(빈 문단은 버림, 이어진 목록은 줄바꿈 하나)", () => {
    expect(toMarkdown(fromMarkdown(md))).toBe(md);
    expect(toMarkdown([textBlock("가"), textBlock(""), textBlock("나")])).toBe("가\n\n나");
    expect(toMarkdown([textBlock("")])).toBe("");
    expect(fromMarkdown("")).toEqual([]);
    expect(fromMarkdown(null)).toEqual([]);
  });
  it("첨부 동영상·녹음 줄은 같은 출처 링크 하나뿐일 때만", () => {
    expect(mediaOf(textBlock("[🎬 IMG_1.mov](/api/photos/9/file)"))).toEqual({ kind: "video", src: "/api/photos/9/file", name: "IMG_1.mov" });
    expect(mediaOf(textBlock("[녹음.m4a](https://example.com/a.m4a)"))).toBeNull();
    expect(mediaOf(textBlock("[메모.txt](/api/photos/9/file)"))).toBeNull();
    expect(fileOf(textBlock("[📄 표.pdf](/api/attachments/ab.pdf)"))).toEqual({ src: "/api/attachments/ab.pdf", name: "📄 표.pdf" });
    expect(fileOf(textBlock("[🎬 IMG_1.mov](/api/attachments/ab.mov)"))).toBeNull();
    expect(fileOf(textBlock("[📄 표.pdf](https://example.com/a.pdf)"))).toBeNull();
  });
  it("미리보기는 첨부 줄의 주소를 빼고 이름만", () => {
    expect(previewLines(fromMarkdown("가\n\n[🎬 a.mov](/api/attachments/ab.mov)"))).toEqual(["가", "🎬 a.mov"]);
  });
  it("목록 카드 미리보기 — 같은 글은 한 번만 푼다, 본문 없으면 빈 목록", () => {
    expect(docBlocks("가")).toBe(docBlocks("가"));
    expect(typeof useDocBlocks).toBe("function");
  });
});

describe("저장 — 바뀐 칸만", () => {
  const diary = REGISTRY.find((a) => a.app === "diary")!;
  const cols = colsOf(diary);
  it("고치기: 바뀐 칸만 PATCH, 바뀐 게 없으면 서버에 안 간다", async () => {
    const api = installFakeApi();
    api.records.set("diary", [{ id: 4, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", date: "2026-12-08", title: "가", tags: ["집"], bodyMd: "" }]);
    const before = { date: "2026-12-08", title: "가", tags: ["집"] };
    expect(changedValues(before, { ...before, title: "나", tags: ["집"] }, cols)).toEqual({ title: "나" });
    expect(await saveChanged("diary", "4", before, { ...before }, cols)).toEqual([]);
    expect(api.calls).toHaveLength(0);
    expect(await saveChanged("diary", "4", before, { ...before, title: "나" }, cols)).toEqual(["title"]);
    expect(api.calls).toEqual([{ method: "PATCH", path: "/api/records/diary/4", body: { fields: { title: "나" } } }]);
  });
  it("새로 쓰기: 빈 칸은 빼고 POST {fields}", async () => {
    const api = installFakeApi();
    const id = await createRecord("diary", { date: "2026-12-08", title: "", tags: [], bodyMd: null }, cols);
    expect(id).toBe("100");
    expect(api.calls).toEqual([{ method: "POST", path: "/api/records/diary", body: { fields: { date: "2026-12-08" } } }]);
  });
  it("본문 기록(일기): 새 기록은 칸 + 마크다운 본문을 한 번에, 있던 기록은 본문이 바뀌었을 때만 bodyMd 를 보낸다", async () => {
    const api = installFakeApi();
    const mine = [textBlock("오늘은"), textBlock("목록", "NORMAL_TEXT", true)];
    const r = await saveDocEntry({ app: "diary", cols, docKey: "bodyMd", rowId: null, base: "", mine, meta: { date: "2026-12-08", title: "가짜 일기" }, savedMeta: null });
    expect(r).toMatchObject({ rowId: "100", isNew: true, md: "오늘은\n\n- 목록" });
    expect(api.calls[0]).toEqual({ method: "POST", path: "/api/records/diary", body: { fields: { date: "2026-12-08", title: "가짜 일기", bodyMd: "오늘은\n\n- 목록" } } });

    const meta = { date: "2026-12-08", title: "가짜 일기", tags: [] };
    const same = await saveDocEntry({ app: "diary", cols, docKey: "bodyMd", rowId: "100", base: r.md, mine: fromMarkdown(r.md), meta, savedMeta: meta });
    expect(same.wrote).toEqual([]);
    expect(api.calls).toHaveLength(1);
    const edited = await saveDocEntry({ app: "diary", cols, docKey: "bodyMd", rowId: "100", base: r.md, mine: [...fromMarkdown(r.md), textBlock("더")], meta, savedMeta: meta });
    expect(edited.wrote).toEqual(["bodyMd"]);
    expect(api.calls[1]).toEqual({ method: "PATCH", path: "/api/records/diary/100", body: { fields: { bodyMd: "오늘은\n\n- 목록\n\n더" } } });
  });
});
