// 차례 → 지시 · 한 일 · 결론(O-94): 단계 나누기, 결론 가르기, 실패의 끝, 도는 동안, 넘침, 쪽 붙이기, 차례 띠.
import en from "@otto/shared/i18n/en/relay";
import ko from "@otto/shared/i18n/ko/relay";
import { describe, expect, it } from "vitest";
import type { TranscriptItem } from "../api.ts";
import { joinDraft } from "./composer.tsx";
import { beadsOf, chipNames, digestOf, editOf, errorLines, fatesOf, filesOf, firstLine, foldActs, foldSteps, isInterrupted, lineDiff, lineOfStep, reportOf, sayUnderLine, waitOf, worksOn } from "./report.ts";
import { stripMark, stripScroll, stripText, stripWhen, stripWord, tipLeft } from "./turn-strip.tsx";
import { reuseTurns, toTurns, type ToolStep } from "./turns.ts";

let clock = 0;
const at = () => new Date(Date.UTC(2026, 11, 1, 3, 0, clock++)).toISOString();
const user = (id: string, text = "해 줘"): TranscriptItem => ({ kind: "user", id, at: at(), text, images: [] });
const say = (id: string, text: string): TranscriptItem => ({ kind: "assistant", id, at: at(), text });
const think = (id: string, text: string): TranscriptItem => ({ kind: "thought", id, at: at(), text });
const note = (id: string, text: string): TranscriptItem => ({ kind: "notice", id, at: at(), text });
const call = (id: string, name = "Bash", input = "ls", summary = input): TranscriptItem => ({ kind: "tool", id, at: at(), toolUseId: id, name, summary, input });
const back = (id: string, text = "ok", isError = false): TranscriptItem => ({ kind: "result", id: `${id}-r`, at: at(), toolUseId: id, text, isError });
const one = (...items: TranscriptItem[]) => toTurns([user("u"), ...items])[0]!;
const step = (name: string, input: string, status: ToolStep["status"], result = "", summary = input): ToolStep => ({ id: input, name, summary, input, status, result });

describe("단계와 결론", () => {
  it("글이 나올 때마다 새 단계, 도구는 그 단계에. 마지막 도구 뒤의 글이 결론", () => {
    const r = reportOf(one(say("a", "하나"), call("t1"), back("t1"), call("t2"), back("t2"), say("b", "둘"), call("t3"), back("t3"), say("c", "끝"), say("d", "덧붙임")));
    expect(r.steps.map((s) => [lineOfStep(s).text, s.acts.length])).toEqual([["하나", 2], ["둘", 1]]);
    expect(r.conclusion.map((p) => p.text)).toEqual(["끝", "덧붙임"]);
    expect([r.state, r.tools]).toEqual(["done", 3]);
  });

  it("말 없이 도구만: 줄 글은 도구 이름. 연달은 생각과 글은 한 단계, 결론 앞의 생각은 홈에", () => {
    const r = reportOf(one(call("t1", "Read"), back("t1"), call("t2"), back("t2"), think("h", "더 볼까"), say("a", "더 봅니다"), call("t3"), back("t3"), think("h2", "됐다"), say("b", "끝")));
    expect(r.steps.map(lineOfStep)).toEqual([
      { kind: "tools", text: "Read · Bash" },
      { kind: "say", text: "더 봅니다" },
      { kind: "thought", text: "됐다" },
    ]);
    expect(r.conclusion).toHaveLength(1);
  });

  it("펼친 단계는 줄에 보인 첫 문단을 되풀이하지 않는다. 링크·목록·여러 줄 문단은 그대로 둔다", () => {
    const under = (text: string) => sayUnderLine(reportOf(one(say("a", text), call("t"), back("t"), say("b", "끝"))).steps[0]!).map((p) => p.text);
    expect(under("봅니다.")).toEqual([]);
    expect(under("**봅니다.**\n\n1. 하나\n2. 둘")).toEqual(["1. 하나\n2. 둘"]);
    for (const text of ["[여기](https://a.b)를 봅니다", "- 하나\n- 둘", "첫 줄\n이어진 줄", "# 제목\n\n글", "가".repeat(300)]) expect(under(text)).toEqual([text]);
  });

  it("알림은 그것만의 줄 — 뒤의 도구가 달라붙지 않는다", () => {
    const r = reportOf(one(call("t1"), back("t1"), note("n", "요약되었습니다"), call("t2"), back("t2"), say("a", "끝")));
    expect(r.steps.map((s) => [lineOfStep(s).kind, s.acts.length])).toEqual([["tools", 1], ["notice", 0], ["tools", 1]]);
  });

  it("도구 없는 답은 홈 없이 결론만, 알림만 온 차례는 끝난 것", () => {
    expect(reportOf(one(say("a", "네"))).steps).toEqual([]);
    const r = reportOf(one(note("n", "모델을 바꿨어요")));
    expect([r.state, r.after.length]).toEqual(["done", 1]);
  });

  it("결론이 없을 때: 다음 지시가 오면 이어짐, 마지막 차례면 결론 없음, 중단했으면 멈춤, 답이 없으면 답 없음", () => {
    const t = () => one(say("a", "합니다"), call("t"), back("t"));
    expect(reportOf(t()).state).toBe("carried");
    expect(reportOf(t(), { last: true }).state).toBe("open");
    for (const text of ["중단함", "Interrupted"]) expect(reportOf(one(call("t"), note("n", text)), { last: true }).state).toBe("stopped");
    expect(reportOf(one(), { last: true }).state).toBe("empty");
  });

  it("중단 알림 글은 relay 가 적는 글과 같다(두 말)", () => {
    for (const m of [ko, en]) expect(isInterrupted({ kind: "notice", id: "n", text: m.transcriptInterrupted })).toBe(true);
  });

  it("걸린 시간: 지시와 마지막 칸의 시각을 알 때만(앞이 잘린 차례는 모름)", () => {
    const items = [user("u"), call("t"), back("t"), say("a", "끝")];
    expect(reportOf(toTurns(items)[0]!).ms).toBe(3000);
    expect(reportOf(toTurns([call("t"), back("t"), say("a", "끝")])[0]!).ms).toBeNull();
    expect(reportOf(toTurns([{ kind: "user", id: "u", at: "", text: "x", images: [] }, { kind: "assistant", id: "a", at: "", text: "y" }])[0]!).ms).toBeNull();
  });
});

