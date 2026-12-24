import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("시험 임시 폴더(scripts/test-tmp.mjs)", () => {
  it("시험은 이번 판의 폴더 안에서 돈다", () => {
    expect(path.basename(tmpdir())).toMatch(/^otto-t\d+-/);
  });

  it("끝나면 통째로 지우고, 주인 없는 옛 폴더만 치운다", async () => {
    const mod: { default: () => () => void } = await import(new URL("../../../scripts/test-tmp.mjs", import.meta.url).href);
    const root = mkdtempSync(path.join(tmpdir(), "sweep-"));
    const gone = spawnSync(process.execPath, ["-e", ""]).pid;
    const make = (name: string) => {
      mkdirSync(path.join(root, name));
      writeFileSync(path.join(root, name, "x"), "x");
      return path.join(root, name);
    };
    const [dead, live, other] = [make(`otto-t${gone}-AbCd12`), make(`otto-t${process.pid}-AbCd12`), make("otto-share-AbCd12")];
    const was = process.env.TMPDIR;
    process.env.TMPDIR = root;
    try {
      const end = mod.default();
      const mine = tmpdir();
      expect(path.dirname(mine)).toBe(root);
      writeFileSync(path.join(mine, "y"), "y");
      expect([existsSync(dead!), existsSync(live!), existsSync(other!)]).toEqual([false, true, true]);
      end();
      expect(existsSync(mine)).toBe(false);
      expect(tmpdir()).toBe(root);
    } finally {
      process.env.TMPDIR = was;
      rmSync(root, { recursive: true, force: true });
    }
  });
});
