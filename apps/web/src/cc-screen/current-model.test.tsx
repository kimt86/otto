// 세션 「정보」 판의 현재 상태(CURRENT.md) 읽기와 「답해야 할 것」 답하기 — 옛 docs.test.tsx 에서 옮김(O-24 로 문서 탭은 지웠다).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { askItems, bulletLines, currentUpdated, isStale, itemCount, parseCurrent } from "./current-model.ts";
import { currentView, SubagentsCard } from "./side-panel.tsx";
import { askQuestions, askReply } from "./ask-sheet.tsx";

const NOW = new Date(2026, 9, 26, 12, 0, 0).getTime();

describe("CURRENT", () => {
  const CUR = "지금 작업 상태 — 마지막 갱신 2026-10-26\n\n## 진행 중\n- 하나\n- 둘\n\n## 지금 상태\n- 상태\n\n## 남은 일\n- 남음\n\n## 사용자가 답해야 하는 것\n- 물음 1\n- 물음 2\n";

  it("네 칸, 답해야 할 것 수, 「없음」은 0, 갱신 날짜·3일 넘으면 오래됨", () => {
    const c = parseCurrent(CUR, NOW)!;
    expect(c.cards.map((x) => [x.key, x.count])).toEqual([
      ["doing", 2],
      ["now", 1],
      ["left", 1],
      ["ask", 2],
    ]);
    expect(c.askCount).toBe(2);
    expect(c.updated).toBe("2026-10-26");
    expect(c.stale).toBe(false);
    expect(parseCurrent(CUR.replace("- 물음 1\n- 물음 2\n", "없음\n"), NOW)!.askCount).toBe(0);
    expect(parseCurrent(CUR.replace("- 물음 1\n- 물음 2\n", "- 없음\n"), NOW)!.askCount).toBe(0);
    expect(itemCount(["- (없음)"])).toBe(0);
    expect(isStale("2026-10-23", NOW)).toBe(false);
    expect(isStale("2026-10-22", NOW)).toBe(true);
    expect(isStale(null, NOW)).toBe(false);
    expect(currentUpdated("# 상태\n갱신: 2026-10-20\n")).toBe("2026-10-20");
    // 앞 번호·문장 부호가 달라도 맞춘다, 「2) … :」 꼴도 같은 칸
    expect(parseCurrent("## 1. 진행 중:\n- a\n## 2) 사용자가 답해야 하는 것:\n- q\n", NOW)!.cards.map((x) => x.key)).toEqual(["doing", "ask"]);
    expect(parseCurrent("# 그냥\n## 다른\n", NOW)).toBeNull();
  });

  it("현재 상태 카드 요약: 갱신·오래됨·답해야 할 것·진행 중 앞 3줄, HANDOFF 는 제목·첫 문단", () => {
    // 2026-11-01 G8: 요약(문서에 없으면 빈칸) + 진행 중 제목 3개까지 + 답할 것 수
    const s = currentView({ path: "/p/momo/CURRENT.md", text: CUR.replace("- 둘\n", "- **둘** [링크](x.md)\n- 셋\n- 넷\n"), mtime: "2026-10-26T00:00:00Z" }, undefined, NOW);
    expect(s).toEqual({
      name: "CURRENT.md",
      at: "2026-10-26T00:00:00Z",
      stale: false,
      summary: [],
      summarySource: null,
      doing: [
        { title: "하나", note: null },
        { title: "둘 링크", note: null },
        { title: "셋", note: null },
      ],
      doingCount: 4,
      ask: 2,
      asks: [
        { text: "물음 1", rec: null, yesNo: false },
        { text: "물음 2", rec: null, yesNo: false },
      ],
    });
    const h = currentView({ path: "/p/x/HANDOFF.md", text: "# 인수인계\n\n첫 문단 **굵게**.\n\n둘째\n", mtime: "2026-10-26T00:00:00Z" }, null, NOW);
    expect(h).toMatchObject({ name: "HANDOFF.md", summary: ["인수인계", "첫 문단 굵게."], doing: [], ask: 0 });
    expect(bulletLines("- a\n```\n- b\n```\n- c", 5)).toEqual(["a", "c"]);
  });
});

