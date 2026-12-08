// 파일 탭 편집(11-12): 편집 단추 조건 · 줄바꿈 지키기 · 저장 안 한 글 기억 · 편집기 첫 화면 · 저장 요청 모양
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api.ts";
import { FileEditor } from "./docs-edit.tsx";
import { canEditFile, draftKey, editDrafts, eolOf, fromEditor, toEditor } from "./docs-model.ts";

const SHA = "a".repeat(64);
afterEach(() => {
  editDrafts.clear();
  vi.unstubAllGlobals();
});

describe("편집 단추 조건", () => {
  it("writable·sha256 이 있고 잘리지 않은 글만", () => {
    expect(canEditFile({ writable: true, sha256: SHA })).toBe(true);
    expect(canEditFile({ writable: true, sha256: SHA, truncated: true })).toBe(false);
    expect(canEditFile({ sha256: SHA })).toBe(false); // 옛 relay
    expect(canEditFile({ writable: true })).toBe(false);
  });
});

describe("줄바꿈", () => {
  it("모두 CRLF 인 파일은 CRLF 로 저장, LF·섞인 파일은 LF", () => {
    expect(eolOf("a\r\nb\r\n")).toBe("\r\n");
    expect(eolOf("a\nb\n")).toBe("\n");
    expect(eolOf("a\r\nb\n")).toBe("\n");
    expect(eolOf("한 줄")).toBe("\n");
    expect(toEditor("a\r\nb\r\n")).toBe("a\nb\n");
    expect(fromEditor("a\nb\nc\n", "a\r\nb\r\n")).toBe("a\r\nb\r\nc\r\n");
    expect(fromEditor("a\nb\n", "a\nb")).toBe("a\nb\n");
    // 편집 칸이 CRLF 를 그대로 줘도 두 번 바꾸지 않는다
    expect(fromEditor("a\r\nb", "x\r\ny")).toBe("a\r\nb");
  });
});

describe("편집기 첫 화면", () => {
  const render = () =>
    renderToStaticMarkup(<FileEditor host="mbp" sessionId="s1" path="src/a.ts" text={"const a = 1;\r\n"} sha256={SHA} onSaved={() => {}} onClose={() => {}} onError={() => {}} />);

  it("불러온 글(줄바꿈은 LF)·취소·저장(바뀐 것 없으면 막힘)", () => {
    const h = render();
    expect(h).toContain('aria-label="src/a.ts 편집"');
    expect(h).toMatch(/<textarea[^>]*>const a = 1;\n<\/textarea>/);
    expect(h).toContain("바뀐 것 없음");
    expect(h).toMatch(/<button[^>]*disabled=""[^>]*title="저장\(⌘S\)"/);
    expect(h).not.toContain("이어서 엽니다");
  });

  it("저장 안 한 글이 있으면 그 글로 이어서 연다", () => {
    editDrafts.set(draftKey("mbp", "s1", "src/a.ts"), { text: "const a = 2;\n", original: "const a = 1;\n", raw: "const a = 1;\r\n", base: SHA });
    const h = render();
    expect(h).toMatch(/<textarea[^>]*>const a = 2;\n<\/textarea>/);
    expect(h).toContain("저장하지 않은 글이 있어 이어서 엽니다");
    expect(h).toContain("고침, 저장 안 함");
    expect(h).not.toMatch(/<button[^>]*disabled=""[^>]*title="저장\(⌘S\)"/);
    // 다른 파일·세션의 글은 섞이지 않는다
    expect(editDrafts.get(draftKey("mbp", "s2", "src/a.ts"))).toBeUndefined();
  });
});

describe("저장 요청", () => {
  it("PUT …/docs/file 에 path·text·base(JSON), 답을 그대로", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ status: "conflict", sha256: "b".repeat(64) }), { status: 200, headers: { "content-type": "application/json" } });
      }),
    );
    const r = await api.ccDocWrite("mbp", "s 1", "src/한.ts", "x\n", SHA);
    expect(r).toEqual({ status: "conflict", sha256: "b".repeat(64) });
    expect(calls[0]!.url).toBe("/api/cc/sessions/mbp/s%201/docs/file");
    expect(calls[0]!.init.method).toBe("PUT");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ path: "src/한.ts", text: "x\n", base: SHA });
  });
});
