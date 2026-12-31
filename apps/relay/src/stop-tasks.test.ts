import { expect, it } from "vitest";
import { taskKinds } from "./hooks.ts";

it("Stop 뒤의 일은 종류·상태·칸 이름만 로그에 적는다(내용은 적지 않는다)", () => {
  // 모양은 2.1.358 의 Stop hook 실측
  const v = [
    { id: "b1", type: "shell", status: "running", description: "secret words", command: "secret --token x" },
    { id: "a1", type: "subagent", status: "running", description: "secret", agent_type: "general-purpose" },
    { id: "x1", type: "monitor", status: "running", description: "My secret Artifact" },
    "?",
  ];
  const s = taskKinds(v);
  expect(s).toBe("shell:running[command] subagent:running[agent_type] monitor:running~artifact ?:?");
  expect(s).not.toMatch(/secret|token/);
  expect(taskKinds([])).toBe("");
  expect(taskKinds(undefined)).toBe("");
});
