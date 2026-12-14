// U13 닫힘: 이 단위가 옮긴 파일이 glance.ts·today.ts·g2/service·hud 를 import 하지 않는다(그 쪽은 U35a·U14b 에서 따로).
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const src = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILES = [
  "talk-insights.ts",
  "heard/day-view.ts",
  ...["hint-command", "hint-info", "hint-keypoint", "hint-person", "hint-question", "hint-recall", "suggestions", "suggest-rules", "curious-rules", "relevance", "relevance-rules", "reply-phrases", "deadline", "live-feed", "schedule"].map((n) => `g2/${n}.ts`),
];
const FORBIDDEN = /from\s+["'][^"']*\/(glance|today|hud|service)\.ts["']/;

describe("U13 닫힘", () => {
  it("옮긴 파일에 glance·today·g2/service·hud import 가 없다", () => {
    for (const f of FILES) {
      const text = readFileSync(path.join(src, f), "utf8");
      expect(FORBIDDEN.test(text), f).toBe(false);
      expect(/from\s+["'][^"']*\/hud(\.ts)?["']/.test(text), f).toBe(false);
    }
  });
  it("힌트 명령의 부르는 말은 오토(모모 아님)", async () => {
    const m = await import("../g2/hint-command.ts");
    expect(m.commandHead()).toBe("오토");
  });
});
