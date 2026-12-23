// 심부름(O-31) — 묶음·한 줄·#프로젝트 꼬리표 · 첫 화면(입력·세 장·빈 자리) · 대화 머리(물음·승인·결과) · 자리 숫자 · 찾기.
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AsideRoutine, TaskChat } from "./api.ts";
import { ErrandsHome, ErrandsSpace } from "./errands.tsx";
import { seenByOpening, errandGroups, errandLine, errandSummary, errandExamples, errandTag, routineWhen } from "./errands-model.ts";
import { ChatHead } from "./tasks-view.tsx";
import { placeAlerts } from "./shell/place-row.tsx";
import { errandItems } from "./palette.ts";

const now = Date.parse("2026-12-11T05:00:00Z");
const chat = (id: string, o: Partial<TaskChat> = {}): TaskChat => ({
  id,
  asideId: "ses",
  account: null,
  source: "otto",
  projectId: null,
  title: `심부름 ${id}`,
  status: "done",
  error: null,
  progress: null,
  turnAt: "2026-12-11T04:00:00Z",
  createdAt: "2026-12-11T03:00:00Z",
  updatedAt: "2026-12-11T04:30:00Z",
  ...o,
});

describe("묶음·한 줄", () => {
  it("확인 필요 → 하는 중 → 끝남(멈춤 포함), 묶음 안은 최근 것 먼저. state 가 없는 옛 core 는 실패만 확인 필요", () => {
    const g = errandGroups([
      chat("a", { updatedAt: "2026-12-11T04:10:00Z" }),
      chat("b", { status: "running", state: "running", turnAt: "2026-12-11T04:50:00Z" }),
      chat("c", { status: "done", state: "check", why: "asks", ask: "어느 날로 할까요?", updatedAt: "2026-12-11T04:20:00Z" }),
      chat("d", { status: "failed", updatedAt: "2026-12-11T04:40:00Z" }),
      chat("e", { status: "stopped", updatedAt: "2026-12-11T04:45:00Z" }),
      chat("f", { status: "running", state: "running", turnAt: "2026-12-11T04:55:00Z" }),
    ]);
    expect(g.check.map((c) => c.id)).toEqual(["d", "c"]);
    expect(g.running.map((c) => c.id)).toEqual(["f", "b"]);
    expect(g.done.map((c) => c.id)).toEqual(["e", "a"]);
  });
  it("errandLine: 물음·실패 까닭 / Aside 의 지금 한 줄 / 결과 한 줄 / 멈춤", () => {
    expect(errandLine(chat("x", { state: "check", ask: "결제할까요?" }))).toBe("결제할까요?");
    expect(errandLine(chat("x", { status: "failed", error: "로그인 필요" }))).toBe("로그인 필요");
    expect(errandLine(chat("x", { status: "running", progress: "지도 여는 중" }))).toBe("지도 여는 중");
    expect(errandLine(chat("x", { status: "running" }))).toBe("시작했어요");
    expect(errandLine(chat("x", { result: "세 곳을 찾았어요" }))).toBe("세 곳을 찾았어요");
    expect(errandLine(chat("x", { status: "stopped" }))).toBe("멈췄어요");
  });
  it("errandTag: 맨 앞 #프로젝트(이름 길게 맞춤)만 묶고, 모르는 이름·꼬리표 없음은 null(글 그대로)", () => {
    const ps = [
      { id: "p1", name: "이사 준비", archivedAt: null },
      { id: "p2", name: "이사", archivedAt: null },
    ];
    expect(errandTag("#이사 준비 업체 견적 비교해 줘", ps)).toEqual({ projectId: "p1", name: "이사 준비", body: "업체 견적 비교해 줘" });
    expect(errandTag("#이사 박스 주문", ps)).toEqual({ projectId: "p2", name: "이사", body: "박스 주문" });
    expect(errandTag("#없음 뭔가", ps)).toBeNull();
    expect(errandTag("주말 갈 곳 찾아 줘", ps)).toBeNull();
  });
  it("errandSummary: 확인 필요 n → 하는 중 n → 조용해요", () => {
    expect(errandSummary({ check: 2, running: 1 })).toBe("확인 필요 2");
    expect(errandSummary({ check: 0, running: 1 })).toBe("하는 중 1");
    expect(errandSummary({ check: 0, running: 0 })).toBe("조용해요");
    expect(errandSummary(null)).toBe("");
  });
});

