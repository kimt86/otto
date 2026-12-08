// herdr 탭 이름을 세션 이름에 맞추기(tab-names.ts)
import { describe, expect, it } from "vitest";
import { tabLabel, TabNames } from "./tab-names.ts";

function fake(tabs: Record<string, { label: string; paneCount: number }>) {
  const calls: string[] = [];
  return {
    calls,
    io: {
      tabInfo: async (id: string) => {
        calls.push(`get ${id}`);
        const t = tabs[id];
        if (!t) throw new Error("tab not found");
        return { ...t };
      },
      renameTab: async (id: string, label: string) => {
        calls.push(`rename ${id} ${label}`);
        tabs[id]!.label = label;
      },
    },
  };
}

describe("herdr 탭 이름 맞추기", () => {
  it("탭 이름 글: 한 줄·60자", () => {
    expect(tabLabel("  acmeco\n  cartoon ")).toBe("acmeco cartoon");
    expect(tabLabel("가".repeat(80))).toHaveLength(60);
  });

  it("세션 이름과 다르면 바꾸고, 같은 이름은 herdr 에 다시 묻지 않는다. 세션 이름이 또 바뀌면 다시 바꾼다", async () => {
    const tabs = { "w1:t1": { label: "acmeco", paneCount: 1 } };
    const f = fake(tabs);
    const logs: string[] = [];
    const t = new TabNames(f.io, (m) => logs.push(m));
    expect(await t.sync("w1:t1", "acmeco-cartoon")).toBe(true);
    expect(tabs["w1:t1"].label).toBe("acmeco-cartoon");
    expect(logs).toEqual(["탭 이름 w1:t1: acmeco → acmeco-cartoon"]);
    expect(await t.sync("w1:t1", "acmeco-cartoon")).toBe(false);
    expect(f.calls).toEqual(["get w1:t1", "rename w1:t1 acmeco-cartoon"]);
    // 그 뒤 herdr 에서 손으로 바꾼 이름은 건드리지 않는다
    tabs["w1:t1"].label = "내가 바꿈";
    expect(await t.sync("w1:t1", "acmeco-cartoon")).toBe(false);
    expect(tabs["w1:t1"].label).toBe("내가 바꿈");
    expect(await t.sync("w1:t1", "acmeco-toon")).toBe(true);
    expect(tabs["w1:t1"].label).toBe("acmeco-toon");
  });

  it("이미 같은 이름·pane 이 여럿인 탭·이름이나 탭이 없으면 바꾸지 않는다", async () => {
    const tabs = { a: { label: "momo-app", paneCount: 1 }, b: { label: "1", paneCount: 2 } };
    const f = fake(tabs);
    const t = new TabNames(f.io);
    expect(await t.sync("a", "momo-app")).toBe(false);
    expect(await t.sync("b", "soom-sim")).toBe(false);
    expect(await t.sync(null, "x")).toBe(false);
    expect(await t.sync("a", "  ")).toBe(false);
    expect(f.calls).toEqual(["get a", "get b"]);
    expect(tabs.b.label).toBe("1");
  });

  it("실패는 기억하지 않아 다음에 다시 해 본다", async () => {
    const tabs: Record<string, { label: string; paneCount: number }> = {};
    const f = fake(tabs);
    const logs: string[] = [];
    const t = new TabNames(f.io, (m) => logs.push(m));
    expect(await t.sync("z", "이름")).toBe(false);
    expect(logs[0]).toContain("탭 이름 바꾸기 실패 z");
    tabs.z = { label: "1", paneCount: 1 };
    expect(await t.sync("z", "이름")).toBe(true);
  });
});