describe("도는 차례", () => {
  it("답 없는 질문으로 끝난 마지막 차례는 「답 기다림」", () => {
    const r = reportOf(one(say("a", "묻습니다"), call("q", "AskUserQuestion", "{}")), { last: true });
    expect([r.state, r.steps[0]!.acts[0]!.look]).toEqual(["question", "wait"]);
  });

  it("꼬리 글은 끝날 때까지 홈의 마지막 단계 — 글 뒤에 도구가 와도 자리를 옮기지 않는다", () => {
    const items = [say("a", "하나"), call("t1"), back("t1"), say("b", "둘")];
    const live = reportOf(one(...items), { live: true, last: true });
    expect([live.state, live.steps.length, live.conclusion.length]).toEqual(["running", 2, 0]);
    const more = reportOf(one(...items, call("t2")), { live: true, last: true });
    expect(more.steps.map((s) => s.id)).toEqual(live.steps.map((s) => s.id));
    expect(more.steps[1]!.acts[0]!.look).toBe("running");
    const done = reportOf(one(...items), { last: true });
    expect([done.steps.length, done.conclusion[0]!.text]).toEqual([1, "둘"]);
  });

  it("아직 말뿐이면 글은 결론 자리에(홈은 도구가 오면)", () => {
    const r = reportOf(one(say("a", "보겠습니다")), { live: true, last: true });
    expect([r.steps.length, r.conclusion.length]).toEqual([0, 1]);
  });

  it("방금 보낸 지시가 기록에 아직 없으면 끝난 차례를 다시 도는 것으로 보지 않는다", () => {
    const t = one(call("t"), back("t"), say("a", "끝"));
    expect(worksOn(t, "2030-01-01T00:00:00Z")).toBe(false);
    expect(worksOn(t, "2020-01-01T00:00:00Z")).toBe(true);
    expect(worksOn(one(call("t")), "2030-01-01T00:00:00Z")).toBe(true);
  });

  it("허락 기다림: 그 도구만 고리, 끝난 세션에서 결과가 없는 도구는 「결과 없음」", () => {
    const t = () => one(call("t1", "Read"), call("t2", "Bash"));
    expect(reportOf(t(), { last: true, wait: { kind: "approval", tool: "Bash" } }).steps[0]!.acts.map((a) => a.look)).toEqual(["running", "wait"]);
    expect(reportOf(one(call("t", "write_file")), { last: true, wait: { kind: "approval", tool: "edit" } }).steps[0]!.acts[0]!.look).toBe("wait");
    expect(reportOf(t(), { last: true }).steps[0]!.acts.map((a) => a.look)).toEqual(["none", "none"]);
  });

  it("카드 없이 세션만 기다린다고 하면 끝나지 않은 도구가 있을 때만 믿는다", () => {
    expect(waitOf(one(say("a", "끝")), { kind: "approval", guess: true })).toBeNull();
    expect(waitOf(one(call("t")), { kind: "approval", guess: true })).toEqual({ kind: "approval" });
    expect(waitOf(one(call("q", "AskUserQuestion", "{}")), { kind: "approval", guess: true })).toEqual({ kind: "question" });
  });
});

