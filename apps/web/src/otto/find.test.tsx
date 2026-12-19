// 찾기(D2-8, docs/design.md §5.6): 명조 입력 한 줄 + 결과 줄(OTTO와 나눈 말·프로젝트·기록). 보관함은 나오지 않는다. 대화 목록은 없다(O-69).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordData } from "../records/records-api.ts";
import { talkItems, type PaletteItem } from "../palette.ts";
import { FindBody, findAfterKey, findGroups, isFindKey, kindCaption, loadRecordItems, loadTalkItems, recordItems, sourceItems } from "./find.tsx";

const rec = (id: number, o: Record<string, unknown>): RecordData => ({ id, sourceLineId: null, extId: null, createdAt: "2026-12-08T03:00:00.000Z", updatedAt: "2026-12-08T03:00:00.000Z", ...o }) as RecordData;
const APPS = [
  { app: "ledger", label: "가계부", titleField: "memo", dateField: "date" },
  { app: "diary", label: "일기", titleField: "title", dateField: "date" },
  { app: "vault", label: "보관함", titleField: "title", dateField: "date" },
];

describe("기록 결과", () => {
  it("렌즈 낱말·날짜·금액·삶의 결, 보관함(모르는 앱)은 0", () => {
    const items = recordItems(APPS, {
      ledger: [rec(1, { memo: "러닝 양말", amount: 40000, date: "2026-10-04", category: "운동" })],
      diary: [rec(2, { title: "", bodyMd: "# 새벽 러닝\n상쾌했다", date: "2026-11-12" })],
      vault: [rec(3, { title: "러닝 크루 계좌 비밀번호", date: "2026-12-01" })],
    });
    expect(items.map((x) => [x.title, x.sub, x.hint, x.grain])).toEqual([
      ["러닝 양말", "돈 · 10월 4일", "40,000원", "money"],
      ["새벽 러닝", "글 · 11월 12일", undefined, "words"],
    ]);
    expect(items.some((x) => x.title.includes("비밀번호"))).toBe(false);
  });
  it("모으기도 보관함 앱은 부르지 않는다", async () => {
    const asked: string[] = [];
    const items = await loadRecordItems(Date.parse("2026-12-09T00:00:00Z"), {
      apps: async () => ({ apps: [...APPS.map((a) => ({ ...a, icon: "", fields: [], table: `rec_${a.app}` }))] }),
      list: async (app: string) => {
        asked.push(app);
        return { records: [rec(9, { memo: "커피", title: "비밀", date: "2026-12-08" })] };
      },
    });
    expect(asked).toEqual(["ledger", "diary"]);
    expect(items).toHaveLength(2);
  });
});

