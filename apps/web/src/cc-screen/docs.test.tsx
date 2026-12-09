// 문서 탭(3차 D, 원문 6.3절): 목록 묶기, NOTES·CURRENT·worklog 읽기, 근거 경로 링크, 그림·링크 주소 바꾸기, 안전한 마크다운, 주소(해시), 현재 상태 카드.
import { readFileSync } from "node:fs";
import type { DocItem } from "@otto/shared/cc-docs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { docsHash, parseHash, sessionHash } from "../nav.ts";
import {
  bulletLines,
  canDownload,
  currentUpdated,
  docLabel,
  evidenceParts,
  evidenceTarget,
  filterNotes,
  groupDocs,
  imageTarget,
  isStale,
  itemCount,
  langOf,
  lineCount,
  linkTarget,
  parseCurrent,
  parseNotes,
  parseWorklog,
  resolveRelative,
  withoutOneLine,
} from "./docs-model.ts";
import {
  buildTree,
  crumbsOf,
  docTabTitle,
  findDocs,
  folderParts,
  revealNeeds,
  siblingsOf,
  treeKey,
  treeKeys,
  withoutTitle,
  worklogRow,
  WORKLOG_RECENT,
} from "./docs-model.ts";
import { DocList, DocsTab, fsAncestors } from "./docs-tab.tsx";
import { primeDirCache, resetDocsCache } from "./use-docs.ts";
import { SessionHeader } from "./session-header.tsx";
import { CcScreen } from "./screen.tsx";
import { CodeView, CurrentView, DocMarkdown, NotesView, TextDoc, WorklogView } from "./docs-views.tsx";
import { currentView, SubagentsCard } from "./side-panel.tsx";
import { askItems } from "./docs-model.ts";
import { askQuestions, askReply } from "./ask-sheet.tsx";
import { ses } from "./test-fixtures.ts";

const ctx = { host: "mbp", sessionId: "s1" };
const it0 = (path: string, o: Partial<DocItem> = {}): DocItem => ({
  path,
  kind: path.startsWith("worklog/") ? "worklog" : path.startsWith("research/") ? "research" : path === "CLAUDE.md" ? "rule" : path === "CURRENT.md" ? "state" : path === "NOTES.md" ? "notes" : "other",
  size: 10,
  mtime: "2026-10-26T00:00:00.000Z",
  date: null,
  title: null,
  summary: null,
  mime: "text/markdown",
  binary: false,
  ...o,
});
const NOW = new Date(2026, 9, 26, 12, 0, 0).getTime();

describe("목록 묶기", () => {
  it("상태·노트·규칙(CURRENT→NOTES→CLAUDE) / worklog(목록 순서) / research(폴더별) / 기타", () => {
    const items = [
      it0("CLAUDE.md"),
      it0("CURRENT.md"),
      it0("NOTES.md"),
      it0("HANDOFF.md"),
      it0("README.md"),
      it0("worklog/2026-10-26-b.md"),
      it0("worklog/2026-10-25-a.md"),
      it0("research/2026-10-26-x/a.md"),
      it0("research/2026-10-26-x/sub/b.txt"),
      it0("research/2026-10-20-y/c.md"),
    ];
    const g = groupDocs(items);
    expect(g.main.map((i) => i.path)).toEqual(["CURRENT.md", "NOTES.md", "CLAUDE.md"]);
    expect(g.other.map((i) => i.path)).toEqual(["HANDOFF.md", "README.md"]);
    expect(g.worklog.map((i) => i.path)).toEqual(["worklog/2026-10-26-b.md", "worklog/2026-10-25-a.md"]);
    expect(g.research.map((f) => [f.path, f.date, f.items.length])).toEqual([
      ["research/2026-10-26-x", "2026-10-26", 2],
      ["research/2026-10-20-y", "2026-10-20", 1],
    ]);
    expect(docLabel(it0("worklog/a.md", { title: "제목" }))).toBe("제목");
    expect(docLabel(it0("worklog/a.md"))).toBe("a.md");
  });

  it("내려받기는 20MB 안만, svg·html 은 아님(파일 탭: 모르는 형식·확장자 없음은 내려받기 됨)", () => {
    expect(canDownload({ path: "a.pdf", size: 1 })).toBe(true);
    expect(canDownload({ path: "a.png", size: 20 * 1024 * 1024 })).toBe(true);
    expect(canDownload({ path: "a.png", size: 20 * 1024 * 1024 + 1 })).toBe(false);
    for (const p of ["a.svg", "a.html"]) expect(canDownload({ path: p, size: 1 })).toBe(false);
    for (const p of ["a.out", "a", "data.db"]) expect(canDownload({ path: p, size: 1 })).toBe(true);
  });

  it("목록 마크업: 묶음 제목, 고른 문서 aria-current, 주소에 문서 경로", () => {
    const html = renderToStaticMarkup(<DocList items={[it0("CURRENT.md"), it0("worklog/2026-10-26-가.md", { summary: "한 줄" }), it0("research/2026-10-26-x/a.md")]} ctx={ctx} selected="research/2026-10-26-x/a.md" />);
    expect(html).toContain("기준 문서");
    expect(html).toContain("작업 일지");
    // 잘 아는 파일은 우리말 이름, 줄 밑은 mono 경로
    expect(html).toContain('<span class="sdoc-row__title">지금 상태</span>');
    expect(html).toContain(`href="${docsHash("mbp", "s1", "worklog/2026-10-26-가.md").replace(/&/g, "&amp;")}"`);
    // 고른 문서가 든 폴더는 펼쳐져 있다
    expect(html).toMatch(/aria-current="page"[^>]*>|<a[^>]*aria-current="page"/);
    expect(html).toContain('aria-expanded="true"');
  });
});