describe("실패의 끝", () => {
  it("같은 것을 다시 해서 되면 고쳐짐, 다른 길로 가면 넘어감, 검사·고침이 그대로면 안 고쳐짐, 거절은 실패가 아님", () => {
    const f = (...s: ToolStep[]) => fatesOf(s)[0];
    expect(f(step("Bash", "pnpm test a", "failed"), step("Bash", "pnpm test", "ok"))).toBe("fixed");
    expect(f(step("Bash", "pnpm typecheck && pnpm test", "failed"), step("Bash", "pnpm test", "ok"))).toBe("open");
    expect(f(step("Edit", "{1}", "failed", "", "a.ts"), step("Edit", "{2}", "ok", "", "a.ts"))).toBe("fixed");
    expect(f(step("Edit", "{1}", "failed", "", "a.ts"), step("Edit", "{2}", "ok", "", "b.ts"))).toBe("open");
    expect(f(step("Bash", "cat x", "failed"), step("Bash", "ls", "ok"))).toBe("moved");
    expect(f(step("Bash", "cat x", "failed"))).toBe("open");
    expect(f(step("Bash", "rm x", "failed", "The user doesn't want to proceed with this tool use."))).toBe("denied");
  });

  it("오류 첫 줄: 머리(Exit code)와 색 글자를 벗기고 오류다운 줄부터", () => {
    expect(errorLines("Exit code 1\n\u001b[31mrunning\u001b[0m\nFAIL a.test.ts\nexpected 1\nmore", 2)).toEqual(["FAIL a.test.ts", "expected 1"]);
    expect(errorLines("<tool_use_error>nothing here</tool_use_error>")).toEqual(["nothing here"]);
    expect(errorLines(null)).toEqual([]);
  });

  it("차례의 셈과 띠 낱말", () => {
    const r = reportOf(one(call("t1", "Bash", "pnpm test"), back("t1", "x", true), say("a", "깨졌습니다")));
    expect(r.fails).toEqual({ fixed: 0, moved: 0, open: 1 });
    expect(stripWord(r)).toEqual({ word: "실패 1", look: "fail" });
    expect(stripWord({ state: "done", fails: { fixed: 1, moved: 1, open: 0 } })).toEqual({ word: "끝남", look: "done" });
    const none = { fixed: 0, moved: 0, open: 0 };
    expect((["running", "approval", "question", "carried", "stopped", "open", "empty"] as const).map((state) => stripWord({ state, fails: none }).look)).toEqual(["run", "ask", "ask", "done", "rest", "rest", "rest"]);
  });
});

describe("넘침", () => {
  const acts = (n: number, bad = -1) => {
    const items = Array.from({ length: n }, (_, i) => [call(`t${i}`, "Bash", `c${i}`), back(`t${i}`, "x", i === bad)]).flat();
    return reportOf(one(...items), { last: true }).steps[0]!.acts;
  };
  it("구슬 다섯까지는 다, 넘으면 급한 둘 + 외 n개", () => {
    expect(beadsOf(acts(5))).toMatchObject({ more: 0 });
    const b = beadsOf(acts(128, 127));
    expect([b.shown.length, b.more, b.shown.some((a) => a.fate === "open")]).toEqual([2, 126, true]);
  });
  it("단계 아홉, 도구 열넷을 넘으면 가운데를 접되 안 고쳐진 실패는 남긴다", () => {
    expect(foldActs(acts(14)).every((r) => !r.gap)).toBe(true);
    const rows = foldActs(acts(40, 39));
    expect(rows.map((r) => (r.gap ? r.items.length : 1)).reduce((a, b) => a + b, 0)).toBe(40);
    expect(rows).toHaveLength(11);
    const many = reportOf(one(...Array.from({ length: 30 }, (_, i) => [say(`s${i}`, `${i}`), call(`t${i}`, "Bash", `pnpm lint ${i}`), back(`t${i}`, "x", i === 12)]).flat()), { last: true });
    // 12번째의 lint 는 뒤에 됐으므로 고쳐짐 → 접힌다
    expect(foldSteps(many.steps)).toHaveLength(8);
    const stuck = many.steps.map((s, i) => (i === 12 ? { ...s, acts: s.acts.map((a) => ({ ...a, fate: "open" }) as typeof a) } : s));
    expect(foldSteps(stuck)).toHaveLength(10);
  });
});

