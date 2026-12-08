// 슬래시 명령 목록(2차 B)의 순수 계산과 목록 상자 마크업. 대체 목록은 core 목록 앞 7개와 같은 상수(이름·순서 — 원문 4.1절 함정: 가짜 8개 vs 백엔드 7개).
import { readFileSync } from "node:fs";
import { BUILTIN_COMMANDS, mergeCommands, type CmdItem } from "@otto/shared/cc-commands";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PromptComposer } from "./composer.tsx";
import { argHintOf, FALLBACK_COMMANDS, filterCommands, insertText, moveActive, slashKey, slashQuery, splitHit } from "./slash.ts";
import { SLASH_LIST_ID, SlashList, slashNote, slashOptionId } from "./slash-list.tsx";
import { cachedCommands, COMMANDS_RETRY_MS, COMMANDS_TTL_MS, resetCommandsCache } from "./use-commands.ts";
import { ses } from "./test-fixtures.ts";

const item = (name: string, o: Partial<CmdItem> = {}): CmdItem => ({ name, description: null, argumentHint: null, source: "user", kind: "skill", ...o });
const ITEMS = mergeCommands([
  item("/build", { description: "Set up an isolated workspace" }),
  item("/anthropic-skills:skill-creator", { description: "Create new skills" }),
  item("/ops:check", { source: "project", kind: "command", argumentHint: "<무엇>" }),
  item("/recompact", { source: "project", kind: "command" }),
]);
const key = (k: string, o: Partial<{ shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean; isComposing: boolean }> = {}) => ({
  key: k,
  shiftKey: false,
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  isComposing: false,
  ...o,
});

describe("대체 목록(옛 core·옛 relay·실패)", () => {
  it("내장 7개, core 목록 앞 7개와 같은 이름·순서", () => {
    const names = ["/compact", "/clear", "/init", "/context", "/model", "/effort", "/security-review"];
    expect(FALLBACK_COMMANDS.map((c) => c.name)).toEqual(names);
    expect(FALLBACK_COMMANDS).toBe(BUILTIN_COMMANDS);
    expect(mergeCommands([]).map((c) => c.name)).toEqual(names);
  });
});

describe("열기·거르기(원문 4.4절)", () => {
  it("입력창 글 전체가 `/단어`(띄어쓰기 전)일 때만 연다", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/com")).toBe("com");
    expect(slashQuery("/anthropic-skills:sk")).toBe("anthropic-skills:sk");
    expect(slashQuery("/compact ")).toBeNull();
    expect(slashQuery("/compact 요약")).toBeNull();
    expect(slashQuery(" /com")).toBeNull();
    expect(slashQuery("글 /com")).toBeNull();
    expect(slashQuery("/a\nb")).toBeNull();
    expect(slashQuery("")).toBeNull();
  });

  it("앞부분이 맞는 것 먼저, 그다음 들어 있는 것, 무리 안에서는 이름 순, 대소문자 무시, 맞은 자리", () => {
    const m = filterCommands(ITEMS, "COMPACT");
    expect(m.map((x) => x.item.name)).toEqual(["/compact", "/recompact"]);
    expect(splitHit(m[0]!)).toEqual(["/", "compact", ""]);
    expect(splitHit(m[1]!)).toEqual(["/re", "compact", ""]);
    const sk = filterCommands(ITEMS, "sk");
    expect(sk.map((x) => x.item.name)).toEqual(["/anthropic-skills:skill-creator"]);
    expect(splitHit(sk[0]!)).toEqual(["/anthropic-", "sk", "ills:skill-creator"]);
    const c = filterCommands(ITEMS, "c");
    expect(c.map((x) => x.item.name)).toEqual(["/clear", "/compact", "/context", "/anthropic-skills:skill-creator", "/ops:check", "/recompact", "/security-review"]);
    // 빈 거름은 모두(이름 순, 강조 없음)
    const all = filterCommands(ITEMS, "");
    expect(all).toHaveLength(ITEMS.length);
    expect(all.map((x) => x.item.name)).toEqual([...ITEMS.map((x) => x.name)].sort());
    expect(all.every((x) => x.hit === null)).toBe(true);
    expect(filterCommands(ITEMS, "없는것")).toEqual([]);
  });

  it("넣기는 `/이름 `(뒤에 빈칸), 넣은 뒤 비어 있으면 인자 안내", () => {
    expect(insertText(ITEMS[0]!)).toBe("/compact ");
    expect(argHintOf("/compact ", ITEMS)).toBe("[요약할 때 지킬 지시]");
    expect(argHintOf("/model ", ITEMS)).toBe("<모델 이름>");
    expect(argHintOf("/ops:check ", ITEMS)).toBe("<무엇>");
    expect(argHintOf("/model", ITEMS)).toBeNull();
    expect(argHintOf("/model opus", ITEMS)).toBeNull();
    expect(argHintOf("/model  ", ITEMS)).toBeNull();
    expect(argHintOf("/clear ", ITEMS)).toBeNull();
    expect(argHintOf("/모름 ", ITEMS)).toBeNull();
  });

  it("키: ↑↓ 옮기기(돈다), Enter·Tab 넣기, Esc 닫기 — 수정 키·한글 조합 중은 아니다", () => {
    expect(slashKey(key("ArrowDown"))).toBe("down");
    expect(slashKey(key("ArrowUp"))).toBe("up");
    expect(slashKey(key("Enter"))).toBe("insert");
    expect(slashKey(key("Tab"))).toBe("insert");
    expect(slashKey(key("Escape"))).toBe("close");
    expect(slashKey(key("Enter", { shiftKey: true }))).toBeNull();
    expect(slashKey(key("Tab", { shiftKey: true }))).toBeNull();
    expect(slashKey(key("Enter", { isComposing: true }))).toBeNull();
    expect(slashKey(key("Escape", { metaKey: true }))).toBeNull();
    expect(slashKey(key("ArrowRight"))).toBeNull();
    expect(moveActive(0, 3, 1)).toBe(1);
    expect(moveActive(2, 3, 1)).toBe(0);
    expect(moveActive(0, 3, -1)).toBe(2);
    expect(moveActive(0, 0, 1)).toBe(0);
  });
});

