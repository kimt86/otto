// 들은 대화 화면 첫 그리기(talks-view.tsx — 서버 렌더, effect 는 안 돈다): 카드 무리·단추·보낸 뒤·실패 모양.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CardItem, TalkCard } from "./api.ts";
import { TalkFolded, TalkOpenCard } from "./talks-view.tsx";

const NOW = Date.parse("2026-10-24T05:30:00.000Z");
const html = (el: React.ReactElement) => renderToStaticMarkup(el);
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const item = (key: string, o: Partial<CardItem> = {}): CardItem => ({ key, title: `줄 ${key}`, text: null, due: null, time: null, estimated: false, kindHint: null, refs: [], status: "new", target: null, result: null, message: null, ...o });
const meeting: TalkCard = {
  groupId: 38,
  kind: "meeting",
  title: "주간 회의 — 새 장비 반입",
  startedAt: "2026-10-24T01:00:00.000Z",
  endedAt: "2026-10-24T01:48:00.000Z",
  durationMin: 48,
  summary: "다음 달 4일 새 장비가 들어온다.",
  record: [
    { label: "주제", value: "새 서버 장비 반입" },
    { label: "정한 것", value: ["랙 정리는 사용자", "계정 목록은 이 선임"] },
  ],
  todos: [item("t0", { title: "랙 두 칸 비우기", due: "2026-11-03" }), item("t1", { title: "반입 신청서", due: "2026-10-28" })],
  events: [item("e0", { title: "장비 반입", due: "2026-11-04", time: "10:00", estimated: true, refs: [5] })],
  nanalog: [item("n0", { text: "랙 정리는 내가 맡았어", kindHint: "메모" })],
  theirs: [{ who: "이 선임", text: "계정 목록을 금요일까지 돌리기로", refs: [] }],
  minutesDoc: item("m0", { title: "회의록" }),
  refs: [{ id: 5, at: "2026-10-24T01:07:00.000Z", speaker: "2", text: "다음 달 4일 오전에 들어온대요." }],
  state: "open",
  dismissedAt: null,
  openUntil: "2026-10-31T01:48:00.000Z",
};
const noop = () => {};

describe("편 카드", () => {
  const h = html(<TalkOpenCard card={meeting} now={NOW} onCard={noop} onError={noop} />);
  const t = text(h);
  it("종류·시각·제목·기록 칸", () => {
    expect(t).toContain("회의");
    expect(t).toContain("10:00–10:48, 48분");
    expect(t).toContain("주간 회의 — 새 장비 반입");
    expect(h).toContain("<dt>정한 것</dt>");
    expect(h).toMatch(/<li>랙 정리는 사용자<\/li>/);
  });
  it("무리 아래 보내기 단추(고른 수), 상대 것은 단추 없음, 회의록 저장, 근거 문장, 치우기", () => {
    expect(t).toContain("할 일에 넣기 2개");
    expect(t).toContain("캘린더에 넣기 1개");
    expect(t).toContain("나날로그로 보내기 1개");
    expect(t).toContain("회의록 저장");
    expect(t).toContain("날짜를 어림함 — 10:07 말에서");
    expect(t).toContain("근거 문장 1개");
    expect(t).toContain("안 누르면 7일 뒤 저절로 「정리한 대화」로");
    expect(t).toContain("치우기");
    const theirs = h.slice(h.indexOf('aria-label="상대가 하기로 한 것"'), h.indexOf('aria-label="나날로그 재료"'));
    expect(theirs).toContain("이 선임");
    expect(theirs).not.toContain("<button");
    // 고르기 칸은 체크 상자(누르는 칸 44px — talks.css .tk-pick)
    expect((h.match(/role="checkbox" aria-checked="true"/g) ?? []).length).toBe(4);
  });
  it("보낸 줄 ✓·문서 링크, 실패 줄 까닭 + 다시 보내기, 다 보낸 무리는 단추 없음", () => {
    const c: TalkCard = {
      ...meeting,
      todos: meeting.todos.map((x) => ({ ...x, status: "sent", target: "tasks", result: "Google 할 일" })),
      nanalog: [item("n0", { text: "랙 정리", kindHint: "메모", status: "failed", target: "nanalog", message: "나날로그 설정에서 inbox 시트를 만들어 주세요" })],
      minutesDoc: item("m0", { status: "sent", target: "minutes", result: "https://docs.google.com/document/d/x/edit" }),
    };
    const s = html(<TalkOpenCard card={c} now={NOW} onCard={noop} onError={noop} />);
    const st = text(s);
    expect(st).toContain("할 일에 넣음 ✓");
    expect(st).not.toContain("할 일에 넣기");
    expect(st).toContain("못 보냄");
    expect(st).toContain("나날로그 설정에서 inbox 시트를 만들어 주세요");
    expect(st).toContain("다시 보내기");
    expect(st).not.toContain("나날로그로 보내기");
    expect(st).toContain("회의록 저장함 ✓");
    expect(s).toContain('href="https://docs.google.com/document/d/x/edit"');
  });
  it("치운 카드는 되돌리기", () => {
    const s = text(html(<TalkOpenCard card={{ ...meeting, state: "done", dismissedAt: "2026-10-24T06:00:00.000Z" }} now={NOW} onCard={noop} onError={noop} />));
    expect(s).toContain("되돌리기");
    expect(s).not.toContain("치우기");
  });
});

describe("접힌 카드", () => {
  it("폰·기록: 상세 링크, PC: 그 자리 펴기 단추", () => {
    expect(html(<TalkFolded card={meeting} now={NOW} />)).toMatch(/^<a class="tk tk__open" href="#\/heard\/talks\/38"/);
    expect(html(<TalkFolded card={meeting} now={NOW} onOpen={noop} />)).toMatch(/^<button type="button" class="tk tk__open" aria-expanded="false"/);
    expect(text(html(<TalkFolded card={meeting} now={NOW} />))).toContain("할 일 2 일정 1 나날로그 1 회의록 1");
  });
});
