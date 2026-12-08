import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openDb } from "../db/db.ts";
import { Repo } from "../db/repo.ts";
import { EventBus } from "../events/bus.ts";
import { FactMemory, recalledBlock, stem, terms } from "./facts.ts";

function setup() {
  const repo = new Repo(openDb(path.join(mkdtempSync(path.join(tmpdir(), "otto-facts-")), "otto.db")));
  return { repo, mem: new FactMemory(repo, new EventBus(repo)) };
}

describe("기억 찾기 낱말", () => {
  it("조사·어미를 떼고 군말을 빼고, 한글 두 글자 낱말도 남긴다", () => {
    expect(stem("수진이한테")).toBe("수진");
    expect(stem("엄마는")).toBe("엄마");
    expect(stem("회의")).toBe("회의");
    expect(stem("회의에서")).toBe("회의");
    expect(terms("엄마 생신이 언제야?")).toEqual(["엄마", "생신"]);
    expect(terms("지난주 회의에서 뭐 하기로 했지")).toEqual(["지난주", "회의"]);
    expect(terms("nanalog 디자인 시안 누구한테 보내기로 했어?")).toEqual(["nanalog", "디자인", "시안", "보내기"]);
    expect(terms("뭐야 그거 알려줘")).toEqual([]);
  });
});

describe("사실 기록", () => {
  it("두 글자 낱말로도 찾고, 대상이 맞으면 앞에", () => {
    const { mem } = setup();
    mem.remember({ kind: "person", subject: "엄마", text: "엄마 생신은 11월 3일" }, "otto");
    mem.remember({ kind: "plan", subject: "nanalog", text: "10월 22일까지 nanalog 디자인 시안을 수진에게 보내기" }, "otto");
    mem.remember({ kind: "place", subject: "병원", text: "다니는 치과는 서면 바른치과" }, "otto");
    expect(mem.recall("엄마 생신 언제지?").map((f) => f.text)).toEqual(["엄마 생신은 11월 3일"]);
    expect(mem.recall("수진이한테 뭐 보내기로 했지?")[0]!.subject).toBe("nanalog");
    expect(mem.searchFacts("치과")[0]!.item.text).toContain("바른치과");
    expect(mem.recall("오늘 날씨 어때")).toEqual([]);
  });

  it("고치면 옛것은 닫히고(남아 있음) 새것이 찾아진다. 잊으라면 지운다", () => {
    const { repo, mem } = setup();
    const a = mem.remember({ kind: "place", subject: "집", text: "부산 해운대에 산다" }, "otto");
    const b = mem.supersede(a.id, { text: "부산 수영구로 이사했다" }, "otto");
    expect(repo.getFact(a.id)).toMatchObject({ supersededBy: b.id, validTo: b.createdAt });
    expect(mem.recall("부산 어디 살아?").map((f) => f.id)).toEqual([b.id]);
    expect(mem.searchFacts("부산", { includeClosed: true }).map((h) => h.item.id)).toEqual([b.id, a.id]);
    expect(mem.forget(b.id, "me")).toBe(true);
    expect(repo.getFact(b.id)).toBeUndefined();
    expect(repo.getFact(a.id)!.supersededBy).toBeNull();
  });

  it("기록 잠깐 멈춤이면 OTTO 는 쓰지 못한다(사용자는 화면에서 쓸 수 있다)", () => {
    const { mem } = setup();
    mem.setPaused(true, "me");
    expect(() => mem.remember({ kind: "other", subject: "", text: "x" }, "otto")).toThrow(/멈춰/);
    expect(mem.remember({ kind: "other", subject: "", text: "직접" }, "me").text).toBe("직접");
  });

  it("미리 찾은 사실 묶음: 누가 한 말인지 표시", () => {
    const { mem } = setup();
    const f = mem.remember({ kind: "event", subject: "철수", text: "철수가 다음 달에 결혼한다고 했다", saidBy: "other" }, "otto");
    expect(recalledBlock([f])).toContain(`[사실 ${f.id} · event · 철수 · 다른 사람이 한 말] 철수가 다음 달에 결혼한다고 했다`);
    expect(recalledBlock([])).toBe("");
  });
});
