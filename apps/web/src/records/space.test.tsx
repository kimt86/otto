// 기록 공간(U37a — 모모 nanalog/space.test.tsx 를 옮김): 주소·앱 목록(레지스트리)·첫 화면·앱 화면 자리·왼쪽 목록·공통 부품. 가짜 API(test-fake-api.ts).
// 모모 시험 중 나날로그 구글 연결(연결 안내·옛 버전·범위)·모모 초안·앱 배치 시험은 그 기능이 OTTO 에 없어 뺐다(open-items U37a).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isDeep, parentHash, parseHash, tabOf, tabPathHash } from "../nav.ts";
import { paletteIdOf } from "../palette.ts";
import { sideNavOf } from "../side-nav.tsx";
import { TabScreen, sideListOf } from "../App.tsx";
import { customApps, FALLBACK_APPS, findApp, registryApps } from "./apps.ts";
import { ColInput } from "./col-form.tsx";
import { textBlock, type Block } from "./doc-blocks.ts";
import { editKey, toItems } from "./editor.tsx";
import { colsOf, rowOf, type Col, type Row } from "./model.ts";
import { cellText, matchRow, RecordView, viewItems } from "./record-list.tsx";
import { renderSettled } from "./render-settled.ts";
import { gapsSay, HomeBody, RecordsList, RecordsSpace, rowSub, rowTitle } from "./space.tsx";
import { loadSpace, resetSpace, setSpaceDeps, spaceState } from "./space-store.ts";
import { CUSTOM, installFakeApi, REGISTRY } from "./test-fake-api.ts";
import { groupBlocks, Viewer } from "./viewer.tsx";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const hrefs = (h: string) => [...h.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);

beforeEach(() => resetSpace());
afterEach(() => {
  setSpaceDeps(null);
  vi.unstubAllGlobals();
});

describe("주소 #/records(기록 탭)", () => {
  it("첫 화면 · 앱 · 앱 안 주소를 조각으로 푼다, 탭은 기록", () => {
    expect(parseHash("#/records").route).toEqual({ view: "tab", tab: "records", path: [] });
    expect(parseHash("#/records/memo").route).toEqual({ view: "tab", tab: "records", path: ["memo"] });
    expect(parseHash(tabPathHash("records", "memo", "e", "a b/c")).route).toEqual({ view: "tab", tab: "records", path: ["memo", "e", "a b/c"] });
    for (const h of ["#/records", "#/records/memo", "#/records/memo/e/3"]) expect(tabOf(parseHash(h).route), h).toBe("records");
    expect(parentHash(parseHash("#/records/memo").route)).toBe("#/records");
  });
  it("모모 꼴 #/nanalog… 주소는 기록 첫 화면으로 바꿔 적는다", () => {
    expect(parseHash("#/nanalog/memo").canonical).toBe("#/records");
  });
  it("폰: 첫 화면(앱 목록)은 깊이 0, 앱 화면은 깊이 1 — 넓은 화면 왼쪽 목록도 앱 안쪽에서만", () => {
    expect(isDeep(parseHash("#/records").route)).toBe(false);
    expect(isDeep(parseHash("#/records/memo").route)).toBe(true);
    expect(sideNavOf(parseHash("#/records").route)).toBeNull();
    expect(sideNavOf(parseHash("#/records/memo").route)).toBe("records");
  });
  it("⌘K 최근 자리", () => {
    expect(paletteIdOf(parseHash("#/records").route)).toMatch(/records/);
  });
});

