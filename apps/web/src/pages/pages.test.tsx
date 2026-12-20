// 주제 쪽(O-72) 웹: 본문 조판(근거 번호·추론·이전엔·내 줄), 찾기 「주제」 묶음, 기록 자료의 갈 곳, 대화 칩, 쪽 시트 그림. 지어낸 자료만.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { findGroups, loadTalkItems, pageItems, sourceItems } from "../otto/find.tsx";
import { citeTarget, PageBody, PageChips, panelSum, Proposals } from "./page-sheet.tsx";
import { bodyLines, onPageSheet, openPageSheet, pageNoteOf, type PageView } from "./pages-api.ts";

const VIEW: PageView = {
  page: {
    id: 3,
    kind: "person",
    title: "홍길동",
    summary: "대학 친구.",
    body: "## 알고 있는 것\n- 같이 산책했다 [c:11]\n- 커피를 좋아한다 [f:4][c:11]\n- 아마 다음 달에 이사할 것\n- 이전엔 서울에 살았다 [c:12]\n- 홍길동은 대학 친구",
    userLines: ["- 홍길동은 대학 친구"],
    aliases: ["홍길동", "길동"],
    status: "active",
    createdBy: "seed",
    dirtyAt: null,
    rewrittenAt: "2030-03-02T02:00:00.000Z",
    createdAt: "2030-01-01T00:00:00.000Z",
    updatedAt: "2030-03-02T02:00:00.000Z",
    sourceCount: 4,
    pendingCount: 1,
  },
  cites: [
    { marker: "c:11", id: 7, kind: "diary", ref: "rec_diary:2", title: "산책", at: "2030-02-21", url: null },
    { marker: "f:4", id: 4, kind: "fact", ref: "memory_facts:4", title: "커피", at: "2030-01-02", url: null },
    { marker: "c:12", id: null, kind: "gone", ref: "rec_memo:9", title: "옛 메모", at: "2030-01-05", url: null },
  ],
  links: [{ id: 5, title: "별빛앱", kind: "project", relation: "같이 만듦" }],
  revisions: [{ id: 1, by: "otto", at: "2030-03-02T02:00:00.000Z", changes: ["산책 더함 [c:11]"], sources: 1 }],
  records: [{ app: "ledger", label: "가계부", filter: { terms: "@aliases" }, last30: { count: 2, sum: 27000 }, prev30: { count: 1, sum: 7000 }, unit: "won", total: 3, recent: [{ id: 9, date: "2030-02-28", line: "지출 20,000원 · 식비 · 홍길동 밥값" }] }],
};

