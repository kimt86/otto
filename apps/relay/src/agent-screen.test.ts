import { describe, expect, it } from "vitest";
import type { HerdrStatus } from "@otto/shared";
import { clipScreen, closeAgentPane, readAgentScreen, sendAgentKeys, sendAgentText, type AgentScreenHerdr } from "./agent-screen.ts";

/** 가짜 herdr(운영 herdr 는 건드리지 않는다) */
function fake(agent: string | null, status: HerdrStatus = "idle", paneCount = 1): AgentScreenHerdr & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    paneInfo: async (p) => (p === "gone" ? null : { agent, status, tabId: "w1:t2" }),
    readVisibleAnsi: async () => "\u001b[1mDo you trust the contents of this project?\u001b[0m\n> Yes",
    sendKeys: async (p, k) => void calls.push(`keys ${p} ${k.join(" ")}`),
    sendText: async (p, t) => void calls.push(`text ${p} ${JSON.stringify(t)}`),
    prompt: async (p, t) => void calls.push(`prompt ${p} ${t}`),
    tabPaneCount: async () => paneCount,
    closeTab: async (t) => void calls.push(`close-tab ${t}`),
    closePane: async (p) => void calls.push(`close-pane ${p}`),
  };
}

describe("다른 에이전트 칸(O-55)", () => {
  it("화면은 Claude 가 아닌 에이전트 칸만 읽는다", async () => {
    await expect(readAgentScreen(fake("agy", "blocked"), "w1:p2")).resolves.toMatchObject({ status: "blocked", screen: expect.stringContaining("trust") });
    await expect(readAgentScreen(fake("claude"), "w1:p2")).rejects.toThrow();
    await expect(readAgentScreen(fake(null), "w1:p2")).rejects.toThrow();
    await expect(readAgentScreen(fake("agy"), "gone")).rejects.toThrow();
  });

  it("키: 이름 키는 send_keys, 글자 키는 send_text 로 하나씩", async () => {
    const h = fake("agy");
    await sendAgentKeys(h, "p", ["down", "enter", "2", "y", "space"]);
    expect(h.calls).toEqual(["keys p down", "keys p enter", 'text p "2"', 'text p "y"', 'text p " "']);
    const c = fake("claude");
    await expect(sendAgentKeys(c, "p", ["enter"])).rejects.toThrow();
    expect(c.calls).toEqual([]);
  });

  it("글: agent.prompt, 질문 창(blocked)이면 보내지 않음, 거절되면 글자 + Enter", async () => {
    const h = fake("agy");
    await sendAgentText(h, "p", "hello");
    expect(h.calls).toEqual(["prompt p hello"]);
    await expect(sendAgentText(fake("agy", "blocked"), "p", "x")).rejects.toThrow();
    const r = fake("codex");
    r.prompt = async () => {
      throw new Error("not an active named agent");
    };
    await sendAgentText(r, "p", "hi");
    expect(r.calls).toEqual(['text p "hi"', "keys p enter"]);
  });

  it("닫기: 탭에 그 칸뿐이면 탭, 아니면 칸만. Claude 칸은 거절", async () => {
    const one = fake("agy", "idle", 1);
    await expect(closeAgentPane(one, "p")).resolves.toEqual({ tabClosed: true });
    expect(one.calls).toEqual(["close-tab w1:t2"]);
    const two = fake("agy", "idle", 2);
    await closeAgentPane(two, "p");
    expect(two.calls).toEqual(["close-pane p"]);
    await expect(closeAgentPane(fake("claude"), "p")).rejects.toThrow();
  });

  it("긴 화면은 앞 줄을 잘라 상한 안으로", () => {
    expect(clipScreen("abc", 10)).toBe("abc");
    expect(clipScreen("line1\nline2\nline3", 12)).toBe("line2\nline3");
    expect(clipScreen("line1\nline2\nline3", 9)).toBe("line3");
  });
});
