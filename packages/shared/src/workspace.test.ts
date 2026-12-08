import { describe, expect, it } from "vitest";
import { folderName, sessionDisplayName, sessionOwnName, workspaceName } from "./workspace.ts";

describe("워크스페이스 이름", () => {
  it("herdr 이름이 있으면 그것, 없거나 빈 글이면 폴더 이름", () => {
    expect(workspaceName({ workspace: "모모 서버", cwd: "/Users/a/Projects/momo" })).toBe("모모 서버");
    expect(workspaceName({ workspace: "  ", cwd: "/Users/a/Projects/momo/" })).toBe("momo");
    expect(workspaceName({ workspace: null, cwd: "/Users/a/Projects/nanalog" })).toBe("nanalog");
    expect(workspaceName({ cwd: null })).toBe("");
    expect(folderName("/")).toBe("");
  });

  it("세션 자체 이름: /rename 이름 → 터미널 제목(기본 제목은 뺌)", () => {
    expect(sessionOwnName({ name: "g2", title: "main" })).toBe("g2");
    expect(sessionOwnName({ title: "main" })).toBe("main");
    expect(sessionOwnName({ title: "Claude Code" })).toBe("");
  });

  it("보일 이름: 워크스페이스 · 세션, 같으면 한 번만", () => {
    expect(sessionDisplayName({ workspace: "momo", cwd: "/p/momo", title: "main" })).toBe("momo · main");
    expect(sessionDisplayName({ cwd: "/p/nanalog", title: "main" })).toBe("nanalog · main");
    expect(sessionDisplayName({ workspace: "momo", title: "Momo" })).toBe("momo");
    expect(sessionDisplayName({ workspace: "momo", title: "Claude Code" })).toBe("momo");
    expect(sessionDisplayName({ title: "main", cwd: null })).toBe("main");
    expect(sessionDisplayName({ sessionId: "4a78a92b-378a-478a-87ea-c5a74a764945" })).toBe("4a78a92b");
    expect(sessionDisplayName({})).toBe("세션");
  });

  it("이름이 모두 main 인 워크스페이스 6개는 서로 다른 글", () => {
    const ws = ["momo", "nanalog", "alpha", "beta", "gamma", "delta"];
    const names = ws.map((w) => sessionDisplayName({ workspace: w, cwd: `/Users/a/Projects/${w}`, title: "main" }));
    expect(new Set(names).size).toBe(6);
  });
});

// HerdrPane.workspace 시험(relay 규약)은 relay.ts 가 들어오는 U06 에서 붙인다.
