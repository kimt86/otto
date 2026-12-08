// 작업실 1(U40) 잎·탭 규칙: 세션 화면 조립(U41 — screen·session-view·composer)보다 먼저 옮긴 잎이라
// 이 파일들은 그 셋을 import 하지 않는다(필요한 것은 props 로 받거나 send-rules.ts 같은 잎으로 뗐다).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "..");

/**
 * U40 이 옮긴 파일(웹 src 기준). 시험 파일도 포함 — 시험도 U41 부품 없이 돈다.
 * docs.test·opencode.test 는 U41 이 미뤄 둔 조각(CcScreen·SessionView·PromptComposer 마크업)을 되살려 이 목록에서 뺐다.
 */
export const U40_FILES = [
  "cc-screen/activity.ts",
  "cc-screen/artifacts-tab.tsx",
  "cc-screen/ask-sheet.tsx",
  "cc-screen/docs-edit.tsx",
  "cc-screen/docs-model.ts",
  "cc-screen/docs-tab.tsx",
  "cc-screen/docs-views.tsx",
  "cc-screen/layout.ts",
  "cc-screen/list-model.ts",
  "cc-screen/memo-model.ts",
  "cc-screen/memo-tab.tsx",
  "cc-screen/opencode-model.ts",
  "cc-screen/opencode.tsx",
  "cc-screen/panel-tabs.ts",
  "cc-screen/project-icon.tsx",
  "cc-screen/running-shells.tsx",
  "cc-screen/send-rules.ts",
  "cc-screen/shells.tsx",
  "cc-screen/side-panel.tsx",
  "cc-screen/turn.tsx",
  "cc-screen/turns.ts",
  "cc-screen/usage.tsx",
  "cc-screen/use-docs.ts",
  "cc-screen/docs-edit.test.tsx",
  "cc-screen/memo.test.tsx",
  "cc-screen/usage.test.tsx",
  "cc-screen/panel.test.tsx",
  "cc-screen/running-shells.test.tsx",
  "cc-screen/turns.test.ts",
  "cc-screen/list-model.test.ts",
  "cc-screen/turn-paths.test.tsx",
  "terminal-screen.test.ts",
  "shell-view.tsx",
  "shell-dock.tsx",
  "term-keys.tsx",
  "terminal-screen.ts",
];

/** import·export from·동적 import 의 대상 글 */
const specifiers = (code: string) => [...code.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)].map((m) => m[1]!);
const FORBIDDEN = /(?:^|\/)(?:session-view|screen|composer)\.tsx?$/;

describe("U40 잎은 세션 화면 조립(U41)을 import 하지 않는다", () => {
  it.each(U40_FILES)("%s", (f) => {
    const code = readFileSync(path.join(SRC, f), "utf8");
    const bad = specifiers(code).filter((s) => FORBIDDEN.test(s));
    expect(bad).toEqual([]);
  });

  it("검사 정규식이 실제로 잡는다", () => {
    const sample = 'import { A } from "./screen.tsx";\nimport { B } from "./cc-screen/session-view.tsx";\nexport { C } from "./composer.tsx";\nimport x from "./terminal-screen.ts";';
    expect(specifiers(sample).filter((s) => FORBIDDEN.test(s))).toEqual(["./screen.tsx", "./cc-screen/session-view.tsx", "./composer.tsx"]);
  });
});
