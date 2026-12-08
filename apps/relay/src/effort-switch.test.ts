// 코드 세션 effort 바꾸기(2026-11-12): 가짜 pane 으로 차례 확인 — 슬라이더 모양은 shared fixtures/cc-effort(2.1.322 실측)와 같게
import { EFFORT_LEVELS, type EffortLevel } from "@otto/shared";
import { describe, expect, it } from "vitest";
import { switchEffort } from "./effort-switch.ts";
import type { ModelPane } from "./model-switch.ts";

const T = { waitMs: 200, pollMs: 5 };
const COL: Record<EffortLevel, number> = { low: 30, medium: 39, high: 49, xhigh: 59, max: 69 };

/** Claude Code 흉내: /effort → 슬라이더, left/right/s/enter/esc */
function fakePane(o: { current: EffortLevel; noSlider?: boolean; stuck?: boolean; noHint?: boolean; lagOnce?: boolean; lateMs?: number }) {
  let openAt = 0;
  let lag = !!o.lagOnce;
  let mode: "idle" | "slider" | "done" = "idle";
  let i = EFFORT_LEVELS.indexOf(o.current);
  const keys: string[] = [];
  const prompts: string[] = [];
  const slider = () => {
    const bar = Array.from({ length: 42 }, (_, k) => (29 + k === COL[EFFORT_LEVELS[i]!] ? "▲" : "─")).join("");
    return [
      "❯ /effort",
      `  ⎿  Set effort level to ${o.current} (this session only): 앞서 바꾼 결과`,
      "   Effort",
      "",
      "                             Faster                             Smarter",
      `                             ${bar}      Ultracode  off`,
      "                             low     medium     high     xhigh      max      Tab to toggle",
      "",
      `   ←/→ to adjust · Enter to confirm${o.noHint ? "" : " · s for this session only"} · Esc to cancel`,
    ].join("\n");
  };
  const io: ModelPane = {
    async prompt(_p, text) {
      prompts.push(text);
      if (text === "/effort" && !o.noSlider) {
        mode = "slider";
        openAt = Date.now() + (o.lateMs ?? 0);
      }
    },
    async sendKeys(_p, ks) {
      for (const k of ks) {
        keys.push(k);
        if (mode === "slider" && !o.stuck && k === "right") i = Math.min(EFFORT_LEVELS.length - 1, i + 1);
        else if (mode === "slider" && !o.stuck && k === "left") i = Math.max(0, i - 1);
        else if (mode === "slider" && k === "s") mode = "done";
        else if (k === "esc") mode = "idle";
      }
    },
    async readVisible() {
      if (mode === "slider") return Date.now() >= openAt ? slider() : "❯ /effort";
      if (mode === "done" && lag) {
        lag = false;
        return `❯ /effort\n  ⎿  Set effort level to ${o.current} (this session only): 앞 결과\n\n❯ `;
      }
      if (mode === "done") return `❯ /effort\n  ⎿  Set effort level to ${o.current} (this session only): 앞\n\n❯ /effort\n  ⎿  Set effort level to ${EFFORT_LEVELS[i]} (this session only): 설명\n\n❯ `;
      return "❯ ";
    },
  };
  return { io, keys, prompts };
}

describe("effort 바꾸기 차례(그 세션만)", () => {
  it("medium → xhigh: /effort, 오른쪽 두 번, s — Enter 는 쓰지 않는다", async () => {
    const f = fakePane({ current: "medium" });
    expect(await switchEffort(f.io, "p1", "xhigh", T)).toEqual({ ok: true, level: "xhigh", changed: true });
    expect(f.prompts).toEqual(["/effort"]);
    expect(f.keys).toEqual(["right", "right", "s"]);
  });
  it("max → low 는 왼쪽 네 번", async () => {
    const f = fakePane({ current: "max" });
    expect(await switchEffort(f.io, "p1", "low", T)).toMatchObject({ ok: true, level: "low" });
    expect(f.keys).toEqual(["left", "left", "left", "left", "s"]);
  });
  it("이미 그 단계면 s 만(changed false)", async () => {
    const f = fakePane({ current: "high" });
    expect(await switchEffort(f.io, "p1", "high", T)).toEqual({ ok: true, level: "high", changed: false });
    expect(f.keys).toEqual(["s"]);
  });
  it("s 직후 앞 결과만 보이는 한 번은 이번 결과로 읽지 않는다", async () => {
    const f = fakePane({ current: "medium", lagOnce: true });
    expect(await switchEffort(f.io, "p1", "high", T)).toMatchObject({ ok: true, level: "high" });
  });
  it("슬라이더가 waitMs 넘어 늦게 떠도 openMs 안이면 기다려 고른다(11-18 some-photo: 다시 띄운 직후 5초 넘게 걸림)", async () => {
    const f = fakePane({ current: "medium", lateMs: 120 });
    expect(await switchEffort(f.io, "p1", "high", { waitMs: 30, pollMs: 5, openMs: 1000 })).toMatchObject({ ok: true, level: "high" });
    expect(f.keys).toEqual(["right", "s"]);
  });
  it("슬라이더가 안 뜨면 Esc 를 보내지 않는다", async () => {
    const f = fakePane({ current: "medium", noSlider: true });
    expect(await switchEffort(f.io, "p1", "high", T)).toMatchObject({ ok: false });
    expect(f.keys).toEqual([]);
  });
  it("「이 세션만」 안내가 없는 판이면 고르지 않는다(Enter·s 안 보냄)", async () => {
    const f = fakePane({ current: "medium", noHint: true });
    expect(await switchEffort(f.io, "p1", "high", T)).toMatchObject({ ok: false });
    expect(f.keys.filter((k) => k !== "esc")).toEqual([]);
  });
  it("▲ 가 안 움직이면 Esc 로 닫고 까닭", async () => {
    const f = fakePane({ current: "medium", stuck: true });
    expect(await switchEffort(f.io, "p1", "max", T)).toEqual({ ok: false, error: "max 단계로 옮기지 못했습니다" });
    expect(f.keys.at(-1)).toBe("esc");
    expect(f.keys).not.toContain("s");
    expect(f.keys).not.toContain("enter");
  });
});
