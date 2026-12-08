// Claude Code 세션 → opencode 옮기기(scripts/cc-to-opencode.mjs): 기록 정리·압축 뒤부터·비밀값 가림·보내는 순서
import { describe, expect, it } from "vitest";
// @ts-expect-error — .mjs 스크립트(타입 없음)
import { SAFE_PERMISSIONS, handoffText, migrate, modelRef, readTurns } from "../../../scripts/cc-to-opencode.mjs";

const j = (o: unknown) => JSON.stringify(o);
const lines = [
  j({ type: "user", cwd: "/w/old", message: { content: "압축 전 말" } }),
  j({ type: "system", subtype: "compact_boundary" }),
  j({ type: "user", isCompactSummary: true, cwd: "/w/repo", message: { content: "요약: 앞에서 A 를 했다" } }),
  j({ type: "user", message: { content: "B 해 줘<system-reminder>숨은 글</system-reminder>" } }),
  j({ type: "user", isMeta: true, message: { content: "meta 줄" } }),
  j({ type: "assistant", isSidechain: true, message: { content: [{ type: "text", text: "서브 에이전트 말" }] } }),
  j({
    type: "assistant",
    message: {
      content: [
        { type: "thinking", thinking: "생각" },
        { type: "text", text: "B 를 하겠습니다" },
        { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls", description: "목록 보기" } },
      ],
    },
  }),
  j({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "a.txt\nb.txt" }] } }),
  j({ type: "api-request-blob", message: { content: [{ type: "text", text: "지난 요청 사본" }] } }),
  "{잘린 줄",
];

describe("cc-to-opencode", () => {
  it("마지막 압축 뒤의 대화 줄만, thinking·meta·사이드체인·끼운 글 없이", () => {
    const t = readTurns(lines);
    expect(t.cwd).toBe("/w/repo");
    expect(t.turns).toEqual([
      { who: "summary", text: "요약: 앞에서 A 를 했다" },
      { who: "user", text: "B 해 줘" },
      { who: "assistant", text: "B 를 하겠습니다" },
      { who: "tool", text: "[도구 Bash] 목록 보기 — ls" },
      { who: "result", text: "a.txt b.txt" },
    ]);
  });

  it("넘길 글: 비밀값 가림, 상한을 넘으면 오래된 칸부터 버림", () => {
    const fake = ["sk", "ant", "abcdefghijklmnop"].join("-"); // 비밀값 검사에 안 걸리게 나눠 씀(가짜)
    const text = handoffText({ cwd: "/w", turns: [{ who: "user", text: "옛 말 ".repeat(50) }, { who: "user", text: `키 ${fake} 넣음` }] }, "s1", 120);
    expect(text).toContain("오래된 1개 칸을 뺐다");
    expect(text).not.toContain("옛 말");
    expect(text).not.toContain(fake);
  });

  it("모델 이름 → provider·id", () => {
    expect(modelRef("openrouter/deepseek/deepseek-v4.1-flash")).toEqual({ providerID: "openrouter", id: "deepseek/deepseek-v4.1-flash" });
    expect(() => modelRef("deepseek")).toThrow();
  });

  it("보내는 순서: 세션 만들기 → 앞 대화(resume:false) → 명령", async () => {
    const { mkdtempSync, writeFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const file = `${mkdtempSync(`${tmpdir()}/cc2oc-`)}/s.jsonl`;
    writeFileSync(file, lines.join("\n"));
    const calls: { url: string; body: Record<string, unknown>; auth: string | undefined }[] = [];
    const fetchImpl = async (url: string, init: { body: string; headers: Record<string, string> }) => {
      calls.push({ url, body: JSON.parse(init.body), auth: init.headers.authorization });
      return new Response(url.endsWith("/api/session") ? j({ data: { id: "ses_x" } }) : "", { status: 200 });
    };
    const r = await migrate({ url: "http://h", password: "pw", model: "openrouter/m", sessionId: "abcdef12", file, command: "C 해 줘", permissions: SAFE_PERMISSIONS, fetchImpl });
    expect(r.ocId).toBe("ses_x");
    expect(calls.map((c) => c.url)).toEqual(["http://h/api/session", "http://h/api/session/ses_x/synthetic", "http://h/api/session/ses_x/prompt"]);
    expect(calls[0]!.body.location).toEqual({ directory: "/w/repo" });
    // 안전 모드: 맨 앞 「* 물음」 뒤에 읽기만 허용(opencode 는 뒤 규칙이 앞을 덮음)
    expect(calls[0]!.body.permissions).toEqual(SAFE_PERMISSIONS);
    expect(SAFE_PERMISSIONS[0]).toEqual({ action: "*", resource: "*", effect: "ask" });
    expect(calls[1]!.body.resume).toBe(false);
    expect(calls[2]!.body.text).toBe("C 해 줘");
    expect(calls[0]!.auth).toBe(`Basic ${Buffer.from("opencode:pw").toString("base64")}`);
  });
});
