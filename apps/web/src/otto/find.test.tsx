// 찾기(D2-8, docs/design.md §5.6): 명조 입력 한 줄 + 결과 줄(지난 대화·프로젝트·기록). 보관함은 나오지 않는다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordData } from "../records/records-api.ts";
import type { PaletteItem } from "../palette.ts";
import { convLabel, FindBody, findAfterKey, findGroups, isBareConvTitle, isFindKey, kindCaption, loadConvLabels, loadRecordItems, recordItems, withConvLabels } from "./find.tsx";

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
  const conv = (id: string, title: string): PaletteItem => ({ id: `c:${id}`, kind: "conv", title, hint: "09:15", action: { type: "thread", id } });
  const items: PaletteItem[] = [conv("a", "러닝 계획"), conv("b", "식비 정리"), { id: "p:1", kind: "project", title: "러닝 크루 홈페이지", href: "#/workshop/projects/1" }];
  it("글로 찾으면 묶음(지난 대화 · 프로젝트 · 기록) 순서, 빈 글이면 지난 대화", () => {
    const rec1: PaletteItem = { id: "r:ledger/1", kind: "record", title: "러닝 양말", sub: "돈 · 10월 4일", grain: "money", href: "#/records" };
    expect(findGroups([...items, rec1], "러닝", []).map((g) => [g.label, g.rows.length])).toEqual([
      ["지난 대화", 1],
      ["프로젝트", 1],
      ["기록", 1],
    ]);
    expect(findGroups(items, "", []).map((g) => g.label)).toEqual(["지난 대화"]);
  });
  it("명조 입력 한 줄(밑줄형) + 결과 줄, 아이콘 없음. 기록 줄 앞은 삶의 결 점", () => {
    const h = renderToStaticMarkup(<FindBody items={items} initialRecords={[{ id: "r:ledger/1", kind: "record", title: "러닝 양말", grain: "money", href: "#/records" }]} onClose={() => {}} onAction={() => {}} />);
    expect(h).toContain('class="otto-find__input"');
    expect(h).toContain('placeholder="무엇이든 찾기"');
    expect(h).toContain("otto-find__row");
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

describe("지난 대화 이름(J2-5)", () => {
  const m = (role: "user" | "assistant", content: string) => ({ role, content });
  it("이름 없는 대화: 빈 이름·「OTTO」·「새 대화」", () => {
    expect(["", " ", "OTTO", "새 대화", "러닝 계획"].map(isBareConvTitle)).toEqual([true, true, true, true, false]);
  });
  it("첫 내 말 24자(넘치면 …), 내 말이 없으면 OTTO 첫 문장", () => {
    expect(convLabel([m("assistant", "안녕하세요."), m("user", "이번 달 러닝 얼마나 뛰었어?"), m("user", "고마워")])).toBe("이번 달 러닝 얼마나 뛰었어?");
    const long = convLabel([m("user", "**다음 주** 회의 자료를 정리해서 팀 공유 폴더에 올려 줄 수 있을까")]);
    expect(long.endsWith("…")).toBe(true);
    expect(long).not.toContain("*");
    expect(long.length).toBeLessThanOrEqual(25);
    expect(convLabel([m("assistant", "좋은 아침이에요. 오늘 일정은 다섯 개예요.")])).toBe("좋은 아침이에요.");
    expect(convLabel([])).toBe("");
  });
  it("이름 없는 대화만 불러 이름을 채우고, 원래 이름은 숨은 낱말로 남긴다", async () => {
    const items: PaletteItem[] = [
      { id: "c:main", kind: "conv", title: "OTTO", hint: "14:20", action: { type: "thread", id: "main" } },
      { id: "c:b", kind: "conv", title: "식비 정리", action: { type: "thread", id: "b" } },
    ];
    const asked: string[] = [];
    const labels = await loadConvLabels(items, async (id) => {
      asked.push(id);
      return { messages: [m("user", "오늘 점심 어디였지?")] };
    });
    expect(asked).toEqual(["main"]);
    const out = withConvLabels(items, labels);
    expect(out.map((x) => x.title)).toEqual(["오늘 점심 어디였지?", "식비 정리"]);
    expect(out[0]!.keywords).toContain("OTTO");
    // 불러오기 실패면 그대로
    expect(await loadConvLabels(items, async () => Promise.reject(new Error("x")))).toEqual({});
  });
  it("찾기 창: 이름 없는 대화 줄에 「OTTO」 만 남지 않는다", () => {
    const items: PaletteItem[] = [{ id: "c:main", kind: "conv", title: "OTTO", hint: "14:20", action: { type: "thread", id: "main" } }];
    const h = renderToStaticMarkup(<FindBody items={items} initialRecords={[]} initialConvLabels={{ "c:main": "이번 달 러닝 얼마나 뛰었어?" }} onClose={() => {}} onAction={() => {}} />);
    expect(h).toContain("이번 달 러닝 얼마나 뛰었어?");
    expect(h).not.toMatch(/otto-find__title">OTTO</);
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
