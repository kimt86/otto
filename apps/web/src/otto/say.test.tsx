// PC 대화 한 장(O-98) 시험 — 지어낸 값만.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CcSession, Message } from "../api.ts";
import { SessionsContext } from "../sessions.tsx";
import type { PageData } from "./bundle.tsx";
import { JumpStrip } from "./bundle.tsx";
import { TurnList } from "./conversation.tsx";
import { buildTurns } from "./conversation-model.ts";
import { answerOf, answerText, barsOf, daySlots, isOptionTile, jumpsOf, pageRows, waitsMe } from "./say-model.ts";

const S1 = { host: "h", sessionId: "s1" };
const msg = (id: string, role: "user" | "assistant", content: string, hm: string, meta: Record<string, unknown> | null = null, day = "2030-03-04"): Message =>
  ({ id, threadId: "t", role, content, status: "complete", createdAt: `${day}T${hm}:00.000Z`, meta, tools: [], artifacts: [] }) as unknown as Message;
const report = (id: string, hm: string, content: string, src = S1, day?: string) => msg(id, "assistant", content, hm, { report: true, source: src }, day);
const ASKS = [{ q: "둘 곳", options: [{ label: "가게", facts: [["값", "없음"]] as [string, string][] }, { label: "바깥", facts: [] }], best: "바깥" }];
const FACES = { r3: { asks: ASKS } };
const MSGS = [
  msg("b1", "assistant", "오늘은 비었어요.", "01:00", { briefing: true }),
  report("r1", "01:10", "`가게` 세션이 첫 일을 마쳤어요.\n\n- **사진:** 줄였어요.\n- **순서:** 바꿨어요."),
  msg("u1", "user", "고마워", "01:20"),
  report("r2", "01:30", "`가게` 세션이 둘째 일을 마쳤어요."),
  report("x1", "01:40", "다른 세션 일이에요.", { host: "h", sessionId: "s2" }),
  report("r3", "01:50", "`가게` 세션이 사진 기능을 만들었어요.\n\n둘 곳을 정해 주세요."),
];
const session = { ...S1, name: "가게", workspace: "가게", title: "", cwd: "/x/가게", state: "waiting_input", lastPromptAt: "2030-03-04T00:00:00.000Z" } as unknown as CcSession;
const page = (messages: Message[], over: Partial<PageData> = {}): PageData => ({ faces: FACES, messages, toSession: async () => {}, toOtto: () => {}, ...over });
const draw = (messages: Message[], o: { sessions?: CcSession[]; foundId?: string; compact?: boolean } = {}) =>
  renderToStaticMarkup(
    <SessionsContext.Provider value={o.sessions ?? [session]}>
      <TurnList turns={buildTurns(messages, [], [], "t")} draft={null} page={page(messages)} foundId={o.foundId ?? null} now={Date.parse("2030-03-04T03:00:00Z")} compact={o.compact ?? false} />
    </SessionsContext.Provider>,
  );

describe("pageRows", () => {
  it("같은 날 같은 세션의 보고는 가장 새 보고 자리에 하나. 날이 다르면 따로, 실패한 말은 묶지 않는다", () => {
    const bad = { ...report("e1", "01:55", ""), status: "error" } as Message;
    const rows = pageRows(buildTurns([report("y1", "01:00", "어제 일.", S1, "2030-03-03"), ...MSGS, bad], [], [], "t"));
    expect(rows.map((r) => (r.kind === "bundle" ? r.b.items.map((x) => x.id).join("+") : r.turn.id))).toEqual(["y1", "b1", "u1", "x1", "r1+r2+r3", "e1"]);
  });
  it("건너뛰기: 브리핑 · 세션 · 내 말. 갈 곳이 적으면 없다", () => {
    const js = jumpsOf(pageRows(buildTurns(MSGS, [], [], "t")));
    expect(js.map((j) => [j.kind, j.id])).toEqual([["briefing", "b1"], ["session", "x1"], ["session", "r3"], ["me", "u1"]]);
    expect(jumpsOf(pageRows(buildTurns(MSGS.slice(0, 2), [], [], "t")))).toEqual([]);
    const h = renderToStaticMarkup(<SessionsContext.Provider value={[session]}><JumpStrip jumps={js} page={page(MSGS)} go={() => {}} /></SessionsContext.Provider>);
    expect(h).toContain("답 기다림");
  });
});

