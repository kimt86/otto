import { describe, expect, it } from "vitest";
import { checkEnv, parseChecks, tidy } from "./env-check.ts";
import { formatReport, parseCli } from "./move-cli.ts";
import type { MoveReport } from "./move-jobs.ts";

const ID = "11111111-2222-3333-4444-555555555555";

describe("move-cli 인자", () => {
  it("쓰는 법", () => {
    expect(parseCli(["check"])).toMatchObject({ cmd: "check", all: true });
    expect(parseCli(["move", ID, "11111111"])).toMatchObject({ cmd: "move", ids: [ID, "11111111"], all: false, withinMin: 30 });
    expect(parseCli(["move", ID, "--when-idle", "--then", "이어서", "--within", "90"])).toMatchObject({ whenIdle: true, then: "이어서", withinMin: 90 });
  });
  it("틀린 것은 까닭을 낸다", () => {
    for (const a of [[], ["go"], ["move"], ["move", "--all", ID], ["move", "이름"], ["check", "--when-idle"], ["move", ID, "--then", "글"], ["move", ID, "1111111122", "--when-idle", "--then", "글"], ["move", "--all", "--when-idle", "--then", "글"], ["move", ID, "--within", "0"], ["move", "--what"]]) expect(typeof parseCli(a), a.join(" ")).toBe("string");
  });
});

it("결과 표", () => {
  const r: MoveReport = {
    v: 1, id: "a", kind: "move", state: "done", whenIdle: false, createdAt: 0, updatedAt: 0, deadlineAt: 0,
    items: [{ target: ID, sessionId: ID, name: "세션", pane: "w1:p1", state: "done", outcome: "stuck", why: ["까닭"], line: "--resume x", tries: 1, result: { outcome: "stuck", pane: null, oldPid: 1, newPid: null, notes: [], command: "cd /w && claude --resume x" } }],
  };
  expect(formatReport(r)).toBe("닫힌 채로 남음  11111111  w1:p1  세션\n    까닭\n    직접 여는 명령: cd /w && claude --resume x");
});

it("환경 견줌은 한 항목에 한 줄이고 집 폴더 이름을 싣지 않는다", async () => {
  const lines = await checkEnv(["path", "locale", "ulimit", "env_names"]);
  expect(lines.map((l) => [l.check, l.ok])).toEqual([["path", true], ["locale", true], ["ulimit", true], ["env_names", true]]);
  expect(JSON.stringify(lines)).not.toContain(process.env.HOME);
  expect(tidy(`ls: ${process.env.HOME}/Documents: Operation not permitted\n`)).toBe("ls: ~/Documents: Operation not permitted");
});

it("모르는 인자를 주면 아무 항목도 돌리지 않는다", () => {
  expect(parseChecks(["--help"])).toBeNull();
  expect(parseChecks(["path", "x"])).toBeNull();
  expect(parseChecks(["path"])).toEqual(["path"]);
  expect(parseChecks([])).toContain("screencapture");
});
