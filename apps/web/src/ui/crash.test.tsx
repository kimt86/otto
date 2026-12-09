// 오류 카드(ui/crash.tsx, 지시-4 4번) — DOM 없이: 오류 뒤 그림·보고에 실리는 것·옛 조각이면 한 번 다시 불러오기.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Crash, crashText, isChunkError, reloadForNewVersion } from "./crash.tsx";

afterEach(() => vi.unstubAllGlobals());

const crashed = (error: Error, where = "nanalog/vault") => {
  const c = new Crash({ where, home: "#/nanalog", children: null });
  c.state = { ...c.state, ...Crash.getDerivedStateFromError(error) };
  return c;
};

describe("오류 카드", () => {
  it("그리다 죽으면 워드마크 + 한 문장 + 「다시 불러오기」(주 단추) · 「홈으로」(낱말)와 오류 글(따옴표 안은 지움)", () => {
    const html = renderToStaticMarkup(crashed(new SyntaxError(`Unexpected token 'p', "pw-secret-1" is not valid JSON`)).render());
    expect(html).toContain("이 화면을 그리다 멈췄어요.");
    expect(html).toContain("d-wordmark");
    expect(html.match(/class="d-button/g)).toHaveLength(1);
    expect(html).toContain("다시 불러오기");
    expect(html).toContain("홈으로");
    expect(html).toContain("SyntaxError: Unexpected token …, … is not valid JSON");
    expect(html).not.toContain("pw-secret-1");
  });

  it("옛 화면 조각을 못 받았으면 「새 버전이 나왔어요」(글은 안 보임)", () => {
    const e = new TypeError("Failed to fetch dynamically imported module: https://momo.example/assets/vault-app-abc.js");
    expect(isChunkError(e)).toBe(true);
    const html = renderToStaticMarkup(crashed(e).render());
    expect(html).toContain("새 버전이 나왔어요");
    expect(html).not.toContain("vault-app-abc");
  });

  it("모모 보고는 /api/client-errors 로 공간 이름·오류 글만", () => {
    const sent: unknown[] = [];
    vi.stubGlobal("fetch", (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Promise.resolve(new Response("{}"));
    });
    crashed(new Error(`칸 "비밀 값 123" 을 못 읽음`)).componentDidCatch(new Error(`칸 "비밀 값 123" 을 못 읽음`));
    expect(sent).toHaveLength(1);
    const body = JSON.stringify(sent[0]);
    expect(body).toContain('"path":"render:nanalog/vault"');
    expect(body).toContain('"message":"Error: 칸 … 을 못 읽음"');
    expect(body).not.toContain("비밀 값 123");
  });

  it("다른 화면으로 옮기면(resetKey) 카드를 걷는다", () => {
    expect(Crash.getDerivedStateFromProps({ where: "x", home: "#/", resetKey: "b", children: null }, { error: new Error("x"), key: "a" })).toEqual({ error: null, key: "b" });
    expect(Crash.getDerivedStateFromProps({ where: "x", home: "#/", resetKey: "a", children: null }, { error: new Error("x"), key: "a" })).toBeNull();
  });

  it("새 버전 다시 불러오기는 1분에 한 번", () => {
    const store = new Map<string, string>();
    const reload = vi.fn();
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    vi.stubGlobal("location", { reload });
    expect(reloadForNewVersion()).toBe(true);
    expect(reloadForNewVersion()).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("crashText 는 160자까지", () => {
    expect(crashText(new Error("x".repeat(400)))).toHaveLength(160);
  });
});