describe("바꾼 것", () => {
  const edit = (a: string, b: string, more = {}) => JSON.stringify({ file_path: "a.ts", old_string: a, new_string: b, ...more });
  it("줄 견주기", () => {
    expect(lineDiff("a\nb\nc", "a\nx\nc").map((l) => l.sign + l.text)).toEqual([" a", "-b", "+x", " c"]);
    expect(lineDiff("", "a\n")).toEqual([{ sign: "+", text: "a" }]);
  });
  it("셀 수 없으면 말하지 않는다: 잘린 입력 · 모두 바꾸기 · 덮어쓴 파일", () => {
    expect(editOf({ name: "Edit", input: '{"old_string":"a', result: "" })).toBeNull();
    expect(editOf({ name: "Write", input: JSON.stringify({ content: "a\nb" }), result: "File updated" })).toBeNull();
    expect(editOf({ name: "Write", input: JSON.stringify({ content: "a\nb" }), result: "File created successfully at: a.ts" })).toMatchObject({ add: 2, del: 0 });
    expect(digestOf(step("Edit", edit("a", "b", { replace_all: true }), "ok"))).toBeNull();
    const files = filesOf([step("Edit", edit("a", "b"), "ok", "", "x/a.ts"), step("Edit", edit("a", "b\nc"), "ok", "", "x/a.ts"), step("Edit", "{", "ok", "", "y/a.ts"), step("Edit", edit("a", "b"), "failed", "", "z.ts")]);
    expect(files).toEqual([{ path: "x/a.ts", add: 3, del: 2 }, { path: "y/a.ts", add: null, del: null }]);
    expect(chipNames([...files, { path: "p/q.ts", add: 0, del: 0 }])).toEqual(["x/a.ts", "y/a.ts", "q.ts"]);
  });
  it("끝 한마디: 읽은 줄 · 시험 통과 수", () => {
    expect(digestOf(step("Read", "a", "ok", "1\ta\n2\tb"))).toEqual({ kind: "lines", n: 2 });
    expect(digestOf({ ...step("Read", "a", "ok", "1\ta"), truncated: 9000 })).toBeNull();
    expect(digestOf(step("Bash", "pnpm test", "ok", " Test Files  12 passed (12)\n      Tests  148 passed (148)"))).toEqual({ kind: "passed", n: 148 });
    expect(digestOf(step("Bash", "echo", "ok", "Tests  3 passed"))).toBeNull();
  });
  it("첫 줄: 마크다운 꾸밈·코드·표를 벗긴다", () => {
    expect(firstLine("```\ncode\n```\n\n## **제목** `a` [글](u)")).toBe("제목 a 글");
    expect(firstLine("| a | b |\n- snake_case *기울임*")).toBe("snake_case 기울임");
  });
});

describe("쪽 붙이기 · 다시 쓰기", () => {
  it("새 칸이 붙으면 그 차례만 새것, 나머지는 같은 것(다시 그리지 않음)", () => {
    const a = [user("u1"), say("a1", "하나"), user("u2"), call("t")];
    const was = toTurns(a);
    const now = reuseTurns(was, toTurns([...a, back("t")]));
    expect([now[0] === was[0], now[1] === was[1]]).toEqual([true, false]);
    expect(reportOf(now[0]!)).toBe(reportOf(was[0]!));
  });
  it("이전 기록이 붙으면 앞이 잘린 차례가 제 지시를 되찾는다", () => {
    const tail = [call("t"), back("t"), say("a", "끝"), user("u2"), say("b", "네")];
    const was = toTurns(tail);
    expect(stripText(was[0]!)).toBe("앞 지시에서 이어짐");
    const now = reuseTurns(was, toTurns([user("u1", "먼저 이것"), ...tail]));
    expect([now.length, stripText(now[0]!), now[1] === was[1]]).toEqual([2, "먼저 이것", true]);
  });
  it("띠: 시각(모르면 번호), 오늘이 아니면 날까지, 지금 차례는 띠 안으로, 쪽지는 띠 밖으로 나가지 않게", () => {
    const t = toTurns([user("u1", "## 첫 줄\n둘째")])[0]!;
    expect([stripText(t), stripMark({ ...t, at: "" }, 4)]).toEqual(["첫 줄", "5"]);
    expect(stripMark(t, 4)).toMatch(/^오[전후] /);
    expect([stripWhen(t, 4, Date.parse(t.at)) === stripMark(t, 4), stripWhen(t, 4, Date.parse(t.at) + 86_400_000)]).toEqual([true, `어제 ${stripMark(t, 4)}`]);
    expect([tipLeft(600, 200, 20), tipLeft(600, 200, 300), tipLeft(600, 200, 590)]).toEqual([0, 200, 400]);
    expect([stripScroll(0, 600, 100, 200), stripScroll(0, 600, 900, 200), stripScroll(500, 600, 100, 200)]).toEqual([0, 524, 76]);
  });
  it("「다시」는 쓰던 글을 지우지 않고 뒤에 붙인다", () => {
    expect([joinDraft(" ", "지시"), joinDraft("쓰던 글\n", "지시")]).toEqual(["지시", "쓰던 글\n\n지시"]);
  });
});
