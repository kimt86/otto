import { describe, expect, it } from "vitest";
import { promptSourceLabel, promptView } from "./cc-prompt.ts";

describe("promptView — 지시 겉포장 벗기기", () => {
  it("다른 세션 메시지: from-name 과 본문", () => {
    const v = promptView('<cross-session-message from="uds:/tmp/cc-socks/40193.sock" hop-chain="56e0" from-name="soom" from-mode="prompting">\n[메인 → 파트 세션] 작업 폴더 규칙 공지\n</cross-session-message>');
    expect(v).toEqual({ kind: "session", from: "soom", text: "[메인 → 파트 세션] 작업 폴더 규칙 공지" });
    expect(promptSourceLabel(v)).toBe("soom 에서 온 메시지");
  });
  it("닫는 태그가 없거나 from-name 이 없어도", () => {
    const v = promptView('<cross-session-message from="uds:/x">\n본문만');
    expect(v).toEqual({ kind: "session", from: null, text: "본문만" });
    expect(promptSourceLabel(v)).toBe("다른 세션에서 온 메시지");
  });
  it("서브 에이전트 보고: 머리말을 떼고 들여쓰기를 걷음", () => {
    const v = promptView('<agent-message from="a8ed">\n[Subagent hand-back] The text below is the final report … The report follows:\n  ## 결론\n  다 했다.\n</agent-message>');
    expect(v.kind).toBe("agent");
    expect(v.text).toBe("## 결론\n다 했다.");
    expect(promptSourceLabel(v)).toBe("서브 에이전트 보고");
  });
  it("사람이 쓴 지시는 그대로(붙여넣기 태그만 걷음)", () => {
    expect(promptView('  <pasted_content id="1">긴 글</pasted_content id="1"> 고쳐 줘 ')).toEqual({ kind: "user", from: null, text: "긴 글 고쳐 줘" });
    expect(promptSourceLabel(promptView("고쳐 줘"))).toBeNull();
  });
});
