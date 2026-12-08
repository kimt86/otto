// 대화 기록 해석·읽기. 줄 모양은 Claude Code 2.1.302 기록에서 본 구조를 따르되 내용은 지어낸 것.
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseEntry, readTranscript, SessionNames, TranscriptFinder, unwrapPasted } from "./transcript.ts";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), "otto-transcript-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

let n = 0;
const base = () => ({ uuid: `u${++n}`, timestamp: `2026-10-18T09:00:${String(n % 60).padStart(2, "0")}.000Z`, isSidechain: false, sessionId: "s" });
const user = (content: unknown, extra: object = {}) => ({ ...base(), type: "user", message: { role: "user", content }, ...extra });
const assistant = (content: unknown[]) => ({ ...base(), type: "assistant", message: { role: "assistant", content } });

describe("기록 한 줄 해석", () => {
  it("요청 글·답 글·도구 사용과 결과를 칸으로 바꾸고, thinking 은 뺀다", () => {
    expect(parseEntry(user("테스트 돌려 줘"))).toMatchObject([{ kind: "user", text: "테스트 돌려 줘", images: [] }]);
    const a = parseEntry(
      assistant([
        { type: "thinking", thinking: "", signature: "x" },
        { type: "text", text: "## 결과\n- 통과" },
        { type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "pnpm test", description: "테스트" } },
      ]),
    );
    expect(a).toMatchObject([
      { kind: "assistant", text: "## 결과\n- 통과" },
      { kind: "tool", toolUseId: "toolu_1", name: "Bash", summary: "테스트 — pnpm test", input: "pnpm test" },
    ]);
    const r = parseEntry(user([{ type: "tool_result", tool_use_id: "toolu_1", content: "ok", is_error: false }]));
    expect(r).toMatchObject([{ kind: "result", toolUseId: "toolu_1", text: "ok", isError: false }]);
  });

  it("질문(AskUserQuestion): 요약은 첫 질문, 결과에는 고른 답을 담는다", () => {
    const questions = [{ question: "어떤 방식?", header: "방식", options: [{ label: "A", description: "" }], multiSelect: false }, { question: "범위?", header: "", options: [], multiSelect: true }];
    expect(parseEntry(assistant([{ type: "tool_use", id: "toolu_q", name: "AskUserQuestion", input: { questions } }]))).toMatchObject([{ kind: "tool", summary: "어떤 방식? 외 1개" }]);
    const r = parseEntry({
      ...user([{ type: "tool_result", tool_use_id: "toolu_q", content: 'Your questions have been answered: "어떤 방식?"="A".' }]),
      toolUseResult: { questions, answers: { "어떤 방식?": "A", "범위?": ["사진", "글"] }, annotations: {} },
    });
    expect(r).toMatchObject([{ kind: "result", toolUseId: "toolu_q", answers: { "어떤 방식?": "A", "범위?": "사진, 글" } }]);
  });

  describe("붙여넣은 긴 글의 감싸개는 벗긴다(2.1.296~2.1.305 실측 모양 — 닫는 태그에도 같은 id)", () => {
    const wrap = (id: string, body: string) => `\n\n<pasted_content id="${id}">\n${body}\n</pasted_content id="${id}">\n`;
    const code = "고쳐 줘:\n```ts\nconst a = 1;\n  return `<b>${a}</b>`;\n```\n\n끝 줄";

    it("글 전체가 붙여넣기면 원문 그대로(여러 줄·코드 블록·들여쓰기·빈 줄)", () => {
      const [item] = parseEntry(user(wrap("37e5", code)));
      expect(item).toMatchObject({ kind: "user", text: code });
      expect((item as { text: string }).text).not.toContain("pasted_content");
    });

    it("사진과 함께 온 요청도(글 칸이 배열)", () => {
      const r = parseEntry(user([{ type: "text", text: `[Image #1]${wrap("a1b2", "1줄\n2줄\n3줄\n4줄")}` }, { type: "image", source: { type: "base64", media_type: "image/png", data: "QUJD" } }]));
      expect(r).toMatchObject([{ kind: "user", text: "[Image #1]\n\n1줄\n2줄\n3줄\n4줄" }]);
    });

    it("쳐 넣은 글 뒤에 붙인 것·여러 덩어리도 내용만 남는다", () => {
      expect(parseEntry(user(`앞${wrap("0001", "가\n나")}뒤${wrap("0002", "다\n라")}`))).toMatchObject([{ kind: "user", text: "앞\n\n가\n나뒤\n\n다\n라" }]);
    });

    it("내용에 다른 id 의 태그 글이 있으면 그것은 내용으로 둔다", () => {
      const inner = '예시: <pasted_content id="ffff">\nx\n</pasted_content id="ffff">';
      expect(parseEntry(user(wrap("9c93", inner)))).toMatchObject([{ kind: "user", text: inner }]);
    });

    it("작업 중에 보낸 요청(queued_command)도", () => {
      const q = { ...base(), type: "attachment", attachment: { type: "queued_command", prompt: wrap("c281", code), origin: { kind: "human" } } };
      expect(parseEntry(q)).toMatchObject([{ kind: "user", text: code }]);
    });

    it("감싸개가 없는 글은 그대로(짧은 글·태그 비슷한 글·닫는 태그가 없는 것)", () => {
      expect(unwrapPasted("  테스트 돌려 줘\n")).toBe("  테스트 돌려 줘\n");
      expect(unwrapPasted("<pasted_content> 라는 태그가 뭐야?")).toBe("<pasted_content> 라는 태그가 뭐야?");
      const open = '<pasted_content id="aaaa">\n반쪽';
      expect(unwrapPasted(open)).toBe(open);
    });
  });

  it("사진이 든 요청은 글과 사진을 함께 담는다", () => {
    const r = parseEntry(user([{ type: "text", text: "[Image #1] 이거 봐 줘" }, { type: "image", source: { type: "base64", media_type: "image/png", data: "QUJD" } }]));
    expect(r).toEqual([expect.objectContaining({ kind: "user", text: "[Image #1] 이거 봐 줘", images: [{ mime: "image/png", data: "QUJD" }] })]);
  });

  it("부가 정보·서브에이전트·시스템 차례는 빼고, 중단·요약·슬래시 명령은 알아보게 바꾼다", () => {
    expect(parseEntry(user("[Image: source: /x.png]", { isMeta: true }))).toEqual([]);
    expect(parseEntry({ ...user("안쪽 일"), isSidechain: true })).toEqual([]);
    expect(parseEntry(user("<system-reminder>x</system-reminder>"))).toEqual([]);
    expect(parseEntry(user("<task-notification>\n<task-id>1</task-id></task-notification>"))).toEqual([]);
    expect(parseEntry(user("요약본", { isCompactSummary: true }))).toEqual([]);
    expect(parseEntry(user([{ type: "text", text: "[Request interrupted by user for tool use]" }]))).toMatchObject([{ kind: "notice", text: "중단함" }]);
    expect(parseEntry({ ...base(), type: "system", subtype: "compact_boundary" })).toMatchObject([{ kind: "notice" }]);
    expect(parseEntry({ ...base(), type: "system", subtype: "turn_duration" })).toEqual([]);
    expect(parseEntry(user("<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>"))).toMatchObject([
      { kind: "user", text: "/model opus" },
    ]);
    expect(parseEntry({ ...base(), type: "last-prompt", lastPrompt: "x" })).toEqual([]);
  });

  it("작업 중에 보낸 요청(queued_command)은 사람이 보낸 것만 요청으로 보인다", () => {
    const q = (prompt: string, kind: string) => ({ ...base(), type: "attachment", attachment: { type: "queued_command", prompt, origin: { kind } } });
    expect(parseEntry(q("이것도 해 줘", "human"))).toMatchObject([{ kind: "user", text: "이것도 해 줘" }]);
    expect(parseEntry(q("<task-notification>x</task-notification>", "human"))).toEqual([]);
    expect(parseEntry(q("보고", "task"))).toEqual([]);
  });

  it("도구 결과가 길면 앞부분만 보내고 원래 길이를 알린다. 요청·답은 자르지 않는다", () => {
    const long = "가".repeat(20_000);
    expect(parseEntry(user([{ type: "tool_result", tool_use_id: "t", content: [{ type: "text", text: long }] }]))[0]).toMatchObject({ truncated: 20_000 });
    expect((parseEntry(assistant([{ type: "text", text: long }]))[0] as { text: string }).text).toHaveLength(20_000);
    expect((parseEntry(user(long))[0] as { text: string }).text).toHaveLength(20_000);
  });
});