describe("답", () => {
  const r3 = MSGS.at(-1)!;
  const sent = (to = S1, hm = "02:00") => msg("s", "user", "둘 곳: 「바깥」로 정했어요.", hm, { ccSent: { ...to, name: "가게" } });
  it("그 세션에 바로 보낸 말만 답이다. 다음 보고 뒤의 말은 아니다", () => {
    expect(answerOf(r3, ASKS, [...MSGS, sent()])?.chosen).toEqual(["바깥"]);
    expect(answerOf(r3, ASKS, [...MSGS, sent({ host: "h", sessionId: "s2" })])).toBeNull();
    expect(answerOf(r3, ASKS, [...MSGS, msg("u", "user", "「바깥」", "02:00")])).toBeNull();
    expect(answerOf(r3, ASKS, [...MSGS, sent()], "2030-03-04T01:55:00.000Z")).toBeNull();
    // OTTO 의 말이면 OTTO 에게 한 말
    const o = msg("o", "assistant", "골라 주세요.", "01:00");
    expect(answerOf(o, ASKS, [o, sent(), msg("u", "user", "「가게」로", "02:10")])?.chosen).toEqual(["가게"]);
  });
  it("기다림: 답했거나, 세션 화면에서 말을 걸었거나, 끝난 세션이면 아니다", () => {
    const f = FACES.r3;
    expect(waitsMe(r3, f, null, session)).toBe(true);
    expect(waitsMe(r3, f, answerOf(r3, ASKS, [sent()]), session)).toBe(false);
    expect(waitsMe(r3, f, null, { state: "working", lastPromptAt: "2030-03-04T02:00:00.000Z" })).toBe(false);
    expect(waitsMe(r3, f, null, { state: "ended", lastPromptAt: null })).toBe(false);
    expect(waitsMe(r3, undefined, null, session)).toBe(false);
    expect(waitsMe({ ...r3, content: "만들었어요.\n\n**결정하실 것:** 색을 골라 주세요." }, undefined, null, session)).toBe(true);
  });
  it("보낼 글: 고른 물음만", () => {
    expect(answerText([...ASKS, { q: "색", options: [] }], ["가게", undefined], (q, l) => `${q}=${l}`)).toBe("둘 곳=가게");
  });
});

describe("그리기", () => {
  it("판 하나에 새 보고가 펼쳐지고, 이름은 판 머리에만", () => {
    const h = draw(MSGS);
    expect(h.match(/data-bundle=/g)).toHaveLength(2);
    expect(h).toContain("사진 기능을 만들었어요.</h3>");
    expect(h).toContain("내 답 기다림");
    expect(h.match(/<button type="button" class="say-opt"/g)).toHaveLength(2);
    expect(h).not.toContain('data-msg="r1"');
  });
  it("찾기가 가리킨 지난 보고가 펼쳐지고, 지난 물음은 누를 수 없다", () => {
    const h = draw([...MSGS, report("r4", "02:30", "`가게` 세션이 끝냈어요.")], { foundId: "r3" });
    expect(h).toContain('data-msg="r3"');
    expect(h).not.toContain('<button type="button" class="say-opt"');
    expect(draw(MSGS, { foundId: "r1" })).toContain(">사진</h4>");
  });
  it("세션이 목록에 없으면 답 보내기가 없다. 답 하나(peek)는 예전 모양", () => {
    const h = draw(MSGS, { sessions: [] });
    expect(h).toContain("<h3>가게</h3>");
    expect(h).not.toContain('<button type="button" class="say-opt"');
    expect(draw(MSGS, { compact: true })).not.toContain("say-");
  });
  it("안 보이는 보고에 걸린 승인은 판 아래에 남는다", () => {
    const turns = buildTurns(MSGS, [], [], "t").map((x) => (x.id === "r1" && x.kind === "otto" ? { ...x, receipts: [{ key: "ap:1", what: "할 일 넣을까요", where: "표 사기", state: "asked" as const, approvalId: "1" }] } : x));
    const h = renderToStaticMarkup(<SessionsContext.Provider value={[session]}><TurnList turns={turns} draft={null} page={page(MSGS)} /></SessionsContext.Provider>);
    expect(h).toContain("표 사기");
  });
});

it("막대: 단위가 같은 수만", () => {
  expect(barsOf("3.8초", "1.1초")).toEqual([100, 29]);
  expect(barsOf("1,000개", "2,000개")).toEqual([50, 100]);
  expect(barsOf("1037", "99+")).toBeNull();
});
it("하루 눈금: 겹치는 이름표는 아래 줄로", () => {
  const d = daySlots([{ at: "15:00", name: "가" }, { at: "15:20", name: "나" }, { at: "19:30", name: "다" }]);
  expect([d.from, d.to, d.lanes]).toEqual([14, 22, 2]);
  expect(d.slots.map((s) => s.lane)).toEqual([0, 1, 0]);
  expect(daySlots([{ at: "00:10", name: "가" }, { at: "23:30", name: "나" }]).slots.every((s) => s.left + s.width <= 100.01)).toBe(true);
});
it("고를 것 카드와 같은 칸은 한 번만", () => {
  expect([isOptionTile("1 가게", ASKS), isOptionTile("바깥", ASKS), isOptionTile("추천", ASKS), isOptionTile("", ASKS)]).toEqual([true, false, false, false]);
});
