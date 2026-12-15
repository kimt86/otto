// 실시간 회의록·대화록(2026-11-16, 11-17 바뀐 것만 받기): 언제 묻나 · 새 말만 보내나 · 바뀐 것 합치기 · 지어낸 숫자 · 대화가 끝날 때·바뀔 때
import { describe, expect, it } from "vitest";
import {
  applyDelta,
  CLOSE_RETRY_MS,
  dropUnheardNumbers,
  EVERY_MS,
  LiveNotesTeller,
  MAX_POINTS,
  MIN_LINES,
  MIN_NEW,
  notesMarkdown,
  notesOutline,
  notesPrompt,
  parseDelta,
  SUMMARY_EVERY_MS,
  type LiveNotes,
  type NotesBody,
  type NotesInput,
} from "./live-notes.ts";

const T0 = Date.parse("2026-11-16T05:00:00Z");
/** 처음 쓰는 답(바뀐 것 — 전부 더하기) */
const answer = (o: Record<string, unknown> = {}) =>
  JSON.stringify({
    kind: "meeting",
    title: "주간 회의 — 납품 일정",
    summary: "납품을 다음 주 화요일로 미루기로 했다.",
    points: [{ topic: "납품 일정", add: ["화요일로 미룸", "견적 320만 원 유지"] }],
    decisions: ["납품 다음 주 화요일"],
    todos: [{ who: "나", what: "거래처에 메일", due: "내일까지" }],
    questions: ["검수는 누가 하나"],
    ...o,
  });
const body = (): NotesBody => applyDelta(null, parseDelta(answer())!);

/** 가짜 대화: 문장 n 개(번호 1..n), 닫힘 여부 */
function world() {
  const w = {
    now: T0,
    conv: 7,
    n: 0,
    closed: false,
    text: (k: number) => `이것은 받아쓴 말 ${k} 번째 문장입니다`,
    asks: [] as string[],
    sent: [] as (LiveNotes | null)[],
    reply: answer(),
    fail: false,
  };
  const teller = new LiveNotesTeller({
    ask: async (_s, p) => {
      w.asks.push(p);
      if (w.fail) throw new Error("모델 실패");
      return w.reply;
    },
    input: (_d, since): NotesInput | null => {
      if (w.n === 0) return null;
      // 닫힌 뒤엔 since 의 대화만 준다(새 대화 없음)
      if (w.closed && (!since || since.conversationId !== w.conv)) return null;
      const from = since && since.conversationId === w.conv ? since.segmentId : 0;
      const talk = Array.from({ length: w.n - from }, (_, i) => `[14:0${i % 10} 사람1] ${w.text(from + i + 1)}`);
      return { conversationId: w.conv, startedAt: T0 - 600_000, lines: w.n, lastSegmentId: w.n, newLines: w.n - from, talk, closed: w.closed };
    },
    send: (_d, n) => void w.sent.push(n),
    now: () => w.now,
  });
  return { w, teller, tick: () => teller.tick(["dev"]) };
}

