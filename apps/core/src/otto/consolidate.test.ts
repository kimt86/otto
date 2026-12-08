import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { FactMemory } from "../memory/facts.ts";
import { Consolidator, kstDay, parseJson } from "./consolidate.ts";
import { OttoLine } from "./line.ts";

type Ask = (system: string, prompt: string) => Promise<string>;

function setup(ask: Ask, nowIso = "2026-10-20T15:00:00+09:00") {
  let now = Date.parse(nowIso);
  const dir = mkdtempSync(path.join(tmpdir(), "otto-cons-"));
  const repo = new Repo(openDb(path.join(dir, "otto.db")));
  const bus = new EventBus(repo);
  const facts = new FactMemory(repo, bus, () => now);
  const line = new OttoLine({ repo, bus, ask: async () => "## 진행 중인 일\n- 정리됨", promptHash: "h", backupDir: path.join(dir, "b"), now: () => now });
  const c = new Consolidator({ repo, bus, facts, line, ask, threadId: line.threadId, isBusy: () => false, now: () => now });
  const say = (role: "user" | "assistant", content: string) => repo.addMessage({ threadId: line.threadId, role, content, status: "complete", model: null, meta: null });
  return { repo, facts, line, c, say, setNow: (iso: string) => void (now = Date.parse(iso)) };
}

/** 프롬프트 종류에 따라 정해 둔 답 */
function fakeAsk(o: { facts?: unknown[]; decisions?: unknown[]; plans?: unknown[]; digest?: string }) {
  const calls: string[] = [];
  const ask: Ask = async (_s, p) => {
    if (p.includes("하루 요약을 쓴다")) return (calls.push("digest"), JSON.stringify({ digest: o.digest ?? "- 오늘 이야기" }));
    if (p.includes("사실 후보를 뽑는다")) return (calls.push("extract"), "```json\n" + JSON.stringify({ facts: o.facts ?? [] }) + "\n```");
    if (p.includes("후보마다 정한다")) return (calls.push("decide"), `판단: ${JSON.stringify({ decisions: o.decisions ?? [], plans: o.plans ?? [] })}`);
    if (p.includes("새 작업 기억")) return (calls.push("working"), "## 진행 중인 일\n- 정리됨");
    return "";
  };
  return { ask, calls };
}

