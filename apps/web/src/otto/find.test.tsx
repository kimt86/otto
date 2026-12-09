// 찾기(D2-8, docs/design.md §5.6): 명조 입력 한 줄 + 결과 줄(지난 대화·프로젝트·기록). 보관함은 나오지 않는다.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordData } from "../records/records-api.ts";
import type { PaletteItem } from "../palette.ts";
import { FindBody, findAfterKey, findGroups, isFindKey, loadRecordItems, recordItems } from "./find.tsx";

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
