// 「두뇌」 줄(O-51 ①) 시험 — DOM 없이: 값 글, 칸 검사, 보낼 고름, 펼친 자리 서버 렌더(열쇠 값 자리 없음).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { BrainStatus } from "../api.ts";
import { BrainPanel } from "./brain-panel.tsx";
import { brainDraftError, brainSelectionOf, brainWord } from "./me-model.ts";

const STATUS: BrainStatus = {
  providers: [
    { id: "claude-sdk", label: "Claude Agent SDK(지금 길)", supports: { ask: true, json: true, tools: "", streaming: "" } },
    { id: "openai-compatible", label: "OpenAI 호환 API", supports: { ask: true, json: true, tools: "", streaming: "" } },
    { id: "cli", label: "설치된 CLI 에이전트", supports: { ask: true, json: true, tools: "", streaming: "" } },
  ],
  roles: [
    { id: "chat", label: "비서 대화(도구 씀)" },
    { id: "light", label: "한 번 묻기" },
  ],
  presets: {
    "openai-compatible": [
      { id: "xai", label: "xAI Grok", baseUrl: "https://api.x.ai/v1", keyName: "otto-xai-api-key", modelExample: "grok-4", keySet: true },
      { id: "custom", label: "직접 주소", baseUrl: "", keyName: "otto-llm-api-key", modelExample: "", keySet: false },
    ],
    cli: [
      { id: "claude", label: "Claude Code(claude -p)", bin: "claude", installed: true, tools: "mcp", note: "도구는 OTTO MCP 읽기 도구만." },
      { id: "opencode", label: "opencode(opencode run)", bin: "opencode", installed: false, tools: "none", note: "도구 없음." },
    ],
  },
  selection: { chat: { provider: "claude-sdk" }, light: { provider: "openai-compatible", preset: "xai", model: "grok-test" } },
  keys: { xai: true, custom: false },
  notes: ["영상 「화면 보기」 글은 claude-sdk 로만 돈다."],
};

describe("두뇌 줄", () => {
  it("값 글: 같으면 하나, 다르면 역할마다", () => {
    expect(brainWord(undefined)).toEqual({ word: "", tone: "dim" });
    expect(brainWord(null)).toEqual({ word: "없음", tone: "dim" });
    expect(brainWord({ ...STATUS, selection: { chat: { provider: "claude-sdk" }, light: { provider: "claude-sdk" } } })).toEqual({ word: "Claude", tone: "ink" });
    expect(brainWord(STATUS)).toEqual({ word: "대화 Claude · 묻기 xAI Grok", tone: "ink" });
    expect(brainWord({ ...STATUS, selection: { chat: { provider: "cli", preset: "claude" }, light: { provider: "cli", preset: "claude" } } }).word).toBe("Claude Code");
  });

  it("칸 검사·보낼 고름: 쓰지 않는 칸은 빼고 명령은 빈칸으로 나눈다", () => {
    const base = { provider: "openai-compatible" as const, preset: "xai", model: "", baseUrl: "https://x", command: "" };
    expect(brainDraftError(base)).toBe("모델 이름을 적으세요");
    expect(brainDraftError({ ...base, model: "grok-test" })).toBeNull();
    expect(brainSelectionOf({ ...base, model: " grok-test " })).toEqual({ provider: "openai-compatible", preset: "xai", model: "grok-test" });
    expect(brainDraftError({ ...base, preset: "custom", model: "m", baseUrl: " " })).toBe("주소를 적으세요");
    expect(brainSelectionOf({ provider: "cli", preset: "custom", model: "", baseUrl: "", command: " my-agent  --quiet " })).toEqual({ provider: "cli", preset: "custom", command: ["my-agent", "--quiet"] });
    expect(brainDraftError({ provider: "cli", preset: "", model: "", baseUrl: "", command: "" })).toBe("CLI 를 고르세요");
    expect(brainSelectionOf({ provider: "claude-sdk", preset: "xai", model: "x", baseUrl: "", command: "" })).toEqual({ provider: "claude-sdk" });
  });

  it("펼친 자리: 역할 둘·고른 제공자·열쇠 있음 낱말이 보이고 열쇠 칸은 비밀번호 칸", () => {
    const html = renderToStaticMarkup(<BrainPanel status={STATUS} reload={() => {}} onError={() => {}} />);
    expect(html).toContain("비서 대화(도구 씀)");
    expect(html).toContain("한 번 묻기");
    expect(html).toContain("열쇠 — 넣어 둠");
    expect(html).toContain('type="password"');
    expect(html).toContain("grok-test");
    expect(html).toContain("claude-sdk 로만");
  });
});
