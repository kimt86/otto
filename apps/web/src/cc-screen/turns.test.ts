import { describe, expect, it } from "vitest";
import type { TranscriptItem } from "../api.ts";
import { askAbove, inputText, parseTodos, reuseTurns, splitAttachments, toolSummary, toTurns, turnKeys, type HeldKeys, type Turn } from "./turns.ts";

const at = "2026-10-21T00:00:00Z";
const user = (id: string, text: string): TranscriptItem => ({ kind: "user", id, at, text, images: [] });
const said = (id: string, text: string): TranscriptItem => ({ kind: "assistant", id, at, text });
const tool = (id: string, name: string, input = "{}"): TranscriptItem => ({ kind: "tool", id, at, toolUseId: `u-${id}`, name, summary: `${name} 요약`, input });
const result = (id: string, isError = false, answers?: Record<string, string>): TranscriptItem => ({
  kind: "result",
  id: `r-${id}`,
  at,
  toolUseId: `u-${id}`,
  text: isError ? "exit 1" : "ok",
  isError,
  ...(answers ? { answers } : {}),
});

describe("대화 기록 → 차례", () => {
  it("내 요청마다 한 차례, 그 뒤 답·도구는 그 차례의 답 — 도구는 하나에 한 줄(설계서 §5.4)", () => {
    const turns = toTurns([
      user("q1", "고쳐 줘"),
      said("a1", "보겠습니다"),
      tool("t1", "Read"),
      result("t1"),
      tool("t2", "Read"),
      result("t2"),
      tool("t3", "Bash"),
      result("t3", true),
      said("a2", "고쳤습니다"),
      user("q2", "고마워"),
      tool("t4", "Edit"),
    ]);
    expect(turns.map((t) => t.request?.text)).toEqual(["고쳐 줘", "고마워"]);
    expect(turns[0]!.reply.map((p) => p.kind)).toEqual(["text", "tool", "tool", "tool", "text"]);
    const steps = turns[0]!.reply.flatMap((p) => (p.kind === "tool" ? [p.step] : []));
    expect(steps.map((s) => s.status)).toEqual(["ok", "ok", "failed"]);
    // 펼치면 보일 결과 글
    expect(steps.map((s) => s.result)).toEqual(["ok", "ok", "exit 1"]);
    // 결과가 아직 없으면 실행 중, 결과 글 없음
    const t4 = turns[1]!.reply[0]!;
    expect(t4.kind === "tool" && t4.step.status).toBe("running");
    expect(t4.kind === "tool" && t4.step.result).toBeNull();
  });

  it("쪽 맨 앞이 요청 없이 시작하면(이전 쪽) 요청 없는 차례", () => {
    const turns = toTurns([said("a0", "이어서"), user("q1", "다음")]);
    expect(turns[0]!.request).toBeNull();
    expect(turns[0]!.reply).toHaveLength(1);
  });

  it("Claude 의 질문은 도구 줄이 아니라 질문으로, 고른 답이 붙는다", () => {
    const input = JSON.stringify({ questions: [{ question: "어느 쪽?", header: "고르기", options: [{ label: "A", description: "" }], multiSelect: false }] });
    const turns = toTurns([user("q", "해 줘"), tool("k", "AskUserQuestion", input), result("k", false, { "어느 쪽?": "A" })]);
    const ask = turns[0]!.reply[0]!;
    expect(ask.kind).toBe("ask");
    expect(ask.kind === "ask" && ask.answers).toEqual({ "어느 쪽?": "A" });
    expect(ask.kind === "ask" && ask.done).toBe(true);
  });

  it("지시가 아직 안 보이는 긴 차례는 이전 쪽을 붙여도 이름표가 같다 — 통째로 다시 그려 반짝이지 않게(O-109)", () => {
    const now = [said("c", "셋"), tool("t", "Bash")];
    expect(toTurns([said("a", "하나"), said("b", "둘"), ...now])[0]!.id).toBe(toTurns(now)[0]!.id);
  });
});

