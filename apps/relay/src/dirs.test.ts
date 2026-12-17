// 폴더 둘러보기·만들기: 가짜 홈(임시 폴더)에서만
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { answerDirs, expandHome } from "./dirs.ts";

function home() {
  const h = realpathSync(mkdtempSync(path.join(tmpdir(), "rd-home-")));
  for (const d of ["Projects/app/.git", "Projects/zeta", "Projects/.hidden", "Desk"]) mkdirSync(path.join(h, d), { recursive: true });
  return h;
}
const ask = (h: string, op: "list" | "make", p: string, name?: string) => answerDirs({ t: "dirs", cmdId: "c", op, path: p, ...(name ? { name } : {}) }, () => {}, h);

describe("폴더 둘러보기", () => {
  it("~ 를 홈으로 풀고, 숨긴 폴더는 빼고, 저장소 표시", async () => {
    const h = home();
    expect(expandHome("~/Projects", h)).toBe(path.join(h, "Projects"));
    expect(expandHome("Projects", h)).toBeNull();
    const r = await ask(h, "list", "~/Projects");
    expect(r).toMatchObject({ ok: true, path: path.join(h, "Projects"), home: h, parent: h, dirs: [{ name: "app", repo: true }, { name: "zeta", repo: false }] });
    expect((await ask(h, "list", "")).parent).toBeNull();
  });
  it("홈 밖·링크로 밖에 나가기는 거절", async () => {
    const h = home();
    expect((await ask(h, "list", "/")).ok).toBe(false);
    expect((await ask(h, "list", "~/..")).ok).toBe(false);
    symlinkSync(tmpdir(), path.join(h, "out"));
    expect((await ask(h, "list", "~/out")).ok).toBe(false);
  });
  it("새 폴더: 한 칸 이름만, 겹치면 거절", async () => {
    const h = home();
    const r = await ask(h, "make", "~/Projects", "new-app");
    expect(r).toMatchObject({ ok: true, path: path.join(h, "Projects/new-app"), dirs: [] });
    expect(await ask(h, "make", "~/Projects", "new-app")).toMatchObject({ ok: false });
    expect(await ask(h, "make", "~/Projects", "../x")).toMatchObject({ ok: false });
    expect(await ask(h, "make", "~/Projects", ".secret")).toMatchObject({ ok: false });
  });
});
