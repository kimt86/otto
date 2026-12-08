// 입력칸에 쓰다 만 글(drafts.ts): 대화·세션마다 따로, 지운 글·오래된 글은 버림, 저장소가 막혀도 메모리엔.
import { describe, expect, it } from "vitest";
import { Drafts } from "./drafts.ts";

const memStore = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("쓰다 만 글", () => {
  it("key 마다 따로 남고, 새로 열어도(같은 저장소) 그대로", () => {
    const s = memStore();
    const a = new Drafts(() => s);
    a.set("momo:main", "내일 일정");
    a.set("cc:mac/s1", "이거 고쳐");
    const b = new Drafts(() => s);
    expect(b.get("momo:main")).toBe("내일 일정");
    expect(b.get("cc:mac/s1")).toBe("이거 고쳐");
    expect(b.get("momo:other")).toBe("");
  });

  it("비우면(보냄) 지우고, 7일 지난 글은 버린다", () => {
    const s = memStore();
    let now = 1_000_000;
    const a = new Drafts(() => s, () => now);
    a.set("k", "글");
    a.set("k", "  ");
    expect(new Drafts(() => s, () => now).get("k")).toBe("");
    a.set("old", "옛 글");
    now += 8 * 24 * 3600_000;
    expect(new Drafts(() => s, () => now).get("old")).toBe("");
  });

  it("30개 넘으면 오래된 것부터 버림", () => {
    const s = memStore();
    let now = 0;
    const a = new Drafts(() => s, () => ++now);
    for (let i = 0; i < 35; i++) a.set(`k${i}`, `글${i}`);
    const b = new Drafts(() => s, () => now);
    expect(b.get("k0")).toBe("");
    expect(b.get("k4")).toBe("");
    expect(b.get("k5")).toBe("글5");
    expect(b.get("k34")).toBe("글34");
  });

  it("저장소가 없거나 막혀도(사생활 창) 메모리엔 남는다, 깨진 값은 빈 채로", () => {
    const blocked = { getItem: () => { throw new Error("막힘"); }, setItem: () => { throw new Error("막힘"); } };
    const a = new Drafts(() => blocked);
    a.set("k", "글");
    expect(a.get("k")).toBe("글");
    const none = new Drafts(() => null);
    none.set("k", "글");
    expect(none.get("k")).toBe("글");
    const broken = { getItem: () => "{깨짐", setItem: () => {} };
    expect(new Drafts(() => broken).get("k")).toBe("");
  });
});