describe("도구 줄 요약 글꼴(설계서 §5.4)", () => {
  it("Bash 는 「설명 — 명령」을 나눠 설명은 본문 글꼴, 명령은 고정폭", () => {
    expect(toolSummary({ name: "Bash", summary: "전체 시험 — pnpm -r test", input: "pnpm -r test" })).toEqual({ text: "전체 시험", mono: "pnpm -r test" });
    expect(toolSummary({ name: "Bash", summary: "ls -la", input: "ls -la" })).toEqual({ text: "", mono: "ls -la" });
  });
  it("경로 도구는 고정폭, 설명 도구는 본문 글꼴, 그 밖은 한글·공백이 없으면 고정폭", () => {
    expect(toolSummary({ name: "Read", summary: "~/a/b.ts", input: "{}" }).mono).toBe("~/a/b.ts");
    expect(toolSummary({ name: "Agent", summary: "hook 사양 조사", input: "{}" }).text).toBe("hook 사양 조사");
    expect(toolSummary({ name: "mcp__x__y", summary: "abc_def", input: "{}" }).mono).toBe("abc_def");
    expect(toolSummary({ name: "mcp__x__y", summary: "메일 찾기", input: "{}" }).text).toBe("메일 찾기");
  });
  it("TodoWrite 는 입력에서 「할 일 완료/전체 · 지금 하는 일」", () => {
    const input = JSON.stringify({
      todos: [
        { content: "로그 분석", status: "completed", activeForm: "로그 분석 중" },
        { content: "빌드 다시", status: "in_progress", activeForm: "빌드를 다시 해서 확인하는 중" },
        { content: "정리", status: "pending" },
      ],
    });
    expect(toolSummary({ name: "TodoWrite", summary: "", input }).text).toBe("할 일 1/3, 빌드를 다시 해서 확인하는 중");
    expect(parseTodos("{잘림")).toBeNull();
  });
  it("Bash 입력은 명령 글(relay 는 글 그대로, JSON 이면 command)", () => {
    expect(inputText({ name: "Bash", input: "git status" })).toBe("git status");
    expect(inputText({ name: "Bash", input: JSON.stringify({ command: "pnpm build", description: "빌드" }) })).toBe("pnpm build");
    expect(inputText({ name: "Read", input: JSON.stringify({ file_path: "a" }, null, 2) })).toContain("file_path");
  });
});

describe("요청 글 끝 첨부 줄 → 파일 칩(계약 6)", () => {
  it("끝의 「첨부 파일: <절대 경로>」 줄들을 떼어 낸다", () => {
    const text = ["이 파일들 봐 줘", "", "첨부 파일: /Users/a/files/u1/메모.md", "첨부 파일: /Users/a/files/u2/설계서.pdf"].join("\n");
    expect(splitAttachments(text)).toEqual({ text: "이 파일들 봐 줘", files: ["/Users/a/files/u1/메모.md", "/Users/a/files/u2/설계서.pdf"] });
  });
  it("경로가 아니거나 끝이 아니면 그대로", () => {
    expect(splitAttachments("첨부 파일: 없음").files).toEqual([]);
    expect(splitAttachments(["첨부 파일: /a/b.md", "더 할 말"].join("\n")).files).toEqual([]);
    expect(splitAttachments("그냥 글")).toEqual({ text: "그냥 글", files: [] });
  });
});

describe("직전 지시(O-114)", () => {
  const tops = [{ id: "a", top: -900 }, { id: "b", top: -200 }, { id: "c", top: 60 }];
  it("화면 위로 지나간 가장 가까운 지시. 이미 그 지시에 맞춰져 있으면 하나 더 앞", () => {
    expect([askAbove(tops, 60), askAbove(tops, 300), askAbove(tops, -200), askAbove(tops, -900)]).toEqual(["b", "c", "a", null]);
  });
});

describe("이전 쪽을 붙여도 읽던 차례의 열쇠는 그대로(O-112)", () => {
  const held = (): HeldKeys => ({ of: new Map(), n: 0 });
  const grow = (prev: Turn[], items: TranscriptItem[]) => reuseTurns(prev, toTurns(items));

  it("지시를 찾아 이름표가 바뀌어도 열쇠는 같고, 그 앞의 새 첫 차례는 다른 열쇠", () => {
    const h = held();
    const one = toTurns([said("a2", "이어서"), user("q2", "다음")]);
    const k1 = turnKeys([], one, h);
    const two = grow(one, [said("a1", "살펴봅니다"), said("a2", "이어서"), user("q2", "다음")]);
    const k2 = turnKeys(one, two, h);
    expect(k2).toEqual(k1);
    const three = grow(two, [said("a0", "더 앞"), user("q1", "시작"), said("a1", "살펴봅니다"), said("a2", "이어서"), user("q2", "다음")]);
    const k3 = turnKeys(two, three, h);
    expect(three.map((t) => t.id)).toEqual(["start", "q1", "q2"]);
    expect(k3.slice(1)).toEqual(k1);
    expect(new Set(k3).size).toBe(3);
  });
  it("새 글이 끝에 붙는 것만으로는 바뀌지 않는다", () => {
    const h = held();
    const one = toTurns([user("q1", "시작"), said("a1", "네")]);
    const two = grow(one, [user("q1", "시작"), said("a1", "네"), said("a2", "끝")]);
    expect(turnKeys(one, two, h)).toEqual(turnKeys([], one, held()));
  });
});
