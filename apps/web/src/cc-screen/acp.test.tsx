// ACP 세션(O-58 — Antigravity 등): 같은 세션 화면 부품이 agent 칸이 있는 세션을 다루는지 — 보내기·모델·모드 막힘, 머리 서비스 표지·모드,
// 모델·모드 시트, 생각 칸, 칸 바꿔 끼우기, 「늘 허락」, 서비스 표지.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Approval, CcAcpInfo, TranscriptItem } from "../api.ts";
import { acpAlwaysOption, isCcPermission } from "../approvals.tsx";
import { AcpModeChoices, AcpModelChoices, acpModeName } from "./acp-sheets.tsx";
import { modeBlock } from "./mode-sheet.tsx";
import { modelBlock } from "./model-sheet.tsx";
import { sendBlock } from "./send-rules.ts";
import { headSummary, SessionHeader } from "./session-header.tsx";
import { choiceLines, ses } from "./test-fixtures.ts";
import { toTurns } from "./turns.ts";
import { mergeReplace } from "./use-session.ts";
import { canSend } from "./list-model.ts";
import { sessionFace } from "../projects/sessions-page.tsx";
import { serviceMark, serviceShort } from "@otto/shared/agents";

const ACP: CcAcpInfo = {
  models: [
    { id: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" },
    { id: "gemini-4-flash", name: "Gemini 4 Flash" },
  ],
  modelId: "gemini-4-neon-high",
  modes: [
    { id: "default", name: "Default", description: "Ask first" },
    { id: "plan", name: "Plan" },
  ],
  modeId: "default",
  commands: [],
  running: true,
  turnStartedAt: null,
  activity: null,
  lastTurn: null,
  epoch: "e1",
  rev: 3,
};
const agy = (state: Parameters<typeof ses>[1] = "waiting_input", o: Parameters<typeof ses>[2] = {}) => ses("a1", state, { viaHerdr: false, pane: null, agent: "agy", acp: ACP, model: "Gemini 4 Neon (High)", ...o });

describe("ACP 세션 — 보내기·바꾸기 막힘", () => {
  it("herdr 밖이어도 ACP 세션이면 보내기·모델·모드가 된다(Claude 의 herdr 밖 세션은 그대로 보기 전용)", () => {
    expect(sendBlock(agy())).toBeNull();
    expect(modelBlock(agy())).toBeNull();
    expect(modeBlock(agy())).toBeNull();
    expect(canSend(agy())).toBe(true);
    expect(sendBlock(ses("a", "waiting_input", { viaHerdr: false }))).not.toBeNull();
    expect(modelBlock(agy("working"))).toContain("일하는 중");
    expect(sendBlock(agy("waiting_input", { hostConnected: false }))).toContain("relay");
  });
});

describe("ACP 세션 — 머리", () => {
  it("서비스 표지 「Google · Antigravity」와 그 에이전트의 모드 이름(auto 경고 없이)", () => {
    const parts = headSummary(agy(), null, { showHost: false, narrow: true });
    expect(parts.filter((p) => p.group === "model").map((p) => [p.key, p.text, !!p.warn])).toEqual([
      ["model", "Gemini 4 Neon (High)", false],
      ["mode", "Default", false],
    ]);
    const h = renderToStaticMarkup(<SessionHeader session={agy()} now={Date.parse("2026-10-21T02:00:00Z")} layout="narrow" back showHost={false} sendable onBack={() => {}} onInterrupt={() => {}} onMore={() => {}} onSettings={() => {}} />);
    expect(h).toContain('class="ccs-head__vendor svc-tag"');
    expect(h).toContain("Google · Antigravity");
    // Claude 세션 머리에는 서비스 표지가 없다(그대로)
    expect(renderToStaticMarkup(<SessionHeader session={ses("a1", "waiting_input")} now={0} layout="narrow" back showHost={false} sendable onBack={() => {}} onInterrupt={() => {}} onMore={() => {}} />)).not.toContain("ccs-head__vendor");
  });
});

describe("ACP 세션 — 모델·모드 시트", () => {
  it("그 에이전트가 알린 목록 그대로, 지금 줄은 막힘", () => {
    expect(choiceLines(renderToStaticMarkup(<AcpModelChoices s={agy()} onPick={() => {}} />))).toEqual([
      ["Gemini 4 Neon (High)", true, "지금"],
      ["Gemini 4 Flash", false, ""],
    ]);
    const modes = choiceLines(renderToStaticMarkup(<AcpModeChoices s={agy()} onPick={() => {}} />));
    expect(modes.map((m) => [m[0], m[1]])).toEqual([
      ["Default", true],
      ["Plan", false],
    ]);
    expect(acpModeName(agy())).toBe("Default");
  });
});

describe("ACP 세션 — 대화", () => {
  it("생각 칸은 답 차례 안의 thought 조각", () => {
    const items: TranscriptItem[] = [
      { kind: "user", id: "u1", at: "t", text: "hi", images: [] },
      { kind: "thought", id: "h1", at: "t", text: "thinking…" },
      { kind: "assistant", id: "a1", at: "t", text: "hi" },
    ];
    expect(toTurns(items)[0]!.reply.map((p) => p.kind)).toEqual(["thought", "text"]);
  });

  it("바뀐 칸은 그 자리에서 바꾸고 새 칸은 뒤에", () => {
    const a: TranscriptItem[] = [
      { kind: "user", id: "u1", at: "t", text: "hi", images: [] },
      { kind: "assistant", id: "a1", at: "t", text: "h" },
    ];
    const b: TranscriptItem[] = [
      { kind: "assistant", id: "a1", at: "t", text: "hi!" },
      { kind: "notice", id: "n1", at: "t", text: "stopped" },
    ];
    expect(mergeReplace(a, b).map((x) => [x.id, (x as { text: string }).text])).toEqual([
      ["u1", "hi"],
      ["a1", "hi!"],
      ["n1", "stopped"],
    ]);
  });
});

describe("ACP 승인 카드", () => {
  it("권한 카드로 읽히고, allow_always 선택지가 있으면 「늘 허락」", () => {
    const card = {
      id: "c1",
      source: "cc",
      action: "claude_code.acp_permission",
      payload: { host: "mbp", sessionId: "a1", options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }, { optionId: "always", name: "Always allow", kind: "allow_always" }] },
    } as unknown as Approval;
    expect(isCcPermission(card)).toBe(true);
    expect(acpAlwaysOption(card)).toMatchObject({ optionId: "always" });
    expect(acpAlwaysOption({ ...card, action: "claude_code.permission" } as Approval)).toBeNull();
  });
});

describe("서비스 표지", () => {
  it("Claude 세션도 「Claude」, ACP 세션은 그 에이전트 — 모든 세션 줄에", () => {
    expect(serviceShort(undefined)).toBe("Claude");
    expect(serviceShort("agy")).toBe("Antigravity");
    expect(serviceMark("agy")).toBe("Google · Antigravity");
    const row = (s: ReturnType<typeof ses>) => ({ key: "k", s, group: "idle" as const, dot: null, name: "n", listName: "n", sub: "", small: "", text: "", end: "", href: "#" });
    expect(sessionFace(row(ses("a1", "waiting_input")), 0).svc).toBe("Claude");
    expect(sessionFace(row(agy()), 0).svc).toBe("Antigravity");
  });
});