describe("NOTES", () => {
  const NOTES = [
    "오래 갈 사실 — 100줄 상한.",
    "",
    "## 결정",
    "- [2026-10-15] OTTO 는 1인용 — docs/ARCHITECTURE.md",
    "- [2026-10-21] 체계 — worklog/2026-10-21-작업체계-도입.md",
    "  이어지는 줄",
    "```",
    "- [2026-01-01] 코드 블록 안은 항목이 아님",
    "```",
    "## 기준값",
    "- [2026-10-23] 시험 1168개 — worklog/2026-10-23-a.md HANDOFF.md#작업-45",
    "## 함정",
    "- [2026-10-22] 이벤트 — research/2026-10-22-워크스페이스-구분/herdr-조사/메모.txt",
    "- [2026-10-26] 측정 — research/2026-10-26-cc-진행표시/",
    "- 날짜 없는 항목",
  ].join("\n");

  it("칸별 항목·날짜·근거, 줄 수(끝 빈 줄 빼고), 코드 블록 안은 항목 아님", () => {
    const n = parseNotes(`${NOTES}\n\n`)!;
    expect(n.sections.map((s) => [s.key, s.entries.length])).toEqual([
      ["decisions", 2],
      ["baselines", 1],
      ["traps", 3],
    ]);
    expect(n.sections[0]!.entries[1]).toEqual({ date: "2026-10-21", text: "체계 이어지는 줄", evidence: "worklog/2026-10-21-작업체계-도입.md" });
    expect(n.sections[2]!.entries[2]).toEqual({ date: null, text: "날짜 없는 항목", evidence: null });
    expect(n.lines).toBe(15);
    expect(lineCount("a\nb\n\n\n")).toBe(2);
    expect(parseNotes("# 그냥 글\n\n## 다른 칸\n- x\n")).toBeNull();
  });

  it("근거 경로: 범위 안 문서·research 폴더는 링크(#앵커 뗌), docs/ 등 범위 밖은 글", () => {
    expect(evidenceTarget("worklog/2026-10-21-a.md")).toBe("worklog/2026-10-21-a.md");
    expect(evidenceTarget("HANDOFF.md#작업-45")).toBe("HANDOFF.md");
    expect(evidenceTarget("research/2026-10-26-x/")).toBe("research/2026-10-26-x");
    expect(evidenceTarget("research/2026-10-26-x")).toBe("research/2026-10-26-x");
    expect(evidenceTarget("docs/DECISIONS.md#D-14")).toBeNull();
    expect(evidenceTarget("../x.md")).toBeNull();
    expect(evidenceTarget(".env")).toBeNull();
    const parts = evidenceParts("worklog/a.md HANDOFF.md#작업-45, docs/x.md");
    expect(parts).toEqual([
      { text: "worklog/a.md", target: "worklog/a.md" },
      { text: " ", target: null },
      { text: "HANDOFF.md#작업-45", target: "HANDOFF.md" },
      { text: ", docs/x.md", target: null },
    ]);
  });

  it("찾기: 글·근거·날짜에 든 것만", () => {
    const n = parseNotes(NOTES)!;
    expect(filterNotes(n.sections, "1인용").map((s) => s.entries.length)).toEqual([1, 0, 0]);
    expect(filterNotes(n.sections, "herdr").map((s) => s.entries.length)).toEqual([0, 0, 1]);
    expect(filterNotes(n.sections, "2026-10-23").map((s) => s.entries.length)).toEqual([0, 1, 0]);
    expect(filterNotes(n.sections, " ").map((s) => s.entries.length)).toEqual([2, 1, 3]);
  });

  it("보기: 칸별 수·N/100줄·100줄 넘음 경고·날짜 배지·근거 링크(문서 탭 주소)·찾기 칸", () => {
    const n = parseNotes(NOTES)!;
    const html = renderToStaticMarkup(<NotesView doc={n} docPath="NOTES.md" ctx={ctx} />);
    expect(html).toContain("15/100줄");
    expect(html).not.toContain("넘음");
    expect(html).toMatch(/<time class="sdoc-note__date" dateTime="2026-10-15">[^<]+</);
    expect(html).toContain(`href="${docsHash("mbp", "s1", "research/2026-10-22-워크스페이스-구분/herdr-조사/메모.txt")}"`);
    expect(html).toContain(`href="${docsHash("mbp", "s1", "research/2026-10-26-cc-진행표시")}"`);
    expect(html).toContain('type="search"');
    expect(html).toMatch(/결정 <span class="sdoc-num">2<\/span>/);
    // 상자·배지 없이: 굵기 700·ui-card 없음
    expect(html).not.toMatch(/doc-date|ui-badge|<b>/);
    const long = parseNotes(`${NOTES}\n${Array.from({ length: 90 }, (_, i) => `- [2026-10-01] x${i}`).join("\n")}`)!;
    expect(renderToStaticMarkup(<NotesView doc={long} docPath="NOTES.md" ctx={ctx} />)).toMatch(/t-seal[^>]*>\d+\/100줄 — 넘음/);
  });
});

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

  it("보기: 「사용자가 답해야 하는 것」 강조·개수, 오래됨 배지", () => {
    const html = renderToStaticMarkup(<CurrentView text={CUR.replace("2026-10-26", "2026-10-20")} docPath="CURRENT.md" ctx={ctx} now={NOW} />);
    expect(html).toContain("sdoc-sec--mine");
    expect(html).toContain("내 차례 · 답할 것");
    expect(html).toContain("답할 것 2");
    expect(html).toContain("오래됨");
    // 비어 있는 칸은 그리지 않는다(「비어 있음」 줄 없음)
    const thin = renderToStaticMarkup(<CurrentView text={"## 요약\n한 줄 상태.\n\n## 진행 중\n\n## 남은 일\n- 하나\n"} docPath="CURRENT.md" ctx={ctx} now={NOW} />);
    expect(thin).toContain('<blockquote class="t-lead sdoc-quote">한 줄 상태.</blockquote>');
    expect(thin).not.toContain("진행 중");
    expect(thin).not.toMatch(/비어 있음|없음/);
    expect(html).toMatch(/10\.20 갱신/);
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

describe("worklog", () => {
  const WL = "# 제목 (2026-10-26)\n\n## 한 줄 답\n<!-- 주석 -->\n됐다.\n\n## 무엇을 했나\n- x\n\n## 1. 끝내는 기준 (구현 전에 정한 것)\n- y\n\n## 알아낸 것\n- z\n\n## 사용자 결정이 필요한 것\n- 배포할지\n";
  it("한 줄 답 상자·끝내는 기준/알아낸 것 바로가기·사용자 결정 칸", () => {
    const w = parseWorklog(WL);
    expect(w.oneLine).toBe("됐다.");
    expect(w.toc.map((t) => t.title)).toEqual(["1. 끝내는 기준 (구현 전에 정한 것)", "알아낸 것"]);
    expect(w.decision).toEqual({ title: "사용자 결정이 필요한 것", count: 1 });
    expect(withoutOneLine(WL)).not.toContain("됐다.");
    expect(withoutOneLine(WL)).toContain("## 무엇을 했나");
    const html = renderToStaticMarkup(<WorklogView text={WL} docPath="worklog/2026-10-26-a.md" ctx={ctx} />);
    expect(html).toContain('aria-label="한 줄 답"');
    // 바로가기 목적지 id 가 본문 머리글에 있다
    for (const t of w.toc) {
      expect(html).toContain(`href="#${t.id}"`);
      expect(html).toContain(`id="${t.id}"`);
    }
  });
});

describe("주소 바꾸기·안전한 마크다운", () => {
  it("상대 주소 → 레포 경로. 레포 밖으로 넘치거나 주소 꼴이면 null", () => {
    expect(resolveRelative("../research/x/a.png", "worklog/2026-10-26-a.md")).toBe("research/x/a.png");
    expect(resolveRelative("./a.png", "research/x/b/c.md")).toBe("research/x/b/a.png");
    expect(resolveRelative("../../a.png", "worklog/a.md")).toBeNull();
    for (const s of ["http://x/a.png", "https://x/a.png", "data:image/png;base64,AA", "javascript:alert(1)", "//x/a.png", "/etc/a.png", "#h", "a\\b.png"]) expect([s, resolveRelative(s, "worklog/a.md")]).toEqual([s, null]);
    expect(imageTarget("../research/x/a.png", "worklog/a.md")).toBe("research/x/a.png");
    expect(imageTarget("../research/x/a.svg", "worklog/a.md")).toBeNull();
    expect(imageTarget("../src/a.png", "worklog/a.md")).toBeNull();
    expect(imageTarget("%EA%B7%B8%EB%A6%BC.png", "research/x/a.md")).toBe("research/x/그림.png");
    expect(linkTarget("CLAUDE.md", "README.md")).toBe("CLAUDE.md");
    expect(linkTarget("../NOTES.md#결정", "worklog/a.md")).toBe("NOTES.md");
    expect(linkTarget("../src/a.ts", "worklog/a.md")).toBeNull();
    expect(langOf("a.ts")).toBe("typescript");
    expect(langOf("a.json")).toBe("json");
    expect(langOf("Makefile")).toBe("text");
  });

  it("원문 HTML·스크립트는 그리지 않고, javascript: 링크는 글자만, 레포 밖·http·data 그림은 링크만, 레포 안 그림은 원본 주소", () => {
    const md = [
      "<script>alert(1)</script>",
      "<img src=x onerror=alert(1)>",
      "<b>굵게</b>",
      "[js](javascript:alert(1)) [밖](https://example.com) [문서](../CLAUDE.md)",
      "![안](../research/x/a.png) ![밖](https://example.com/a.png) ![data](data:image/png;base64,AA) ![넘침](../../a.png)",
    ].join("\n\n");
    const html = renderToStaticMarkup(<DocMarkdown text={md} docPath="worklog/a.md" ctx={ctx} />);
    // 원문 HTML 은 요소로 만들지 않는다(글자로 눌러 보일 뿐) — 요소·속성으로는 0
    expect(html).not.toMatch(/<script|<img src="x"|<b>굵게|href="javascript:|<[a-z]+[^>]*\sonerror=/i);
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="https://example.com" target="_blank" rel="noreferrer noopener"');
    expect(html).toContain(`href="${docsHash("mbp", "s1", "CLAUDE.md")}"`);
    expect(html).toContain(`src="/api/cc/sessions/mbp/s1/docs/raw?path=${encodeURIComponent("research/x/a.png")}"`);
    expect((html.match(/<img /g) ?? []).length).toBe(1);
    expect(html).toContain("그림: 밖");
    expect(html).toContain("그림(열 수 없는 주소): data");
    expect(html).toContain("그림(열 수 없는 주소): 넘침");
    expect(html).not.toContain("data:image");
  });

  it("글 파일은 확장자 언어 코드 블록, 마크다운이 아니면 마크다운으로 그리지 않는다", () => {
    const html = renderToStaticMarkup(<TextDoc path="research/x/a.ts" text={"# 머리글 아님\n<b>x</b>"} ctx={ctx} now={NOW} />);
    expect(html).toContain('class="language-typescript"');
    expect(html).toContain("# 머리글 아님");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("문서 탭 새 파일들에 innerHTML·dangerouslySetInnerHTML 이 없다", () => {
    for (const f of ["docs-tab.tsx", "docs-views.tsx", "docs-model.ts", "use-docs.ts", "side-panel.tsx"])
      expect(readFileSync(new URL(`./${f}`, import.meta.url), "utf8")).not.toMatch(/innerHTML|dangerouslySetInnerHTML/);
  });
});

describe("주소(해시)", () => {
  it("문서 탭 주소: 고른 문서가 주소에 남고, 한글·폴더 경로도 되돌려 읽는다", () => {
    expect(sessionHash("mbp", "s1")).toBe("#/workshop/session/mbp/s1");
    expect(docsHash("mbp", "s1")).toBe("#/workshop/session/mbp/s1/docs");
    const h = docsHash("mbp", "s1", "research/2026-10-26-cc-진행표시/M1-out/a b.json");
    expect(h).toBe(`#/workshop/session/mbp/s1/docs/research/${encodeURIComponent("2026-10-26-cc-진행표시")}/M1-out/a%20b.json`);
    expect(parseHash(h).route).toEqual({ view: "session", host: "mbp", sessionId: "s1", doc: "research/2026-10-26-cc-진행표시/M1-out/a b.json" });
    expect(parseHash("#/workshop/session/mbp/s1/docs").route).toEqual({ view: "session", host: "mbp", sessionId: "s1", doc: "" });
    expect(parseHash("#/workshop/session/mbp/s1/docs/research/x/").route).toMatchObject({ doc: "research/x" });
    expect(parseHash("#/workshop/session/mbp/s1").route).toEqual({ view: "session", host: "mbp", sessionId: "s1" });
    // 깨진 % 는 문서 탭 첫 화면으로
    expect(parseHash("#/workshop/session/mbp/s1/docs/%E0%A4%A")).toEqual({ route: { view: "session", host: "mbp", sessionId: "s1", doc: "" }, canonical: "#/workshop/session/mbp/s1/docs" });
  });
});

describe("상태 안내", () => {
  it("끝난 세션·장비 오프라인은 묻지 않고 안내", () => {
    expect(renderToStaticMarkup(<DocsTab session={ses("s1", "ended")} docPath="" now={NOW} onError={() => {}} />)).toContain("끝난 세션이라 레포 문서를 열지 않아요.");
    expect(renderToStaticMarkup(<DocsTab session={ses("s1", "waiting_input", { hostConnected: false })} docPath="" now={NOW} onError={() => {}} />)).toContain("mbp 와 연결이 끊겨 문서를 못 읽어요.");
    const loading = renderToStaticMarkup(<DocsTab session={ses("s1", "waiting_input")} docPath="CURRENT.md" now={NOW} onError={() => {}} />);
    expect(loading).toContain("문서 목록 불러오는 중");
    // 고른 문서가 있으면 위 줄에 「← 목록」(좁은 칸에서만 보임)
    expect(loading).toMatch(/class="sdoc-bar__back"><a class="d-word sdoc-back"/);
  });
});

// 사이드바 A안(research/2026-10-26-문서탭-ux/계획.md 범위 1~9)
describe("사이드바 A안", () => {
  const wl = (n: number) => it0(`worklog/2026-10-${String(26 - n).padStart(2, "0")}-w${n}.md`, { date: `2026-10-${String(26 - n).padStart(2, "0")}`, title: `보고 ${n} (2026-10-${String(26 - n).padStart(2, "0")})`, summary: `요약 ${n}` });
  const F = "research/2026-10-26-x";
  const items = [
    it0("CLAUDE.md"),
    it0("CURRENT.md"),
    it0("NOTES.md"),
    it0("README.md"),
    ...Array.from({ length: 9 }, (_, i) => wl(i)),
    it0("worklog/TEMPLATE.md", { title: "제목 (YYYY-MM-DD)" }),
    it0(`${F}/계획.md`, { title: "계획 제목", mtime: "2026-10-26T05:00:00.000Z" }),
    it0(`${F}/M4-run.sh`, { mime: "text/plain" }),
    it0(`${F}/A-메모.md`, { title: "조사 메모" }),
    it0(`${F}/M4-out/a.json`),
    it0(`${F}/M4-out/b.json`),
    it0(`${F}/shots/c.png`, { binary: true, mime: "image/png" }),
    it0("research/2026-10-20-y/계획.md", { title: "옛 계획", mtime: "2026-10-20T05:00:00.000Z" }),
  ];
  const g = groupDocs(items);

  it("TEMPLATE.md 는 목록·찾기에서 빠진다. worklog 줄은 「MM-DD 제목」(제목 끝 날짜 지움)", () => {
    expect(g.worklog.some((i) => i.path.includes("TEMPLATE"))).toBe(false);
    expect(findDocs(items, "TEMPLATE")).toEqual([]);
    expect(worklogRow(it0("worklog/2026-10-26-a.md", { date: "2026-10-26", title: "들쭉날쭉한 시험 고침 (2026-10-26)" }))).toEqual({ date: "10-26", name: "들쭉날쭉한 시험 고침" });
    expect(worklogRow(it0("worklog/2026-10-26-a.md", { date: "2026-10-26", title: "배포 — 2026-10-26" }))).toEqual({ date: "10-26", name: "배포" });
    // 제목이 없으면 파일 이름에서 앞 날짜·확장자를 뗀다
    expect(worklogRow(it0("worklog/2026-10-26-cc-진행표시.pdf", { date: "2026-10-26" }))).toEqual({ date: "10-26", name: "cc-진행표시" });
  });

  it("worklog 는 최근 7개 + 「모두 보기」, research 폴더는 펴면 바로 아래 파일(이름 순) + 하위 폴더 요약", () => {
    const t = buildTree(g, { open: new Set([F]), wlAll: false, selected: "" });
    expect(t.map((s) => s.id)).toEqual(["main", "worklog", "research", "other"]);
    const w = t[1]!;
    expect(w.nodes.filter((n) => n.t === "doc")).toHaveLength(WORKLOG_RECENT);
    expect(w.nodes.at(-1)).toMatchObject({ t: "more", hidden: 2, open: false });
    expect(buildTree(g, { open: new Set(), wlAll: true, selected: "" })[1]!.nodes.filter((n) => n.t === "doc")).toHaveLength(9);
    const fo = t[2]!.nodes[0]!;
    expect(fo.t).toBe("folder");
    if (fo.t !== "folder") return;
    expect(fo.children.map((c) => c.key)).toEqual([`${F}/A-메모.md`, `${F}/M4-run.sh`, `${F}/계획.md`, `sub:${F}`]);
    expect(fo.children.at(-1)).toMatchObject({ t: "sub", dirs: 2, files: 3 });
    // 접힌 폴더는 자식이 없다
    expect(t[2]!.nodes[1]).toMatchObject({ t: "folder", open: false, children: [] });
    // 고른 문서가 하위 폴더 안이면 그 행만 더한다(늘 보이게)
    const deep = buildTree(g, { open: new Set([F]), wlAll: false, selected: `${F}/M4-out/b.json` })[2]!.nodes[0]!;
    expect(deep.t === "folder" && deep.children.map((c) => c.key)).toContain(`${F}/M4-out/b.json`);
    expect(folderParts(g.research[0]!)).toMatchObject({ dirs: 2, deepFiles: 3 });
    expect(treeKeys(t).slice(0, 4)).toEqual(["CURRENT.md", "NOTES.md", "CLAUDE.md", "worklog/2026-10-26-w0.md"]);
  });

  it("고른 문서를 보이게: research 파일·폴더면 그 폴더를 편다, 8번째 worklog 면 「모두 보기」", () => {
    expect(revealNeeds(g, `${F}/계획.md`)).toEqual({ folder: F, wlAll: false });
    expect(revealNeeds(g, F)).toEqual({ folder: F, wlAll: false });
    expect(revealNeeds(g, "research/없는-폴더")).toEqual({ folder: null, wlAll: false });
    expect(revealNeeds(g, g.worklog[7]!.path)).toEqual({ folder: null, wlAll: true });
    expect(revealNeeds(g, g.worklog[6]!.path)).toEqual({ folder: null, wlAll: false });
  });

  it("찾기: 낱말이 모두 경로·제목에 든 것, 파일 이름에 든 것 먼저(같으면 최근 것), 878개 전체에서", () => {
    expect(findDocs(items, "계획").map((i) => i.path)).toEqual([`${F}/계획.md`, "research/2026-10-20-y/계획.md"]);
    expect(findDocs(items, "x 계획").map((i) => i.path)).toEqual([`${F}/계획.md`]);
    expect(findDocs(items, "조사 메모").map((i) => i.path)).toEqual([`${F}/A-메모.md`]);
    // 하위 폴더 파일도 거른다
    expect(findDocs(items, "M4-out").length).toBe(2);
    // 한글 자모 분리(NFD) 입력도 맞춘다
    expect(findDocs(items, "계획".normalize("NFD")).length).toBe(2);
    expect(findDocs(items, "  ")).toEqual([]);
  });

  it("트리 키보드: ↑↓ Home End, → 펴기/첫 자식, ← 접기/부모", () => {
    const rows = [
      { key: "a", level: 1, expanded: null, parent: null },
      { key: "f", level: 1, expanded: true, parent: null },
      { key: "f/1", level: 2, expanded: null, parent: "f" },
      { key: "g", level: 1, expanded: false, parent: null },
    ];
    expect(treeKey(rows, 0, "ArrowDown")).toEqual({ focus: 1 });
    expect(treeKey(rows, 3, "ArrowDown")).toEqual({ focus: 3 });
    expect(treeKey(rows, 0, "ArrowUp")).toEqual({ focus: 0 });
    expect(treeKey(rows, -1, "ArrowDown")).toEqual({ focus: 0 });
    expect(treeKey(rows, 2, "Home")).toEqual({ focus: 0 });
    expect(treeKey(rows, 0, "End")).toEqual({ focus: 3 });
    expect(treeKey(rows, 3, "ArrowRight")).toEqual({ toggle: "g" });
    expect(treeKey(rows, 1, "ArrowRight")).toEqual({ focus: 2 });
    expect(treeKey(rows, 1, "ArrowLeft")).toEqual({ toggle: "f" });
    expect(treeKey(rows, 2, "ArrowLeft")).toEqual({ focus: 1 });
    expect(treeKey(rows, 0, "a")).toBeNull();
  });

  it("보기 머리: 경로 조각·같은 폴더 이전/다음·탭 이름·worklog 제목 겹침 숨기기", () => {
    expect(crumbsOf(`${F}/M4-out/a.json`)).toEqual([
      { label: "research", target: "", group: "research" },
      { label: "2026-10-26-x", target: F, group: null },
      { label: "M4-out", target: F, group: null },
      { label: "a.json", target: null, group: null },
    ]);
    expect(crumbsOf("CURRENT.md")).toEqual([{ label: "CURRENT.md", target: null, group: null }]);
    expect(siblingsOf(g, `${F}/M4-run.sh`)).toMatchObject({ prev: { path: `${F}/A-메모.md` }, next: { path: `${F}/계획.md` } });
    expect(siblingsOf(g, g.worklog[0]!.path)).toMatchObject({ prev: null, next: { path: g.worklog[1]!.path } });
    expect(siblingsOf(g, "CURRENT.md")).toEqual({ prev: null, next: null });
    expect(docTabTitle(`${F}/계획.md`)).toBe("계획.md · 파일");
    expect(docTabTitle(F)).toBe("2026-10-26-x · 파일");
    expect(docTabTitle("")).toBe("파일");
    expect(withoutTitle("<!-- 메모 -->\n# 보고 (2026-10-26)\n\n본문", "보고 (2026-10-26)")).toBe("<!-- 메모 -->\n\n본문");
    expect(withoutTitle("# 다른 제목\n본문", "보고")).toBe("# 다른 제목\n본문");
    expect(withoutTitle("본문 먼저\n# 보고", "보고")).toBe("본문 먼저\n# 보고");
    expect(withoutTitle("```\n# 보고\n```", "보고")).toBe("```\n# 보고\n```");
    const html = renderToStaticMarkup(<WorklogView text={"# 보고 (2026-10-26)\n\n## 한 줄 답\n답\n\n## 무엇을 했나\n- 일"} docPath="worklog/2026-10-26-a.md" ctx={ctx} title="보고 (2026-10-26)" />);
    expect(html).not.toContain("<h1");
    expect(html).toContain("무엇을 했나");
    // research 등 그 밖의 마크다운도 머리 제목과 같은 첫 # 은 숨긴다(A2 다듬기 2). 다르면 그대로, 코드 파일은 손대지 않음
    const md = renderToStaticMarkup(<TextDoc path={`${F}/계획.md`} text={"# 계획 제목\n\n본문"} ctx={ctx} now={NOW} title="계획 제목" />);
    expect(md).not.toContain("<h1");
    expect(md).toContain("본문");
    expect(renderToStaticMarkup(<TextDoc path={`${F}/계획.md`} text={"# 다른 제목\n본문"} ctx={ctx} now={NOW} title="계획 제목" />)).toContain("<h1");
    expect(renderToStaticMarkup(<TextDoc path={`${F}/a.ts`} text={"# 계획 제목"} ctx={ctx} now={NOW} title="계획 제목" />)).toContain("# 계획 제목");
  });

  it("목록 마크업: role=tree, Tab 멈춤 1곳(tabindex=0 하나), aria-level·expanded·selected, 지금 문서만 aria-current, 꼬리·요약 title", () => {
    const html = renderToStaticMarkup(
      <DocList items={items} ctx={ctx} selected={`${F}/계획.md`} current={`${F}/계획.md`} tails={{ current: { ask: 3, stale: false }, notes: { lines: 104 } }} />,
    );
    expect(html).toContain('role="tree"');
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html).toMatch(/aria-selected="true"[^>]*tabindex="0"[^>]*data-key="research\/2026-10-26-x\/계획\.md"/);
    expect(html).toContain('aria-current="page"');
    expect(html).toMatch(/aria-level="1" aria-expanded="true"[^>]*data-key="research\/2026-10-26-x"/);
    expect(html).toContain('aria-level="2"');
    // 핵심 꼬리: 답 3, NOTES 104/100(넘음 강조)
    expect(html).toContain(">답 3<");
    expect(html).toContain('sdoc-row__tail t-seal">104/100<');
    // worklog 줄: 날짜 지운 제목 + 날짜 · 요약, 경로·요약은 title 로
    expect(html).toContain('<span class="sdoc-row__title">보고 0</span>');
    expect(html).toMatch(/title="worklog\/2026-10-26-w0\.md\n[^"]*요약 0"/);
    expect(html).toContain("2개 더 보기");
    expect(html).not.toContain("TEMPLATE");
    expect(html).toContain("하위 폴더 2 · 파일 3 — 폴더 보기");
    // 꼬리를 못 읽으면 비운다
    expect(renderToStaticMarkup(<DocList items={items} ctx={ctx} selected="" />)).not.toContain("sdoc-row__tail");
    // 찾기 결과: 「경로 + 제목」 한 줄
    const found = renderToStaticMarkup(<DocList items={items} ctx={ctx} selected="" found={findDocs(items, "계획")} />);
    expect(found).toContain("찾은 문서");
    // 찾은 줄: 문서 제목 + mono 경로(같은 이름은 경로로 갈린다)
    expect(found).toContain('<span class="sdoc-row__title">계획 제목</span>');
    expect(found).toContain(`${F}/계획.md`);
    // 빈 결과: 줄 목록 대신 한 문장
    const none = renderToStaticMarkup(<DocList items={items} ctx={ctx} selected="" found={[]} />);
    expect(none).toContain("맞는 문서가 없어요.");
    expect(none).not.toMatch(/없음|비어 있음/);
    // 한 문장 + 한 행동: 「찾기 지우기」(입력을 비울 함수를 줄 때)
    expect(none).not.toContain("찾기 지우기");
    expect(renderToStaticMarkup(<DocList items={items} ctx={ctx} selected="" found={[]} onClearFind={() => {}} />)).toContain("찾기 지우기");
  });

  it("파일 목록 접기(11-26): 고른 파일이 있으면 목록 줄에 「접기」, 접어 두었으면 목록을 빼고 보기 머리에 「펴기」. 고른 파일이 없으면 늘 펼침", () => {
    const g = globalThis as { localStorage?: Pick<Storage, "getItem" | "setItem" | "removeItem"> };
    const before = g.localStorage;
    const m = new Map<string, string>();
    g.localStorage = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
    try {
      const open = renderToStaticMarkup(<DocsTab session={ses("s1", "waiting_input")} docPath="CURRENT.md" now={NOW} onError={() => {}} />);
      expect(open).toContain(">목차 접기<");
      expect(open).not.toContain("sdoc__grid--folded");
      expect(open).not.toContain(">목차 펴기<");
      m.set("otto.docs.treeHidden", "1");
      const folded = renderToStaticMarkup(<DocsTab session={ses("s1", "waiting_input")} docPath="CURRENT.md" now={NOW} onError={() => {}} />);
      expect(folded).toContain("sdoc__grid--folded");
      expect(folded).toContain(">목차 펴기<");
      const none = renderToStaticMarkup(<DocsTab session={ses("s1", "waiting_input")} docPath="" now={NOW} onError={() => {}} />);
      expect(none).not.toContain("sdoc__grid--folded");
      expect(none).not.toContain("목차 접기");
    } finally {
      if (before) g.localStorage = before;
      else delete g.localStorage;
    }
  });

  it("문서 탭: 찾기 칸(`/`), 경로 조각 nav, 폰 한 줄 머리 자리", () => {
    const html = renderToStaticMarkup(<DocsTab session={ses("s1", "waiting_input")} docPath={`${F}/계획.md`} now={NOW} onError={() => {}} compactable />);
    expect(html).toContain('aria-keyshortcuts="/"');
    expect(html).toContain('aria-label="경로"');
    expect(html).toContain('class="sdoc-mini" aria-hidden="true"');
    expect(html).toContain('<span aria-current="location">계획.md</span>');
  });

  it("넓은 화면 파일 탭(11-26 부터 오른쪽 패널 안): 앱 사이드바를 접지 않고 되펴기 단추도 없다. 머리 단추 부품은 그대로", () => {
    const base = {
      sessions: [ses("s1", "working")],
      hosts: [],
      shells: [],
      pending: [],
      pendingBySession: new Map<string, number>(),
      wide: true,
      layout: "wide" as const,
      now: NOW,
      refreshKey: 0,
      dockShell: null,
      onNewSession: () => {},
      onOpenShell: () => {},
      onKillShell: () => {},
      onBack: () => {},
      onError: () => {},
    };
    let hidden: boolean | null = null;
    const docs = renderToStaticMarkup(<CcScreen {...base} onNavHidden={(h: boolean) => (hidden = h)} selected={{ host: "mbp", sessionId: "s1", doc: "" }} />);
    expect(docs).not.toContain("ccs-head__list");
    expect(docs).toContain("ccs-side--docs");
    expect(hidden).toBeNull(); // 서버 렌더는 effect 를 돌리지 않는다 — 접으라는 값을 그리기 중에 주지 않는다
    const chat = renderToStaticMarkup(<CcScreen {...base} selected={{ host: "mbp", sessionId: "s1" }} />);
    expect(chat).not.toContain("ccs-head__list");
    const head = renderToStaticMarkup(
      <SessionHeader
        session={ses("s1", "working")}
        now={NOW}
        layout="wide"
        back={false}
        showHost={false}
        sendable
        infoOpen={false}
        onBack={() => {}}
        listToggle={{ open: true, onToggle: () => {} }}
        onInfo={() => {}}
        onInterrupt={() => {}}
        onMore={() => {}}
      />,
    );
    expect(head).toContain('aria-label="사이드바 접기(문서 읽는 칸 넓히기)"');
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

describe("파일 탭 「모든 파일」", () => {
  const E = (name: string, dir = false, size = 3) => ({ name, dir, size, mtime: "2026-10-26T00:00:00.000Z" });
  it("문서 묶음 아래 「모든 파일」: 폴더(펴기 단추·dir: key)·파일(주소 링크·크기), 아직 안 읽었으면 불러오는 중", () => {
    resetDocsCache();
    const loading = renderToStaticMarkup(<DocList items={[it0("CURRENT.md")]} ctx={ctx} selected="" />);
    expect(loading).toContain("모든 파일");
    expect(loading).toContain("불러오는 중");
    primeDirCache("mbp", "s1", "", { status: "ok", entries: [E("src", true, 0), E("logo.png", false, 2048), E("Makefile")], truncated: false });
    const html = renderToStaticMarkup(<DocList items={[it0("CURRENT.md")]} ctx={ctx} selected="" />);
    expect(html.indexOf("기준 문서")).toBeLessThan(html.indexOf("모든 파일"));
    expect(html).toMatch(/<button[^>]*role="treeitem"[^>]*aria-level="1"[^>]*aria-expanded="false"[^>]*data-key="dir:src"/);
    expect(html).toContain(`href="${docsHash("mbp", "s1", "logo.png")}"`);
    expect(html).toContain("2KB");
    expect(html).toContain(`data-key="fs:Makefile"`);
    resetDocsCache();
  });
  it("문서 목록에 없는 파일을 주소로 열면 위 폴더들이 펴지고 그 행이 골라져 있다(하위 폴더 data-parent)", () => {
    resetDocsCache();
    primeDirCache("mbp", "s1", "", { status: "ok", entries: [E("apps", true, 0)], truncated: false });
    primeDirCache("mbp", "s1", "apps", { status: "ok", entries: [E("web", true, 0)], truncated: false });
    primeDirCache("mbp", "s1", "apps/web", { status: "ok", entries: [E("a.ts")], truncated: true });
    const html = renderToStaticMarkup(<DocList items={[]} ctx={ctx} selected="apps/web/a.ts" />);
    expect(html).toMatch(/data-key="dir:apps"[^>]*>/);
    expect(html).toMatch(/aria-expanded="true"[^>]*data-key="dir:apps\/web"/);
    expect(html).toMatch(/aria-level="3"[^>]*aria-selected="true"[^>]*data-key="fs:apps\/web\/a.ts" data-parent="dir:apps\/web"/);
    expect(html).toContain("앞 1개까지만 보여요.");
    resetDocsCache();
  });
  it("찾는 중에는 「모든 파일」을 숨기고, 폴더 못 읽음·빈 폴더 안내", () => {
    resetDocsCache();
    expect(renderToStaticMarkup(<DocList items={[it0("CURRENT.md")]} ctx={ctx} selected="" found={[]} />)).not.toContain("모든 파일");
    primeDirCache("mbp", "s1", "", { status: "ok", entries: [], truncated: false });
    expect(renderToStaticMarkup(<DocList items={[]} ctx={ctx} selected="" />)).toContain("빈 폴더");
    primeDirCache("mbp", "s1", "", { status: "denied", reason: "레포 밖을 가리키는 링크라 열지 않습니다" });
    expect(renderToStaticMarkup(<DocList items={[]} ctx={ctx} selected="" />)).toContain("레포 밖을 가리키는 링크라 열지 않습니다");
    resetDocsCache();
  });
  it("위 폴더들", () => {
    expect(fsAncestors("a/b/c.ts")).toEqual(["a", "a/b"]);
    expect(fsAncestors("c.ts")).toEqual([]);
  });
});

describe("J1-3 다듬기: 코드 글 보기·고치기 칸·누름 칸", () => {
  const css = readFileSync(new URL("./docs.css", import.meta.url), "utf8");
  it("코드·JSON 글 보기: 복사는 아이콘 대신 낱말 「복사」, 상자 없이 괘선만", () => {
    const html = renderToStaticMarkup(<CodeView text={'{ "name": "x" }'} path="package.json" />);
    expect(html).toContain("cb--word");
    expect(html).toContain(">복사</span>");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("cb__copy");
    expect(css).toMatch(/\.sdoc-code \.cb \{[^}]*border: 0;[^}]*border-radius: 0;/);
    expect(css).toMatch(/\.cb--more::after \{[^}]*width: 24px;/);
  });
  it("글 칸은 눌러도 테두리 상자가 서지 않는다(위 괘선이 짙어짐)", () => {
    expect(css).toMatch(/\.sdoc-edit__area:focus-visible \{\s*outline: none;/);
    expect(css).toMatch(/\.sdoc-edit:has\(\.sdoc-edit__area:focus\) \.sdoc-edit__bar \{\s*border-bottom-color: var\(--rule-strong\);/);
    expect(readFileSync(new URL("./memo.css", import.meta.url), "utf8")).toMatch(/\.smemo-edit:focus-visible \{\s*outline: none;/);
  });
  it("경로 조각 링크·충돌 행동은 누름 칸 44px", () => {
    expect(css).toMatch(/\.sdoc-crumbs a::after \{[^}]*height: var\(--hit\);/);
    expect(css).not.toMatch(/\.sdoc-edit__note \.d-word \{[^}]*min-height: 0/);
    expect(readFileSync(new URL("./docs-edit.tsx", import.meta.url), "utf8")).toContain('className="sdoc-edit__act"');
  });
});
