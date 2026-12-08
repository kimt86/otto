import { describe, expect, it } from "vitest";
import { CATEGORIES, KakaoLocal } from "./kakao.ts";

describe("Kakao 머문 곳 이름", () => {
  it("행정동 + 여러 갈래 중 가장 가까운 장소, 다음 후보 2개. 키는 머리에만, 실패는 상태 번호만", async () => {
    const urls: string[] = [];
    const heads: string[] = [];
    const fetch = async (url: string, init: { headers: Record<string, string> }) => {
      urls.push(url);
      heads.push(init.headers.Authorization!);
      const u = new URL(url);
      if (u.pathname.endsWith("coord2regioncode.json"))
        return { ok: true, status: 200, json: async () => ({ documents: [{ region_type: "B", region_3depth_name: "역삼동" }, { region_type: "H", region_3depth_name: "역삼1동", address_name: "서울특별시 강남구 역삼1동" }] }) };
      const code = u.searchParams.get("category_group_code");
      const docs =
        code === "CE7"
          ? [{ place_name: "스타벅스 역삼점", category_group_name: "카페", distance: "23" }, { place_name: "메가커피", category_group_name: "카페", distance: "40" }]
          : code === "FD6"
            ? [{ place_name: "김밥천국", category_group_name: "음식점", distance: "12" }]
            : [];
      return { ok: true, status: 200, json: async () => ({ documents: docs }) };
    };
    const k = new KakaoLocal({ key: "SECRET", fetch });
    expect(await k.name(37.5007, 127.0365)).toEqual({
      region: "역삼1동",
      regionFull: "서울특별시 강남구 역삼1동",
      place: "김밥천국",
      category: "음식점",
      distance: 12,
      others: ["스타벅스 역삼점", "메가커피"],
    });
    expect(urls).toHaveLength(1 + CATEGORIES.length);
    expect(urls.every((u) => !u.includes("SECRET"))).toBe(true);
    expect(new Set(heads)).toEqual(new Set(["KakaoAK SECRET"]));
    expect(urls[1]).toContain("radius=60");

    const bad = new KakaoLocal({ key: "SECRET", fetch: async () => ({ ok: false, status: 401, json: async () => ({}) }) });
    await expect(bad.name(37.5, 127)).rejects.toThrow(/^Kakao \/v2\/local\/geo\/coord2regioncode\.json 401$/);
  });
});
