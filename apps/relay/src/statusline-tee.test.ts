import { describe, expect, it } from "vitest";
import { addStatusTee, removeStatusTee, TEE_COMMAND } from "./statusline-tee.ts";

describe("상태줄 중계", () => {
  const mine = { type: "command", command: "bash ~/.claude/statusline-command.sh", padding: 0 };

  it("넣으면 원래 설정을 돌려주고 명령만 중계로 바꾼다(다른 키는 그대로). 두 번 넣어도 같다", () => {
    const { next, original } = addStatusTee({ model: "opus", statusLine: mine });
    expect(original).toEqual(mine);
    expect(next).toEqual({ model: "opus", statusLine: { type: "command", command: TEE_COMMAND, padding: 0 } });
    const again = addStatusTee(next);
    expect(again.next).toBe(next);
    expect(again.original).toBeUndefined();
  });

  it("빼면 원래 설정으로. 원래 없었으면 지운다. 그 사이 사용자가 바꿨으면 손대지 않는다", () => {
    const { next } = addStatusTee({ statusLine: mine });
    expect(removeStatusTee(next, mine)).toEqual({ statusLine: mine });
    const none = addStatusTee({ a: 1 });
    expect(none.original).toBeNull();
    expect(removeStatusTee(none.next, null)).toEqual({ a: 1 });
    const changed = { statusLine: { type: "command", command: "my-new-line" } };
    expect(removeStatusTee(changed, mine)).toBe(changed);
  });
});
