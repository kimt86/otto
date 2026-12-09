// 보관함(D2-5): 흐름·전부에 섞지 않음 · 잠금 지면 · 연 뒤에도 값은 가림(누르는 동안만) · 값 API 는 누를 때만.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VaultMeta } from "../../extra-api.ts";
import { mergeEntries } from "../../lens-types.ts";
import { MASK } from "../../vault/vault-flow.ts";
import vault, { groupByKind, Unlocked } from "./lens.tsx";

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const item = (id: number, title: string, kind: VaultMeta["kind"], tags: string[] = []): VaultMeta => ({ id, title, kind, tags, date: null, updatedAt: "" });

afterEach(() => vi.unstubAllGlobals());

describe("보관함 — 섞지 않음", () => {
  it("hidden 이고 load 는 늘 빈 목록(값·이름이 날짜 흐름에 오지 않는다), API 도 부르지 않는다", async () => {
    const fn = vi.fn();
    vi.stubGlobal("fetch", fn);
    expect(vault.hidden).toBe(true);
    expect(await vault.load({ from: "2000-01-01", to: "2099-12-31" })).toEqual([]);
    expect(fn).not.toHaveBeenCalled();
  });
  it("전부 렌즈 합치기에서 보관함 줄은 빠진다", () => {
    const e = { id: "v1", lens: "vault", date: "2026-12-08", title: "은행", raw: null };
    const other = { id: "w1", lens: "words", date: "2026-12-08", title: "일기", raw: null };
    const words = { ...vault, id: "words", hidden: false };
    expect(mergeEntries([{ lens: vault, entries: [e] }, { lens: words, entries: [other] }]).map((x) => x.id)).toEqual(["w1"]);
  });
});

describe("보관함 — 잠금 지면", () => {
  it("처음엔 잠금 지면: 「보관함」 + 주 단추 「열기」, 이름·값 없음, 값 API 를 부르지 않는다", () => {
    const fn = vi.fn();
    vi.stubGlobal("fetch", fn);
    const Head = vault.Head!;
    const h = renderToStaticMarkup(<Head range={{ from: "", to: "" }} entries={[]} />);
    expect(text(h)).toContain("보관함");
    expect(h).toContain('class="d-button"');
    expect(text(h)).toContain("열기");
    expect(h).not.toContain(MASK);
    expect(fn).not.toHaveBeenCalled();
  });
  it("연 뒤에도 값은 가려져 있다: 줄마다 ●●●● 와 「누르고 있기」, 종류마다 묶음", () => {
    const items = [item(1, "은행 앱", "password", ["금융"]), item(2, "현관", "pin"), item(3, "회사 카드", "card")];
    const h = renderToStaticMarkup(<Unlocked load={{ phase: "ready", items }} onLock={() => {}} />);
    expect((h.match(new RegExp(MASK, "g")) ?? []).length).toBe(3);
    expect((h.match(/누르고 있기/g) ?? []).length).toBe(3);
    expect(text(h)).toContain("은행 앱");
    expect(text(h)).toContain("잠그기");
    expect(h).toContain("vault-hold");
  });
  it("열쇠가 없으면(503) 오류 상자 대신 한 문장 + 할 일", () => {
    const h = renderToStaticMarkup(<Unlocked load={{ phase: "unavailable", reason: "no_key", message: "", guide: "맥에서 `node scripts/vault-key.mjs` 로 열쇠를 만들어 주세요" }} onLock={() => {}} onReload={() => {}} />);
    expect(h).toContain('class="t-display vault-off__title"');
    expect(text(h)).toContain("보관함 열쇠가 아직 없어요.");
    // 명령은 백틱째가 아니라 mono 조판
    expect(h).toContain('<code class="vault-code">node scripts/vault-key.mjs</code>');
    expect(h).not.toContain("`");
    expect(text(h)).toContain("다시 열기");
    const bad = renderToStaticMarkup(<Unlocked load={{ phase: "unavailable", reason: "key_error", message: "", guide: "확인해 주세요" }} onLock={() => {}} />);
    expect(text(bad)).toContain("보관함 열쇠를 읽지 못했어요.");
  });
  it("연 지면: 줄 caption 에는 종류를 다시 쓰지 않고 태그만, 「+ 넣기」가 「잠그기」 옆에", () => {
    const h = renderToStaticMarkup(<Unlocked load={{ phase: "ready", items: [item(1, "은행 앱", "password", ["은행"]), item(2, "생활비 카드", "card")] }} onLock={() => {}} />);
    expect(text(h)).not.toContain("비밀번호 · 은행");
    expect(text(h)).not.toContain("카드 · 카드");
    expect(h).toContain('vault-item__meta">은행<');
    expect(text(h)).toMatch(/\+ 넣기 · 잠그기/);
  });
  it("종류 묶음은 보관함 종류 차례, 같은 종류는 이름순, 모르는 종류는 그 밖", () => {
    const g = groupByKind([item(1, "나", "card"), item(2, "가", "card"), item(3, "x", "password"), item(4, "y", "weird" as never)]);
    expect(g.map(([k, l]) => [k, l.map((i) => i.title)])).toEqual([
      ["비밀번호", ["x"]],
      ["카드", ["가", "나"]],
      ["그 밖", ["y"]],
    ]);
  });
});