describe("첫 화면", () => {
  const data = {
    available: true,
    chats: [
      chat("done1", { title: "주말 아이랑 갈 곳", state: "done", result: "서울숲 놀이터 등 세 곳을 찾았어요", projectId: "p1" }),
      chat("run1", { title: "하프 마라톤 접수", status: "running", state: "running", progress: "대회 일정 페이지 여는 중" }),
      chat("ask1", { title: "기저귀 주문", state: "check", why: "consent", ask: "장바구니에 담았어요. 결제할까요?" }),
    ],
    scripts: [],
  };
  const home = (d: Parameters<typeof ErrandsHome>[0]["data"]) => renderToStaticMarkup(<ErrandsHome data={d} now={now} projects={[{ id: "p1", name: "가족", archivedAt: null }]} onReload={() => {}} onError={() => {}} />);
  it("맨 위 명조 입력 「무엇을 시킬까요?」 + 글이 없으면 ↑ 없음 + #프로젝트 안내, 아래 세 장 차례", () => {
    const h = home(data);
    expect(h).toContain('placeholder="무엇을 시킬까요?"');
    expect(h).toContain("errand-ask__input");
    expect(h).not.toContain("errand-ask__send");
    expect(h).toContain("#프로젝트 를 쓰면");
    expect(h).toMatch(/확인 필요 1<.*기저귀 주문.*승인 필요.*결제할까요\?.*하는 중 1<.*하프 마라톤 접수.*tasks-state__pulse.*대회 일정 페이지 여는 중.*끝남<.*주말 아이랑 갈 곳.*서울숲 놀이터 등 세 곳을 찾았어요.*가족/s);
    expect(h).toContain('href="#/errands/c/ask1"');
    // 「내 차례」 말 없음(O-30)
    expect(h).not.toContain("내 차례");
  });
  it("비었으면 명조 한 문장 + 예시 셋(버튼 — 누르면 입력칸에 채움), 읽는 중이면 빈 지면", () => {
    const h = home({ available: true, chats: [], scripts: [] });
    expect(h).toContain("아직 시킨 심부름이 없어요.");
    expect(errandExamples()).toHaveLength(3);
    for (const x of errandExamples()) expect(h).toContain(x);
    expect(h.match(/class="d-empty__example t-body"/g)).toHaveLength(3);
    expect(home(null)).toContain('class="tasks-wait" aria-busy="true"');
  });
  it("Aside 에 닿지 않으면 입력 아래 한 줄(인주)", () => {
    expect(home({ ...data, available: false })).toContain("지금은 Aside 에 닿지 않아요");
  });
  it("#/errands 첫 자리는 이 화면, #/errands/c/<id> 는 대화", () => {
    const h = renderToStaticMarkup(<ErrandsSpace path={[]} list={data} signal={0} now={now} onListChanged={() => {}} onError={() => {}} />);
    expect(h).toContain('aria-label="ASIDE"');
  });
});

