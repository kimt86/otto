// 메모 탭(11-26): 이름 짓기·고치기, 서식 넣기(감싸기·줄 머리표 켜고 끄기), 단축키, 보낼 수 있는지, 아티팩트 탭의 「이 세션 것」 고르기
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { CcSession, DraftSummary } from "../api.ts";
import { ArtifactsList, projectOfCwd, sessionArtifacts } from "./artifacts-tab.tsx";
import { FORMATS, MemoSendBody } from "./memo-tab.tsx";
import { applyFormat, checkCount, formatKey, memoSendBlock, memoTitle, newMemoName, toMemoName } from "./memo-model.ts";

describe("메모 이름", () => {
  it("새 이름은 「메모」, 있으면 「메모 2」 …(대소문자 무시)", () => {
    expect(newMemoName([])).toBe("메모.md");
    expect(newMemoName(["메모.md", "메모 2.md"])).toBe("메모 3.md");
    expect(newMemoName(["할 일.md"])).toBe("메모.md");
    expect(memoTitle("할 일.md")).toBe("할 일");
  });
  it("사람이 친 제목 → 파일 이름(.md 붙임), 틀리면 까닭", () => {
    expect(toMemoName(" 회의 메모 ")).toEqual({ ok: true, name: "회의 메모.md" });
    expect(toMemoName("이미.md")).toEqual({ ok: true, name: "이미.md" });
    expect(toMemoName("  ")).toMatchObject({ ok: false });
    expect(toMemoName("a/b")).toMatchObject({ ok: false });
    expect(toMemoName(".숨김")).toMatchObject({ ok: false });
    expect(toMemoName("가".repeat(98))).toMatchObject({ ok: false });
  });
});

describe("서식 넣기", () => {
  it("굵게: 고른 글을 감싸고, 이미 감싼 글이면 푼다. 고른 게 없으면 표 사이에 커서", () => {
    const a = applyFormat({ text: "안녕 세상", start: 3, end: 5 }, "bold");
    expect(a).toEqual({ text: "안녕 **세상**", start: 5, end: 7 });
    expect(applyFormat(a, "bold")).toEqual({ text: "안녕 세상", start: 3, end: 5 });
    expect(applyFormat({ text: "ab", start: 1, end: 1 }, "code")).toEqual({ text: "a``b", start: 2, end: 2 });
  });
  it("줄 머리표: 고른 줄마다 붙이고, 모두 붙어 있으면 뗀다", () => {
    const t = "하나\n둘\n셋";
    const a = applyFormat({ text: t, start: 0, end: t.length }, "list");
    expect(a.text).toBe("- 하나\n- 둘\n- 셋");
    expect(applyFormat({ text: a.text, start: 0, end: a.text.length }, "list").text).toBe(t);
    // 한 줄 커서: 그 줄만, 커서는 머리표만큼 뒤로
    const c = applyFormat({ text: "가\n나다", start: 3, end: 3 }, "check");
    expect(c).toEqual({ text: "가\n- [ ] 나다", start: 9, end: 9 });
    expect(applyFormat({ text: "제목", start: 0, end: 0 }, "h2").text).toBe("## 제목");
  });
  it("링크: [글](https://) 넣고 주소 자리를 고른다", () => {
    const l = applyFormat({ text: "보기", start: 0, end: 2 }, "link");
    expect(l.text).toBe("[보기](https://)");
    expect(l.text.slice(l.start, l.end)).toBe("https://");
  });
  it("단축키: ⌘/Ctrl + S·B·I·K, Alt·Shift 섞이면 아님", () => {
    const k = (key: string, o: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> = {}) => formatKey({ key, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...o });
    expect(k("s", { metaKey: true })).toBe("save");
    expect(k("b", { ctrlKey: true })).toBe("bold");
    expect(k("I", { metaKey: true })).toBe("italic");
    expect(k("k", { metaKey: true })).toBe("link");
    expect(k("b")).toBeNull();
    expect(k("b", { metaKey: true, altKey: true })).toBeNull();
    expect(k("s", { metaKey: true, shiftKey: true })).toBeNull();
  });
  it("할 일 상자 세기", () => {
    expect(checkCount("- [ ] a\n- [x] b\n  * [X] c\n- 그냥")).toEqual({ done: 2, all: 3 });
  });
});

