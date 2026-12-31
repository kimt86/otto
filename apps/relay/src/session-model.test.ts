import { expect, it } from "vitest";
import { freshModel, givenModel, modelFor } from "./session-model.ts";

it("띄울 때 준 --model 을 읽는다", () => {
  expect(givenModel(["claude", "--resume", "x", "--model", "opus[1m]"])).toBe("opus[1m]");
  expect(givenModel(["claude", "--new-flag", "--model=haiku", "--", "--model", "x"])).toBe("haiku");
  expect(givenModel(["claude"])).toBeNull();
});
it("이 프로세스가 쓴 상태줄이고 계획 모드가 아닐 때만", () => {
  const s = { model: "claude-opus-5-6", effort: "high", mtime: 100 };
  expect(freshModel(s, 100)).toEqual({ model: "claude-opus-5-6", effort: "high" });
  expect(freshModel(s, 101)).toBeNull();
  expect(freshModel({ ...s, model: null }, 1)).toBeNull();
  const now = freshModel(s, 0);
  expect(modelFor(now, "auto", "opus")).toEqual({ model: "opus", effort: "high" });
  expect(modelFor(now, "auto", "sonnet")).toEqual({ model: "claude-opus-5-6", effort: "high" });
  expect(modelFor(now, "plan", null)).toBeNull();
  expect(modelFor(now, null, null)).toBeNull();
});