describe("쉴 때 정리", () => {
  it("모델 답에서 JSON 꺼내기(울타리·앞말), 못 읽으면 null", () => {
    expect(parseJson<{ a: number }>("```json\n{\"a\":1}\n```")).toEqual({ a: 1 });
    expect(parseJson<{ a: number }>("결과: {\"a\": 2} 입니다")).toEqual({ a: 2 });
    expect(parseJson("모르겠어요")).toBeNull();
    expect(kstDay("2026-10-20T16:00:00Z")).toBe("2026-10-21");
  });

  it("하루 요약을 쓰고, 후보를 추가·고치기(옛것 닫힘)·그대로로 나눠 적용, OTTO 가 이미 기억한 건 후보에 알려 준다", async () => {
    // DB 시각은 Date 로 찍힌다 — 실제 날짜(하루 요약의 날)에 따라 결과가 달라지지 않게 시험 시계(15:00)보다 30분 앞으로 고정
    vi.useFakeTimers({ now: Date.parse("2026-10-20T14:30:00+09:00"), toFake: ["Date"] });
    onTestFinished(() => void vi.useRealTimers());
    const f = fakeAsk({
      facts: [
        { kind: "person", subject: "지훈", text: "지훈은 2027년 3월 카이스트 대학원 입학" },
        { kind: "place", subject: "집", text: "부산 수영구로 이사했다" },
        { kind: "preference", subject: "커피", text: "커피는 아이스 아메리카노" },
      ],
      decisions: [
        { candidate: 0, action: "add" },
        { candidate: 1, action: "update", fact_id: 1, text: "부산 수영구에 산다" },
        { candidate: 2, action: "noop" },
      ],
    });
    const s = setup(f.ask);
    s.facts.remember({ kind: "place", subject: "집", text: "부산 해운대에 산다" }, "otto");
    s.facts.remember({ kind: "preference", subject: "커피", text: "아이스 아메리카노를 좋아한다" }, "otto");
    s.say("user", "사촌 동생 지훈이 내년 3월에 카이스트 대학원 가. 그리고 나 수영구로 이사했어.");
    s.say("assistant", "알겠어요.");
    const out = await s.c.run("manual");
    expect(out).toMatchObject({ messages: 2, added: 1, updated: 1, days: ["2026-10-20"] });
    expect(s.repo.getDigest("2026-10-20")?.text).toBe("- 오늘 이야기");
    expect(s.repo.getFact(1)!.validTo).not.toBeNull();
    expect(s.facts.recall("부산 수영구").map((x) => x.text)).toContain("부산 수영구에 산다");
    expect(s.repo.listFacts().find((x) => x.subject === "지훈")?.createdBy).toBe("consolidation");
    expect(s.repo.listFacts()).toHaveLength(3); // 커피는 그대로(새로 안 씀)
    // 열린 계획이 없어 날짜 지난 계획 판단은 부르지 않는다. 작업 기억은 교대 관리자가 다시 쓴다
    expect(f.calls).toEqual(["digest", "extract", "decide"]);
    expect(s.line.working()?.text).toContain("정리됨");
    // 다시 돌려도 새 대화가 없으면 요약·후보를 다시 만들지 않는다(날짜 지난 계획만 본다)
    f.calls.length = 0;
    await s.c.run("manual");
    expect(f.calls).toEqual([]); // 열린 계획도 없어 모델을 부르지 않음
  });

  it("날짜 지난 계획은 닫거나 있었던 일로 고친다", async () => {
    const f = fakeAsk({ plans: [{ fact_id: 1, action: "close" }, { fact_id: 2, action: "update", text: "10월 19일에 치과에 다녀왔다" }] });
    const s = setup(f.ask);
    s.facts.remember({ kind: "plan", subject: "nanalog", text: "10월 18일까지 시안 보내기" }, "otto");
    s.facts.remember({ kind: "plan", subject: "치과", text: "10월 19일 치과 예약" }, "otto");
    s.facts.remember({ kind: "plan", subject: "여행", text: "12월 제주 여행" }, "otto");
    const out = await s.c.run("night");
    expect(out).toMatchObject({ closed: 1, updated: 1 });
    expect(s.repo.getFact(1)!.validTo).not.toBeNull();
    expect(s.repo.listFacts().find((x) => x.text.includes("다녀왔다"))?.kind).toBe("event");
    expect(s.repo.getFact(3)!.validTo).toBeNull();
  });

  it("모델 답을 못 읽으면 기억을 건드리지 않는다. 기록이 멈춰 있으면 대화를 건너뛴다", async () => {
    const s = setup(async () => "모르겠어요");
    s.facts.remember({ kind: "plan", subject: "x", text: "10월 1일 할 일" }, "otto");
    s.say("user", "아무 말");
    const out = await s.c.run("manual");
    expect(out).toMatchObject({ added: 0, updated: 0, closed: 0, messages: 1 });
    expect(s.repo.listFacts()).toHaveLength(1);

    const f = fakeAsk({});
    const p = setup(f.ask);
    p.facts.setPaused(true, "me");
    p.say("user", "기억하지 마");
    await p.c.run("manual");
    expect(f.calls).toEqual([]);
    expect(p.c.through()).not.toBeNull();
  });

  it("따로 연 대화(2026-10-27 여러 대화)도 정리한다 — 지운 대화는 빼고", async () => {
    const prompts: string[] = [];
    const s = setup(async (_s, p) => (prompts.push(p), "모르겠어요"));
    const side = s.repo.createThread("따로");
    const gone = s.repo.createThread("지움");
    s.say("user", "기본 대화 말");
    s.repo.addMessage({ threadId: side.id, role: "user", content: "따로 연 대화 말", status: "complete", model: null, meta: null });
    s.repo.addMessage({ threadId: gone.id, role: "user", content: "지운 대화 말", status: "complete", model: null, meta: null });
    s.repo.archiveThread(gone.id);
    const out = await s.c.run("manual");
    expect(out).toMatchObject({ messages: 2 });
    const all = prompts.join("\n");
    expect(all).toContain("따로 연 대화 말");
    expect(all).not.toContain("지운 대화 말");
  });

  it("언제: 대화가 20분 멈췄고 새 대화가 있을 때, 새벽 3시 30분엔 하루 한 번", async () => {
    // DB 시각은 Date 로 찍힌다 — 실제 시각에 따라 결과가 달라지지 않게 시험 시계(15:00)보다 30분 앞으로 고정
    vi.useFakeTimers({ now: Date.parse("2026-10-20T14:30:00+09:00"), toFake: ["Date"] });
    try {
      const f = fakeAsk({});
      const s = setup(f.ask);
      s.say("user", "안녕");
      s.c.tick(); // 14:30 에 말함 — 테스트 시계(15:00)로는 30분 멈췄으니 바로 돈다
      await new Promise((r) => setTimeout(r, 30));
      expect(f.calls).toContain("digest");
      f.calls.length = 0;
      s.c.tick(); // 새 대화가 없으면 다시 안 함
      await new Promise((r) => setTimeout(r, 30));
      expect(f.calls).toEqual([]);
      s.facts.remember({ kind: "plan", subject: "", text: "10월 1일 일" }, "otto");
      s.setNow("2026-10-21T03:40:00+09:00");
      s.c.tick();
      await new Promise((r) => setTimeout(r, 30));
      expect(f.calls).toEqual(["decide"]);
      f.calls.length = 0;
      s.c.tick();
      await new Promise((r) => setTimeout(r, 30));
      expect(f.calls).toEqual([]); // 그날 새벽 정리는 한 번
    } finally {
      vi.useRealTimers();
    }
  });

  it("언제: 말한 지 20분이 안 됐으면 기다린다", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-10-20T14:50:00+09:00"), toFake: ["Date"] });
    try {
      const f = fakeAsk({});
      const s = setup(f.ask);
      s.say("user", "안녕");
      s.c.tick(); // 14:50 에 말함 — 테스트 시계(15:00)로는 10분뿐
      await new Promise((r) => setTimeout(r, 30));
      expect(f.calls).toEqual([]);
      s.setNow("2026-10-20T15:10:00+09:00");
      s.c.tick();
      await new Promise((r) => setTimeout(r, 30));
      expect(f.calls).toContain("digest");
    } finally {
      vi.useRealTimers();
    }
  });
});