describe("앱 목록(레지스트리)", () => {
  it("레지스트리 순서 그대로 + 비밀 보관함, 할 일 앱은 없다", () => {
    const apps = registryApps(REGISTRY);
    expect(apps.map((a) => a.key)).toEqual(["ledger", "diary", "calendar", "meal", "reading", "travel", "memo", "workout", "videos", "vault", "photos"]);
    expect(apps.map((a) => a.key)).not.toContain("todo");
    expect(apps.find((a) => a.key === "diary")).toMatchObject({ name: "일기", icon: "diary", hue: "var(--hue-diary, var(--accent))" });
    expect(apps.find((a) => a.key === "videos")?.icon).toBe("play");
    expect(registryApps([...REGISTRY, { app: "vault", label: "보관함", icon: "key", fields: [] }]).filter((a) => a.key === "vault")).toHaveLength(1);
    expect(FALLBACK_APPS.map((a) => a.key)).not.toContain("todo");
  });
  it("직접 만드는 앱은 u-<번호>, 보관한 앱은 빠진다, 색은 정의서 hue", () => {
    const c = customApps(CUSTOM);
    expect(c.map((a) => [a.key, a.name, a.desc, a.hue])).toEqual([["u-3", "물 마시기", "하루 물", "var(--hue-c-sky, var(--accent))"]]);
    expect(findApp("u-3", c)?.name).toBe("물 마시기");
    expect(findApp("nope", c)).toBeNull();
  });
  it("loadSpace: 레지스트리·직접 만드는 앱을 읽는다(GET /api/records/apps · /api/custom-apps)", async () => {
    const api = installFakeApi();
    await loadSpace(true);
    expect(api.calls.map((c) => c.path).sort()).toEqual(["/api/custom-apps", "/api/records/apps"]);
    expect(spaceState().phase).toBe("ready");
    expect(spaceState().apps.map((a) => a.key)).toEqual([...registryApps(REGISTRY).map((a) => a.key), "u-3"]);
  });
  it("레지스트리를 못 읽으면 기본 목록 + 오류, 직접 만드는 앱만 못 읽으면 레지스트리 앱 + 띠", async () => {
    setSpaceDeps({ apps: () => Promise.reject(new Error("꺼짐")), customApps: async () => ({ apps: [] }) });
    await loadSpace(true);
    expect(spaceState()).toMatchObject({ phase: "error", error: "꺼짐" });
    expect(spaceState().apps).toBe(FALLBACK_APPS);
    setSpaceDeps({ apps: async () => ({ apps: REGISTRY }), customApps: () => Promise.reject(new Error("없음")) });
    await loadSpace(true);
    expect(spaceState().phase).toBe("ready");
    expect(spaceState().listError).toContain("없음");
  });
});

describe("기록 첫 화면 — 한 줄 입력 + 앱 격자", () => {
  const ready = async () => {
    installFakeApi();
    await loadSpace(true);
    return spaceState();
  };
  it("앱 격자가 레지스트리 앱(가계부·일기·캘린더·메모 …)을 보이고 할 일이 없다, 위에 한 줄 입력", async () => {
    const space = await ready();
    const h = renderToStaticMarkup(<HomeBody space={space} gaps={null} today="2026-12-08" />);
    const t = text(h);
    for (const name of ["가계부", "일기", "캘린더", "식사", "독서", "여행", "메모", "운동", "영상 글", "비밀 보관함", "사진", "물 마시기", "새 앱 만들기"]) expect([name, t.includes(name)]).toEqual([name, true]);
    expect(t).not.toContain("할 일");
    const tiles = [...h.matchAll(/<a class="nla" href="([^"]+)"/g)].map((m) => m[1]);
    expect(tiles).toEqual([...space.apps.map((a) => `#/records/${a.key}`), "#/records/custom-new"]);
    expect(tiles).not.toContain("#/records/todo");
    // 한 줄 입력이 격자보다 위
    expect(h.indexOf('aria-label="한 줄로 기록"')).toBeGreaterThan(-1);
    expect(h.indexOf('aria-label="한 줄로 기록"')).toBeLessThan(h.indexOf("nlh-apps"));
    expect(h).toContain('placeholder="점심 김치찌개 12,000원"');
    // 12-04 띠 하나 + 줄: 앱 격자는 띠 하나 안에
    expect(h).toContain('<section class="hsec hband nlh-sec" aria-label="앱"><h2 class="hsec__label hband__head">앱</h2>');
    // 나날로그 구글·모모 초안·유튜브 칸은 없다
    expect(t).not.toMatch(/구글|나날로그|모모 초안|유튜브/);
  });
  it("첫 문장: 오늘 기록 빈 곳(가계부·일기) — 없으면 빈 곳 없음, 모르면 묻는 말", async () => {
    const space = await ready();
    const h = renderToStaticMarkup(<HomeBody space={space} gaps={[{ label: "가계부" }, { label: "일기" }]} today="2026-12-08" />);
    expect(h).toContain('aria-label="오늘 가계부·일기가 아직 비어 있어요."');
    expect(h).toContain('<em class="home__num home__num--warn">가계부·일기</em>');
    expect(text(h)).toContain("2026년 12월 8일 화요일");
    expect(gapsSay([{ label: "독서" }]).map((p) => p.text).join("")).toBe("오늘 독서가 아직 비어 있어요.");
    expect(gapsSay([{ label: "식단" }]).map((p) => p.text).join("")).toBe("오늘 식단이 아직 비어 있어요.");
    expect(gapsSay([]).map((p) => p.text).join("")).toBe("오늘 기록에 빈 곳이 없어요.");
    expect(gapsSay(null).map((p) => p.text).join("")).toBe("오늘 무엇을 적을까요?");
  });
  it("레지스트리를 못 읽으면 오류 띠 + 다시 보기, 격자는 기본 목록", async () => {
    setSpaceDeps({ apps: () => Promise.reject(new Error("꺼짐")), customApps: async () => ({ apps: [] }) });
    await loadSpace(true);
    const h = renderToStaticMarkup(<HomeBody space={spaceState()} gaps={null} today="2026-12-08" />);
    expect(text(h)).toContain("기록 앱 목록을 못 읽었어요 — 꺼짐");
    expect(text(h)).toContain("다시 보기");
    expect(text(h)).toContain("가계부");
  });
  it("탭 화면 자리(App TabScreen)가 #/records 에서 기록 첫 화면을 그린다 — 넓은 화면은 머리 없이(폰 머리만)", async () => {
    await ready();
    const h = renderToStaticMarkup(<TabScreen route={parseHash("#/records").route} />);
    expect(h).toContain('class="tabscreen tabscreen--records"');
    expect(h).toContain("nlh-apps");
    expect(h).toContain('class="nlh-head"');
    expect(h).not.toContain("snav");
  });
});