describe("메모 지면 꼴(J1-3)", () => {
  it("서식은 아이콘 없이 낱말 여덟", () => {
    expect(FORMATS.map((f) => f.label)).toEqual(["제목", "굵게", "기울임", "목록", "할 일", "인용", "코드", "링크"]);
  });
});

describe("세션에 보내기", () => {
  const s = { state: "waiting_input", viaHerdr: true, hostConnected: true, host: "mbp" } as const;
  it("보낼 수 있으면 null, 질문·권한 창이 떠 있으면 까닭", () => {
    expect(memoSendBlock(s, 0)).toBeNull();
    expect(memoSendBlock(s, 1)).toMatch(/질문·권한 창/);
    expect(memoSendBlock({ ...s, state: "needs_attention" }, 0)).toMatch(/질문·권한 창/);
    expect(memoSendBlock({ ...s, hostConnected: false }, 0)).not.toBeNull();
  });
  it("확인 창: 보낼 글을 그대로 보이고, 막혔으면 보내기를 못 누른다", () => {
    const html = renderToStaticMarkup(
      <MemoSendBody text={"- 다음에 할 일\n- 둘"} s={{ host: "mbp", sessionId: "x", name: "momo", title: "t" } as CcSession} block="지금 질문·권한 창이 떠 있어" onClose={() => {}} onSend={() => {}} />,
    );
    expect(html).toContain("- 다음에 할 일\n- 둘");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>.*보내기/);
  });
});

describe("아티팩트 탭: 이 세션 것", () => {
  const SID = "0b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
  const d = (id: string, o: Partial<DraftSummary>): DraftSummary => ({ id, title: id, desc: null, from: null, project: null, createdAt: "", updatedAt: `2026-11-2${id.length}`, versions: 1, cover: null, ...o });
  const list = [
    d("a", { sessions: [SID], project: "momo" }),
    d("bb", { sessions: ["1b8f6a8e-1c2d-4e5f-8a9b-0c1d2e3f4a5b"], from: "momo-panel", project: "momo" }),
    d("ccc", { from: "momo-panel", project: "momo" }),
    d("dddd", { project: "sample-app" }),
  ];
  const s = { sessionId: SID, name: "momo-panel", title: "x", cwd: "/Users/a/Projects/momo-wt-panel" };
  it("sessions 에 이 세션 ID 가 있으면, 옛 것(sessions 없음)은 올린 이름이 세션 이름과 같으면. 같은 프로젝트 다른 것은 따로", () => {
    const g = sessionArtifacts(list, s);
    expect(g.mine.map((x) => x.id)).toEqual(["ccc", "a"]);
    expect(g.project.map((x) => x.id)).toEqual(["bb"]);
  });
  it("worktree 폴더는 원래 프로젝트 이름으로", () => {
    expect(projectOfCwd("/Users/a/Projects/momo-wt-panel")).toBe("momo");
    expect(projectOfCwd("/Users/a/Projects/sample-app/")).toBe("sample-app");
    expect(projectOfCwd(null)).toBeNull();
  });
  it("목록: 없으면 안내, 같은 프로젝트 것은 접힌 칸", () => {
    const html = renderToStaticMarkup(<ArtifactsList groups={{ mine: [], project: [list[1]!] }} now={Date.parse("2026-11-26")} onOpen={() => {}} onRefresh={() => {}} />);
    expect(html).toContain("이 세션이 올린 아티팩트는 아직 없어요.");
    expect(html).toContain('href="#/workshop/drafts"');
    expect(html).toContain("같은 프로젝트의 다른 것 1");
    expect(html).toContain('aria-expanded="false"');
  });
  it("줄 덮개: 견본 페이지는 격자와 같은 1/4 축소 iframe, 덮개 없는 것은 상자 없이 낱말", () => {
    const page = { ...list[1]!, cover: { v: 1, name: "m.html", kind: "page" as const } };
    const pdf = { ...list[1]!, id: "pdf1234567", cover: { v: 1, name: "a.pdf", kind: "pdf" as const } };
    const html = renderToStaticMarkup(<ArtifactsList groups={{ mine: [page, pdf], project: [] }} now={Date.parse("2026-11-26")} onOpen={() => {}} onRefresh={() => {}} />);
    expect(html).toMatch(/<span class="sart-cover sart-cover--thumb"><iframe class="sart-cover__page"/);
    expect(html).toContain('<span class="sart-cover sart-cover--thumb sart-cover--word"><span class="t-caption sart-cover__word">PDF</span>');
  });
});