describe("언제 쓰나", () => {
  it(`문장이 ${MIN_LINES}개 넘어야 시작하고, 그 뒤엔 ${EVERY_MS / 1000}초마다 새 문장이 ${MIN_NEW}개 넘을 때만`, async () => {
    const { w, tick, teller } = world();
    w.n = MIN_LINES - 1;
    await tick();
    expect(w.asks).toHaveLength(0);
    w.n = MIN_LINES;
    await tick();
    expect(w.asks).toHaveLength(1);
    expect(w.sent.at(-1)).toMatchObject({ kind: "meeting", title: "주간 회의 — 납품 일정", lines: MIN_LINES, ended: false, conversationId: 7 });
    expect(teller.current("dev")?.topics[0]?.points).toEqual(["화요일로 미룸"]); // 320 은 받아쓴 말에 없어 그 줄이 빠진다
    // 바로 다음 틱: 새 문장은 넉넉해도 시간이 모자람
    w.n += 5;
    w.now += EVERY_MS - 1;
    await tick();
    expect(w.asks).toHaveLength(1);
    // 시간이 지났어도 새 문장이 모자라면 안 묻는다
    w.n = MIN_LINES + MIN_NEW - 1;
    w.now = T0 + EVERY_MS + 1;
    await tick();
    expect(w.asks).toHaveLength(1);
    w.n = MIN_LINES + MIN_NEW;
    await tick();
    expect(w.asks).toHaveLength(2);
  });

  it("새 문장 수가 차도 맞장구뿐이면(글자 수가 모자라면) 묻지 않는다", async () => {
    const { w, tick } = world();
    w.n = MIN_LINES;
    await tick();
    w.text = () => "네";
    w.n += 5;
    w.now += EVERY_MS + 1;
    await tick();
    expect(w.asks).toHaveLength(1);
  });

  it("두 번째부터는 지금까지의 기록(줄글) + 그 뒤 새 말만 보낸다(대화 전체를 다시 보내지 않는다)", async () => {
    const { w, tick } = world();
    w.n = 6;
    await tick();
    expect(w.asks[0]).toContain("(아직 없음 — 처음 쓴다)");
    expect(w.asks[0]).toContain("이번에는 kind·title·summary 를 꼭 쓴다.");
    expect(w.asks[0]).toContain("말 1 번째");
    w.n = 10;
    w.now += EVERY_MS + 1;
    await tick();
    const p = w.asks[1]!;
    expect(p).toContain("회의록 · 주간 회의 — 납품 일정");
    expect(p).toContain("[주제] 납품 일정\n- 화요일로 미룸");
    expect(p).toContain("말 7 번째");
    expect(p).toContain("말 10 번째");
    expect(p).not.toContain("말 6 번째");
    // 요약은 처음과 SUMMARY_EVERY_MS 마다만 새로 쓰게 한다
    expect(p).toContain("이번에는 kind·title·summary 를 쓰지 않는다.");
    w.n = 14;
    w.now = T0 + Math.max(SUMMARY_EVERY_MS, 2 * (EVERY_MS + 1));
    await tick();
    expect(w.asks[2]).toContain("summary 도 새로 쓴다");
  });

  it("바뀐 것만 받아 합친다: 더할 줄은 그 주제에, 뺄 줄은 빼고 — 바뀐 것이 없으면({}) 화면에 보내지 않는다", async () => {
    const { w, tick, teller } = world();
    w.n = 6;
    await tick();
    const at = teller.current("dev")!.at;
    w.reply = JSON.stringify({ points: [{ topic: "납품 일정", add: ["거래처에 알림"] }, { topic: "홈페이지", add: ["시안 두 개"] }], drop: ["검수는 누가 하나"] });
    w.n = 9;
    w.now += EVERY_MS + 1;
    await tick();
    const n = teller.current("dev")!;
    expect(n.topics).toEqual([
      { title: "납품 일정", points: ["화요일로 미룸", "거래처에 알림"] },
      { title: "홈페이지", points: ["시안 두 개"] },
    ]);
    expect(n.questions).toEqual([]);
    expect([n.title, n.summary, n.decisions]).toEqual(["주간 회의 — 납품 일정", "납품을 다음 주 화요일로 미루기로 했다.", ["납품 다음 주 화요일"]]);
    expect(n.at).not.toBe(at);
    expect(w.sent).toHaveLength(2);
    // 더할 것이 없다는 답: 보내지 않고 고친 시각도 그대로, 반영한 문장 수만 는다. 다음엔 그 뒤 말부터 준다
    w.reply = "{}";
    w.n = 12;
    w.now += EVERY_MS + 1;
    await tick();
    expect(w.sent).toHaveLength(2);
    expect(teller.current("dev")).toMatchObject({ at: n.at, lines: 12, topics: n.topics });
    w.n = 15;
    w.now += EVERY_MS + 1;
    await tick();
    expect(w.asks.at(-1)).toContain("말 13 번째");
    expect(w.asks.at(-1)).not.toContain("말 12 번째");
  });

  it("모델이 실패하거나 답이 깨지면 앞 기록을 그대로 두고, 다음에 같은 말부터 다시 준다", async () => {
    const { w, tick, teller } = world();
    w.n = 6;
    await tick();
    const first = teller.current("dev");
    w.n = 10;
    w.now += EVERY_MS + 1;
    w.fail = true;
    await tick();
    expect(teller.current("dev")).toEqual(first);
    w.fail = false;
    w.reply = "죄송합니다";
    w.now += EVERY_MS + 1;
    await tick();
    expect(teller.current("dev")).toEqual(first);
    w.reply = JSON.stringify({ title: "고친 제목" });
    w.now += EVERY_MS + 1;
    await tick();
    expect(w.asks.at(-1)).toContain("말 7 번째");
    expect(teller.current("dev")?.title).toBe("고친 제목");
  });
});