describe("본문 조판", () => {
  it("근거는 처음 나온 차례로 번호, 근거 없는 줄은 추론, 「이전엔」은 지난 주장, 내 줄은 표시", () => {
    const { lines, order } = bodyLines(VIEW.page.body, VIEW.page.userLines);
    expect(order).toEqual(["c:11", "f:4", "c:12"]);
    const ls = lines.filter((l) => l.kind === "line");
    expect(ls[1]!.cites.map((c) => c.n)).toEqual([2, 1]);
    expect(ls.map((l) => [l.inferred, l.past, l.mine])).toEqual([
      [false, false, false],
      [false, false, false],
      [true, false, false],
      [false, true, false],
      [false, false, true],
    ]);
  });

  it("쪽 시트: 요약·기록 칸(코드 숫자)·근거 번호·추론 표지·각주·이어진 쪽·자료 수", () => {
    const html = renderToStaticMarkup(<PageBody view={VIEW} onCite={() => {}} onEdit={() => {}} onHistory={() => {}} />);
    expect(html).toContain("대학 친구.");
    expect(html).toContain("지난 30일 2건");
    expect(html).toContain("27,000원");
    expect(html).toContain("홍길동 밥값");
    expect(html).toContain("OTTO의 추론");
    expect(html).toContain("내가 씀");
    expect(html).toContain("page-line--past");
    expect(html).toContain("사라진 자료");
    expect(html).toContain("별빛앱");
    expect(html).toContain("자료 4개");
    expect(html).toContain("최근 바뀐 것");
    expect(panelSum({ unit: "km" }, 5)).toBe("5km");
  });

  it("근거 갈 곳: 일기는 기록장, 기억·사라진 자료는 없음, 대화 말은 대화 시트", () => {
    expect(citeTarget(VIEW.cites[0]!, "2030-03-02")?.href).toMatch(/^#\/records/);
    expect(citeTarget(VIEW.cites[1]!, "2030-03-02")).toBeNull();
    expect(citeTarget(VIEW.cites[2]!, "2030-03-02")).toBeNull();
    expect(citeTarget({ marker: "c:1", id: 1, kind: "chat", ref: "messages:m1", title: "말", at: "2030-03-01T01:00:00Z", url: null, threadId: "t1" }, "2030-03-02")?.message).toEqual({ id: "m1", threadId: "t1" });
  });
});

describe("찾기 「주제」 묶음·기록 자료", () => {
  it("쪽은 말 다음 묶음, 누르면 쪽 시트(action)", async () => {
    const rows = await loadTalkItems("길동", Date.parse("2030-03-02T00:00:00Z"), async () => ({ hits: [] }), async () => ({ pages: [{ id: 3, kind: "person", title: "홍길동", summary: "대학 친구.", sourceCount: 4 }] }));
    expect(rows[0]!.kind).toBe("page");
    expect(rows[0]!.action).toEqual({ type: "page", id: 3 });
    expect(findGroups([], "길동", [], "", rows).map((g) => g.label)).toEqual(["주제"]);
    expect(pageItems([])).toEqual([]);
  });
  it("기록 자료: 운동·여행은 기록장 그 줄, 가계부 하루 묶음은 그 날", () => {
    const [w, l, r] = sourceItems(
      [
        { id: 1, kind: "workout", ref: "rec_workout:5", title: "달리기", at: "2030-02-25", snippet: "", url: null },
        { id: 2, kind: "ledger", ref: "rec_ledger:day:2030-02-27", title: "가계부 2030-02-27", at: "2030-02-27", snippet: "", url: null },
        { id: 3, kind: "record", ref: "custom_rows:8", title: "책장", at: "2030-02-20", snippet: "", url: null },
      ],
      "2030-03-02",
    );
    expect(w!.id).toBe("r:workout/5");
    expect(w!.href).toMatch(/2030-02-25/);
    expect(w!.sub).toMatch(/^운동/);
    expect(l!.href).toMatch(/2030-02-27/);
    expect(r!.href).toMatch(/2030-02-20/);
  });
});

describe("대화 칩·제안", () => {
  it("meta.pageNote 만 칩으로, 제안 수는 「물어볼 것」", () => {
    expect(pageNoteOf({ briefing: true })).toBeNull();
    const n = pageNoteOf({ pageNote: "attach", pages: [{ id: 3, title: "홍길동" }, { bad: 1 }], proposals: [{ id: 1 }] })!;
    expect(n.pages).toEqual([{ id: 3, title: "홍길동" }]);
    const html = renderToStaticMarkup(<PageChips pages={n.pages} proposals={n.proposals} />);
    expect(html).toContain("홍길동");
    expect(html).toContain("물어볼 것 1");
    expect(renderToStaticMarkup(<PageChips pages={[]} />)).toBe("");
  });
  it("제안 목록: 새 쪽·합치기 문장과 받기·버리기", () => {
    const html = renderToStaticMarkup(
      <Proposals
        onClose={() => {}}
        initial={[
          { id: 1, kind: "new", title: "물방울", pageKind: "project", pageId: null, otherPageId: null, reason: "사실 3개", createdAt: "" },
          { id: 2, kind: "merge", title: "", pageKind: null, pageId: 1, otherPageId: 2, pageTitle: "가", otherTitle: "나", reason: "", createdAt: "" },
        ]}
      />,
    );
    expect(html).toContain("새 프로젝트 쪽 「물방울」을 만들까요?");
    expect(html).toContain("「가」와 「나」를 한 쪽으로 합칠까요?");
    expect(html).toContain("받기");
  });
  it("쪽 시트 열기 이벤트", () => {
    const target = new EventTarget();
    const got: unknown[] = [];
    const off = onPageSheet((d) => got.push(d), target);
    openPageSheet({ id: 3 }, target);
    off();
    openPageSheet({ id: 4 }, target);
    expect(got).toEqual([{ id: 3 }]);
  });
});

describe("합치기 되돌리기·정리 상태(O-74)", () => {
  it("품은 합치기는 「합친 쪽」 줄과 되돌리기, 되돌린 것은 안 보임", () => {
    const v: PageView = { ...VIEW, merges: [{ id: 7, gone: { id: 9, title: "길동이" }, at: "2030-03-02T02:00:00.000Z", undoable: true, undoneAt: null }, { id: 6, gone: { id: 8, title: "옛 이름" }, at: "2030-03-01T02:00:00.000Z", undoable: false, undoneAt: "2030-03-01T03:00:00.000Z" }] };
    const html = renderToStaticMarkup(<PageBody view={v} onCite={() => {}} onUndoMerge={async () => true} />);
    expect(html).toContain("합친 쪽");
    expect(html).toContain("「길동이」을 합침");
    expect(html).toContain("되돌리기");
    expect(html).not.toContain("옛 이름");
    expect(renderToStaticMarkup(<PageBody view={VIEW} onCite={() => {}} />)).not.toContain("합친 쪽");
  });
  it("제안 목록 아래 정리 상태 한 줄(코드가 센 숫자)", () => {
    const health = { pages: { active: 40 }, duplicates: { openPairs: 3, rate: 0.15 }, merges: { total: 2, undone: 1, wrongRate: 0.5 }, sources: { unused: 800, attachable: 900, unusedRate: 0.889 }, attach: { attached: 10, movedLater: 1, accuracyProxy: 0.9 } };
    const html = renderToStaticMarkup(<Proposals onClose={() => {}} initial={[]} health={health} />);
    expect(html).toContain("물어볼 것이 없어요.");
    expect(html).toContain("쪽 40개 · 겹침 의심 3 · 합치기 2(되돌림 1) · 안 붙은 자료 89% · 나중에 옮긴 붙임 1");
  });
});
