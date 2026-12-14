import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { HiggsStatus } from "./api.ts";
import { HiggsDetail, HiggsLine, higgsModel } from "./higgsfield.tsx";

const NOW = Date.parse("2026-12-14T06:40:00Z");
const S: HiggsStatus = { available: true, credits: 1240.5, plan: "ultra", granted: 3000, grantedAt: "2026-11-20T05:10:26.000Z", resetAt: "2026-12-20T05:10:26.000Z", at: "2026-12-14T06:38:00.000Z", trouble: null };

describe("힉스필드 크레딧 글", () => {
  it("남은 크레딧 · 쓴 몫 · 초기화 예상", () => {
    const m = higgsModel(S, NOW)!;
    expect(m).toMatchObject({ value: "1,240 남음 · 5일 뒤 초기화", spent: "3,000 중 1,760 씀", reset: "12/20(일) 오후 2:10 초기화 예상 · 5일 22시간 남음", note: "15:38 기준", low: false });
    const h = renderToStaticMarkup(<HiggsDetail m={m} />) + renderToStaticMarkup(<HiggsLine m={m} />);
    for (const w of ["남은 크레딧", "1,240", 'aria-valuenow="59"', "힉스필드"]) expect(h).toContain(w);
  });
  it("80% 넘게 쓰면 인주, 채워진 것보다 많이 남았으면(따로 산 크레딧) 막대 없음", () => {
    expect(higgsModel({ ...S, credits: 500 }, NOW)!.low).toBe(true);
    expect(higgsModel({ ...S, credits: 4000 }, NOW)).toMatchObject({ used: null, spent: null, low: false });
  });
  it("쓰지 않는 서버면 줄 없음 · 로그인 풀림 · 예정일 지남", () => {
    expect(higgsModel(null, NOW)).toBeNull();
    expect(higgsModel({ ...S, available: false }, NOW)).toBeNull();
    expect(higgsModel({ ...S, credits: null, trouble: "login" }, NOW)!.value).toBe("로그인 필요");
    expect(higgsModel({ ...S, trouble: "login" }, NOW)!.note).toContain("15:38 기준 · 다시 로그인이 필요해요");
    expect(higgsModel({ ...S, resetAt: "2026-12-13T00:00:00Z" }, NOW)).toMatchObject({ value: "1,240 남음", reset: "초기화 예정일이 지났는데 새 충전이 아직 안 보여요" });
  });
});