describe("대화가 끝날 때·바뀔 때", () => {
  it("닫히면 남은 말로 한 번 더 묻고(요약도 새로) 「끝남」으로 — 기록은 남는다", async () => {
    const { w, tick, teller } = world();
    w.n = 8;
    await tick();
    w.n = 9; // 새 문장 1개(평소엔 모자람)
    w.closed = true;
    w.now += CLOSE_RETRY_MS + 1;
    w.reply = "{}";
    await tick();
    expect(w.asks).toHaveLength(2);
    expect(w.asks[1]).toContain("말 9 번째");
    expect(w.asks[1]).toContain("summary 도 새로 쓴다");
    expect(teller.current("dev")).toMatchObject({ ended: true, lines: 9 });
    expect(w.sent.at(-1)?.ended).toBe(true);
    // 그 뒤로는 다시 묻지 않는다
    w.now += 10 * 60_000;
    await tick();
    expect(w.asks).toHaveLength(2);
    expect(teller.current("dev")?.ended).toBe(true);
  });

  it("남은 말 없이 닫히면 묻지 않고 「끝남」만 표시한다", async () => {
    const { w, tick, teller } = world();
    w.n = 8;
    await tick();
    w.closed = true;
    w.now += CLOSE_RETRY_MS + 1;
    await tick();
    expect(w.asks).toHaveLength(1);
    expect(teller.current("dev")?.ended).toBe(true);
    expect(w.sent.at(-1)?.ended).toBe(true);
  });

  it("새 대화가 시작되면 지난 기록을 지우고(null) 처음부터 쓴다", async () => {
    const { w, tick, teller } = world();
    w.n = 8;
    await tick();
    w.conv = 8;
    w.n = 2;
    w.now += EVERY_MS + 1;
    await tick();
    expect(w.sent.at(-1)).toBeNull();
    expect(teller.current("dev")).toBeNull();
    w.n = 6;
    await tick();
    expect(w.asks.at(-1)).toContain("(아직 없음 — 처음 쓴다)");
    expect(teller.current("dev")?.conversationId).toBe(8);
  });

  it("짧게 끝난 대화(기록을 쓴 적 없음)는 아무것도 보내지 않는다", async () => {
    const { w, tick } = world();
    w.n = 3;
    await tick();
    w.closed = true;
    await tick();
    expect(w.asks).toHaveLength(0);
    expect(w.sent).toHaveLength(0);
  });
});