describe("기록 파일 읽기", () => {
  const write = (lines: object[]) => {
    const f = path.join(tmp(), "s.jsonl");
    writeFileSync(f, lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
    return f;
  };
  const texts = (items: { kind: string; text?: string }[]) => items.map((i) => i.text);

  it("끝에서부터 limit 칸, before 로 이전 쪽을 이어 읽으면 빠짐없이 이어진다", async () => {
    // 덩어리(256KB) 경계를 여러 번 넘도록 긴 줄을 섞는다
    const lines: object[] = Array.from({ length: 300 }, (_, i) => (i % 2 ? assistant([{ type: "text", text: `답 ${i} ${"x".repeat(3000)}` }]) : user(`요청 ${i}`)));
    lines.splice(5, 0, { ...base(), type: "file-history-snapshot" }, { ...base(), type: "system", subtype: "turn_duration" });
    const f = write(lines);
    const first = await readTranscript(f, { limit: 50 });
    expect(first.items).toHaveLength(50);
    expect((first.items.at(-1) as { text: string }).text).toMatch(/^답 299/);
    const all = [...first.items];
    let page = first;
    while (page.start > 0) {
      page = await readTranscript(f, { before: page.start, limit: 50 });
      all.unshift(...page.items);
    }
    expect(all).toHaveLength(300);
    expect(texts(all).map((t) => t!.split(" ").slice(0, 2).join(" "))).toEqual(Array.from({ length: 300 }, (_, i) => `${i % 2 ? "답" : "요청"} ${i}`));
  });

  it("after 는 그 뒤에 붙은 줄만, 아직 쓰는 중인 끝줄은 빼고 다음에 다시 읽는다", async () => {
    const f = write([user("하나"), assistant([{ type: "text", text: "둘" }])]);
    const p1 = await readTranscript(f, { limit: 50 });
    expect(texts(p1.items)).toEqual(["하나", "둘"]);
    const tail = JSON.stringify(assistant([{ type: "text", text: "셋" }]));
    appendFileSync(f, tail.slice(0, 20));
    const p2 = await readTranscript(f, { after: p1.end, limit: 50 });
    expect(p2.items).toEqual([]);
    expect(p2.end).toBe(p1.end);
    // 끝에서 읽을 때도 덜 쓰인 줄은 뺀다
    expect(texts((await readTranscript(f, { limit: 50 })).items)).toEqual(["하나", "둘"]);
    appendFileSync(f, `${tail.slice(20)}\n`);
    const p3 = await readTranscript(f, { after: p2.end, limit: 50 });
    expect(texts(p3.items)).toEqual(["셋"]);
  });

  it("사진이 많으면 한 쪽에 담는 사진 크기를 제한하고 나머지는 자리만 남긴다", async () => {
    const big = "A".repeat(1_500_000);
    const f = write(Array.from({ length: 5 }, () => user([{ type: "text", text: "[Image #1]" }, { type: "image", source: { type: "base64", media_type: "image/jpeg", data: big } }])));
    const p = await readTranscript(f, { limit: 50 });
    const withData = p.items.filter((i) => i.kind === "user" && i.images[0]?.data);
    expect(withData).toHaveLength(2);
    // 가장 최근 것부터 담는다
    expect(p.items.at(-1)).toMatchObject({ images: [{ data: big }] });
    expect(p.items[0]).toMatchObject({ images: [{ mime: "image/jpeg" }] });
    expect((p.items[0] as { images: { data?: string }[] }).images[0]!.data).toBeUndefined();
  });

  it("세션 ID 로 프로젝트 폴더 안의 기록을 찾고, 이상한 ID 는 찾지 않는다", () => {
    const root = tmp();
    const id = "74361415-9bcd-45f7-9056-8038e5c9583d";
    mkdirSync(path.join(root, "-Users-x-proj"));
    writeFileSync(path.join(root, "-Users-x-proj", `${id}.jsonl`), "");
    const finder = new TranscriptFinder(root);
    expect(finder.find(id)).toBe(path.join(root, "-Users-x-proj", `${id}.jsonl`));
    expect(finder.find("../../etc/passwd")).toBeNull();
    expect(finder.find("74361415-9bcd-45f7-9056-000000000000")).toBeNull();
  });
});

describe("세션 이름(/rename)", () => {
  const named = (t: string) => `${JSON.stringify({ type: "custom-title", customTitle: t, sessionId: "s" })}\n`;

  it("마지막 custom-title 이 이름이고, 다음에는 새로 붙은 줄만 읽는다", async () => {
    const f = path.join(tmp(), "s.jsonl");
    writeFileSync(f, `${JSON.stringify(user("안녕"))}\n${named("첫 이름")}${JSON.stringify(user("한글 ".repeat(1000)))}\n${named("wakka-bot-builder")}`);
    const names = new SessionNames();
    expect(names.cached(f)).toBeUndefined();
    expect(await names.refresh(f)).toBe("wakka-bot-builder");
    expect(names.cached(f)).toBe("wakka-bot-builder");
    // 아직 쓰는 중인 줄은 읽지 않고, 끝맺으면 그때 반영
    const next = named("새 이름");
    appendFileSync(f, next.slice(0, 30));
    expect(await names.refresh(f)).toBe("wakka-bot-builder");
    appendFileSync(f, next.slice(30));
    expect(await names.refresh(f)).toBe("새 이름");
    appendFileSync(f, `${JSON.stringify(user("이름 없는 줄"))}\n`);
    expect(await names.refresh(f)).toBe("새 이름");
  });

  it("이름을 붙인 적 없으면 없음, 4MB 넘는 한 줄도 건너뛰고 끝까지 읽는다", async () => {
    const f = path.join(tmp(), "s.jsonl");
    writeFileSync(f, `${JSON.stringify(user([{ type: "image", source: { type: "base64", media_type: "image/png", data: "가".repeat(2_000_000) } }]))}\n`);
    const names = new SessionNames();
    expect(await names.refresh(f)).toBeUndefined();
    appendFileSync(f, named("사진 다음"));
    expect(await names.refresh(f)).toBe("사진 다음");
    // 처음부터 읽어도 같다
    expect(await new SessionNames().refresh(f)).toBe("사진 다음");
  });
});