describe("#/records/:app — 그 앱 화면 자리", () => {
  it("표가 있는 레지스트리 앱은 공통 목록 화면(머리 = 앱 이름, 앱 색), 목록은 GET /api/records/<앱>", async () => {
    const api = installFakeApi();
    api.records.set("reading", [{ id: 5, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", title: "가짜 책", started: "2026-12-01" }]);
    await loadSpace(true);
    const h = await renderSettled(<RecordsSpace path={["reading"]} />);
    expect(h).toContain('data-app="reading"');
    expect(h).toContain("nls--reading");
    expect(h).toContain("--nl-hue:var(--hue-reading, var(--accent))");
    expect(h).toMatch(/<h1 class="nlk-head__title">.*독서<\/h1>/);
    expect(h).toContain("독서 기록을 읽는 중"); // 첫 그림은 읽는 중(목록은 effect 뒤)
  });
  it("메모·가계부·일기·캘린더 등 모든 표 앱이 자기 자리를 연다, 영상 글(U38)·보관함·직접 만드는 앱(U39)도 「준비 중」이 아니다, 모르는 앱은 안내", async () => {
    installFakeApi();
    await loadSpace(true);
    for (const key of ["ledger", "diary", "calendar", "memo", "meal", "travel", "workout"]) {
      const h = renderToStaticMarkup(<RecordsSpace path={[key]} />);
      expect([key, h.includes(`data-app="${key}"`), h.includes("준비 중")]).toEqual([key, true, false]);
    }
    for (const key of ["videos", "vault", "u-3"]) expect(renderToStaticMarkup(<RecordsSpace path={[key]} />), key).not.toContain("화면은 준비 중이에요");
    expect(renderToStaticMarkup(<RecordsSpace path={["todo"]} />)).toContain("그런 앱이 없어요(todo)");
  });
  it("레지스트리를 읽기 전에 앱 주소로 열면 「읽는 중」(첫 화면으로 튕기지 않게)", () => {
    expect(renderToStaticMarkup(<RecordsSpace path={["memo"]} />)).toContain("기록 앱 목록을 읽는 중");
  });
  it("넓은 화면 왼쪽 목록: 기록 첫 화면 · 앱들(지금 앱 강조) — App sideListOf 가 기록 탭에 단다", async () => {
    installFakeApi();
    await loadSpace(true);
    const h = renderToStaticMarkup(<RecordsList current="memo" />);
    expect(hrefs(h)).toEqual(["#/records", ...spaceState().apps.map((a) => `#/records/${a.key}`)]);
    expect(h).toMatch(/snav__item--on" href="#\/records\/memo"/);
    expect(h).not.toContain("#/records/todo");
    expect(renderToStaticMarkup(<>{sideListOf(parseHash("#/records/memo").route)}</>)).toBe(h);
    expect(sideListOf(parseHash("#/heard").route)).toBeUndefined();
  });
  it("목록 줄 제목·아래 글 — 제목 칸, 날짜(~ 끝 날짜)", () => {
    const travel = REGISTRY.find((a) => a.app === "travel")!;
    const r = rowOf(travel, { id: 1, sourceLineId: null, extId: null, createdAt: "", updatedAt: "", title: "바닷가", startDate: "2026-11-01", endDate: "2026-11-03" });
    expect(rowTitle(travel, r)).toBe("바닷가");
    expect(rowSub(travel, r)).toBe("2026년 11월 1일 일요일 ~ 2026년 11월 3일 화요일");
    expect(rowTitle(travel, { ...r, values: { ...r.values, title: null } })).toBe("여행 기록");
  });
});

describe("공통 기록 부품", () => {
  const col = (kind: Col["kind"], o: Partial<Col> = {}): Col => ({ key: "k", header: "칸", kind, ...o });
  const html = (c: Col, v: Parameters<typeof ColInput>[0]["value"] = null) => renderToStaticMarkup(<ColInput col={c} value={v} onChange={() => {}} />);
  it("Col kind 마다 입력", () => {
    expect(html(col("date"), "2026-11-09")).toMatch(/type="date"[^>]*value="2026-11-09"/);
    expect(html(col("time"))).toContain('type="time"');
    expect(html(col("text", { required: true }))).toContain("칸 *");
    expect(html(col("text", { suggestions: ["식비"] }))).toContain('<option value="식비">');
    expect(html(col("longtext"))).toContain("<textarea");
    expect(html(col("url"))).toContain('inputMode="url"');
    expect(html(col("number", { unit: "km" }), 3)).toContain("km");
    expect(html(col("duration"), 3725)).toContain('value="1:02:05"');
    expect(html(col("select", { options: ["가", "나"] }), "다")).toMatch(/role="radiogroup".*가.*나.*다/); // 목록 밖 값도 보인다
    expect(html(col("select", { options: [{ value: "lunch", label: "점심" }] }), "lunch")).toMatch(/aria-checked="true"[^>]*>점심</);
    expect(html(col("select", { options: ["1", "2", "3", "4", "5", "6", "7"] }))).toContain("<select");
    expect(html(col("list"), ["집", "일"])).toContain("집 빼기");
    expect(html(col("rating", { max: 5 }), 3)).toContain('aria-label="3점"');
    expect(html(col("check"), true)).toContain('checked=""');
    expect(html(col("secret"), "pw")).toMatch(/type="password"[^>]*autoComplete="off"/);
    expect(html(col("doc"), "본문")).toBe(""); // 본문은 문서 기록 화면이
    expect(html(col("ref"), 3)).toBe(""); // 잇기 칸은 안 보인다
  });
  it("레지스트리 칸 → 화면 칸: markdown 은 doc, bool 은 check, ref 는 숨김, select 는 값·화면 글 짝", () => {
    const meal = colsOf(REGISTRY.find((a) => a.app === "meal")!);
    expect(meal.map((c) => [c.key, c.kind])).toEqual([["date", "date"], ["slot", "select"], ["food", "text"], ["kcal", "number"], ["proteinG", "number"], ["nutri", "select"], ["place", "text"], ["rating", "rating"], ["note", "longtext"], ["ledgerId", "ref"]]);
    expect(meal.find((c) => c.key === "slot")!.options![1]).toEqual({ value: "lunch", label: "점심" });
    expect(meal.find((c) => c.key === "ledgerId")!.hidden).toBe(true);
    expect(colsOf(REGISTRY.find((a) => a.app === "diary")!).find((c) => c.key === "bodyMd")!.kind).toBe("doc");
  });
  it("보기 판 — 빈 칸은 빠지고, 고르기 칸은 화면 글, 비밀 값은 가린다, 찾기는 비밀 값을 보지 않는다", () => {
    const cols: Col[] = [col("text", { key: "a", header: "서비스" }), col("secret", { key: "b", header: "값" }), col("text", { key: "c", header: "메모" }), col("select", { key: "d", header: "끼니", options: [{ value: "lunch", label: "점심" }] })];
    expect(cellText(cols[1]!, "pw")).toBe("••••••••");
    expect(cellText(cols[3]!, "lunch")).toBe("점심");
    const row: Row = { id: "1", values: { a: "가짜서비스", b: "pw", c: null, d: "lunch" }, problems: [], sourceLineId: null, createdAt: null, updatedAt: null };
    expect(matchRow(row, cols, "가짜")).toBe(true);
    expect(matchRow(row, cols, "pw")).toBe(false);
    expect(matchRow(row, cols, "점심")).toBe(true);
    expect(viewItems(cols, row.values).map((x) => x.c.key)).toEqual(["a", "b", "d"]);
    // Sheet 는 dialog 라 정적 그림엔 열린 내용이 없다 — 칸 목록은 viewItems 로 확인
    expect(renderToStaticMarkup(<RecordView title="비밀" cols={cols} values={row.values} onEdit={() => {}} onClose={() => {}} />)).toContain("dialog");
  });
  it("본문 보기 — 이어진 목록은 하나, 빈 문단은 간격 하나(앞뒤 버림), 표는 첫 줄 머리글, 링크·사진은 같은 출처·https 만", () => {
    const bs: Block[] = [textBlock(""), textBlock("가", "HEADING_1"), textBlock(""), textBlock(""), textBlock("하나", "NORMAL_TEXT", true), textBlock("둘", "NORMAL_TEXT", true), textBlock("")];
    expect(groupBlocks(bs).map((g) => g.kind)).toEqual(["one", "gap", "list"]);
    const h = renderToStaticMarkup(
      <Viewer
        blocks={[
          textBlock("주소 https://example.com/a 보기 [사진 글](/api/photos/3/file) [나쁜](javascript:alert(1))"),
          { kind: "locked", label: "표", raw: "| 머리 | 둘 |\n| --- | --- |\n| 값 | 2 |", rows: [["머리", "둘"], ["값", "2"]] },
          { kind: "locked", label: "코드", raw: "```\nx\n```", preview: "x" },
          { kind: "image", src: "/api/photos/4/file", alt: "" },
          { kind: "image", src: "javascript:alert(1)", alt: "" },
        ]}
      />,
    );
    expect(h).toContain('<a href="https://example.com/a" target="_blank"');
    expect(h).toContain('<a href="/api/photos/3/file" rel="noreferrer">사진 글</a>');
    expect(h).not.toContain('href="javascript');
    expect(h).toContain("<th>머리</th>");
    expect(h).toContain("<td>값</td>");
    expect(h).toContain('<pre class="nlv-other">x</pre>');
    expect(h).toContain('<img class="nlp-img" src="/api/photos/4/file"');
    expect(h).not.toContain('src="javascript');
  });
  it("편집기 키 — Enter 나누기(목록은 잇기) · 맨 앞 Backspace 붙이기 · 끝 Delete 붙이기", () => {
    const items = toItems([textBlock("안녕하세요"), textBlock("목록", "NORMAL_TEXT", true)]);
    const split = editKey(items, 0, "Enter", false, 2, 2, "안녕하세요")!;
    expect(split.items.map((i) => (i.block as { text: string }).text)).toEqual(["안녕", "하세요", "목록"]);
    expect(editKey(items, 0, "Enter", true, 2, 2, "안녕하세요")).toBeNull(); // Shift+Enter 는 글상자 안 줄바꿈
    const listSplit = editKey(items, 1, "Enter", false, 2, 2, "목록")!;
    expect(listSplit.items[2]!.block).toMatchObject({ kind: "text", bullet: true });
    const join = editKey(items, 1, "Backspace", false, 0, 0, "목록")!;
    expect(join.items.map((i) => (i.block as { text: string }).text)).toEqual(["안녕하세요목록"]);
    expect(join.focus).toEqual({ key: items[0]!.key, at: 5 });
    const del = editKey(items, 0, "Delete", false, 5, 5, "안녕하세요")!;
    expect(del.items).toHaveLength(1);
  });
});