describe("답해야 할 것 답하기", () => {
  const body = [
    "- 보관 지우기를 켤지(`MOMO_RETENTION_DELETE=1`). 지금은 dry-run",
    "- 상태 줄 100%로(추천, 사용자가 설정에서)",
    "- 콘텐츠 순서 정하기 — 추천: 짧은 것부터",
    "  이어 쓴 줄",
    "```",
    "- 코드 안 줄",
    "```",
    "- 없음",
  ].join("\n");
  it("항목: 들여 쓴 줄은 붙이고, 코드·「없음」은 빼고, 추천·「~할지」를 알아본다", () => {
    expect(askItems(body)).toEqual([
      { text: "보관 지우기를 켤지(MOMO_RETENTION_DELETE=1). 지금은 dry-run", rec: null, yesNo: true },
      { text: "상태 줄 100%로(추천, 사용자가 설정에서)", rec: "상태 줄 100%로", yesNo: false },
      { text: "콘텐츠 순서 정하기 — 추천: 짧은 것부터 이어 쓴 줄", rec: "짧은 것부터 이어 쓴 줄", yesNo: false },
    ]);
  });
  it("보기: 추천대로·하자/하지 말자·나중에, 답 글은 번호와 함께 한 번에, 나중에는 번호만", () => {
    const asks = askItems(body);
    const qs = askQuestions(asks);
    expect(qs.map((q) => q.options.map((o) => o.label))).toEqual([["하자", "하지 말자", "나중에", "삭제"], ["추천대로", "나중에", "삭제"], ["추천대로", "나중에", "삭제"]]);
    const text = askReply(asks, { [qs[0]!.question]: "하자", [qs[1]!.question]: "추천대로", [qs[2]!.question]: "나중에" })!;
    expect(text).toContain("CURRENT.md 「사용자가 답해야 하는 것」에 답합니다.");
    expect(text).toContain("1. 보관 지우기를 켤지(MOMO_RETENTION_DELETE=1). 지금은 dry-run\n   → 하자");
    expect(text).toContain("2. 상태 줄 100%로(추천, 사용자가 설정에서)\n   → 추천대로(상태 줄 100%로)");
    expect(text).toContain("나중에 답할 것: 3번");
    expect(askReply(asks, { [qs[0]!.question]: "나중에", [qs[1]!.question]: "나중에", [qs[2]!.question]: "나중에" })).toBeNull();
    expect(askReply(asks, { [qs[2]!.question]: "긴 글부터" })).toContain("3. 콘텐츠 순서 정하기 — 추천: 짧은 것부터 이어 쓴 줄\n   → 긴 글부터");
  });
  it("「삭제」: 오래돼 답이 필요 없는 질문 — 그 번호를 문서에서 지우라는 줄. 「삭제」만 골라도 보낸다(K7)", () => {
    const asks = askItems(body);
    const qs = askQuestions(asks);
    const only = askReply(asks, { [qs[0]!.question]: "삭제", [qs[1]!.question]: "나중에" })!;
    expect(only).not.toBeNull();
    expect(only).toContain("지울 것(답이 필요 없어짐): 1번 — 진행하지 말고 CURRENT.md 에서 그 줄만 지워 주세요.");
    expect(only).toContain("   1. 보관 지우기를 켤지");
    expect(only).toContain("나중에 답할 것: 2, 3번");
    expect(only).not.toContain("→");
    const mixed = askReply(asks, { [qs[0]!.question]: "삭제", [qs[1]!.question]: "추천대로" })!;
    expect(mixed).toContain("→ 추천대로(상태 줄 100%로)");
    expect(mixed).toContain("지울 것(답이 필요 없어짐): 1번");
    expect(mixed).toContain("답한 것은 반영해서 진행하고");
  });
  it("서브 에이전트: 끝난 것은 접힌 채(수만), 실행 중은 그대로", () => {
    const a = (id: string, state: "running" | "done", desc: string) => ({ id, state, description: desc, startedAt: "2026-10-27T00:00:00Z", ...(state === "done" ? { endedAt: "2026-10-27T00:01:00Z" } : {}) });
    const html = renderToStaticMarkup(<SubagentsCard subagents={[a("1", "running", "도는 일"), a("2", "done", "끝난 일"), a("3", "done", "끝난 일 둘")]} />);
    expect(html).toContain("도는 일");
    expect(html).not.toContain("끝난 일");
    // 끝난 것은 장 머리 오른쪽 낱말 「끝난 것 2」(누르면 펼침) — 화살표·접힌 줄 없음
    expect(html).toMatch(/<span class="d-word__text">끝난 것 2<\/span>/);
    expect(html).not.toContain("chevron");
    const allDone = renderToStaticMarkup(<SubagentsCard subagents={[a("2", "done", "끝난 일")]} />);
    expect(allDone).toContain("모두 끝남 · 1");
    expect(allDone).not.toContain("ccs-pn__rows");
  });
});