describe("모델 답 읽기·합치기", () => {
  it("parseDelta: JSON 이 아니면 null, 없는 칸·빈 글은 「그대로」, 길이는 자른다, 화자 번호는 맡은 사람으로 쓰지 않는다", () => {
    expect(parseDelta("모르겠습니다")).toBeNull();
    expect(parseDelta("{}")).toEqual({ points: [], decisions: [], todos: [], questions: [], drop: [] });
    const d = parseDelta(
      "```json\n" +
        JSON.stringify({
          kind: "회의",
          title: "",
          summary: "가".repeat(300),
          points: [{ topic: "주제", add: ["요점", ""] }, { topic: "", add: ["x"] }, { topic: "빈 것", add: [] }],
          decisions: "아님",
          todos: [{ what: "메일 보내기" }, { who: "형", what: "", due: "내일" }, { who: "사람2", what: "연락" }],
          drop: ["틀린 줄"],
        }) +
        "\n```",
    )!;
    expect(d.kind).toBeUndefined();
    expect(d.title).toBeUndefined();
    expect([...d.summary!]).toHaveLength(160);
    expect(d.points).toEqual([{ topic: "주제", add: ["요점"] }]);
    expect(d.decisions).toEqual([]);
    expect(d.todos).toEqual([
      { who: null, what: "메일 보내기", due: null },
      { who: null, what: "연락", due: null },
    ]);
    expect(d.drop).toEqual(["틀린 줄"]);
  });

  it("applyDelta: 같은 줄은 다시 넣지 않고, 할 일은 줄글 모양으로도 빼며, 줄이 다 빠진 주제는 없앤다. 넘치면 오래된 줄을 버린다", () => {
    const b = body();
    const same = applyDelta(b, parseDelta(JSON.stringify({ points: [{ topic: "납품  일정", add: ["화요일로 미룸."] }], decisions: ["납품 다음 주 화요일"], todos: [{ who: null, what: "거래처에 메일", due: null }] }))!);
    expect(same).toEqual(b);
    const gone = applyDelta(b, parseDelta(JSON.stringify({ drop: ["나: 거래처에 메일 (내일까지)", "화요일로 미룸", "견적 320만 원 유지"] }))!);
    expect(gone.todos).toEqual([]);
    expect(gone.topics).toEqual([]);
    expect(gone.decisions).toEqual(["납품 다음 주 화요일"]);
    const many = applyDelta(b, parseDelta(JSON.stringify({ points: [{ topic: "납품 일정", add: Array.from({ length: 5 }, (_, i) => `새 줄 ${i}`) }, { topic: "납품 일정", add: Array.from({ length: 5 }, (_, i) => `또 새 줄 ${i}`) }] }))!);
    expect(many.topics[0]!.points).toHaveLength(MAX_POINTS);
    expect(many.topics[0]!.points.at(-1)).toBe("또 새 줄 4");
    expect(many.topics[0]!.points).not.toContain("화요일로 미룸");
    // 처음(기록 없음)에 kind 가 없으면 대화록으로
    expect(applyDelta(null, parseDelta("{}")!)).toMatchObject({ kind: "talk", title: "", topics: [] });
  });

  it("받아쓴 말에 없는 숫자(두 자리 이상)가 든 줄은 뺀다 — 들은 숫자는 남긴다", () => {
    const r = dropUnheardNumbers(body(), new Set(["320"]));
    expect(r.dropped).toBe(0);
    expect(r.body.topics[0]!.points).toEqual(["화요일로 미룸", "견적 320만 원 유지"]);
    const bad = dropUnheardNumbers(applyDelta(null, parseDelta(answer({ decisions: ["예산 1,500만 원 확정", "납품 다음 주 화요일"], todos: [{ who: null, what: "보고", due: "11월 20일" }] }))!), new Set(["320"]));
    expect(bad.body.decisions).toEqual(["납품 다음 주 화요일"]);
    expect(bad.body.todos).toEqual([]);
    expect(bad.dropped).toBe(2);
  });
});

describe("글", () => {
  it("묻는 글: 캘린더 일정이 있으면 이름 짓기에 알려 준다", () => {
    const i: NotesInput = { conversationId: 1, startedAt: T0, lines: 6, lastSegmentId: 6, newLines: 6, talk: ["[14:00] 안녕"], closed: false, event: "주간 회의" };
    expect(notesPrompt(i, null)).toContain("지금 캘린더 일정은 「주간 회의」이다");
    expect(notesPrompt({ ...i, event: null }, null)).not.toContain("캘린더 일정은");
  });
  it("모델에 주는 지금까지의 기록(줄글)", () => {
    expect(notesOutline(body())).toBe(
      ["회의록 · 주간 회의 — 납품 일정", "요약: 납품을 다음 주 화요일로 미루기로 했다.", "[주제] 납품 일정", "- 화요일로 미룸", "- 견적 320만 원 유지", "[정한 것]", "- 납품 다음 주 화요일", "[할 일]", "- 나: 거래처에 메일 (내일까지)", "[남은 물음]", "- 검수는 누가 하나"].join("\n"),
    );
  });
  it("붙여 넣을 글(마크다운): 제목 · 요약 · 주제 · 정한 것 · 할 일 · 남은 물음", () => {
    expect(notesMarkdown(body())).toBe(
      ["# 주간 회의 — 납품 일정", "", "납품을 다음 주 화요일로 미루기로 했다.", "", "## 납품 일정", "- 화요일로 미룸", "- 견적 320만 원 유지", "", "## 정한 것", "- 납품 다음 주 화요일", "", "## 할 일", "- 나: 거래처에 메일 (내일까지)", "", "## 남은 물음", "- 검수는 누가 하나"].join("\n"),
    );
    expect(notesMarkdown({ kind: "talk", title: "", summary: "", topics: [], decisions: [], todos: [], questions: [] })).toBe("# 대화 요약");
  });
});
