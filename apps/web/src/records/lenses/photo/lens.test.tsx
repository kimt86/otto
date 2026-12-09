// 사진 렌즈(D2-5): 날마다 한 줄 · 모자이크 칸 크기 · 사진 띠.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PhotoInfo } from "../../extra-api.ts";
import photo, { photoDays, tileOf } from "./lens.tsx";

const P = (id: number, takenAt: string, o: Partial<PhotoInfo> = {}): PhotoInfo => ({ id, path: "", ext: "jpg", mime: "image/jpeg", bytes: 1, takenAt, width: 1200, height: 1200, caption: "", recordKind: null, recordId: null, createdAt: takenAt, ...o });

describe("사진 렌즈", () => {
  it("구간 안 사진을 날마다 한 줄로 묶는다(늦은 사진 먼저, 그날 가장 늦은 시각), 설명이 있으면 제목", () => {
    const es = photoDays([P(1, "2026-12-08T01:00:00"), P(2, "2026-12-08T09:30:00", { caption: "한강 노을" }), P(3, "2026-12-01T03:00:00"), P(4, "2026-10-01T03:00:00")], { from: "2026-11-25", to: "2026-12-09" });
    expect(es.map((e) => [e.date, e.time, e.title])).toEqual([
      ["2026-12-08", "09:30", "한강 노을 외 1장"],
      ["2026-12-01", "03:00", "사진 1장"],
    ]);
    expect((es[0]!.raw as PhotoInfo[]).map((p) => p.id)).toEqual([2, 1]);
  });
  it("모자이크: 첫 장·일곱 번째마다 2×2, 가로로 긴 사진 2×1", () => {
    expect(tileOf(P(1, ""), 0)).toBe("big");
    expect(tileOf(P(1, ""), 7)).toBe("big");
    expect(tileOf(P(1, "", { width: 1600, height: 900 }), 2)).toBe("wide");
    expect(tileOf(P(1, ""), 3)).toBe("one");
  });
  it("줄: caption + 높이 72 사진 띠(같은 출처 /api/photos/:id/file), HEIC 는 형식 글", () => {
    const [e] = photoDays([P(9, "2026-12-08T01:00:00"), P(10, "2026-12-08T02:00:00", { ext: "heic" })], { from: "2026-12-01", to: "2026-12-09" });
    const Line = photo.Line;
    const h = renderToStaticMarkup(<Line entry={e!} />);
    expect(h).toContain('src="/api/photos/9/file"');
    expect(h).not.toContain("/api/photos/10/file");
    expect(h).toContain("HEIC");
    expect(h).toContain("photo-line__strip");
  });
  it("약속: id photo · 낱말 「사진」 · 다닌 곳과 같은 결", () => {
    expect(photo).toMatchObject({ id: "photo", label: "사진", grain: "--grain-place" });
    expect(photo.hidden).toBeFalsy();
  });
});

describe("사진 — 크게 보기(D2-5 고칠 점 8)", () => {
  it("Stage: 누른 사진을 크게, 「3 / 5」, 날짜·설명, 앞뒤로 넘기는 자리", async () => {
    const { Stage, HEAD_TILES } = await import("./lens.tsx");
    expect(HEAD_TILES).toBeLessThanOrEqual(6);
    const ps = [1, 2, 3, 4, 5].map((i) => P(i, `2026-12-0${i}T03:00:00`, i === 3 ? { caption: "한강 노을" } : {}));
    const h = renderToStaticMarkup(<Stage photos={ps} at={2} onClose={() => {}} />);
    expect(h).toContain('role="dialog"');
    expect(h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toContain("3 / 5");
    expect(h).toContain('src="/api/photos/3/file"');
    expect(h).toContain("한강 노을");
    expect(h).toContain("photo-stage__prev");
    expect(h).toContain("photo-stage__next");
  });
});