describe("목록 상자 마크업(접근성·textContent)", () => {
  it("listbox·option·aria-selected, 이름 강조는 mark, 출처 배지·종류, 설명 한 줄", () => {
    const m = filterCommands(ITEMS, "c");
    const html = renderToStaticMarkup(<SlashList matches={m} active={1} status={{ kind: "ok" }} q="c" onPick={() => {}} onHover={() => {}} />);
    expect(html).toContain(`role="listbox" id="${SLASH_LIST_ID}"`);
    expect(html.match(/role="option"/g)).toHaveLength(m.length);
    expect(html).toContain(`id="${slashOptionId(0)}" aria-selected="false"`);
    expect(html).toContain(`id="${slashOptionId(1)}" aria-selected="true"`);
    expect(html).toContain('<mark class="ccs-slash__hit">c</mark>');
    expect(html).toContain("내장");
    expect(html).toContain("프로젝트");
    expect(html).toContain("명령");
    expect(html).not.toContain("ccs-slash__note");
  });

  it("장비 글은 글로만(HTML 로 풀리지 않는다)", () => {
    const evil = [{ item: item("/x", { description: '<img src=x onerror="alert(1)">' }), hit: null }];
    const html = renderToStaticMarkup(<SlashList matches={evil} active={0} status={{ kind: "ok" }} q="" onPick={() => {}} onHover={() => {}} />);
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
    for (const f of ["slash.ts", "slash-list.tsx", "use-commands.ts", "composer.tsx"]) {
      expect(readFileSync(new URL(`./${f}`, import.meta.url), "utf8")).not.toMatch(/innerHTML|dangerouslySetInnerHTML/);
    }
  });

  it("아래 한 줄: 읽는 중·내장만(까닭)·맞는 것 없음", () => {
    expect(slashNote({ kind: "ok" }, "c", 3)).toBeNull();
    expect(slashNote({ kind: "loading" }, "", 7)).toContain("읽는 중");
    expect(slashNote({ kind: "fallback", why: "old", reason: "relay 업데이트가 필요합니다(…)" }, "", 7)).toBe("내장 명령만 보입니다 — relay 업데이트가 필요합니다(…)");
    expect(slashNote({ kind: "ok" }, "zz", 0)).toBe("「/zz」에 맞는 명령이 없습니다");
  });

  it("입력창은 처음엔 목록이 닫혀 있다(aria-expanded=false, listbox 없음)", () => {
    const html = renderToStaticMarkup(<PromptComposer s={ses("a", "done")} onSent={() => {}} onError={() => {}} />);
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="listbox"');
  });
});

describe("받은 목록 기억(60초, 실패는 20초 뒤 다시)", () => {
  it("기억이 없으면 null", () => {
    resetCommandsCache();
    expect(cachedCommands("mbp/a", Date.now())).toBeNull();
    expect(COMMANDS_TTL_MS).toBe(60_000);
    expect(COMMANDS_RETRY_MS).toBe(20_000);
  });
});
