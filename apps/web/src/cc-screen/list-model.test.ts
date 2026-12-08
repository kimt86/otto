import { describe, expect, it } from "vitest";
import type { CcSession } from "../api.ts";
import { ses } from "./test-fixtures.ts";
import { buildList, canSend, chipOf, countChips, displayState, folderName, IDLE_MS, matchesQuery, summarize, summaryText, waitNote } from "./list-model.ts";

const names = (xs: CcSession[]) => xs.map((s) => s.sessionId);
const now = Date.parse("2026-10-21T01:05:00Z");

describe("보이는 상태 · 칩(설계서 §5.1: 전체 · 작업 중 · 승인 대기 · 입력 대기 · 오류)", () => {
  it("입력 대기가 30분 넘으면 유휴", () => {
    expect(displayState({ state: "waiting_input", stateAt: new Date(now - IDLE_MS - 1).toISOString() }, now)).toBe("idle");
    expect(displayState({ state: "waiting_input", stateAt: new Date(now - 60_000).toISOString() }, now)).toBe("waiting_input");
    expect(displayState({ state: "done", stateAt: new Date(now - IDLE_MS * 3).toISOString() }, now)).toBe("done");
  });
  it("칩: 입력 대기 칩은 입력 대기·완료·유휴, 알 수 없음·끝남은 어느 칩에도 안 든다", () => {
    expect(chipOf("working")).toBe("working");
    expect(chipOf("needs_attention")).toBe("needs_attention");
    expect(chipOf("error")).toBe("error");
    for (const d of ["waiting_input", "done", "idle"] as const) expect(chipOf(d)).toBe("waiting");
    expect(chipOf("unknown")).toBeNull();
    expect(chipOf("ended")).toBeNull();
  });
  it("세션 줄 한마디(사람이 할 일이 있을 때)", () => {
    expect(waitNote({ state: "needs_attention" })).toBe("권한·질문에 답할 차례");
    expect(waitNote({ state: "done" })).toBe("답이 끝남");
    expect(waitNote({ state: "waiting_input" })).toBeNull();
  });
  it("폴더 이름", () => {
    expect(folderName("/Users/a/Projects/momo/")).toBe("momo");
    expect(folderName(null)).toBe("폴더 모름");
  });
});

describe("찾기(이름·제목·폴더·호스트·브랜치·마지막 요청)", () => {
  const s = ses("x", "working", { name: "리디자인", title: "✳ Claude Code", cwd: "/Users/a/Projects/momo", branch: "feature/cards", lastPrompt: "KPI 칸 정리해 줘" });
  it.each([
    ["리디자인", true],
    ["claude code", true],
    ["projects/MOMO", true],
    ["mbp", true],
    ["CARDS", true],
    ["kpi 칸", true],
    ["없는 말", false],
    ["  ", true],
  ])("%s → %s", (q, ok) => expect(matchesQuery(s, q)).toBe(ok));
});

describe("목록 만들기", () => {
  const all = [
    ses("idle-old", "waiting_input", { updatedAt: "2026-10-21T00:10:00Z" }),
    ses("idle-new", "waiting_input", { updatedAt: "2026-10-21T02:00:00Z" }),
    ses("ask", "needs_attention", { updatedAt: "2026-10-21T00:05:00Z" }),
    ses("finished", "done", { cwd: "/Users/a/Projects/g2" }),
    ses("broken", "error", { cwd: "/Users/a/Projects/g2", lastPrompt: "다시 재 줘" }),
    ses("busy", "working", { cwd: "/Users/a/Projects/g2", updatedAt: "2026-10-21T00:30:00Z" }),
    ses("gone", "ended", { updatedAt: "2026-10-21T03:00:00Z", endedAt: "2026-10-21T03:00:00Z" }),
    ses("gone2", "ended", { cwd: "/Users/a/Projects/old", updatedAt: "2026-10-21T04:00:00Z", endedAt: "2026-10-21T04:00:00Z" }),
    ses("busy2", "working", { cwd: null }),
    ses("odd", "unknown", { cwd: "/Users/a/Projects/g2" }),
  ];

  it("끝나지 않은 세션은 모두 워크스페이스별 묶음(「내 차례」 칸 없음, 2026-10-27) — 묶음은 이름 순·이름 모름은 맨 뒤, 묶음 안은 세션 이름 순", () => {
    const l = buildList(all, "all", "", now);
    expect("myTurn" in l).toBe(false);
    expect(l.groups.map((g) => [g.label, names(g.sessions)])).toEqual([
      ["g2", ["broken", "busy", "finished", "odd"]],
      ["otto", ["ask", "idle-new", "idle-old"]],
      ["폴더 모름", ["busy2"]],
    ]);
    // 상태·활동 시각이 바뀌어도 자리는 그대로(사이드바 줄이 움직이지 않게)
    const later = buildList([...all.filter((s) => s.sessionId !== "busy2"), ses("busy2", "needs_attention", { cwd: null, updatedAt: "2026-10-21T05:00:00Z" })], "all", "", now);
    expect(later.groups.map((g) => g.label)).toEqual(["g2", "otto", "폴더 모름"]);
  });

  it("끝난 세션은 「최근 끝난 세션」에 따로(끝난 시각 최근 것부터), 칩을 고르면 빠진다", () => {
    expect(names(buildList(all, "all", "", now).ended)).toEqual(["gone2", "gone"]);
    expect(buildList(all, "working", "", now).ended).toEqual([]);
    expect(names(buildList(all, "all", "old", now).ended)).toEqual(["gone2"]);
  });

  it("칩 거르기는 실행 중 세션만", () => {
    const flat = (f: Parameters<typeof buildList>[1]) => names(buildList(all, f, "", now).groups.flatMap((g) => g.sessions)).sort();
    expect(flat("working")).toEqual(["busy", "busy2"]);
    expect(flat("needs_attention")).toEqual(["ask"]);
    expect(flat("error")).toEqual(["broken"]);
    expect(flat("waiting")).toEqual(["finished", "idle-new", "idle-old"]);
  });

  it("찾기는 마지막 요청도 본다", () => {
    expect(names(buildList(all, "all", "다시 재", now).groups.flatMap((g) => g.sessions))).toEqual(["broken"]);
  });

  it("칩 숫자(실행 중만, 찾기 반영)와 요약 줄", () => {
    expect(countChips(all, "", now)).toEqual({ all: 8, working: 2, needs_attention: 1, waiting: 3, error: 1 });
    expect(countChips(all, "g2", now)).toEqual({ all: 4, working: 1, needs_attention: 0, waiting: 1, error: 1 });
    const sum = summarize(all, now);
    expect(sum).toEqual({ running: 8, working: 2, attention: 1, waiting: 3, error: 1, ended: 2 });
    expect(summaryText(sum)).toBe("실행 중 8, 작업 2, 승인 1, 대기 3, 오류 1");
    expect(summaryText(summarize([], now))).toBe("실행 중 0");
  });

  it("같은 지시를 보낼 수 있는 세션: 끝나지 않음 · herdr 안 · relay 연결", () => {
    expect(canSend(ses("a", "working"))).toBe(true);
    expect(canSend(ses("a", "ended"))).toBe(false);
    expect(canSend(ses("a", "done", { viaHerdr: false }))).toBe(false);
    expect(canSend(ses("a", "done", { hostConnected: false }))).toBe(false);
  });
});