describe("찾기 창", () => {
  const items: PaletteItem[] = [{ id: "p:1", kind: "project", title: "러닝 크루 홈페이지", href: "#/workshop/projects/1" }];
  const hit = (id: string, text: string, main = true) => ({ id, threadId: main ? "main" : "side", role: "user" as const, createdAt: "2026-12-14T00:00:00.000Z", text, main });
  const NOW = Date.parse("2026-12-14T03:00:00Z");
  it("글로 찾으면 묶음(OTTO와 나눈 말 · 프로젝트 · 기록) 순서, 빈 글이면 최근에 간 곳만(대화 목록 없음 — O-69)", () => {
    const rec1: PaletteItem = { id: "r:ledger/1", kind: "record", title: "러닝 양말", sub: "돈 · 10월 4일", grain: "money", href: "#/records" };
    const talk = talkItems([hit("m1", "러닝 계획 같이 짜자")], NOW);
    expect(findGroups([...items, rec1], "러닝", [], "", talk).map((g) => [g.label, g.rows.length])).toEqual([
      ["OTTO와 나눈 말", 1],
      ["프로젝트", 1],
      ["기록", 1],
    ]);
    expect(findGroups(items, "", [])).toEqual([]);
    expect(findGroups(items, "", ["p:1"]).map((g) => g.label)).toEqual(["최근"]);
  });
  it("찾은 말 줄: 이름 = 그 말 둘레 글, 흐린 글 = 누가(따로 연 대화면 「따로 나눈 이야기」), 끝 글 = 시각. 고르면 그 말로(message)", () => {
    const [a, b] = talkItems([hit("m1", "치과 예약 언제였지?"), { ...hit("m2", "치과는 내일이에요", false), role: "assistant" as const }], NOW);
    expect([a!.title, a!.sub, a!.hint]).toEqual(["치과 예약 언제였지?", "나", "09:00"]);
    expect(b!.sub).toBe("OTTO · 따로 나눈 이야기");
    expect(b!.action).toEqual({ type: "message", id: "m2", threadId: "side" });
  });
  it("말 모으기는 GET /api/otto/search 한 번, 실패하면 빈 목록", async () => {
    const asked: string[] = [];
    const rows = await loadTalkItems(" 치과 ", NOW, async (q) => {
      asked.push(q);
      return { hits: [hit("m1", "치과")] };
    });
    expect(asked).toEqual(["치과"]);
    expect(rows.map((r) => r.id)).toEqual(["m:m1"]);
    expect(await loadTalkItems("x", NOW, async () => Promise.reject(new Error("x")))).toEqual([]);
    expect(await loadTalkItems("  ", NOW, async () => ({ hits: [hit("m1", "x")] }))).toEqual([]);
  });
  it("찾은 자료 줄(O-71): 종류 · 날짜 · 둘레 글, 누르면 원래 자리(기록장 그 날·그 줄, 들은 것 그 날, 영상 글, 대화 말)", () => {
    const src = (kind: string, ref: string, at: string, extra: Record<string, string> = {}) => ({ id: 1, kind, ref, title: "가짜 제목", at, snippet: "가짜 둘레", url: null, ...extra });
    const [diary, heard, video, chat, share, note] = sourceItems(
      [
        src("diary", "rec_diary:7", "2030-01-02"),
        src("heard", "listen_conversations:3", "2030-01-03T01:00:00.000Z"),
        src("video", "video:가짜 채널/2030-01-04_글.md", "2030-01-04"),
        src("chat", "messages:m9", "2030-01-05T01:00:00.000Z", { threadId: "main" }),
        src("share", "share:m8", "2030-01-05T02:00:00.000Z", { threadId: "main", messageId: "m8" }),
        src("notification", "phone_notifications:1", "2030-01-06T01:00:00.000Z"),
      ],
      "2030-02-01",
    );
    expect(diary).toMatchObject({ id: "r:diary/7", kind: "source", title: "가짜 제목", sub: "일기 · 1월 2일 · 가짜 둘레", href: "#/records/all/day/2030-01-02" });
    expect(heard!.href).toBe("#/heard/talks/day/2030-01-03");
    expect(video!.href).toBe("#/tools/youtube/p/%EA%B0%80%EC%A7%9C%20%EC%B1%84%EB%84%90/2030-01-04_%EA%B8%80.md");
    expect(chat!.action).toEqual({ type: "message", id: "m9", threadId: "main" });
    expect(share!.action).toEqual({ type: "message", id: "m8", threadId: "main" });
    expect(note!.href ?? note!.action).toBeUndefined();
    expect(findGroups([], "가짜", [], "", [diary!]).map((g) => g.label)).toEqual(["자료"]);
  });
  it("말·자료는 한 번에: 말 묶음 뒤에 자료", async () => {
    const rows = await loadTalkItems("치과", NOW, async () => ({ hits: [hit("m1", "치과")], sources: [{ id: 2, kind: "memo", ref: "rec_memo:2", title: "치과 메모", at: "2030-01-01", snippet: "", url: null }] }));
    expect(rows.map((r) => [r.id, r.kind])).toEqual([["m:m1", "conv"], ["r:memo/2", "source"]]);
  });
  it("명조 입력 한 줄(밑줄형) + 결과 줄, 아이콘 없음. 찾은 말 줄 앞은 OTTO 표", () => {
    const h = renderToStaticMarkup(
      <FindBody items={items} initialQuery="러닝" initialTalk={talkItems([hit("m1", "러닝 계획")], NOW)} initialRecords={[{ id: "r:ledger/1", kind: "record", title: "러닝 양말", grain: "money", href: "#/records" }]} onClose={() => {}} onAction={() => {}} />,
    );
    expect(h).toContain('class="otto-find__input"');
    expect(h).toContain('placeholder="무엇이든 찾기"');
    expect(h).toContain("otto-find__row");
    expect(h).toContain("otto-find__otto");
    expect(h).toContain("러닝 계획");
    expect(h).not.toContain("지난 대화");
    expect(h).not.toContain("d-icon");
    expect(h).not.toContain("ui-icon");
  });
  it("⌘K 는 어디서나, Ctrl+K 는 터미널 안이면 넘긴다", () => {
    const k = { key: "k", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
    expect(isFindKey(k, null)).toBe(true);
    expect(findAfterKey(k, null, true)).toBe(false);
    const term = { closest: (s: string) => (s === ".xterm" ? {} : null) } as unknown as Element;
    expect(isFindKey({ ...k, metaKey: false, ctrlKey: true }, term)).toBe(false);
  });
});

describe("최근 줄 caption(J2-5)", () => {
  it("무엇인지: 자리 · 렌즈 · 프로젝트 · 작업실 · 나와 OTTO", () => {
    expect(
      [
        kindCaption({ kind: "screen", href: "#/records" }),
        kindCaption({ kind: "screen", href: "#/records/money" }),
        kindCaption({ kind: "project", href: "#/workshop/projects/1" }),
        kindCaption({ kind: "screen", href: "#/workshop/usage" }),
        kindCaption({ kind: "screen", href: "#/settings/account" }),
        kindCaption({ kind: "session", href: "#/s/x" }),
      ],
    ).toEqual(["자리", "렌즈", "프로젝트", "작업실", "나와 OTTO", "세션"]);
  });
});
