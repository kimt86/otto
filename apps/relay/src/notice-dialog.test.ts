// Claude Code 가 저 스스로 띄운 고르기 창 → 질문 카드. 화면은 2.1.358 실측을 줄인 것.
import { afterEach, describe, expect, it, vi } from "vitest";
import { PermRequest, type LiveSession } from "@otto/shared";
import { NoticeWatch, parseNotice } from "./notice-dialog.ts";

const RULE = "─".repeat(120);
const KEY = (at: number) => `${RULE}\n  Detected a custom API key in your environment\n\n  ANTHROPIC_API_KEY: sk-ant-...\n\n  Do you want to use this API key?\n\n${["Yes", "No (recommended)"].map((r, i) => `  ${i === at ? "❯" : " "} ${r}`).join("\n")}\n\n  enter to confirm · esc to cancel\n\n`;
const COMPACT = `앞 글\n${RULE}\n Autocompact now defaults to 400k tokens\n\n Auto will now compact near 400k tokens instead of 1M.\n\n ❯ 1. Apply to all models\n   2. Apply to this model only\n      Other models keep their setting\n   3. Keep current settings\n\n Enter to confirm · Esc to cancel`;

describe("안내 창 읽기", () => {
  it("번호가 있든 없든 줄·커서·글을 읽는다", () => {
    expect(parseNotice(KEY(1))).toEqual({ text: "Detected a custom API key in your environment\n\nANTHROPIC_API_KEY: sk-ant-...\n\nDo you want to use this API key?", rows: ["Yes", "No (recommended)"], at: 1 });
    expect(parseNotice(COMPACT)).toEqual({ text: "Autocompact now defaults to 400k tokens\n\nAuto will now compact near 400k tokens instead of 1M.", rows: ["Apply to all models", "Apply to this model only Other models keep their setting", "Keep current settings"], at: 0 });
  });
  it("사용자가 연 명령 창·입력칸·모르는 꼴은 창으로 보지 않는다", () => {
    expect(parseNotice(KEY(0).replaceAll("─", "▔"))).toBeNull();
    expect(parseNotice(`${RULE}\n❯ \n${RULE}\n  ⏵⏵ auto mode on`)).toBeNull();
    expect(parseNotice(KEY(0).replace("enter to confirm", "enter to save"))).toBeNull();
    expect(parseNotice(KEY(5))).toBeNull();
  });
});

const until = (f: () => boolean) => vi.waitFor(() => expect(f()).toBe(true), { timeout: 3000, interval: 5 });
const live = (o: Partial<LiveSession> = {}): LiveSession => ({ sessionId: "s1", status: "waiting", since: "2026-12-31T00:00:00.000Z", waitingFor: "dialog open", ...o });
let w: NoticeWatch | undefined;
afterEach(() => w?.stop());

function rig(o: { stuck?: boolean; held?: boolean; locked?: boolean } = {}) {
  const s = { screen: "", at: 1, open: true, keys: [] as string[], asked: [] as PermRequest[], closed: [] as string[] };
  const draw = () => (s.screen || (s.open ? KEY(s.at) : `${RULE}\n❯ \n${RULE}`));
  w = new NoticeWatch(
    {
      paneOf: () => "wk1:p1",
      read: async () => draw(),
      run: (_p, _s, f) => f(),
      keys: async (_p, ks) => {
        for (const k of ks) {
          s.keys.push(k);
          if (k === "up" && !o.stuck) s.at = Math.max(0, s.at - 1);
          if (k === "down" && !o.stuck) s.at = Math.min(1, s.at + 1);
          if (k === "enter" || k === "esc") s.open = false;
        }
      },
      locked: () => !!o.locked,
      held: () => !!o.held,
      request: (r) => void s.asked.push(PermRequest.parse(r)),
      closed: (id) => void s.closed.push(id),
    },
    { tickMs: 5, stepMs: 1 },
  );
  return { s, w };
}
const Q = "Detected a custom API key in your environment\n\nANTHROPIC_API_KEY: sk-ant-...\n\nDo you want to use this API key?";

describe("카드로 올리고 답하기", () => {
  it("카드만 올리고, 고른 줄에 커서가 선 뒤에만 Enter 를 친다", async () => {
    const { s, w } = rig();
    w.update([live()]);
    await until(() => s.asked.length === 1);
    await new Promise((r) => setTimeout(r, 40));
    expect(s.keys).toEqual([]);
    expect(s.asked).toHaveLength(1);
    expect(s.asked[0]!.questions![0]).toMatchObject({ question: Q, options: [{ label: "Yes" }, { label: "No (recommended)" }] });
    expect(await w.decide(s.asked[0]!.reqId, "allow", { [Q]: "Yes" })).toEqual({ ok: true });
    expect(s.keys).toEqual(["up", "enter"]);
    expect(s.closed).toEqual([]);
  });
  it("건너뛰기는 Esc. 보기에 없는 답은 아무것도 누르지 않고 다시 묻는다", async () => {
    const { s, w } = rig();
    w.update([live()]);
    await until(() => s.asked.length === 1);
    expect(await w.decide(s.asked[0]!.reqId, "allow", { [Q]: "아무거나" })).toMatchObject({ ok: false });
    expect(s.keys).toEqual([]);
    await until(() => s.asked.length === 2);
    expect(await w.decide(s.asked[1]!.reqId, "deny")).toEqual({ ok: true });
    expect(s.keys).toEqual(["esc"]);
  });
  it("커서가 움직이지 않으면 Enter 를 치지 않는다", async () => {
    const { s, w } = rig({ stuck: true });
    w.update([live()]);
    await until(() => s.asked.length === 1);
    expect(await w.decide(s.asked[0]!.reqId, "allow", { [Q]: "Yes" })).toMatchObject({ ok: false });
    expect(s.keys).not.toContain("enter");
  });
  it("터미널에서 골랐으면 카드를 거둔다", async () => {
    const { s, w } = rig();
    w.update([live()]);
    await until(() => s.asked.length === 1);
    s.open = false;
    w.update([live({ status: "idle" })]);
    await until(() => s.closed.length === 1);
    expect(await w.decide(s.asked[0]!.reqId, "allow", { [Q]: "Yes" })).toMatchObject({ ok: false });
  });
  it("허락·질문·신뢰 창과 OTTO 가 조작 중인 칸은 올리지 않는다", async () => {
    for (const [o, l] of [[{ held: true }, live()], [{ locked: true }, live()], [{}, live({ waitingFor: "permission prompt" })]] as const) {
      const { s, w } = rig(o);
      w.update([l]);
      await new Promise((r) => setTimeout(r, 40));
      expect(s.asked).toEqual([]);
      w.stop();
    }
    const { s, w } = rig();
    s.screen = KEY(0).replace("Do you want to use this API key?", "Do you trust this folder?");
    w.update([live()]);
    await new Promise((r) => setTimeout(r, 40));
    expect(s.asked).toEqual([]);
  });
});