describe("대화 머리", () => {
  it("Aside 가 물으면 「확인 필요 · 물음」 + 물음 한 줄 + 「답하기」 · 「확인함」", () => {
    const h = renderToStaticMarkup(<ChatHead chat={chat("q", { state: "check", why: "asks", ask: "어느 날로 할까요?" })} onSeen={() => {}} />);
    expect(h).toMatch(/data-state="check">확인 필요 · 물음<.*>답하기<.*>확인함<.*tasks-head__why tasks-head__why--ask">어느 날로 할까요\?</s);
    expect(h).not.toContain("tasks-result");
  });
  it("결제·보내기·로그인 물음은 「승인 필요」 + 답을 보내야만 이어 간다는 caption(대신 답하는 단추 없음)", () => {
    const h = renderToStaticMarkup(<ChatHead chat={chat("q", { state: "check", why: "consent", ask: "결제할까요?" })} onSeen={() => {}} />);
    expect(h).toContain("확인 필요 · 승인 필요");
    expect(h).toContain("결제·보내기·로그인은 답을 보내야만 Aside 가 이어서 해요.");
    expect(h).not.toMatch(/>(허락|승인|결제)</);
  });
  it("실패는 열어 보면 확인한 것(O-96) — 까닭과 「이어서 말하기」는 남고 「확인 필요」는 사라진다", () => {
    const h = renderToStaticMarkup(<ChatHead chat={chat("f", { status: "failed", state: "done", settled: true, why: "failed", error: "한 번에 30분을 넘겨 멈췄습니다" })} onSeen={() => {}} />);
    expect(h).toContain("한 번에 30분을 넘겨 멈췄습니다");
    expect(h).toContain("이어서 말하기");
    expect(h).not.toContain("확인 필요");
    expect(h).not.toContain(">확인함<");
  });
  it("열기만 해서 내려가는 것은 실패뿐 — 물음·승인 필요·끝남은 아니다", () => {
    const of = (o: object) => seenByOpening(chat("x", o));
    expect([of({ status: "failed", state: "check", why: "failed" }), of({ state: "check", why: "asks" }), of({ state: "check", why: "consent" }), of({ status: "failed", state: "done", settled: true, why: "failed" }), of({ state: "done" })]).toEqual([true, false, false, false, false]);
  });
  it("끝났으면 결과 한 줄이 표제 아래 lead", () => {
    const h = renderToStaticMarkup(<ChatHead chat={chat("d", { state: "done", result: "세 곳을 찾았어요" })} />);
    expect(h).toMatch(/t-lead tasks-result">세 곳을 찾았어요</);
  });
});

describe("자리 줄 · 목차 · 찾기", () => {
  const none = { home: null, momo: null, ccWaiting: 0, ccError: false, nanalog: 0 };
  it("심부름 자리 숫자 = 확인 필요 수만(하는 중은 숫자 없음)", () => {
    expect(placeAlerts(none, { errandsCheck: 2 }).errands).toEqual({ kind: "count", n: 2, label: "확인 필요 2" });
    expect(placeAlerts(none, { errandsCheck: 0 }).errands).toBeNull();
  });
  it("찾기: 심부름 줄(제목 · 상태 낱말 · 대화 주소), 물음·결과 글로도 걸림", () => {
    const it = errandItems([chat("a", { state: "check", ask: "결제할까요?" }), chat("b", { status: "running", state: "running" })]);
    expect(it[0]).toMatchObject({ id: "e:a", kind: "errand", title: "심부름 a", hint: "확인 필요", href: "#/errands/c/a", tone: "waiting" });
    expect(it[0]!.keywords).toContain("결제할까요?");
    expect(it[1]).toMatchObject({ hint: "하는 중", tone: "working" });
  });
  it("넓은 본문: 루틴은 오른쪽 단, 본문은 가운데, 목록 화면은 폭을 채운다(O-105)", () => {
    const css = readFileSync(new URL("./errands.css", import.meta.url), "utf8");
    expect(css).toMatch(/@container errands \(min-width: 900px\)/);
    expect(css).toMatch(/\.errands-side\.errands-side \{\s*grid-column: 2;\s*grid-row: 1 \/ -1;/);
    const shell = readFileSync(new URL("./shell/shell.css", import.meta.url), "utf8");
    // 본문을 왼쪽에 붙이던 규칙(O-93)이 돌아오지 않게
    expect(shell).not.toMatch(/\.shell-screen :is\([^{]*\{\s*margin-left: 0;/);
    expect(shell).toMatch(/:is\(\.errands, \.inbox, [^{]*\{\s*max-width: calc\(var\(--fill\) \+ 2 \* var\(--gutter\)\);/);
  });
  it("폰 아래 메뉴는 다섯 칸, 돌은 누름 칸 44 폭(O-100)", () => {
    const css = readFileSync(new URL("./shell/shell.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.shell-bar \{[^}]*repeat\(5, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/\.shell-tab__stone \{[^}]*width: 44px/);
    // 자판이 올라온 동안만 비킨다
    expect(css).toMatch(/:root\[data-kb\] \.shell-bar \{\s*display: none/);
  });

});

describe("프로필별 화면 · 고정 · 루틴(O-45)", () => {
  const A = "u0:a";
  const B = "u1:b";
  const routine = (id: string, o: Partial<AsideRoutine> = {}): AsideRoutine => ({ id, account: A, name: `루틴 ${id}`, when: "매주 화요일 08:54", paused: false, nextAt: "2026-12-11T23:54:00Z", last: null, chatId: null, ...o });
  const data = {
    available: true,
    profiles: { defaultAccount: A, profiles: [{ account: A, label: "첫째", email: "first@x.test", connected: true }, { account: B, label: "둘째", email: "second@x.test", connected: true }] },
    chats: [
      chat("a1", { account: A, title: "첫째 일", state: "done" }),
      chat("a2", { account: A, title: "고정한 일", state: "check", why: "asks", ask: "할까요?", pinnedAt: "2026-12-11T00:00:00Z" }),
      chat("b1", { account: B, title: "둘째 일", state: "check", why: "asks", ask: "언제요?" }),
    ],
    scripts: [],
    routines: [routine("r1", { chatId: "a1", last: { at: "2026-12-07T23:54:00Z", running: false, result: "예약했어요" } }), routine("r2", { account: B, name: "둘째 루틴" })],
  };
  it("기본은 고른(없으면 기본) 프로필 것만 — 다른 프로필의 확인 필요는 낱말 위 점", () => {
    const h = renderToStaticMarkup(<ErrandsHome data={data} now={now} onReload={() => {}} onError={() => {}} />);
    expect(h).toMatch(/role="tab" data-id="u0:a" aria-selected="true"[^>]*class="d-rail__item t-ui">first</);
    expect(h).toMatch(/data-id="u1:b" aria-selected="false"[^>]*d-rail__item--dot">second</);
    expect(h).toContain(">모두<");
    expect(h).toContain("first 에게 시켜요");
    expect(h).toContain("첫째 일");
    expect(h).not.toContain("둘째 일");
    expect(h).not.toContain("둘째 루틴");
  });
  it("장 차례: 고정(확인 필요여도 여기) → 루틴 → 끝남. 루틴 줄은 때·다음·지난번 결과", () => {
    const h = renderToStaticMarkup(<ErrandsHome data={data} now={now} onReload={() => {}} onError={() => {}} />);
    expect(h).toMatch(/>고정<.*고정한 일.*물음.*>루틴<.*루틴 r1.*매주 화요일 08:54 · 다음 내일 08:54.*지난번 12월 8일 \(화\) 08:54 · 예약했어요.*>끝남<.*첫째 일/s);
    expect(h).not.toContain("확인 필요 1");
    expect(h).toContain('aria-label="첫째 일 손질(고정 · 이름)"');
  });
  it("프로필이 하나면 낱말 줄 없이 모두", () => {
    const one = { ...data, profiles: { ...data.profiles, profiles: data.profiles.profiles.slice(0, 1) } };
    const h = renderToStaticMarkup(<ErrandsHome data={one} now={now} onReload={() => {}} onError={() => {}} />);
    expect(h).not.toContain('role="tab"');
    expect(h).toContain("둘째 일");
  });
  it("routineWhen: 쉬는 중이면 다음 없음", () => {
    expect(routineWhen(routine("x", { paused: true }), now)).toBe("매주 화요일 08:54");
    expect(routineWhen(routine("x", { when: "" }), now)).toBe("다음 내일 08:54");
  });
});
